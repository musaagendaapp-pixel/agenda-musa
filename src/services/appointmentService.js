import { db, callFunction } from './firebase';
import { getAuth } from 'firebase/auth';
import { 
  collection, 
  query, 
  where, 
  getDocs, 
  Timestamp, 
  doc, 
  updateDoc,
  getDoc,
  runTransaction
} from 'firebase/firestore';
import { 
  format, 
  addMinutes, 
  startOfDay, 
  endOfDay
} from 'date-fns';
import { enUS } from 'date-fns/locale';
import {
  calculateAvailableSlotsEngine,
  getBusySlotsFromAppointment,
  getSafeDate,
  normalizeProfId,
  normalizeStatus as engineNormalizeStatus,
  APPOINTMENT_STATUS,
  BLOCKED_STATUSES,
  filterSlotsWithCustomerConflicts,
} from './appointmentEngine';

// Re-exporta helpers para manter retrocompatibilidade com arquivos antigos
// que importavam diretamente de appointmentService.
export const normalizeStatus = engineNormalizeStatus;
export { APPOINTMENT_STATUS, BLOCKED_STATUSES, getBusySlotsFromAppointment, normalizeProfId, getSafeDate };

/**
 * MOTOR SEQUENCIAL: Calcula horários disponíveis para combos ou serviços individuais.
 * REGRA 1: Cadeia completa obrigatória.
 * REGRA 2: Simulação sequencial etapa por etapa.
 *
 * IMPLEMENTAÇÃO REFATORADA (C8.4):
 *   - Parte I/O (Firestore) aqui: dados do estab, profissionais, apps do dia.
 *   - Parte CPU (lógica) em `calculateAvailableSlotsEngine` (pura, 100% testada offline).
 */
export const getMultiProfessionalAvailableSlots = async (date, serviceAssignments, establishmentId) => {
  if (!establishmentId || !serviceAssignments.length) return [];

  try {
    const establishmentRef = doc(db, 'public_establishments', establishmentId);
    const establishmentSnap = await getDoc(establishmentRef);
    if (!establishmentSnap.exists()) return [];

    const establishment = establishmentSnap.data();
    const settings = establishment.settings || { horario_inicio: "08:00", horario_fim: "18:00" };
    const availabilityRules = establishment.availability_rules || null;
    const blockedSlots = establishment.blocked_slots || [];

    const dayName = format(date, 'eeee', { locale: enUS }).toLowerCase();
    const dayConfig = availabilityRules ? availabilityRules[dayName] : null;
    if (dayConfig && !dayConfig.enabled) return [];

    const dayStart = startOfDay(date);
    const dayEnd = endOfDay(date);

    const uniqueProfessionalIds = [...new Set(serviceAssignments.map(a => normalizeProfId(a.professionalId)))];
    const professionalsBreakTime = {};
    for (const profId of uniqueProfessionalIds) {
      if (profId === 'owner') {
        professionalsBreakTime['owner'] = establishment.settings?.owner_breaks || null;
      } else {
        const profDoc = await getDoc(doc(db, "public_professionals", profId));
        if (profDoc.exists()) {
          professionalsBreakTime[profId] = profDoc.data().break_time || null;
        }
      }
    }

    // A coleção de agendamentos é privada. A função retorna apenas intervalos
    // ocupados, sem expor nome, telefone ou qualquer dado de outra cliente.
    let allDayApps = [];
    let customerDayApps = [];
    try {
      const availabilityResult = await callFunction('getBusySlotsCallable', {
        establishmentId,
        date: dayStart.toISOString(),
        professionalIds: uniqueProfessionalIds,
      });
      allDayApps = (availabilityResult?.data?.busySlots || []).map((slot, index) => ({
        id: `busy-${index}`,
        professional_id: normalizeProfId(slot.professionalId),
        start_time: slot.start,
        end_time: slot.end,
        status: APPOINTMENT_STATUS.SCHEDULED,
      }));

      // Além da ocupação das profissionais, a cliente não pode manter dois
      // atendimentos simultâneos, ainda que sejam com pessoas diferentes.
      const customerId = getAuth().currentUser?.uid;
      if (customerId) {
        const ownAppointmentsQuery = query(
          collection(db, "appointments"),
          where("establishment_id", "==", establishmentId),
          where("user_id", "==", customerId),
          where("start_time", ">=", Timestamp.fromDate(dayStart)),
          where("start_time", "<=", Timestamp.fromDate(dayEnd))
        );
        const ownAppointmentsSnap = await getDocs(ownAppointmentsQuery);
        customerDayApps = ownAppointmentsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      }
    } catch (err) {
      if (err.code === 'failed-precondition') {
        console.warn("[appointmentService] Índice composto (establishment_id + start_time) não criado ainda.");
        throw new Error("Sistema em atualização. Aguarde 1 minuto e recarregue. (Criando índices do banco de dados).");
      } else {
        throw err;
      }
    }

    // --- Delega a lógica para a engine PURA (100% testada em vitest — C8)
    const { slots } = calculateAvailableSlotsEngine(date, serviceAssignments, {
      settings,
      availabilityRules,
      blockedSlots,
      activeAppointments: allDayApps,
      professionalsBreakTime,
    });

    return filterSlotsWithCustomerConflicts(slots, Number(serviceAssignments.reduce(
      (sum, assignment) => sum + Number(assignment.service?.duracao || 0),
      0
    )), customerDayApps);
  } catch (error) {
    console.error("ERRO NO MOTOR SEQUENCIAL:", error);
    return [];
  }
};

