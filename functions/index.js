const { onRequest, onCall, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentCreated, onDocumentWritten } = require("firebase-functions/v2/firestore");
const admin = require("firebase-admin");
const { getAuth } = require("firebase-admin/auth");
const { FieldValue, Timestamp, getFirestore } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");
const mercadopago = require("mercadopago");
const { Resend } = require("resend");
const { createClient } = require("@supabase/supabase-js");
const logger = require("firebase-functions/logger");
const crypto = require("crypto");
const {
  validateAppointmentAvailability,
  hasCustomerTimeConflict,
  customerIdentityKeys,
  shareCustomerIdentity,
} = require("./appointmentAvailability");
const { toPublicProfessionalProfile } = require("./publicProfessional");
const { toPublicEstablishmentProfile } = require("./publicEstablishment");
const { evaluateOnlineBookingLimits, resolveMonthlyBookingLimit } = require("./appointmentRateLimit");

admin.initializeApp();

// Firebase Admin v14 removeu os atalhos de namespace do pacote raiz
// (admin.firestore(), admin.auth() e admin.messaging()). Mantemos a API
// interna existente sobre as entradas modulares para evitar que qualquer
// função publicada falhe durante a migração.
admin.firestore = Object.assign(() => getFirestore(), { FieldValue, Timestamp });
admin.auth = () => getAuth();
admin.messaging = () => getMessaging();

// ============================================================
// HELPERS INTERNOS
// ============================================================

/**
 * Escapa HTML entities para prevenir XSS em emails transacionais HTML
 * quando interpolamos dados de usuário (nome, email).
 */
function escapeHtml(str) {
  if (str == null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function generateTemporaryPassword() {
  // 20 caracteres criptograficamente aleatórios, compatíveis com Firebase Auth.
  return crypto.randomBytes(15).toString("base64url") + "Aa1!";
}

async function getCallerUserDataOrThrow(context) {
  if (!context.auth || !context.auth.uid) {
    throw new HttpsError("unauthenticated", "Usuário não autenticado.");
  }
  const uid = context.auth.uid;
  const userSnap = await admin.firestore().collection("users").doc(uid).get();
  if (!userSnap.exists) {
    throw new HttpsError("not-found", "Usuário não encontrado.");
  }
  return { uid, ...userSnap.data() };
}

function assertIsAdmin(callerData) {
  if (callerData.tipo !== "admin") {
    throw new HttpsError(
      "permission-denied",
      "Somente administradores podem executar esta ação."
    );
  }
}

function clientRestrictionDocId(establishmentId, clientUserId) {
  return crypto.createHash("sha256").update(`${establishmentId}:${clientUserId}`).digest("hex");
}

exports.setClientBookingRestriction = onCall({ region: "southamerica-east1" }, async (request) => {
  const caller = await getCallerUserDataOrThrow(request);
  assertIsAdmin(caller);
  const establishmentId = String(request.data?.establishmentId || "");
  const clientUserId = String(request.data?.clientUserId || "").trim();
  const action = String(request.data?.action || "");
  const reason = String(request.data?.reason || "").trim().slice(0, 500);
  const durationDays = Math.min(365, Math.max(1, Number(request.data?.durationDays || 7)));

  if (!establishmentId || !clientUserId || !["suspend", "block", "activate"].includes(action)) {
    throw new HttpsError("invalid-argument", "Dados da restrição de cliente inválidos.");
  }
  if (caller.establishment_id !== establishmentId) {
    throw new HttpsError("permission-denied", "Você não pode alterar clientes de outro estabelecimento.");
  }
  const establishmentSnap = await admin.firestore().collection("establishments").doc(establishmentId).get();
  if (!establishmentSnap.exists || establishmentSnap.data().owner_id !== caller.uid) {
    throw new HttpsError("permission-denied", "Apenas a dona pode bloquear ou suspender clientes.");
  }

  const restrictionRef = admin.firestore().collection("client_booking_restrictions")
    .doc(clientRestrictionDocId(establishmentId, clientUserId));
  if (action === "activate") {
    await restrictionRef.delete();
    return { ok: true, status: "active", clientUserId };
  }

  const now = new Date();
  const suspendedUntil = action === "suspend"
    ? admin.firestore.Timestamp.fromDate(new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000))
    : null;
  await restrictionRef.set({
    establishment_id: establishmentId,
    client_user_id: clientUserId,
    status: action === "block" ? "blocked" : "suspended",
    suspended_until: suspendedUntil,
    reason,
    updated_by: caller.uid,
    updated_at: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });
  return { ok: true, status: action === "block" ? "blocked" : "suspended", clientUserId };
});

exports.getClientBookingRestrictions = onCall({ region: "southamerica-east1" }, async (request) => {
  const caller = await getCallerUserDataOrThrow(request);
  assertIsAdmin(caller);
  const establishmentId = String(request.data?.establishmentId || "");
  if (!establishmentId || caller.establishment_id !== establishmentId) {
    throw new HttpsError("permission-denied", "Estabelecimento inválido.");
  }
  const snapshot = await admin.firestore().collection("client_booking_restrictions")
    .where("establishment_id", "==", establishmentId)
    .limit(500)
    .get();
  return {
    restrictions: snapshot.docs.map((restrictionDoc) => {
      const data = restrictionDoc.data();
      return {
        clientUserId: data.client_user_id,
        status: data.status,
        suspendedUntil: data.suspended_until?.toDate?.()?.toISOString?.() || null,
      };
    }),
  };
});

const SUPABASE_STORAGE_URL = process.env.SUPABASE_URL || "https://veycnsueeljctsahdaky.supabase.co";
const SUPABASE_PUBLIC_BUCKET = "bellizyuplo";
const ALLOWED_PUBLIC_IMAGE_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);
const MAX_PUBLIC_IMAGE_BYTES = 5 * 1024 * 1024;

function getSupabaseAdminClient() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    throw new HttpsError("failed-precondition", "O serviço de imagens ainda não foi configurado.");
  }

  // As novas chaves `sb_secret_...` não são JWTs e o Supabase exige que elas
  // sejam transmitidas só no cabeçalho `apikey`. A biblioteca também adiciona
  // Authorization por padrão; removemos apenas esse cabeçalho para chaves novas.
  const supabaseFetch = async (url, options = {}) => {
    const headers = new Headers(options.headers || {});
    if (serviceRoleKey.startsWith("sb_secret_")) {
      headers.delete("authorization");
      headers.set("apikey", serviceRoleKey);
    }
    return fetch(url, { ...options, headers });
  };

  return createClient(SUPABASE_STORAGE_URL, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: supabaseFetch },
  });
}

// Emite uma autorização de uso único para a imagem. O browser nunca recebe a
// chave administrativa do Supabase e também não escolhe livremente o caminho.
exports.authorizeSupabaseUpload = onCall({
  region: "southamerica-east1",
  secrets: ["SUPABASE_SERVICE_ROLE_KEY"],
}, async (request) => {
  const caller = await getCallerUserDataOrThrow(request);
  const input = request.data || {};
  const purpose = String(input.purpose || "");
  const contentType = String(input.contentType || "").toLowerCase();
  const fileSize = Number(input.fileSize || 0);
  const extension = ALLOWED_PUBLIC_IMAGE_TYPES.get(contentType);

  if (!extension || !Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_PUBLIC_IMAGE_BYTES) {
    throw new HttpsError("invalid-argument", "Envie uma imagem JPG, PNG ou WebP de até 5 MB.");
  }

  let path;
  if (purpose === "establishment-logo") {
    assertIsAdmin(caller);
    const establishmentId = String(caller.establishment_id || "");
    const establishmentSnap = establishmentId
      ? await admin.firestore().collection("establishments").doc(establishmentId).get()
      : null;
    if (!establishmentSnap?.exists || establishmentSnap.data().owner_id !== caller.uid) {
      throw new HttpsError("permission-denied", "Apenas a dona pode alterar o logo.");
    }
    path = `establishments/${establishmentId}/logo-${crypto.randomUUID()}.${extension}`;
  } else if (purpose === "professional-photo") {
    assertIsAdmin(caller);
    const professionalId = String(input.professionalId || "");
    const professionalSnap = professionalId
      ? await admin.firestore().collection("professionals").doc(professionalId).get()
      : null;
    if (!professionalSnap?.exists || professionalSnap.data().establishment_id !== caller.establishment_id) {
      throw new HttpsError("permission-denied", "Profissional inválido para este estabelecimento.");
    }
    path = `professionals/${professionalId}/photo-${crypto.randomUUID()}.${extension}`;
  } else if (purpose === "user-profile") {
    path = `users/${caller.uid}/profile-${crypto.randomUUID()}.${extension}`;
  } else {
    throw new HttpsError("invalid-argument", "Tipo de imagem inválido.");
  }

  const { data, error } = await getSupabaseAdminClient()
    .storage
    .from(SUPABASE_PUBLIC_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data?.token) {
    logger.error("[authorizeSupabaseUpload] Não foi possível criar autorização de upload.", error);
    throw new HttpsError("internal", "Não foi possível preparar o envio da imagem.");
  }

  return {
    bucket: SUPABASE_PUBLIC_BUCKET,
    path,
    token: data.token,
    publicUrl: `${SUPABASE_STORAGE_URL}/storage/v1/object/public/${SUPABASE_PUBLIC_BUCKET}/${path}`,
  };
});

function subscriptionIsActive(subscription, now = new Date()) {
  if (!subscription || typeof subscription !== "object") return false;
  const status = String(subscription.status || "").toLowerCase();
  const end = asDate(subscription.current_period_end || subscription.trial_ends_at);
  const graceLimit = end ? new Date(end.getTime() + 3 * 24 * 60 * 60 * 1000) : null;
  if (status === "trial") return Boolean(graceLimit && graceLimit > now);
  if (status === "active" || status === "trialing") return !end || graceLimit > now;
  if (["cancelled", "past_due", "paused"].includes(status)) return Boolean(graceLimit && graceLimit > now);
  return false;
}

function assertActiveSubscription(establishment) {
  if (!subscriptionIsActive(establishment?.subscription)) {
    throw new HttpsError("failed-precondition", "A assinatura deste estabelecimento não está ativa.");
  }
}

async function getCheckoutOwnerOrThrow(req, establishmentId) {
  const authorization = String(req.get("authorization") || "");
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    throw new HttpsError("unauthenticated", "Autenticação obrigatória para iniciar o checkout.");
  }
  const decodedToken = await admin.auth().verifyIdToken(match[1]);
  const callerSnap = await admin.firestore().collection("users").doc(decodedToken.uid).get();
  if (!callerSnap.exists) throw new HttpsError("not-found", "Usuário não encontrado.");
  const caller = { uid: decodedToken.uid, ...callerSnap.data() };
  assertIsAdmin(caller);
  if (caller.establishment_id !== establishmentId) {
    throw new HttpsError("permission-denied", "Você não pode iniciar cobrança para outro estabelecimento.");
  }
  const establishmentSnap = await admin.firestore().collection("establishments").doc(establishmentId).get();
  if (!establishmentSnap.exists || establishmentSnap.data().owner_id !== caller.uid) {
    throw new HttpsError("permission-denied", "Apenas a dona pode iniciar o checkout.");
  }
  return { caller, establishment: establishmentSnap.data() };
}

