const { onRequest, onCall, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentCreated, onDocumentWritten } = require("firebase-functions/v2/firestore");
const admin = require("firebase-admin");
const mercadopago = require("mercadopago");
const { Resend } = require("resend");
const logger = require("firebase-functions/logger");
const crypto = require("crypto");

admin.initializeApp();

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

  const result = await admin.firestore().runTransaction(async (transaction) => {
    const estSnap = await transaction.get(estRef);
    if (!estSnap.exists) throw new HttpsError("not-found", "Estabelecimento não encontrado.");
    const establishment = estSnap.data();
    const bufferMinutes = Number(establishment.settings?.buffer_time || 0);

    // Nunca confiar em duração, preço, nome ou profissional recebidos do browser.
    // Cada serviço é reconstruído a partir do catálogo do próprio estabelecimento.
    let offset = 0;
    const canonicalServices = [];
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
      let professionalName = establishment.professionalName || "Profissional";
      if (professionalId !== "owner") {
        const professionalSnap = await transaction.get(admin.firestore().collection("professionals").doc(professionalId));
        if (!professionalSnap.exists || professionalSnap.data().establishment_id !== establishmentId || professionalSnap.data().active === false) {
          throw new HttpsError("permission-denied", "Profissional indisponível.");
        }
        professionalName = professionalSnap.data().nome || professionalName;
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
      for (const nextSlot of candidate) for (const busySlot of appointmentSlots(existingData)) {
        const busyEnd = new Date(busySlot.end.getTime() + bufferMinutes * 60000);
        if (nextSlot.professionalId === busySlot.professionalId && nextSlot.start < busyEnd && nextSlot.end > busySlot.start) {
          throw new HttpsError("aborted", "Este horário acabou de ser preenchido por outra pessoa.", { code: "slot-taken" });
        }
      }
    }

    const appointmentRef = admin.firestore().collection("appointments").doc();
    const end = new Date(start.getTime() + totalDuration * 60000);
    const isManual = isTeam && input.user_id === "manual";
    const clientName = isTeam ? String(input.user_nome || "Cliente").slice(0, 120) : String(caller.nome || "Cliente").slice(0, 120);
    const clientPhone = isTeam ? String(input.user_telefone || "").slice(0, 30) : String(caller.telefone || "").slice(0, 30);
    transaction.create(appointmentRef, {
      establishment_id: establishmentId,
      establishment_name: establishment.nome || input.establishment_name || "",
      user_id: isManual ? "manual" : (isTeam ? String(input.user_id || "manual") : caller.uid),
      user_nome: clientName,
      user_email: isTeam ? String(input.user_email || "") : String(caller.email || ""),
      user_telefone: clientPhone,
      services: canonicalServices,
      itinerary: canonicalServices,
      service_id: canonicalServices[0].service_id,
      service_nome: canonicalServices.map(service => service.nome).join(", "),
      professional_id: canonicalServices[0].professional_id,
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

  if (!userId) {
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

    if (!userId || userId === 'owner') {
      logger.info("[Notification] Erro: Não foi possível encontrar o UID real para o envio.");
      return;
    }

    const userDoc = await admin.firestore().collection("users").doc(userId).get();
    if (!userDoc.exists) {
      logger.info(`[Notification] Usuário ${userId} não possui documento na coleção 'users'. Verifique o UID.`);
      return;
    }

    const userData = userDoc.data();
    const userEmail = userData.email;
    const tokens = userData.fcmTokens || [];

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
                  <p>© 2024 Musa Agenda. Todos os direitos reservados.</p>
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

const PROJECT_ID = process.env.GCLOUD_PROJECT || "estetica-f543c";
const REGION = process.env.FUNCTION_REGION || "us-central1";
const DEFAULT_FUNCTIONS_BASE_URL = `https://${REGION}-${PROJECT_ID}.cloudfunctions.net`;
const DEFAULT_WEBHOOK_URL = `${DEFAULT_FUNCTIONS_BASE_URL}/mercadopagoWebhook`;

// Configurações dos Planos
const PLANS = {
  bronze: { id: "bronze", name: "Essencial", price: 19.99 },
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

/**
 * Função para criar uma preferência de pagamento no Mercado Pago
 * ================================================================
 * MODELO ATUAL (estável, para lançamento inicial):
 *   - Utiliza `mercadopago.Preference` = Checkout Pro (pagamento AVULSO de 1 mês).
 *   - A renovação é realizada via pagamento manual mensal.
 *
 * ROADMAP — Melhoria Futura (Assinatura Recorrente Real):
 *   - Migrar para `mercadopago.PreApproval` / `PreApprovalPlan`
 *     (Subscriptions API v2 do Mercado Pago — auto_recurring=true).
 *   - Webhook ouvir tópico `subscription_preapproval` / `authorized_payment`.
 *   - Debitar automaticamente no cartão todo mês, sem ação manual.
 * ================================================================
 */
exports.createSubscriptionPreference = onRequest({ 
  cors: true,
  secrets: ["MP_SECRET_ACCESS_TOKEN"] 
}, async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).send("Method Not Allowed");
  }

  const { establishmentId, planId, customerEmail, origin } = req.body;

  if (!establishmentId || !planId) {
    return res.status(400).send("Missing parameters");
  }

  const plan = PLANS[planId];
  if (!plan) {
    return res.status(400).send("Invalid plan");
  }

  try {
    const client = getMercadoPagoClient();
    const preference = new mercadopago.Preference(client);
    const notificationUrl = process.env.MP_WEBHOOK_URL || DEFAULT_WEBHOOK_URL;
    
    // Define a base URL de retorno
    let baseUrl = (origin || "https://musaagenda.com").trim();
    
    if (baseUrl.endsWith('/')) {
      baseUrl = baseUrl.slice(0, -1);
    }

    // No modo produção, o Mercado Pago exige HTTPS para redirecionamento automático.
    // O localhost não suporta auto_return no modo produção.
    const isLocalhost = baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1');

    logger.info(`Criando preferência para ${establishmentId}. BaseURL: ${baseUrl}, Localhost: ${isLocalhost}`);

    // Cria a preferência
    const preferenceData = {
      body: {
        items: [
          {
            id: plan.id,
            title: `Assinatura Musa Agenda - Plano ${plan.name}`,
            unit_price: plan.price,
            quantity: 1,
            currency_id: "BRL",
          },
        ],
        payer: {
          email: customerEmail || "cliente@musaagenda.com",
        },
        external_reference: establishmentId,
        metadata: {
          establishment_id: establishmentId,
          plan_id: planId,
        },
        back_urls: {
          success: `${baseUrl}/admin?payment=success`,
          failure: `${baseUrl}/admin?payment=failure`,
          pending: `${baseUrl}/admin?payment=pending`,
        },
        notification_url: notificationUrl,
      },
    };

    // Só ativa auto_return se NÃO for localhost (regra do Mercado Pago Produção)
    if (!isLocalhost) {
      preferenceData.body.auto_return = "approved";
    }

    const result = await preference.create(preferenceData);

    return res.status(200).json({
      id: result.id,
      init_point: result.init_point,
    });
  } catch (error) {
    logger.error("Erro ao criar preferência:", error);
    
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

  await estRef.update({
    "subscription.status": "cancelled",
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
        url: process.env.APP_URL || "https://musaagenda.com/login",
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
  const appUrl = process.env.APP_URL || "https://musaagenda.com";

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
    const minisiteLink = `${appUrl}/s/${est.slug || estId}`;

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

  // O novo agendamento também gera a notificação da equipe no servidor.
  // Assim um cliente nunca recebe permissão de disparar e-mails ou pushes.
  if (wasCreated && afterData?.establishment_id) {
    try {
      const estSnap = await admin.firestore().collection("establishments").doc(afterData.establishment_id).get();
      const ownerId = estSnap.exists ? estSnap.data().owner_id : null;
      if (ownerId) {
        const date = afterData.data_hora?.toDate ? afterData.data_hora.toDate() : new Date(afterData.data_hora);
        const when = Number.isNaN(date.getTime()) ? "horário informado" : date.toLocaleString("pt-BR");
        await admin.firestore().collection("notifications").doc(`appointment_${appId}_created`).set({
          establishment_id: afterData.establishment_id,
          professional_id: afterData.professional_id && afterData.professional_id !== "owner" ? afterData.professional_id : ownerId,
          type: "new_appointment",
          title: "Novo Agendamento! 📅",
          message: `${afterData.user_nome || "Cliente"} agendou ${afterData.service_nome || "um serviço"} para ${when}.`,
          appointment_id: appId,
          read: false,
          system_generated: true,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: false });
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
          timestamp: Date.now()
        },
        fcmOptions: {
          link: typeof process.env.APP_URL === 'string' ? `${process.env.APP_URL}/agenda` : undefined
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
            fcmTokens: admin.firestore.FieldValue.arrayRemove(...staleTokens),
            [`fcmTokens`]: filtered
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