/**
 * REGRA CENTRAL: getAvailableSlots usa o motor sequencial.
 */
export const getAvailableSlots = async (date, totalDuration, establishmentId, professionalId = null) => {
  const fakeAssignments = [{
    service: { duracao: totalDuration, nome: 'Serviço Individual' },
    professionalId: normalizeProfId(professionalId)
  }];
  return getMultiProfessionalAvailableSlots(date, fakeAssignments, establishmentId);
};

/**
 * REGRA 14: Revalidação Atômica via Transação.
 */
export const createAppointmentLegacy = async (appointmentData) => {
  if (!appointmentData.establishment_id) throw new Error("ID do estabelecimento é obrigatório");

  const auth = getAuth();
  const authUid = auth.currentUser?.uid || null;

  console.group('%c📅 [createAppointment] INICIANDO CRIAÇÃO DE AGENDAMENTO',
    'background:#7c3aed;color:white;padding:3px 8px;border-radius:5px;font-weight:bold');
  console.log('appointmentData recebida (keys do primeiro nível):', Object.keys(appointmentData));
  console.log('appointmentData.user_id:', appointmentData.user_id);
  console.log('auth.currentUser?.uid (esperado igual):', authUid);

  // 🔬 DIAGNÓSTICO DIFERENCIAL DAS REGRAS DE APPOINTMENTS CREATE
  try {
    const services_in = appointmentData.services || [];
    const dur = Number(appointmentData.total_duration || 30);
    const tp = Number(appointmentData.total_price || 0);
    const nome = appointmentData.user_nome;
    const tel = appointmentData.user_telefone;
    console.groupCollapsed('🔬 DIAGNÓSTICO REGRAS APPOINTMENTS CREATE (antes do setDoc):');
    console.log('[regra 1] isSignedIn → auth.currentUser existe?', !!authUid);
    console.log('[regra 2] establishment_id != null?', appointmentData.establishment_id != null,
      '→ valor:', appointmentData.establishment_id);
    console.log('[regra 3] isRequestOwnerAppointment() → request.resource.data.user_id === auth.uid?',
      appointmentData.user_id === authUid,
      `(${JSON.stringify(appointmentData.user_id)} === ${JSON.stringify(authUid)})`);
    console.log('   → 💡 DICA: se usuário NÃO logou (cliente walk-in sem conta), user_id vai ser null ou undefined → isRequestOwnerAppointment() RETORNA FALSE!');
    console.log('   → 💡 SOLUÇÃO ARQUITETURAL: permitir create com user_id null (cliente sem login) OU adicionar user_id = authUid AUTOMATICAMENTE se estiver logado.');
    console.log('[regra 4] isTimestamp(start_time) → start_time vai ser um Timestamp? (aqui verificamos tipo de appointmentData.data_hora):',
      (appointmentData.data_hora instanceof Timestamp) ? 'SIM' :
      (appointmentData.data_hora instanceof Date) ? 'SIM (será convertido para Timestamp no payload)' :
      'TALVEZ (tipo desconhecido: ' + typeof appointmentData.data_hora + ')');
    console.log('[regra 5] total_duration number non-negative <= 720? valor:', dur,
      '→ Number?', !isNaN(dur), 'non-negative?', dur >= 0, '<=720?', dur <= 720);
    console.log('[regra 6] total_price number non-negative <= 99999.99? valor:', tp,
      '→ Number?', !isNaN(tp), 'non-negative?', tp >= 0, '<=99999.99?', tp <= 99999.99);
    if (nome != null) console.log('[regra 7] user_nome length 2-120? valor:', nome, '→ len:', nome.length, 'OK?', nome.length >= 2 && nome.length <= 120);
    else console.log('[regra 7] user_nome: null (pula validação) ✅');
    if (tel != null) console.log('[regra 8] user_telefone length 7-30? valor:', tel, '→ len:', tel.length, 'OK?', tel.length >= 7 && tel.length <= 30);
    else console.log('[regra 8] user_telefone: null (pula validação) ✅');
    console.log('[regra 9] services is list size <= 20? type:', Array.isArray(services_in) ? 'array' : typeof services_in,
      'size:', services_in.length, 'OK?', Array.isArray(services_in) && services_in.length <= 20);
    console.log('[regra 10] hasRateLimit() → requer users/{auth.uid} doc EXISTIR e campo last_write_ts ser Timestamp! (se user doc não existe → falha!)');
    console.log('   → 💡 SUSPEITA PRINCIPAL (caso modo debug não fosse ativo): hasRateLimit() exige users/{uid} mas cliente que está agendando SEM TER PERFIL CRIADO (não passou por bootstrap user) → getUserData() retorna null → falha runtime no Rules → FALSO!');
    console.log('%c   🔥 CAUSA MAIS PROVÁVEL DO ERRO HISTÓRICO DE PERMISSION DENIED: hasRateLimit() bloqueia para usuários SEM users doc criado! + isRequestOwnerAppointment() bloqueia quando user_id não foi definido.',
      'background:#fef08a;color:#713f12;padding:2px 6px;border-radius:4px;font-weight:bold');
    console.groupEnd();
  } catch (e) { console.warn('(ignorar) falha ao rodar diagnóstico:', e); }

  try {
    const resultId = await runTransaction(db, async (transaction) => {
      const { 
        data_hora, 
        services, 
        total_duration, 
        total_price,
        professional_id,
        establishment_id,
        ...rest 
      } = appointmentData;

      const start = getSafeDate(data_hora);
      const dur = Number(total_duration || 30);
      const end = addMinutes(start, dur);
      const dayStart = startOfDay(start);
      const dayEnd = endOfDay(start);

      // 1. Re-validar tudo rigorosamente antes de gravar
      const qConflict = query(
        collection(db, "appointments"),
        where("establishment_id", "==", establishment_id)
      );
      
      const conflictSnap = await getDocs(qConflict);
      const activeApps = conflictSnap.docs
        .map(doc => ({ id: doc.id, ...doc.data() }))
        .filter(app => {
          const aStart = getSafeDate(app.start_time) || getSafeDate(app.data_hora);
          return BLOCKED_STATUSES.includes(app.status) && aStart >= dayStart && aStart <= dayEnd;
        });

      const estRef = doc(db, 'establishments', establishment_id);
      const estSnap = await transaction.get(estRef);
      const bufferTime = estSnap.exists() ? Number(estSnap.data().settings?.buffer_time || 0) : 0;

      // Slots pretendidos
      const newSlots = getBusySlotsFromAppointment({
        ...appointmentData,
        start_time: start,
        total_duration: dur
      });

      // Checagem de Conflito
      for (const nSlot of newSlots) {
        for (const app of activeApps) {
          const existingSlots = getBusySlotsFromAppointment(app);
          for (const eSlot of existingSlots) {
            if (nSlot.profId === eSlot.profId) {
              const eEndWithBuffer = addMinutes(eSlot.end, bufferTime);
              // REGRA 8: candidateStart < busyEnd AND candidateEnd > busyStart
              if (nSlot.start < eEndWithBuffer && nSlot.end > eSlot.start) {
                console.warn(`[REGRA 14] Bloqueio Atômico: Conflito detectado com ${app.user_nome}`);
                const error = new Error("Este horário acabou de ser preenchido por outra pessoa.");
                error.code = "SLOT_TAKEN";
                throw error;
              }
            }
          }
        }
      }

      // 2. Se passou na validação, grava
      const docRef = doc(collection(db, "appointments"));

      // 🔴 GARANTIA ARQUITETURAL: user_id SEMPRE definido como authUid OU appointmentData.user_id
      // Isso evita que isRequestOwnerAppointment() falhe na regra.
      const finalUserId = appointmentData.user_id || authUid || null;
      if (finalUserId) {
        rest.user_id = finalUserId;
      }
      console.log('%c📤 PAYLOAD FINAL transaction.set appointments (keys do 1º nível):',
        'color:#3b82f6;font-weight:bold', Object.keys({ ...rest, establishment_id }).sort());
      console.log('   → user_id final enviado:', JSON.stringify(finalUserId));
      console.log('   → user_id === auth.currentUser.uid?', finalUserId === authUid);

      transaction.set(docRef, {
        ...rest,
        establishment_id,
        services: services || [],
        total_duration: dur,
        total_price: total_price || 0,
        professional_id: normalizeProfId(professional_id),
        start_time: Timestamp.fromDate(start),
        end_time: Timestamp.fromDate(end),
        data_hora: Timestamp.fromDate(start),
        duration: dur,
        status: normalizeStatus(appointmentData.status || APPOINTMENT_STATUS.SCHEDULED),
        createdAt: Timestamp.now()
      });

      const docId = docRef.id;
      console.log('%c✅ transaction.set PASSOU! appointment id =',
        'color:#10b981;font-weight:bold', docId);

      return docId;
    });

    // A notificação interna é criada pela Cloud Function onAppointmentUpdated.
    // Nunca pelo navegador do cliente: isso impediria abuso de e-mail/push.
    console.log('%c🏁 [createAppointment] SUCESSO TOTAL! id =',
      'background:#10b981;color:white;padding:3px 8px;border-radius:5px;font-weight:bold', resultId);
    console.groupEnd();
    return resultId;
  } catch (error) {
    console.group('%c❌ [createAppointment] FALHA:',
      'background:#7f1d1d;color:white;padding:4px 10px;border-radius:6px;font-weight:bold');
    if (error.code !== "SLOT_TAKEN") {
      console.error("ERRO:", error);
      console.error("Código:", error?.code);
      console.error("Mensagem:", error?.message);
      console.log('%c💡 Diagnóstico se permission-denied:', 'color:#fbbf24;font-weight:bold');
      if (/permission|insufficient/i.test(error?.message || '')) {
        console.log('   → 99% de chance: RULES NOVAS DE appointments NÃO FORAM DEPLOYADAS NO FIREBASE CONSOLE!');
        console.log('   → Ou: hasRateLimit() falhou pq o users/{uid} doc não existe (cliente sem perfil criado)');
        console.log('   → Ou: isRequestOwnerAppointment() falhou pq appointmentData.user_id !== auth.currentUser.uid');
      }
    } else {
      console.warn("SLOT_TAKEN: este horário já foi preenchido por outra pessoa (esperado).");
    }
    console.groupEnd();
    console.groupEnd();
    throw error;
  }
};