function asDate(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value.toDate === "function") return value.toDate();
  if (typeof value === "object" && typeof value.seconds === "number") return new Date(value.seconds * 1000);
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function appointmentSlots(appointment) {
  const start = asDate(appointment.start_time || appointment.data_hora);
  if (!start) return [];
  const services = Array.isArray(appointment.services) && appointment.services.length ? appointment.services : [appointment];
  let offset = 0;
  return services.map((service) => {
    const duration = Number(service.duracao || service.duration || appointment.total_duration || appointment.duration || 30);
    const slotStart = new Date(start.getTime() + offset * 60000);
    offset += duration;
    return {
      professionalId: String(service.professional_id || appointment.professional_id || "owner"),
      start: slotStart,
      end: new Date(slotStart.getTime() + duration * 60000),
    };
  });
}

// Retorna somente intervalos ocupados, sem nome ou dados da cliente. A agenda
// pública usa esta projeção para esconder horários indisponíveis sem conceder
// leitura da coleção privada de agendamentos no Firestore.
exports.getBusySlotsCallable = onCall({ region: "southamerica-east1" }, async (request) => {
  const input = request.data || {};
  const establishmentId = String(input.establishmentId || "").trim();
  const requestedDate = asDate(input.date);
  const professionalIds = [...new Set(
    (Array.isArray(input.professionalIds) ? input.professionalIds : [])
      .map((id) => String(id || "owner").trim() || "owner")
  )];

  if (!establishmentId || establishmentId.length > 120 || !requestedDate || professionalIds.length === 0 || professionalIds.length > 20) {
    throw new HttpsError("invalid-argument", "Consulta de disponibilidade inválida.");
  }

  const establishmentSnap = await admin.firestore().collection("establishments").doc(establishmentId).get();
  if (!establishmentSnap.exists) throw new HttpsError("not-found", "Estabelecimento não encontrado.");

  const dayStart = new Date(requestedDate); dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(requestedDate); dayEnd.setHours(23, 59, 59, 999);
  const snapshot = await admin.firestore().collection("appointments")
    .where("establishment_id", "==", establishmentId)
    .where("start_time", ">=", admin.firestore.Timestamp.fromDate(dayStart))
    .where("start_time", "<=", admin.firestore.Timestamp.fromDate(dayEnd))
    .get();

  const requested = new Set(professionalIds);
  const blockedStatuses = new Set(["scheduled", "confirmed", "completed", "pending", "active", "ativo", "confirmado", "manual"]);
  const busySlots = [];
  for (const appointmentDoc of snapshot.docs) {
    const appointment = appointmentDoc.data();
    if (!blockedStatuses.has(String(appointment.status || "scheduled").toLowerCase())) continue;
    for (const slot of appointmentSlots(appointment)) {
      if (!requested.has(slot.professionalId)) continue;
      busySlots.push({
        professionalId: slot.professionalId,
        start: slot.start.toISOString(),
        end: slot.end.toISOString(),
      });
    }
  }

  return { busySlots };
});