// A criação efetiva ocorre no backend. Isso impede que duas confirmações
// concorrentes leiam a mesma agenda livre e gravem horários sobrepostos.
export const createAppointment = async (appointmentData) => {
  if (!appointmentData?.establishment_id) {
    throw new Error("ID do estabelecimento é obrigatório");
  }
  try {
    const result = await callFunction('createAppointmentCallable', { appointmentData });
    return result?.data?.appointmentId;
  } catch (error) {
    const code = error?.details?.code || error?.code;
    if (code === 'slot-taken' || /horário.*preenchido/i.test(error?.message || '')) {
      const conflict = new Error("Este horário acabou de ser preenchido por outra pessoa.");
      conflict.code = 'SLOT_TAKEN';
      throw conflict;
    }
    throw error;
  }
};

/**
 * Busca configurações do estabelecimento
 */
export const getSettings = async (establishmentId) => {
  if (!establishmentId) return { horario_inicio: "08:00", horario_fim: "18:00" };
  try {
  const establishmentRef = doc(db, 'public_establishments', establishmentId);
    const establishmentSnap = await getDoc(establishmentRef);
    if (establishmentSnap.exists()) {
      return establishmentSnap.data().settings || { horario_inicio: "08:00", horario_fim: "18:00" };
    }
  } catch (error) {
    console.error("Erro ao buscar configurações do estabelecimento:", error);
  }
  return { horario_inicio: "08:00", horario_fim: "18:00" }; // Default
};

/**
 * Busca serviços de um estabelecimento específico
 */
export const getServices = async (establishmentId) => {
  if (!establishmentId) return [];
  try {
    const q = query(
      collection(db, "services"), 
      where("establishment_id", "==", establishmentId)
    );
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  } catch (error) {
    console.error("Erro ao buscar serviços:", error);
    return [];
  }
};

/**
 * Busca agendamentos de um usuário
 */
export const getMyAppointments = async (userId, establishmentId = null) => {
  if (!userId) return [];
  try {
    let q = query(collection(db, "appointments"), where("user_id", "==", userId));
    if (establishmentId) {
      q = query(q, where("establishment_id", "==", establishmentId));
    }
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs
      .map(doc => ({ id: doc.id, ...doc.data() }))
      .sort((a, b) => {
        const dateA = getSafeDate(a.start_time || a.data_hora);
        const dateB = getSafeDate(b.start_time || b.data_hora);
        return dateB - dateA;
      });
  } catch (error) {
    console.error("Erro ao buscar agendamentos do cliente:", error);
    return [];
  }
};

/**
 * Cancela um agendamento
 */
export const cancelAppointment = async (appointmentId) => {
  try {
    const ref = doc(db, "appointments", appointmentId);
    return await updateDoc(ref, { status: APPOINTMENT_STATUS.CANCELLED });
  } catch (error) {
    console.error("Erro ao cancelar agendamento:", error);
    throw error;
  }
};