// Reserva de agenda autoritativa. A consulta dos agendamentos e a escrita são
// realizadas na MESMA transação do Admin SDK, evitando dupla marcação.
exports.createAppointmentCallable = onCall({ region: "southamerica-east1" }, async (request) => {
  const caller = await getCallerUserDataOrThrow(request);
  const input = request.data?.appointmentData || {};
  const establishmentId = String(input.establishment_id || "");
  const start = asDate(input.data_hora || input.start_time);
  const services = Array.isArray(input.services) ? input.services : [];

  if (!establishmentId || !start || services.length === 0 || services.length > 20) {
    throw new HttpsError("invalid-argument", "Dados de agendamento inválidos.");
  }

  const estRef = admin.firestore().collection("establishments").doc(establishmentId);
  const isTeam = (caller.tipo === "admin" || caller.tipo === "staff") && caller.establishment_id === establishmentId;
  const isClient = caller.tipo === "cliente" || caller.tipo === "client";
  if (!isClient && !isTeam) {
    throw new HttpsError("permission-denied", "Sem permissão para criar agendamento neste estabelecimento.");
  }

  const bookingUserId = isTeam ? String(input.user_id || "manual") : caller.uid;
  const bookingPhone = isTeam ? input.user_telefone : caller.telefone;
  const isManual = isTeam && (bookingUserId === "manual" || String(input.tipo || "") === "manual");
  const bookingCustomerIdentityKeys = customerIdentityKeys({
    userId: bookingUserId,
    phone: bookingPhone,
  });

  const result = await admin.firestore().runTransaction(async (transaction) => {
    const estSnap = await transaction.get(estRef);
    if (!estSnap.exists) throw new HttpsError("not-found", "Estabelecimento não encontrado.");
    const establishment = estSnap.data();
    if (!isTeam) {
      const restrictionRef = admin.firestore().collection("client_booking_restrictions")
        .doc(clientRestrictionDocId(establishmentId, caller.uid));
      const restrictionSnap = await transaction.get(restrictionRef);
      if (restrictionSnap.exists) {
        const restriction = restrictionSnap.data();
        const suspendedUntil = asDate(restriction.suspended_until);
        const restrictionActive = restriction.status === "blocked"
          || (restriction.status === "suspended" && suspendedUntil && suspendedUntil > new Date());
        if (restrictionActive) {
          throw new HttpsError(
            "permission-denied",
            "Não foi possível realizar um novo agendamento neste estabelecimento. Entre em contato com a equipe para mais informações."
          );
        }
      }
    }
    if (caller.tipo === "admin" && establishment.owner_id === caller.uid && !isManual) {
      throw new HttpsError(
        "failed-precondition",
        "A dona não pode agendar como cliente no próprio estabelecimento. Use a Agenda administrativa."
      );
    }
    assertActiveSubscription(establishment);
    const bufferMinutes = Number(establishment.settings?.buffer_time || 0);

    // Proteção contra reservas em massa. A validação acontece no servidor e
    // considera somente o fluxo online da própria cliente; lançamentos manuais
    // feitos pela equipe continuam disponíveis.
    if (!isTeam) {
      const customerAppointmentsQuery = admin.firestore().collection("appointments")
        .where("establishment_id", "==", establishmentId)
        .where("user_id", "==", caller.uid)
        .orderBy("createdAt", "desc")
        .limit(50);
      const customerAppointmentsSnap = await transaction.get(customerAppointmentsQuery);
      const activePlanId = String(establishment.plan || establishment.subscription?.plan || "bronze").toLowerCase();
      const effectiveClientMonthlyLimit = resolveMonthlyBookingLimit(
        establishment.settings?.client_monthly_booking_limit ?? 5,
        activePlanId
      );
      const rateLimit = evaluateOnlineBookingLimits(
        customerAppointmentsSnap.docs.map((appointmentDoc) => appointmentDoc.data()),
        new Date(),
        { monthlyLimit: effectiveClientMonthlyLimit }
      );
      if (!rateLimit.allowed) {
        throw new HttpsError("resource-exhausted", rateLimit.message, { reason: rateLimit.reason });
      }
    }

    const advanceDays = Math.min(365, Math.max(1, Number(establishment.settings?.booking_advance_days || 60)));
    const latestAllowedStart = new Date(Date.now() + advanceDays * 24 * 60 * 60 * 1000);
    if (start > latestAllowedStart) {
      throw new HttpsError(
        "failed-precondition",
        `Este estabelecimento aceita agendamentos com até ${advanceDays} dias de antecedência.`
      );
    }

    // A franquia mensal precisa ser aplicada no servidor; controles de tela
    // podem ser contornados por chamadas diretas.
    const activePlanId = String(establishment.subscription?.plan || establishment.plan || "silver").toLowerCase();
    const monthlyAppointmentLimit = PLANS[activePlanId]?.monthlyAppointmentLimit;
    if (Number.isFinite(monthlyAppointmentLimit)) {
      const monthStart = new Date();
      monthStart.setDate(1);
      monthStart.setHours(0, 0, 0, 0);
      const monthlyAppointmentsQuery = admin.firestore().collection("appointments")
        .where("establishment_id", "==", establishmentId)
        .where("start_time", ">=", admin.firestore.Timestamp.fromDate(monthStart));
      const monthlyAppointments = await transaction.get(monthlyAppointmentsQuery);
      if (monthlyAppointments.size >= monthlyAppointmentLimit) {
        throw new HttpsError(
          "resource-exhausted",
          `O plano Essencial permite até ${monthlyAppointmentLimit} agendamentos por mês.`
        );
      }
    }

    // Nunca confiar em duração, preço, nome ou profissional recebidos do browser.
    // Cada serviço é reconstruído a partir do catálogo do próprio estabelecimento.
    let offset = 0;
    const canonicalServices = [];
    const professionalsBreakTime = {
      owner: establishment.settings?.owner_breaks || null,
    };
    for (const selected of services) {
      const serviceId = String(selected?.service_id || selected?.id || "");
      if (!serviceId) throw new HttpsError("invalid-argument", "Serviço inválido.");
      const serviceSnap = await transaction.get(admin.firestore().collection("services").doc(serviceId));
      if (!serviceSnap.exists) throw new HttpsError("not-found", "Serviço não encontrado.");
      const service = serviceSnap.data();
      if (service.establishment_id !== establishmentId || service.active === false) {
        throw new HttpsError("permission-denied", "Serviço indisponível para este estabelecimento.");
      }
      const duration = Number(service.duracao || service.duration || 0);
      const price = Number(service.preco || service.price || 0);
      if (!Number.isFinite(duration) || duration <= 0 || duration > 720 || !Number.isFinite(price) || price < 0) {
        throw new HttpsError("failed-precondition", "Serviço com configuração inválida.");
      }
      const professionalId = String(selected?.professional_id || input.professional_id || "owner");
      let professionalName = establishment.professionalName
        || establishment.professional_name
        || establishment.nome
        || establishment.name
        || "Profissional";
      if (professionalId !== "owner") {
        const professionalSnap = await transaction.get(admin.firestore().collection("professionals").doc(professionalId));
        if (!professionalSnap.exists || professionalSnap.data().establishment_id !== establishmentId || professionalSnap.data().active === false) {
          throw new HttpsError("permission-denied", "Profissional indisponível.");
        }
        const professional = professionalSnap.data();
        professionalName = professional.nome || professionalName;
        professionalsBreakTime[professionalId] = professional.break_time || null;
      }
      const slotStart = new Date(start.getTime() + offset * 60000);
      offset += duration;
      canonicalServices.push({
        service_id: serviceId, id: serviceId, nome: service.nome || "Serviço",
        duracao: duration, preco: price, professional_id: professionalId,
        professional_nome: professionalName, start_time: admin.firestore.Timestamp.fromDate(slotStart),
        end_time: admin.firestore.Timestamp.fromDate(new Date(slotStart.getTime() + duration * 60000)),
      });
    }
    const totalDuration = offset;
    const totalPrice = canonicalServices.reduce((sum, service) => sum + service.preco, 0);
    if (totalDuration > 720 || totalPrice > 99999.99) throw new HttpsError("invalid-argument", "Agendamento excede os limites permitidos.");
    const availability = validateAppointmentAvailability({
      start,
      services: canonicalServices,
      establishment,
      professionalsBreakTime,
    });
    if (!availability.valid) {
      throw new HttpsError("failed-precondition", availability.reason || "Horário indisponível para agendamento.");
    }
    const dayStart = new Date(start); dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(start); dayEnd.setHours(23, 59, 59, 999);
    const conflictQuery = admin.firestore().collection("appointments")
      .where("establishment_id", "==", establishmentId)
      .where("start_time", ">=", admin.firestore.Timestamp.fromDate(dayStart))
      .where("start_time", "<=", admin.firestore.Timestamp.fromDate(dayEnd));
    const existing = await transaction.get(conflictQuery);
    const candidate = appointmentSlots({ services: canonicalServices, data_hora: start, total_duration: totalDuration });
    const blockedStatuses = new Set(["scheduled", "confirmed", "completed", "pending", "active", "ativo", "confirmado", "manual"]);

    for (const existingDoc of existing.docs) {
      const existingData = existingDoc.data();
      if (!blockedStatuses.has(String(existingData.status || "scheduled").toLowerCase())) continue;
      const existingSlots = appointmentSlots(existingData);

      // Compatível com agendamentos antigos: se eles ainda não possuem a lista
      // de identidades, ela é reconstituída de user_id e telefone.
      const existingCustomerIdentityKeys = Array.isArray(existingData.customer_identity_keys)
        ? existingData.customer_identity_keys
        : customerIdentityKeys({
          userId: existingData.user_id,
          phone: existingData.user_telefone,
        });
      if (
        shareCustomerIdentity(bookingCustomerIdentityKeys, existingCustomerIdentityKeys) &&
        hasCustomerTimeConflict(candidate, existingSlots)
      ) {
        throw new HttpsError(
          "failed-precondition",
          "Esta cliente já possui um atendimento neste horário.",
          { code: "customer-time-conflict" }
        );
      }

      for (const nextSlot of candidate) for (const busySlot of existingSlots) {
        const busyEnd = new Date(busySlot.end.getTime() + bufferMinutes * 60000);
        if (nextSlot.professionalId === busySlot.professionalId && nextSlot.start < busyEnd && nextSlot.end > busySlot.start) {
          throw new HttpsError("aborted", "Este horário acabou de ser preenchido por outra pessoa.", { code: "slot-taken" });
        }
      }
    }

    const appointmentRef = admin.firestore().collection("appointments").doc();
    const end = new Date(start.getTime() + totalDuration * 60000);
    const clientName = isTeam ? String(input.user_nome || "Cliente").slice(0, 120) : String(caller.nome || "Cliente").slice(0, 120);
    const clientPhone = isTeam ? String(input.user_telefone || "").slice(0, 30) : String(caller.telefone || "").slice(0, 30);
    transaction.create(appointmentRef, {
      establishment_id: establishmentId,
      establishment_name: establishment.nome || input.establishment_name || "",
      establishment_address: String(establishment.endereco || establishment.address || "").slice(0, 300),
      establishment_location: establishment.location?.privacy !== "hidden" && Number.isFinite(Number(establishment.location?.lat)) && Number.isFinite(Number(establishment.location?.lng))
        ? {
          lat: Number(establishment.location.lat),
          lng: Number(establishment.location.lng),
          privacy: String(establishment.location.privacy || "full"),
        }
        : null,
      user_id: bookingUserId,
      customer_identity_keys: bookingCustomerIdentityKeys,
      user_nome: clientName,
      user_email: isTeam ? String(input.user_email || "") : String(caller.email || ""),
      user_telefone: clientPhone,
      services: canonicalServices,
      itinerary: canonicalServices,
      service_id: canonicalServices[0].service_id,
      service_nome: canonicalServices.map(service => service.nome).join(", "),
      professional_id: canonicalServices[0].professional_id,
      professional_ids: [...new Set(canonicalServices.map(service => service.professional_id))],
      professional_nome: canonicalServices[0].professional_nome,
      observacoes: String(input.observacoes || "").slice(0, 2000),
      user_lgpd_consent: input.user_lgpd_consent === true,
      user_lgpd_consent_em: input.user_lgpd_consent_em ? String(input.user_lgpd_consent_em).slice(0, 80) : null,
      user_lgpd_consent_version: Number(input.user_lgpd_consent_version || 0) || null,
      user_lgpd_consent_source: input.user_lgpd_consent_source ? String(input.user_lgpd_consent_source).slice(0, 120) : null,
      start_time: admin.firestore.Timestamp.fromDate(start),
      end_time: admin.firestore.Timestamp.fromDate(end),
      data_hora: admin.firestore.Timestamp.fromDate(start),
      total_duration: totalDuration,
      duration: totalDuration,
      total_price: totalPrice,
      preco: totalPrice,
      status: isTeam && input.status ? String(input.status) : "scheduled",
      tipo: isManual ? "manual" : "online",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return appointmentRef.id;
  });

  return { appointmentId: result };
});

// Finaliza atendimento e financeiro na mesma transação. Nunca permite receita
// órfã nem atendimento concluído sem lançamento.
exports.finalizeAppointmentCallable = onCall({ region: "southamerica-east1" }, async (request) => {
  const caller = await getCallerUserDataOrThrow(request);
  const appointmentId = String(request.data?.appointmentId || "").trim();
  const establishmentId = String(request.data?.establishmentId || "").trim();
  const paymentMethod = String(request.data?.paymentMethod || "pix").slice(0, 30);
  const paymentStatus = request.data?.paymentStatus === "pending" ? "pending" : "paid";

  if (!appointmentId || !establishmentId) {
    throw new HttpsError("invalid-argument", "Atendimento inválido para finalização.");
  }

  const db = admin.firestore();
  const appointmentRef = db.collection("appointments").doc(appointmentId);
  const establishmentRef = db.collection("establishments").doc(establishmentId);

  return db.runTransaction(async (transaction) => {
    const [appointmentSnap, establishmentSnap] = await Promise.all([
      transaction.get(appointmentRef),
      transaction.get(establishmentRef),
    ]);
    if (!appointmentSnap.exists) throw new HttpsError("not-found", "Agendamento não encontrado.");
    if (!establishmentSnap.exists) throw new HttpsError("not-found", "Estabelecimento não encontrado.");

    const appointment = appointmentSnap.data();
    if (appointment.establishment_id !== establishmentId) {
      throw new HttpsError("permission-denied", "O agendamento não pertence a este estabelecimento.");
    }

    const linkedIds = Array.isArray(caller.estabelecimento_ids) ? caller.estabelecimento_ids : [];
    const isAdmin = caller.tipo === "admin" && (
      caller.establishment_id === establishmentId ||
      linkedIds.includes(establishmentId) ||
      establishmentSnap.data().owner_id === caller.uid
    );
    const appointmentProfessionalIds = Array.isArray(appointment.professional_ids)
      ? appointment.professional_ids
      : (Array.isArray(appointment.services)
        ? appointment.services.map((service) => service.professional_id || appointment.professional_id || "owner")
        : [appointment.professional_id || "owner"]);
    const isAssignedStaff = caller.tipo === "staff"
      && caller.establishment_id === establishmentId
      && caller.professional_id
      && appointmentProfessionalIds.includes(caller.professional_id);
    if (!isAdmin && !isAssignedStaff) {
      throw new HttpsError("permission-denied", "Sem permissão para finalizar este atendimento.");
    }

    if (appointment.status === "completed" && appointment.financial_status === "recorded") {
      return { success: true, alreadyFinalized: true };
    }

    const services = Array.isArray(appointment.services) && appointment.services.length
      ? appointment.services
      : [{
          id: appointment.service_id || "manual",
          nome: appointment.service_nome || appointment.serviceName || "Serviço Manual",
          preco: appointment.total_price ?? appointment.preco ?? appointment.totalPrice ?? 0,
          professional_id: appointment.professional_id || "owner",
          professional_nome: appointment.professional_nome,
        }];

    const professionalIds = [...new Set(services
      .map((service) => service.professional_id || appointment.professional_id || "owner")
      .filter((id) => id !== "owner"))];
    const professionalRefs = professionalIds.map((id) => db.collection("professionals").doc(String(id)));
    const professionalSnaps = professionalRefs.length ? await transaction.getAll(...professionalRefs) : [];
    const professionalMap = new Map(professionalSnaps.map((snap) => [snap.id, snap.exists ? snap.data() : null]));
    const completedAt = admin.firestore.Timestamp.now();

    services.forEach((service, index) => {
      const professionalId = String(service.professional_id || appointment.professional_id || "owner");
      const professional = professionalMap.get(professionalId);
      const commissionPercentage = professionalId === "owner"
        ? 0
        : Math.max(0, Math.min(100, Number(professional?.commission_percentage || 0)));
      const totalValue = Math.max(0, Number(service.preco ?? service.price ?? (services.length === 1 ? appointment.total_price : 0) ?? 0));
      const commissionValue = Number((totalValue * commissionPercentage / 100).toFixed(2));
      const storedProfessionalName = String(service.professional_nome || appointment.professional_nome || "").trim();
      const isGenericOwnerName = professionalId === "owner" && (!storedProfessionalName || ["profissional", "profissional principal", "especialista principal"].includes(storedProfessionalName.toLowerCase()));
      const professionalName = isGenericOwnerName
        ? String(establishmentSnap.data().professionalName || establishmentSnap.data().nome || establishmentSnap.data().name || "Profissional")
        : (storedProfessionalName || String(professional?.nome || establishmentSnap.data().professionalName || establishmentSnap.data().nome || "Profissional"));
      const transactionId = `appointment_${appointmentId}_service_${index}`;
      const financialRef = db.collection("transactions").doc(transactionId);
      transaction.set(financialRef, {
        appointment_id: appointmentId,
        establishment_id: establishmentId,
        user_id: String(appointment.user_id || "guest"),
        user_nome: String(appointment.user_nome || "Cliente não identificado"),
        service_id: String(service.id || service.service_id || appointment.service_id || "manual"),
        service_nome: String(service.nome || service.service_nome || appointment.service_nome || "Serviço"),
        total_value: totalValue,
        professional_id: professionalId,
        professional_nome: professionalName,
        commission_percentage: commissionPercentage,
        commission_value: commissionValue,
        net_value: Number((totalValue - commissionValue).toFixed(2)),
        status: professionalId === "owner" ? "paid" : "pending",
        commission_status: professionalId === "owner" ? "not_applicable" : "pending",
        payment_status: paymentStatus,
        payment_method: paymentMethod,
        completed_at: completedAt,
        payment_received_at: paymentStatus === "paid" ? completedAt : null,
        appointment_date: appointment.data_hora || appointment.date || completedAt,
        date: appointment.data_hora || appointment.date || completedAt,
        createdAt: completedAt,
        type: "service",
        index,
        idempotency_key: transactionId,
      }, { merge: true });
    });

    transaction.update(appointmentRef, {
      status: "completed",
      completed_at: completedAt,
      financial_status: "recorded",
      payment_method: paymentMethod,
      payment_status: paymentStatus,
    });

    return { success: true, alreadyFinalized: false };
  });
});

// Mantém uma projeção mínima para o catálogo público. A coleção privada de
// profissionais contém e-mail, auth_uid e dados internos e nunca é lida por
// visitantes do minisite/agendamento.
exports.syncPublicProfessionalProfile = onDocumentWritten({
  document: "professionals/{professionalId}",
  region: "southamerica-east1",
}, async (event) => {
  const target = admin.firestore().collection("public_professionals").doc(event.params.professionalId);
  const source = event.data?.after;
  const profile = source?.exists ? toPublicProfessionalProfile(source.id, source.data()) : null;
  if (!profile?.establishment_id) {
    await target.delete();
    return;
  }
  await target.set(profile);
});

exports.syncPublicEstablishmentProfile = onDocumentWritten({
  document: "establishments/{establishmentId}",
  region: "southamerica-east1",
}, async (event) => {
  const target = admin.firestore().collection("public_establishments").doc(event.params.establishmentId);
  const source = event.data?.after;
  if (!source?.exists) {
    await target.delete();
    return;
  }
  await target.set(toPublicEstablishmentProfile(source.id, source.data()));
});

// ============================================================
// A1: Validação de assinatura do webhook Mercado Pago
// Documentação Mercado Pago: header x-signature = "ts=<ts>,v1=<hash>"
// O Mercado Pago usa HMAC-SHA256 com a chave secreta do webhook, não o
// access token da API. Manifesto: id:<id>;request-id:<id>;ts:<ts>;
// ============================================================

function validateMercadoPagoSignature(req) {
  const webhookSecret = process.env.MP_WEBHOOK_SECRET;
  const signatureHeader = req.headers["x-signature"] || req.headers["X-Signature"];
  const requestId = req.headers["x-request-id"] || req.headers["X-Request-Id"];

  if (!signatureHeader || !requestId || !webhookSecret) {
    logger.warn("[MP Webhook A1] Requisição sem assinatura ou segredo configurado.");
    return false;
  }

  try {
    const params = {};
    signatureHeader.split(",").forEach(part => {
      const [k, v] = part.split("=");
      if (k && v !== undefined) params[k.trim()] = v.trim();
    });

    const ts = params.ts;
    const expectedV1 = params.v1;

    if (!ts || !expectedV1) {
      logger.warn("[MP Webhook A1] x-signature com formato inválido:", signatureHeader);
      return false;
    }

    // Mercado Pago utiliza o campo 'data.id' (ou id do corpo) para o manifesto.
    const body = req.body || {};
    const dataId =
      (req.query && (req.query["data.id"] || req.query.id)) ||
      (body.data && body.data.id) ||
      body.id;

    if (!dataId) {
      logger.warn("[MP Webhook A1] Não foi possível extrair data.id para validação de assinatura.");
      return false;
    }

    const manifest = `id:${String(dataId).toLowerCase()};request-id:${requestId};ts:${ts};`;
    const hash = crypto.createHmac("sha256", webhookSecret).update(manifest).digest("hex");

    const safeExpected = String(expectedV1).toLowerCase();
    const safeHash = String(hash).toLowerCase();

    const matches = safeExpected.length === safeHash.length && crypto.timingSafeEqual(
      Buffer.from(safeExpected, "hex"),
      Buffer.from(safeHash, "hex")
    );

    if (!matches) {
      logger.error(
        `[MP Webhook A1] Assinatura INVÁLIDA. ` +
        `ts=${ts}, dataId=${dataId}, requestId=${requestId}, ` +
        `expected=${safeExpected.slice(0, 8)}..., calc=${safeHash.slice(0, 8)}...`
      );
      return false;
    }

    logger.info(`[MP Webhook A1] Assinatura validada com sucesso. ts=${ts}, requestId=${requestId}`);
    return true;
  } catch (validationError) {
    logger.error("[MP Webhook A1] Exceção na validação de assinatura:", validationError);
    return false;
  }
}

// Inicializar Resend
let resendClient = null;
function getResendClient() {
  if (!resendClient) {
    resendClient = new Resend(process.env.RESEND_API_KEY);
  }
  return resendClient;
}

exports.onNotificationCreated = onDocumentCreated({ 
  document: "notifications/{notificationId}",
  region: "southamerica-east1",
  secrets: ["RESEND_API_KEY"]
}, async (event) => {
  const snapshot = event.data;
  if (!snapshot) return;

  const notification = snapshot.data();

  // ============================================================
  // C5: VALIDAÇÃO DEFENSIVA EM CAMADA EXTRA (defesa em profundidade)
  // Mesmo com firestore.rules barrando, verificamos aqui TAMBÉM:
  // 1. Estabelecimento válido e existente
  // 2. Remetente (created_by) existe e é admin/staff DO MESMO estab
  // ============================================================
  const estId = notification.establishment_id;
  if (!estId || typeof estId !== "string" || estId.length < 5) {
    logger.warn(
      `[Notification C5] Bloqueada por falta de establishment_id VÁLIDO. ID: ${event.params.notificationId}`,
      notification
    );
    return;
  }

  const estSnap = await admin.firestore().collection("establishments").doc(estId).get();
  if (!estSnap.exists) {
    logger.warn(
      `[Notification C5] Bloqueada: establishment_id ${estId} NÃO EXISTE.`,
      notification
    );
    return;
  }

  const isSystemGenerated = notification.system_generated === true;
  const createdBy = notification.created_by;
  if (!isSystemGenerated) {
    if (!createdBy || typeof createdBy !== "string" || createdBy.length <= 5) {
      logger.warn(`[Notification C5] Bloqueada: remetente ausente. ID: ${event.params.notificationId}`);
      return;
    }
    const creatorSnap = await admin.firestore().collection("users").doc(createdBy).get();
    if (!creatorSnap.exists) {
      logger.warn(`[Notification C5] Bloqueada: created_by inexistente. ID: ${event.params.notificationId}`);
      return;
    }
    const creatorData = creatorSnap.data();
    if (creatorData.tipo !== "admin" && creatorData.tipo !== "staff") {
      logger.warn(`[Notification C5] Bloqueada: created_by ${createdBy} NÃO É admin/staff.`, notification);
      return;
    }
    if (creatorData.establishment_id !== estId) {
      logger.warn(`[Notification C5] Bloqueada: created_by pertence a estab DIFERENTE.`, notification);
      return;
    }
  }

  logger.info(`[Notification] Nova notificação detectada: ${event.params.notificationId}`, notification);

  let userId = notification.user_id || notification.professional_id;
  const directSystemEmail = isSystemGenerated
    ? String(notification.recipient_email || "").trim().toLowerCase()
    : "";

  if (!userId && !directSystemEmail) {
    logger.info("[Notification] Notificação ignorada: sem destinatário (userId/professionalId).");
    return;
  }

  try {
    // Caso especial para 'owner' - tenta buscar o ID real
    if (userId === 'owner' && notification.establishment_id) {
      logger.info(`[Notification] Buscando dono para o estabelecimento: ${notification.establishment_id}`);
      const estDoc = await admin.firestore().collection("establishments").doc(notification.establishment_id).get();
      if (estDoc.exists) {
        userId = estDoc.data().owner_id || estDoc.data().user_id;
        logger.info(`[Notification] ID 'owner' resolvido para: ${userId}`);
      }
    }

    if ((!userId && !directSystemEmail) || userId === 'owner') {
      logger.info("[Notification] Erro: Não foi possível encontrar o UID real para o envio.");
      return;
    }

    let userDoc = userId
      ? await admin.firestore().collection("users").doc(userId).get()
      : { exists: false };
    let professionalData = null;

    // professional_id é o ID do documento em professionals, não o UID do Auth.
    // Resolve o vínculo antes de procurar tokens/e-mail do membro da equipe.
    if (!userDoc.exists && notification.professional_id) {
      const professionalDoc = await admin.firestore()
        .collection("professionals")
        .doc(notification.professional_id)
        .get();
      if (professionalDoc.exists) {
        professionalData = professionalDoc.data();
        const authUid = String(professionalData.auth_uid || "").trim();
        if (authUid) {
          userId = authUid;
          userDoc = await admin.firestore().collection("users").doc(authUid).get();
        }
      }
    }

    const userData = userDoc.exists ? userDoc.data() : {};
    const userEmail = directSystemEmail || userData.email || professionalData?.email || "";
    const tokens = notification.email_only === true
      ? []
      : (Array.isArray(userData.fcmTokens) ? userData.fcmTokens : []);

    if (!userDoc.exists && !userEmail) {
      logger.info(`[Notification] Destinatário ${userId} não possui usuário nem e-mail registrado.`);
      return;
    }

    // --- ENVIO DE PUSH NOTIFICATION (FCM) ---
    if (tokens.length > 0) {
      logger.info(`[FCM] Enviando push para ${userId} em ${tokens.length} dispositivos.`);

      const message = {
        notification: {
          title: notification.title || "Musa Agenda",
          body: notification.message || "Você tem uma nova atualização.",
        },
        android: {
          notification: {
            sound: "default",
            priority: "high",
          }
        },
        webpush: {
          headers: { Urgency: "high" },
          notification: {
            icon: "/icon.svg",
            badge: "/icon.svg",
            silent: false,
            renotify: true,
            vibrate: [200, 100, 200],
            tag: `notification_${event.params.notificationId}`,
          },
        },
        data: {
          click_action: "/",
          notification_id: event.params.notificationId
        },
        tokens: tokens,
      };

      const response = await admin.messaging().sendEachForMulticast(message);
      logger.info(`[FCM] Resultado para ${userId}: ${response.successCount} sucessos, ${response.failureCount} falhas.`);
      
      // Limpeza de tokens inválidos
      if (response.failureCount > 0) {
        const deadTokens = [];
        response.responses.forEach((resp, idx) => {
          if (!resp.success && (resp.error.code === 'messaging/invalid-registration-token' || resp.error.code === 'messaging/registration-token-not-registered')) {
            deadTokens.push(tokens[idx]);
          }
        });
        if (deadTokens.length > 0) {
          await admin.firestore().collection("users").doc(userId).update({
            fcmTokens: admin.firestore.FieldValue.arrayRemove(...deadTokens)
          });
          logger.info(`[FCM] Removidos ${deadTokens.length} tokens inválidos.`);
        }
      }
    } else {
      logger.info(`[FCM] Usuário ${userId} não possui tokens FCM registrados.`);
    }

    // --- ENVIO DE EMAIL (RESEND) ---
    if (userEmail) {
      logger.info(`[Resend] Enviando e-mail para ${userEmail}...`);
      
      const resend = getResendClient();
      
      try {
        await resend.emails.send({
          from: "Musa Agenda <notificacoes@musaagenda.com.br>", // E-mail personalizado com o seu domínio
          to: userEmail,
          subject: notification.title || "Musa Agenda - Nova Atualização",
          html: `
            <!DOCTYPE html>
            <html>
            <head>
              <style>
                body { font-family: Arial, sans-serif; background-color: #fdf2f8; padding: 20px; }
                .container { background-color: white; border-radius: 12px; padding: 30px; max-width: 600px; margin: 0 auto; }
                h1 { color: #db2777; margin-top: 0; }
                .content { color: #374151; line-height: 1.6; }
                .footer { margin-top: 30px; font-size: 12px; color: #9ca3af; text-align: center; }
              </style>
            </head>
            <body>
              <div class="container">
                <h1>${escapeHtml(notification.title || "Olá!")}</h1>
                <div class="content">
                  <p>${escapeHtml(notification.message || "Você tem uma nova atualização no Musa Agenda.")}</p>
                </div>
                <div class="footer">
                  <p>© ${new Date().getFullYear()} Musa Agenda. Todos os direitos reservados.</p>
                </div>
              </div>
            </body>
            </html>
          `
        });

        logger.info(`[Resend] E-mail enviado com sucesso para ${userEmail}!`);
      } catch (emailError) {
        logger.error(`[Resend] Erro ao enviar e-mail:`, emailError);
      }
    } else {
      logger.info(`[Resend] Usuário ${userId} não tem e-mail registrado.`);
    }

  } catch (error) {
    logger.error("[Notification] Erro crítico no processamento:", error);
  }
});

// Configurações dos Planos
const PLANS = {
  bronze: { id: "bronze", name: "Essencial", price: 19.99, monthlyAppointmentLimit: 100 },
  silver: { id: "silver", name: "Profissional", price: 29.99 },
  gold: { id: "gold", name: "Premium VIP", price: 44.99 },
};

function getMercadoPagoClient() {
  const accessToken = process.env.MP_SECRET_ACCESS_TOKEN;

  if (!accessToken) {
    throw new Error("MP_SECRET_ACCESS_TOKEN não configurado.");
  }

  return new mercadopago.MercadoPagoConfig({ accessToken });
}

async function mercadoPagoRequest(path, options = {}) {
  const accessToken = process.env.MP_SECRET_ACCESS_TOKEN;
  if (!accessToken) throw new Error("MP_SECRET_ACCESS_TOKEN não configurado.");

  const response = await fetch(`https://api.mercadopago.com${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.message || payload.error || `Mercado Pago retornou ${response.status}.`);
    error.response = { status: response.status, data: payload };
    throw error;
  }
  return payload;
}

function buildSubscriptionReference(establishmentId, planId) {
  return `${establishmentId}|${planId}`;
}

function parseSubscriptionReference(reference) {
  const [establishmentId, planId] = String(reference || "").split("|");
  return { establishmentId, planId };
}

/**
 * Cria uma assinatura recorrente pendente no Mercado Pago. O init_point
 * leva a administradora ao checkout onde ela autoriza as cobranças mensais.
 */
exports.createSubscriptionPreference = onRequest({ 
  cors: true,
  secrets: ["MP_SECRET_ACCESS_TOKEN"] 
}, async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).send("Method Not Allowed");
  }

  const { establishmentId, planId } = req.body || {};

  if (!establishmentId || !planId) {
    return res.status(400).send("Missing parameters");
  }

  const plan = PLANS[planId];
  if (!plan) {
    return res.status(400).send("Invalid plan");
  }

  try {
    const { caller, establishment } = await getCheckoutOwnerOrThrow(req, String(establishmentId));
    // URL de retorno é configuração do servidor, nunca valor enviado pelo navegador.
    const baseUrl = String(process.env.APP_URL || "https://estetica-f543c.web.app").replace(/\/+$/, "");
    const payerEmail = String(caller.email || "").trim();
    if (!payerEmail) throw new Error("A conta administrativa precisa ter um e-mail válido.");

    const existingPreapprovalId = establishment.subscription?.preapproval_id;
    if (existingPreapprovalId) {
      const currentPreapproval = await mercadoPagoRequest(`/preapproval/${encodeURIComponent(String(existingPreapprovalId))}`);
      const currentStatus = String(currentPreapproval.status || "").toLowerCase();

      if (currentStatus === "pending") {
        const pendingSubscription = await mercadoPagoRequest(`/preapproval/${encodeURIComponent(String(existingPreapprovalId))}`, {
          method: "PUT",
          body: JSON.stringify({
            reason: `Musa Agenda - Plano ${plan.name}`,
            external_reference: buildSubscriptionReference(String(establishmentId), String(planId)),
            auto_recurring: { transaction_amount: plan.price, currency_id: "BRL" },
          }),
        });
        return res.status(200).json({
          id: pendingSubscription.id,
          init_point: pendingSubscription.init_point,
          recurring: true,
          resumed: true,
        });
      }

      if (currentStatus === "authorized") {
        const updatedSubscription = await mercadoPagoRequest(`/preapproval/${encodeURIComponent(String(existingPreapprovalId))}`, {
          method: "PUT",
          body: JSON.stringify({
            reason: `Musa Agenda - Plano ${plan.name}`,
            external_reference: buildSubscriptionReference(String(establishmentId), String(planId)),
            auto_recurring: { transaction_amount: plan.price, currency_id: "BRL" },
          }),
        });
        await syncMercadoPagoPreapproval(updatedSubscription);
        return res.status(200).json({
          id: updatedSubscription.id,
          recurring: true,
          updated: true,
          plan_id: planId,
        });
      }
    }

    const result = await mercadoPagoRequest("/preapproval", {
      method: "POST",
      body: JSON.stringify({
        reason: `Musa Agenda - Plano ${plan.name}`,
        external_reference: buildSubscriptionReference(String(establishmentId), String(planId)),
        payer_email: payerEmail,
        auto_recurring: {
          frequency: 1,
          frequency_type: "months",
          transaction_amount: plan.price,
          currency_id: "BRL",
        },
        back_url: `${baseUrl}/admin?subscription=return`,
        status: "pending",
      }),
    });

    await admin.firestore().collection("establishments").doc(String(establishmentId)).update({
      "subscription.preapproval_id": String(result.id),
      "subscription.checkout_status": "pending",
      "subscription.requested_plan": String(planId),
      "subscription.checkout_created_at": admin.firestore.Timestamp.now(),
    });

    return res.status(200).json({
      id: result.id,
      init_point: result.init_point,
      recurring: true,
    });
  } catch (error) {
    logger.error("Erro ao criar preferência:", error);
    if (error instanceof HttpsError) {
      return res.status(error.code === "unauthenticated" ? 401 : error.code === "permission-denied" ? 403 : 400)
        .json({ error: error.code, message: error.message });
    }
    // Melhora a mensagem de erro para o frontend
    const errorMessage = error.message || error.toString();
    const errorDetail = error.response?.data || error.cause || null;
    
    return res.status(500).json({
      error: "Internal Server Error",
      message: errorMessage,
      detail: errorDetail
    });
  }
});

async function syncMercadoPagoPreapproval(preapproval, eventContext = {}) {
  const { establishmentId, planId } = parseSubscriptionReference(preapproval?.external_reference);
  if (!establishmentId || !PLANS[planId]) {
    throw new Error("Assinatura recorrente sem referência válida do Musa.");
  }

  const mercadoPagoStatus = String(preapproval.status || "pending").toLowerCase();
  const nextPaymentDate = preapproval.next_payment_date ? new Date(preapproval.next_payment_date) : null;
  const now = admin.firestore.Timestamp.now();
  const update = {
    "subscription.preapproval_id": String(preapproval.id),
    "subscription.provider": "mercadopago",
    "subscription.checkout_status": mercadoPagoStatus,
    "subscription.requested_plan": planId,
    "subscription.auto_renew": mercadoPagoStatus === "authorized",
    "subscription.last_provider_sync_at": now,
  };

  if (nextPaymentDate && !Number.isNaN(nextPaymentDate.getTime())) {
    update["subscription.next_payment_date"] = admin.firestore.Timestamp.fromDate(nextPaymentDate);
    update["subscription.current_period_end"] = admin.firestore.Timestamp.fromDate(nextPaymentDate);
  }

  if (eventContext.invoiceId) {
    update["subscription.last_invoice_id"] = String(eventContext.invoiceId);
    update["subscription.last_invoice_status"] = String(eventContext.invoiceStatus || "unknown");
  }

  if (mercadoPagoStatus === "authorized") {
    update["subscription.status"] = "active";
    update["subscription.plan"] = planId;
    update.plan = planId;
    update["subscription.activated_at"] = now;
    update["subscription.cancelled_at"] = null;
  } else if (["cancelled", "canceled"].includes(mercadoPagoStatus)) {
    update["subscription.status"] = "cancelled";
    update["subscription.auto_renew"] = false;
    update["subscription.cancelled_at"] = now;
  } else if (mercadoPagoStatus === "paused") {
    update["subscription.status"] = "paused";
    update["subscription.auto_renew"] = false;
  }

  await admin.firestore().collection("establishments").doc(establishmentId).update(update);
  return { establishmentId, planId, mercadoPagoStatus };
}

/**
 * Webhook para receber notificações de pagamento do Mercado Pago
 */
exports.mercadopagoWebhook = onRequest({
  secrets: ["MP_SECRET_ACCESS_TOKEN", "MP_WEBHOOK_SECRET"]
}, async (req, res) => {
  // A1: VALIDAÇÃO OBRIGATÓRIA DE ASSINATURA ANTES DE PROCESSAR QUALQUER COISA
  const signatureValid = validateMercadoPagoSignature(req);
  if (!signatureValid) {
    return res.status(401).send("Assinatura Mercado Pago inválida.");
  }

  const { query, body } = req;
  const topic = query.topic || query.type || body?.topic || body?.type;
  const id = query.id || query["data.id"] || body?.data?.id || body?.id;

  logger.info(`Webhook recebido: Tópico=${topic}, ID=${id}`);

  if (topic === "subscription_preapproval") {
    try {
      if (!id) throw new Error("Webhook de assinatura recebido sem preapproval id.");
      const preapproval = await mercadoPagoRequest(`/preapproval/${encodeURIComponent(String(id))}`);
      const synced = await syncMercadoPagoPreapproval(preapproval);
      logger.info("Assinatura recorrente sincronizada.", synced);
    } catch (error) {
      logger.error("Erro ao sincronizar assinatura recorrente:", error);
      return res.status(500).send("Falha temporária ao sincronizar assinatura.");
    }
  }

  if (topic === "subscription_authorized_payment") {
    try {
      if (!id) throw new Error("Webhook de cobrança recorrente recebido sem invoice id.");
      const invoice = await mercadoPagoRequest(`/authorized_payments/${encodeURIComponent(String(id))}`);
      const preapprovalId = invoice.preapproval_id;
      if (!preapprovalId) throw new Error("Cobrança recorrente sem preapproval_id.");
      const preapproval = await mercadoPagoRequest(`/preapproval/${encodeURIComponent(String(preapprovalId))}`);
      const synced = await syncMercadoPagoPreapproval(preapproval, {
        invoiceId: id,
        invoiceStatus: invoice.status,
      });
      logger.info("Cobrança recorrente sincronizada.", synced);
    } catch (error) {
      logger.error("Erro ao sincronizar cobrança recorrente:", error);
      return res.status(500).send("Falha temporária ao sincronizar cobrança.");
    }
  }

  if (topic === "payment") {
    try {
      if (!id) {
        throw new Error("Webhook recebido sem payment id.");
      }

      const client = getMercadoPagoClient();
      const payment = new mercadopago.Payment(client);

      const paymentData = await payment.get({ id: id });

      if (paymentData.status === "approved") {
        const establishmentId = paymentData.external_reference;
        const planId = paymentData.metadata?.plan_id;

        if (!establishmentId || !planId) {
          throw new Error("Pagamento aprovado sem establishmentId ou planId.");
        }

        logger.info(`Pagamento Aprovado! Estabelecimento: ${establishmentId}, Plano: ${planId}`);

        const estRef = admin.firestore().collection("establishments").doc(establishmentId);
        // O mesmo webhook pode ser entregue mais de uma vez. Registrar o ID do
        // pagamento dentro da mesma transação impede que um replay conceda meses
        // adicionais de assinatura.
        const paymentRef = admin.firestore().collection("processed_payments").doc(String(id));
        const processed = await admin.firestore().runTransaction(async (transaction) => {
          const paymentSnap = await transaction.get(paymentRef);
          if (paymentSnap.exists) return false;

          const estSnap = await transaction.get(estRef);
          if (!estSnap.exists) throw new Error("Estabelecimento do pagamento não encontrado.");
          const estData = estSnap.data() || {};
          const now = admin.firestore.Timestamp.now();
          let periodStartDate = now.toDate();
          const existingEndRaw = estData.subscription?.current_period_end;
          if (existingEndRaw) {
            const existingEnd = existingEndRaw.toDate ? existingEndRaw.toDate() : new Date(existingEndRaw);
            if (!Number.isNaN(existingEnd.getTime()) && existingEnd > periodStartDate) {
              periodStartDate = existingEnd;
            }
          }

          const nextMonth = new Date(periodStartDate);
          nextMonth.setMonth(nextMonth.getMonth() + 1);
          transaction.update(estRef, {
            "subscription.status": "active",
            "subscription.plan": planId,
            "subscription.last_payment_id": String(id),
            "subscription.last_payment_at": now,
            "subscription.current_period_start": admin.firestore.Timestamp.fromDate(periodStartDate),
            "subscription.current_period_end": admin.firestore.Timestamp.fromDate(nextMonth),
            "plan": planId,
          });
          transaction.create(paymentRef, {
            payment_id: String(id),
            establishment_id: establishmentId,
            plan_id: planId,
            processed_at: now,
          });
          return true;
        });

        logger.info(processed ? "Pagamento processado com sucesso." : `Webhook repetido ignorado: ${id}`);
      }
    } catch (error) {
      logger.error("Erro no processamento do Webhook:", error);
      return res.status(500).send("Falha temporária ao processar pagamento.");
    }
  }

  return res.status(200).send("OK");
});

// ============================================================
// C2-B: Cancelamento de Assinatura (onCall, backend Admin SDK)
//      Motivo: A regra `subscriptionFieldsUnchanged()` no firestore.rules
//      BLOQUEIA qualquer alteração client-side nos campos `plan` e `subscription`.
//      Apenas Cloud Functions (Admin SDK) pode alterar esses campos.
// ============================================================
exports.cancelSubscriptionCallable = onCall({
  region: "southamerica-east1",
  secrets: ["MP_SECRET_ACCESS_TOKEN"],
}, async (request) => {
  const callerData = await getCallerUserDataOrThrow(request);
  assertIsAdmin(callerData);

  const callerEstablishmentId = callerData.establishment_id;
  if (!callerEstablishmentId) {
    throw new HttpsError("failed-precondition", "Admin sem estabelecimento vinculado.");
  }

  const estRef = admin.firestore().collection("establishments").doc(callerEstablishmentId);
  const estSnap = await estRef.get();
  if (!estSnap.exists) {
    throw new HttpsError("not-found", "Estabelecimento não encontrado.");
  }
  const est = estSnap.data();
  const currentSub = est.subscription || {};
  const currentStatus = currentSub.status;
  if (currentStatus !== "active" && currentStatus !== "trialing") {
    throw new HttpsError("failed-precondition", `Não há assinatura ativa para cancelar (status atual: ${currentStatus || "vazio"}).`);
  }

  const preapprovalId = currentSub.preapproval_id;
  if (preapprovalId) {
    const providerSubscription = await mercadoPagoRequest(`/preapproval/${encodeURIComponent(String(preapprovalId))}`, {
      method: "PUT",
      body: JSON.stringify({ status: "canceled" }),
    });
    const providerStatus = String(providerSubscription.status || "").toLowerCase();
    if (!['cancelled', 'canceled'].includes(providerStatus)) {
      throw new HttpsError("internal", "O Mercado Pago não confirmou o cancelamento da assinatura.");
    }
  }

  await estRef.update({
    "subscription.status": "cancelled",
    "subscription.checkout_status": "cancelled",
    "subscription.auto_renew": false,
    "subscription.cancelled_at": admin.firestore.Timestamp.now(),
    "subscription.cancelled_by_user_uid": callerData.uid,
    "subscription.cancelled_reason": "user_requested"
  });

  logger.info(`[cancelSubscriptionCallable] Assinatura cancelada. Estab=${callerEstablishmentId}, UID=${callerData.uid}`);

  return {
    ok: true,
    current_period_end: currentSub.current_period_end || null,
    message: "Assinatura cancelada com sucesso. Acesso permanece ativo até o fim do período pago."
  };
});

// Recupera o vínculo de uma administradora com um estabelecimento que ela
// mesma possui. A escrita é feita no servidor para manter establishment_id
// como campo protegido pelas regras do Firestore.
exports.recoverAdminEstablishmentLink = onCall({
  region: "southamerica-east1",
}, async (request) => {
  const callerData = await getCallerUserDataOrThrow(request);
  assertIsAdmin(callerData);

  const matches = await admin.firestore()
    .collection("establishments")
    .where("owner_id", "==", callerData.uid)
    .limit(1)
    .get();

  if (matches.empty) {
    throw new HttpsError("not-found", "Nenhum estabelecimento foi encontrado para esta conta.");
  }

  const establishmentId = matches.docs[0].id;
  await admin.firestore().collection("users").doc(callerData.uid).update({
    establishment_id: establishmentId,
    tipo: "admin",
    last_write_ts: admin.firestore.Timestamp.now(),
  });

  logger.info(`[recoverAdminEstablishmentLink] Vínculo recuperado. Estab=${establishmentId}, UID=${callerData.uid}`);
  return { ok: true, establishment_id: establishmentId };
});

// ============================================================
// C3: Criação de profissional via backend (onCall)
//     + C4: NUNCA grava senha em texto claro no Firestore.
//           Envia link de redefinição e retorna senha temporária
//           apenas na resposta da function (uso no UI/admin).
// ============================================================

exports.createStaffAccount = onCall({
  region: "southamerica-east1",
  secrets: ["RESEND_API_KEY"]
}, async (request) => {
  const callerData = await getCallerUserDataOrThrow(request);
  assertIsAdmin(callerData);

  const callerEstablishmentId = callerData.establishment_id;
  if (!callerEstablishmentId) {
    throw new HttpsError("failed-precondition", "Admin sem estabelecimento vinculado.");
  }

  const payload = request.data || {};
  const nome = (payload.nome || "").toString().trim();
  const cargo = (payload.cargo || "").toString().trim();
  const servicos = Array.isArray(payload.servicos) ? payload.servicos : [];
  const rawEmail = (payload.email || "").toString().trim();

  if (!nome || !rawEmail) {
    throw new HttpsError("invalid-argument", "Nome e e-mail são obrigatórios.");
  }

  const email = rawEmail.toLowerCase();

  const establishmentSnap = await admin
    .firestore()
    .collection("establishments")
    .doc(callerEstablishmentId)
    .get();

  if (!establishmentSnap.exists) {
    throw new HttpsError("not-found", "Estabelecimento não encontrado.");
  }
  if (establishmentSnap.data().owner_id !== callerData.uid) {
    throw new HttpsError("permission-denied", "Você não é dono deste estabelecimento.");
  }

  const temporaryPassword = generateTemporaryPassword();
  let authUser;

  try {
    authUser = await admin.auth().createUser({
      email,
      password: temporaryPassword,
      displayName: nome,
      emailVerified: false,
    });
  } catch (authError) {
    if (authError.code === "auth/email-already-exists") {
      throw new HttpsError(
        "already-exists",
        "Este e-mail já está em uso por outro profissional."
      );
    }
    logger.error("[createStaffAccount] Erro no Auth createUser:", authError);
    throw new HttpsError("internal", "Erro ao criar conta de autenticação.");
  }

  try {
    const professionalRef = admin.firestore().collection("professionals").doc();
    const professionalId = professionalRef.id;
    const now = admin.firestore.Timestamp.now();

    // NOTA: O campo 'password' NÃO É GRAVADO. Resolve o C4.
    // A senha temporária é retornada APENAS na resposta da callable,
    // para o admin exibir na UI e enviar por WhatsApp manualmente.
    const professionalDoc = {
      id: professionalId,
      nome,
      cargo,
      email,
      servicos,
      establishment_id: callerEstablishmentId,
      auth_uid: authUser.uid,
      tipo: "staff",
      active: true,
      requirePasswordChange: true,
      createdAt: now,
    };

    const userDoc = {
      uid: authUser.uid,
      nome,
      email,
      tipo: "staff",
      establishment_id: callerEstablishmentId,
      professional_id: professionalId,
      active: true,
      requirePasswordChange: true,
      createdAt: new Date().toISOString(),
    };

    const batch = admin.firestore().batch();
    batch.set(professionalRef, professionalDoc);
    batch.set(admin.firestore().collection("users").doc(authUser.uid), userDoc);
    await batch.commit();

    let passwordResetLink = null;
    try {
      passwordResetLink = await admin.auth().generatePasswordResetLink(email, {
        url: `${String(process.env.APP_URL || "https://estetica-f543c.web.app").replace(/\/+$/, "")}/login`,
      });
    } catch (linkError) {
      logger.warn(
        "[createStaffAccount] Não foi possível gerar link de reset (ainda assim, conta criada).",
        linkError
      );
    }

    try {
      const resend = getResendClient();
      if (resend && passwordResetLink) {
        const safeNome = escapeHtml(nome);
        const safeEmail = escapeHtml(email);
        const safeEstabNome = escapeHtml(establishmentSnap.data().nome || "Musa Agenda");
        const safeTmpPass = escapeHtml(temporaryPassword);
        const safeResetLink = passwordResetLink; // link próprio, não renderiza como innerHTML texto, mas escapeamos o href?
        await resend.emails.send({
          from: "Musa Agenda <notificacoes@musaagenda.com.br>",
          to: email,
          subject: `Bem-vindo(a) ao ${establishmentSnap.data().nome || "Musa Agenda"}`,
          html: `
            <!DOCTYPE html>
            <html>
            <head>
              <style>
                body { font-family: Arial, sans-serif; background-color: #fdf2f8; padding: 20px; }
                .container { background-color: white; border-radius: 12px; padding: 30px; max-width: 600px; margin: 0 auto; }
                h1 { color: #db2777; margin-top: 0; }
                .content { color: #374151; line-height: 1.6; }
                .btn { display: inline-block; padding: 12px 24px; background-color: #ec4899; color: white; border-radius: 8px; text-decoration: none; margin: 16px 0; }
                .footer { margin-top: 30px; font-size: 12px; color: #9ca3af; text-align: center; }
              </style>
            </head>
            <body>
              <div class="container">
                <h1>Bem-vindo(a), ${safeNome}!</h1>
                <div class="content">
                  <p>Sua conta profissional foi criada com sucesso no <strong>${safeEstabNome}</strong>.</p>
                  <p><strong>E-mail:</strong> ${safeEmail}<br>
                  <strong>Senha temporária:</strong> ${safeTmpPass}</p>
                  <p>Clique no botão abaixo para criar sua senha definitiva antes do primeiro acesso.</p>
                  <a class="btn" href="${safeResetLink}">Criar minha senha definitiva</a>
                  <p>Se o botão não funcionar, acesse: <br><small style="word-break: break-all;">${safeResetLink}</small></p>
                </div>
                <div class="footer">
                  <p>© ${new Date().getFullYear()} Musa Agenda. Todos os direitos reservados.</p>
                </div>
              </div>
            </body>
            </html>
          `
        });
        logger.info(`[createStaffAccount] E-mail de boas-vindas enviado para ${email}.`);
      }
    } catch (emailErr) {
      logger.warn(`[createStaffAccount] Erro ao enviar e-mail de boas-vindas para ${email}:`, emailErr);
    }

    return {
      success: true,
      professionalId,
      authUid: authUser.uid,
      email,
      temporaryPassword,
      passwordResetLink,
    };
  } catch (dbError) {
    logger.error("[createStaffAccount] Erro Firestore, rollback auth user:", dbError);
    try {
      await admin.auth().deleteUser(authUser.uid);
    } catch (rollbackErr) {
      logger.error("[createStaffAccount] Rollback do Auth user falhou:", rollbackErr);
    }
    throw new HttpsError("internal", "Erro ao gravar dados do profissional no banco.");
  }
});

// ============================================================
// C3 COMPLEMENTAR: Exclusão de profissional via backend.
//      Garante que o auth user seja revogado mesmo sem SDK
//      client-side com permissões elevadas.
// ============================================================

exports.deleteStaffAccount = onCall({
  region: "southamerica-east1",
}, async (request) => {
  const callerData = await getCallerUserDataOrThrow(request);
  assertIsAdmin(callerData);

  const callerEstablishmentId = callerData.establishment_id;
  if (!callerEstablishmentId) {
    throw new HttpsError("failed-precondition", "Admin sem estabelecimento vinculado.");
  }

  const { professionalId } = request.data || {};
  if (!professionalId) {
    throw new HttpsError("invalid-argument", "ID do profissional é obrigatório.");
  }

  const professionalSnap = await admin
    .firestore()
    .collection("professionals")
    .doc(professionalId)
    .get();

  if (!professionalSnap.exists) {
    throw new HttpsError("not-found", "Profissional não encontrado.");
  }

  const professionalDoc = professionalSnap.data();
  if (professionalDoc.establishment_id !== callerEstablishmentId) {
    throw new HttpsError("permission-denied", "Profissional não pertence ao seu estabelecimento.");
  }

  const establishmentSnap = await admin
    .firestore()
    .collection("establishments")
    .doc(callerEstablishmentId)
    .get();
  if (!establishmentSnap.exists || establishmentSnap.data().owner_id !== callerData.uid) {
    throw new HttpsError("permission-denied", "Apenas o dono do estabelecimento pode excluir profissionais.");
  }

  const authUid = professionalDoc.auth_uid;

  const batch = admin.firestore().batch();
  batch.delete(professionalSnap.ref);
  if (authUid) {
    batch.delete(admin.firestore().collection("users").doc(authUid));
  }
  await batch.commit();

  if (authUid) {
    try {
      await admin.auth().deleteUser(authUid);
      logger.info(`[deleteStaffAccount] Auth user ${authUid} revogado com sucesso.`);
    } catch (authErr) {
      logger.warn(`[deleteStaffAccount] Erro ao revogar auth user ${authUid}:`, authErr);
    }
  }

  return { success: true };
});

// ============================================================
// F-02 (Parte ADMIN): E-mail de boas-vindas quando proprietário
//         cria seu estabelecimento (trial 15 dias ativado).
//         Trigger Firestore onDocumentCreated em /establishments.
// ============================================================

exports.onEstablishmentCreated = onDocumentCreated({
  document: "establishments/{establishmentId}",
  region: "southamerica-east1",
  secrets: ["RESEND_API_KEY"]
}, async (event) => {
  const establishmentSnap = event.data;
  if (!establishmentSnap) return;

  const est = establishmentSnap.data();
  const ownerUid = est.owner_id;
  const estNome = est.nome || "Sua Clínica";
  const estId = event.params.establishmentId;
  const appUrl = process.env.APP_URL || "https://estetica-f543c.web.app";

  if (!ownerUid) {
    logger.warn(`[onEstablishmentCreated] Estabelecimento ${estId} sem owner_id, ignorando.`);
    return;
  }

  try {
    const ownerAuth = await admin.auth().getUser(ownerUid);
    const ownerEmail = ownerAuth.email;
    const ownerDisplayName = ownerAuth.displayName || estNome || "Proprietário";

    if (!ownerEmail) {
      logger.warn(`[onEstablishmentCreated] Owner ${ownerUid} não tem e-mail, sem envio.`);
      return;
    }

    const resend = getResendClient();
    if (!resend) return;

    const safeOwner = escapeHtml(ownerDisplayName);
    const safeEstab = escapeHtml(estNome);
    const safeEstId = escapeHtml(estId);
    const safeEmail = escapeHtml(ownerEmail);
    const minisiteLink = `${appUrl.replace(/\/+$/, "")}/${est.slug || estId}`;

    await resend.emails.send({
      from: "Musa Agenda <notificacoes@musaagenda.com.br>",
      to: ownerEmail,
      subject: `🎉 ${safeOwner}, seu estabelecimento ${safeEstab} está no ar!`,
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <style>
            body { font-family: Arial, sans-serif; background-color: #fdf2f8; padding: 20px; }
            .container { background-color: white; border-radius: 12px; padding: 30px; max-width: 600px; margin: 0 auto; }
            h1 { color: #db2777; margin-top: 0; }
            .content { color: #374151; line-height: 1.6; }
            .btn { display: inline-block; padding: 12px 24px; background-color: #ec4899; color: white; border-radius: 8px; text-decoration: none; margin: 10px 8px 10px 0; }
            .btn-secondary { background-color: #ffffff; color: #db2777; border: 1px solid #fbcfe8; }
            .badge { display: inline-block; padding: 4px 12px; background-color: #fef3c7; color: #92400e; font-size: 12px; border-radius: 9999px; margin-bottom: 16px; }
            .footer { margin-top: 30px; font-size: 12px; color: #9ca3af; text-align: center; }
            ol.plano li { margin-bottom: 10px; }
          </style>
        </head>
        <body>
          <div class="container">
            <span class="badge">🕒 Período Teste Gratuito • 15 dias</span>
            <h1>Olá, ${safeOwner}!</h1>
            <div class="content">
              <p>Parabéns! O <strong>${safeEstab}</strong> foi criado com sucesso na <strong>Musa Agenda</strong>.</p>
              <p>Seu período de teste gratuito de 15 dias já está ativo — explore todos os recursos sem compromisso.</p>
              <p>📌 <strong>Primeiros passos recomendados:</strong></p>
              <ol class="plano">
                <li>Cadastre seus <strong>serviços</strong> (procedimentos, duração e preços)</li>
                <li>Adicione sua <strong>equipe</strong> (profissionais/staff com acesso controlado)</li>
                <li>Configure os <strong>horários de atendimento</strong> de cada profissional</li>
                <li>Compartilhe seu <strong>minisite público</strong> com as clientes</li>
              </ol>
              <p>
                <a class="btn" href="${appUrl}/login">Acessar Painel Admin</a>
                <a class="btn btn-secondary" href="${minisiteLink}">Ver Meu Minisite Público</a>
              </p>
              <p style="font-size: 13px; color: #6b7280;">
                ID do estabelecimento: ${safeEstId}<br>
                E-mail cadastrado: ${safeEmail}
              </p>
              <p style="font-size: 13px; color: #6b7280;">
                Dúvidas? Responda diretamente este e-mail. Estamos aqui para ajudar 💖
              </p>
            </div>
            <div class="footer">
              <p>© ${new Date().getFullYear()} Musa Agenda. Todos os direitos reservados.</p>
            </div>
          </div>
        </body>
        </html>
      `
    });

    logger.info(`[onEstablishmentCreated] Welcome ADMIN enviado para ${ownerEmail} (est=${estId}).`);
  } catch (err) {
    logger.warn(`[onEstablishmentCreated] Erro ao enviar welcome admin do est ${estId}:`, err);
  }
});

// ============================================================
// B-12: Push Notifications FCM (Appointments)
//      Trigger onDocumentWritten detecta 4 eventos:
//        - created (agendamento criado por cliente/admin)
//        - cancelled (status -> cancelled)
//        - rescheduled (data_hora mudou)
//        - completed (status -> completed)
//      Busca fcmTokens[] no users.doc do user_id e envia multicast.
// ============================================================

exports.onAppointmentUpdated = onDocumentWritten({
  document: "appointments/{appId}",
  region: "southamerica-east1"
}, async (event) => {
  const before = event.data?.before;
  const after = event.data?.after;
  const beforeData = before && before.exists ? before.data() : null;
  const afterData = after && after.exists ? after.data() : null;
  const appId = event.params.appId;

  // Detecta o evento
  const wasCreated = !beforeData && afterData;
  const wasDeleted = beforeData && !afterData;
  if (wasDeleted) return; // Não notifica após exclusão

  const statusBefore = beforeData?.status || 'pending';
  const statusAfter = afterData?.status || 'pending';
  const startTimeBefore = beforeData?.data_hora?._seconds || beforeData?.data_hora?.getTime?.() || null;
  const startTimeAfter = afterData?.data_hora?._seconds || afterData?.data_hora?.getTime?.() || null;
  const wasCancelled = !wasCreated && statusAfter === 'cancelled' && statusBefore !== 'cancelled';
  const wasCompleted = !wasCreated && (statusAfter === 'completed' || statusAfter === 'APPROVED_OR_COMPLETED') && statusBefore !== statusAfter;
  const wasRescheduled = !wasCreated && !wasCancelled && startTimeBefore && startTimeAfter && startTimeBefore !== startTimeAfter;

  let payload = null;
  if (wasCreated) {
    const data = afterData.data_hora ? (afterData.data_hora.toDate ? afterData.data_hora.toDate() : new Date(afterData.data_hora)) : null;
    const dataStr = data ? `${data.getDate().toString().padStart(2,'0')}/${(data.getMonth()+1).toString().padStart(2,'0')} às ${data.getHours().toString().padStart(2,'0')}:${data.getMinutes().toString().padStart(2,'0')}` : '';
    payload = {
      title: 'Agendamento Confirmado! ✅',
      body: `${afterData.establishment_name || 'Sua estética'}: ${afterData.service_nome || 'Serviço'} para ${dataStr}.`,
      tag: 'confirmed'
    };
  } else if (wasCancelled) {
    payload = {
      title: 'Agendamento Cancelado ❌',
      body: `${afterData.establishment_name || 'Sua estética'}: Seu horário de ${afterData.service_nome || 'atendimento'} foi cancelado.`,
      tag: 'cancelled'
    };
  } else if (wasRescheduled) {
    const data = afterData.data_hora ? (afterData.data_hora.toDate ? afterData.data_hora.toDate() : new Date(afterData.data_hora)) : null;
    const dataStr = data ? `${data.getDate().toString().padStart(2,'0')}/${(data.getMonth()+1).toString().padStart(2,'0')} às ${data.getHours().toString().padStart(2,'0')}:${data.getMinutes().toString().padStart(2,'0')}` : '';
    payload = {
      title: 'Horário Alterado 📅',
      body: `Seu agendamento foi remarcado para ${dataStr}. Confira os detalhes.`,
      tag: 'rescheduled'
    };
  } else if (wasCompleted) {
    payload = {
      title: 'Atendimento Finalizado ✨',
      body: `Esperamos que tenha amado! Até a próxima 💖`,
      tag: 'completed'
    };
  }

  if (!payload) return;

  const appUrl = (process.env.APP_URL || "https://estetica-f543c.web.app").replace(/\/+$/, "");
  const notificationEstablishmentId = String(afterData?.establishment_id || beforeData?.establishment_id || "");
  let establishmentSlug = "";
  let establishmentOwnerId = "";
  if (notificationEstablishmentId) {
    try {
      const establishmentSnap = await admin.firestore().collection("establishments").doc(notificationEstablishmentId).get();
      if (establishmentSnap.exists) {
        const establishmentData = establishmentSnap.data();
        establishmentSlug = String(establishmentData.slug || "");
        establishmentOwnerId = String(establishmentData.owner_id || "");
      }
    } catch (error) {
      logger.warn(`[onAppointmentUpdated] Não foi possível resolver o estabelecimento do agendamento ${appId}:`, error);
    }
  }

  // O novo agendamento gera notificações individuais para proprietária,
  // profissionais envolvidos e cliente. Assim cada destinatário recebe o
  // e-mail correto e nenhum disparo depende do navegador da cliente.
  if (wasCreated && afterData?.establishment_id) {
    try {
      const ownerId = establishmentOwnerId || null;
      if (ownerId) {
        const date = afterData.data_hora?.toDate ? afterData.data_hora.toDate() : new Date(afterData.data_hora);
        const when = Number.isNaN(date.getTime())
          ? "horário informado"
          : date.toLocaleString("pt-BR", { timeZone: "America/Cuiaba" });
        const clientName = afterData.user_nome || "Cliente";
        const serviceName = afterData.service_nome || "um serviço";
        const professionalName = afterData.professional_nome || "Profissional";
        const teamMessage = `${clientName} agendou ${serviceName} com ${professionalName} para ${when}.`;
        const notifications = admin.firestore().collection("notifications");
        const writes = [];

        writes.push(notifications.doc(`appointment_${appId}_owner_created`).set({
          establishment_id: afterData.establishment_id,
          user_id: ownerId,
          type: "new_appointment",
          title: "Novo Agendamento! 📅",
          message: teamMessage,
          appointment_id: appId,
          read: false,
          system_generated: true,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: false }));

        const professionalIds = Array.isArray(afterData.professional_ids)
          ? afterData.professional_ids
          : [afterData.professional_id];
        const uniqueProfessionalIds = [...new Set(professionalIds
          .map(id => String(id || "").trim())
          .filter(id => id && id !== "owner" && id !== ownerId))];

        uniqueProfessionalIds.forEach((professionalId) => {
          writes.push(notifications.doc(`appointment_${appId}_professional_${professionalId}_created`).set({
            establishment_id: afterData.establishment_id,
            professional_id: professionalId,
            type: "new_appointment",
            title: "Novo atendimento na sua agenda! 📅",
            message: teamMessage,
            appointment_id: appId,
            read: false,
            system_generated: true,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          }, { merge: false }));
        });

        const clientUserId = String(afterData.user_id || "").trim();
        const clientEmail = String(afterData.user_email || "").trim().toLowerCase();
        if ((clientUserId && clientUserId !== "manual") || clientEmail) {
          writes.push(notifications.doc(`appointment_${appId}_client_created`).set({
            establishment_id: afterData.establishment_id,
            ...(clientUserId && clientUserId !== "manual" ? { user_id: clientUserId } : {}),
            ...(clientEmail ? { recipient_email: clientEmail } : {}),
            type: "appointment_confirmation",
            title: "Agendamento confirmado! ✅",
            message: `${afterData.establishment_name || "Sua estética"}: ${serviceName} com ${professionalName} para ${when}.`,
            appointment_id: appId,
            email_only: true,
            read: false,
            system_generated: true,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          }, { merge: false }));
        }

        await Promise.all(writes);
      }
    } catch (notificationError) {
      logger.error(`[onAppointmentUpdated] Falha ao criar notificação interna do agendamento ${appId}:`, notificationError);
    }
  }

  // Determina quem vai receber a push
  const userId = afterData?.user_id || beforeData?.user_id;
  if (!userId || userId === 'manual') return;

  try {
    const userSnap = await admin.firestore().collection("users").doc(userId).get();
    if (!userSnap.exists) return;
    const userData = userSnap.data();
    const tokens = Array.isArray(userData.fcmTokens) ? userData.fcmTokens.filter(t => typeof t === 'string' && t.length > 20) : [];
    if (tokens.length === 0) return;

    const message = {
      tokens,
      notification: {
        title: payload.title,
        body: payload.body
      },
      android: {
        notification: {
          channelId: 'appointments',
          sound: 'default',
          clickAction: 'FLUTTER_NOTIFICATION_CLICK',
          tag: payload.tag,
          color: '#db2777',
          notificationCount: 1
        }
      },
      apns: {
        payload: {
          aps: {
            sound: 'default',
            badge: 1,
            category: 'APPOINTMENT_CATEGORY'
          }
        }
      },
      webpush: {
        headers: {
          Urgency: 'high'
        },
        notification: {
          title: payload.title,
          body: payload.body,
          icon: '/icon.svg',
          badge: '/icon.svg',
          tag: payload.tag,
          silent: false,
          renotify: true,
          vibrate: [200, 100, 200],
          timestamp: Date.now()
        },
        fcmOptions: {
          link: establishmentSlug ? `${appUrl}/${establishmentSlug}/agenda` : appUrl
        }
      },
      data: {
        appointment_id: appId,
        establishment_id: String(afterData?.establishment_id || beforeData?.establishment_id || ''),
        action: payload.tag,
        click_action: 'FLUTTER_NOTIFICATION_CLICK'
      }
    };

    const res = await admin.messaging().sendEachForMulticast(message);
    if (res.failureCount > 0) {
      const staleTokens = [];
      res.responses.forEach((r, idx) => {
        const err = r.error?.code;
        if (
          err === 'messaging/invalid-registration-token' ||
          err === 'messaging/registration-token-not-registered'
        ) staleTokens.push(tokens[idx]);
      });
      if (staleTokens.length > 0) {
        try {
          const filtered = tokens.filter(t => !staleTokens.includes(t));
          await admin.firestore().collection("users").doc(userId).update({
            fcmTokens: filtered
          });
          logger.info(`[onAppointmentUpdated] Limpeza de ${staleTokens.length} tokens inválidos do user ${userId}.`);
        } catch (e) {
          logger.warn(`[onAppointmentUpdated] Falha limpeza tokens stale:`, e);
        }
      }
    }
    logger.info(`[onAppointmentUpdated] ${payload.tag} appt=${appId} user=${userId}: success=${res.successCount} failed=${res.failureCount}`);
  } catch (err) {
    logger.warn(`[onAppointmentUpdated] Erro FCM push appt=${appId} user=${userId}:`, err);
  }
});
