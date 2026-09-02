import { db } from "./firebase";
import { 
  collection, 
  query, 
  where, 
  getDocs, 
  doc, 
  updateDoc, 
  setDoc,
  Timestamp,
  getDoc
} from "firebase/firestore";
import { appointmentTransactionId } from './financeIdempotency';
import { callFunction } from './firebase';

export const finalizeAppointmentFinancially = async (
  appointmentId,
  establishmentId,
  paymentMethod = 'pix',
  paymentStatus = 'paid'
) => {
  const response = await callFunction('finalizeAppointmentCallable', {
    appointmentId,
    establishmentId,
    paymentMethod,
    paymentStatus
  });
  return response.data;
};

export const recordAppointmentTransaction = async (appointment, establishmentIdOverride = null, paymentMethod = 'pix', options = {}) => {
  try {
    console.log("Iniciando registro de transação financeira para o agendamento:", appointment.id);
    
    const { 
      id: appointmentId, 
      establishment_id, 
      services, 
      total_price, 
      professional_id, 
      professional_nome,
      user_id,
      user_nome,
      preco,
      totalPrice // Adicionado fallback camelCase
    } = appointment;

    const finalEstablishmentId = establishmentIdOverride || establishment_id;
    if (!appointmentId) {
      throw new Error("Não é possível registrar financeiro sem o ID do agendamento.");
    }
    
    // Função auxiliar para extrair números de qualquer campo
    const getNum = (val) => {
      if (typeof val === 'number') return val;
      if (!val) return 0;
      const cleaned = String(val).replace(/[^\d.,]/g, '').replace(',', '.');
      return parseFloat(cleaned) || 0;
    };

    const fallbackPrice = getNum(options.amount ?? total_price ?? preco ?? totalPrice ?? 0);
    const paymentStatus = options.paymentStatus || 'paid';
    
    if (!finalEstablishmentId) {
      console.error("ERRO CRÍTICO: establishment_id não encontrado no agendamento nem no override.");
      throw new Error("Não é possível registrar transação sem ID do estabelecimento.");
    }

    // Função auxiliar para salvar transação individual
    const saveTransaction = async (data, serviceIndex) => {
      const transactionId = appointmentTransactionId(appointmentId, serviceIndex);
      const transactionRef = doc(db, "transactions", transactionId);
      // O ID determinístico impede duplicidade sem precisar ler um documento
      // ainda inexistente (leitura que o Firestore corretamente não autoriza).
      await setDoc(transactionRef, data, { merge: true });
      return { created: true, id: transactionId };
    };

    // Se for um combo com múltiplos serviços/profissionais
    if (services && Array.isArray(services) && services.length > 0) {
      console.log(`Registrando combo com ${services.length} serviços.`);
      const transactionPromises = services.map(async (service, index) => {
        const profId = service.professional_id || professional_id || 'owner';
        const profNome = service.professional_nome || professional_nome || 'Especialista Principal';
        
        let commissionPercentage = 0;
        try {
          if (profId !== 'owner') {
            const profDoc = await getDoc(doc(db, "professionals", profId));
            if (profDoc.exists()) {
              commissionPercentage = getNum(profDoc.data().commission_percentage || 0);
            }
          }
        } catch (err) {
          console.warn(`Erro ao buscar comissão para prof ${profId}, usando 0:`, err);
        }

        const servicePrice = getNum(service.preco || service.price || (services.length === 1 ? fallbackPrice : 0) || 0);
        const commissionValue = Number(((servicePrice * commissionPercentage) / 100).toFixed(2));

        return saveTransaction({
          appointment_id: String(appointmentId),
          establishment_id: String(finalEstablishmentId),
          user_id: String(user_id || 'guest'),
          user_nome: String(user_nome || 'Cliente não identificado'),
          service_id: String(service.id || service.service_id || 'manual'),
          service_nome: String(service.nome || service.service_nome || 'Serviço'),
          total_value: servicePrice,
          professional_id: String(profId),
          professional_nome: String(profNome),
          commission_percentage: commissionPercentage,
          commission_value: commissionValue,
          net_value: Number((servicePrice - commissionValue).toFixed(2)),
          status: 'pending',
          commission_status: 'pending',
          payment_status: paymentStatus,
          payment_method: paymentMethod, // Novo campo
          completed_at: options.completedAt || Timestamp.now(),
          date: appointment.data_hora || Timestamp.now(),
          createdAt: Timestamp.now(),
          type: 'service',
          index: index, // Para distinguir serviços no mesmo agendamento
          idempotency_key: appointmentTransactionId(appointmentId, index)
        }, index);
      });

      await Promise.all(transactionPromises);
    } else {
      // Agendamento simples
      console.log("Registrando agendamento simples.");
      const profId = professional_id || 'owner';
      let commissionPercentage = 0;
      
      try {
        if (profId !== 'owner') {
          const profDoc = await getDoc(doc(db, "professionals", profId));
          if (profDoc.exists()) {
            commissionPercentage = getNum(profDoc.data().commission_percentage || 0);
          }
        }
      } catch (err) {
        console.warn(`Erro ao buscar comissão para prof ${profId}, usando 0:`, err);
      }

      const totalValue = fallbackPrice;
      const commissionValue = Number(((totalValue * commissionPercentage) / 100).toFixed(2));

      await saveTransaction({
        appointment_id: String(appointmentId),
        establishment_id: String(finalEstablishmentId),
        user_id: String(user_id || 'guest'),
        user_nome: String(user_nome || 'Cliente não identificado'),
        service_id: String(appointment.service_id || 'manual'),
        service_nome: String(appointment.service_nome || appointment.serviceName || 'Serviço Manual'),
        total_value: totalValue,
        professional_id: String(profId),
        professional_nome: String(professional_nome || 'Especialista Principal'),
        commission_percentage: commissionPercentage,
        commission_value: commissionValue,
        net_value: Number((totalValue - commissionValue).toFixed(2)),
        status: 'pending',
        commission_status: 'pending',
        payment_status: paymentStatus,
        payment_method: paymentMethod, // Novo campo
        completed_at: options.completedAt || Timestamp.now(),
        date: appointment.data_hora || Timestamp.now(),
        createdAt: Timestamp.now(),
        type: 'service',
        index: 0,
        idempotency_key: appointmentTransactionId(appointmentId, 0)
      }, 0);
    }

    console.log("Todas as transações registradas com sucesso para o agendamento:", appointmentId);
    return { success: true };
  } catch (error) {
    console.error("ERRO AO REGISTRAR TRANSAÇÃO NO FINANCEIRO:", error);
    throw error;
  }
};

/**
 * Busca todas as transações de um estabelecimento em um período.
 */
export const getTransactions = async (establishmentId, startDate, endDate, professionalId = null) => {
  try {

    // C6: Filtro de data DIRETO NA QUERY (não mais full-scan de todo o histórico).
    // Usa 'createdAt' que é o campo padrão de lançamento no financeiro.
    // Filtro em memória abaixo é mantido apenas como fallback de compatibilidade.
    let q = query(
      collection(db, "transactions"),
      where("establishment_id", "==", establishmentId),
      ...(professionalId ? [where("professional_id", "==", professionalId)] : []),
      where("createdAt", ">=", Timestamp.fromDate(startDate)),
      where("createdAt", "<=", Timestamp.fromDate(endDate))
    );

    let snapshot;
    try {
      snapshot = await getDocs(q);
    } catch (queryError) {
      // Fallback: se o índice composto ainda não foi criado,
      // tentamos a query sem o filtro de data (apenas para não quebrar a view)
      if (queryError.code === 'failed-precondition') {
        console.warn(
          "[financeService] Índice composto (establishment_id + createdAt) ainda não criado. " +
          "Usando fallback (sem filtro na query). Execute: firebase deploy --only firestore:indexes"
        );
        q = query(
          collection(db, "transactions"),
          where("establishment_id", "==", establishmentId),
          ...(professionalId ? [where("professional_id", "==", professionalId)] : [])
        );
        snapshot = await getDocs(q);
      } else {
        throw queryError;
      }
    }

    
    let transactions = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

    // 1. Filtro de data manual (em memória)
    const startMs = startDate.getTime();
    const endMs = endDate.getTime();


    const filtered = transactions.filter(t => {
      // Preferimos createdAt (data de lançamento no financeiro). Fallback para date.
      const rawDate = t.createdAt || t.date;

      let transDate;
      if (rawDate?.toDate) {
        transDate = rawDate.toDate();
      } else if (rawDate?.seconds) {
        transDate = new Date(rawDate.seconds * 1000);
      } else {
        transDate = new Date(rawDate);
      }
      
      const transMs = transDate.getTime();
      const isMatch = transMs >= startMs && transMs <= endMs;
      return isMatch;
    });


    // 2. Ordenação manual em memória (mais recente primeiro)
    filtered.sort((a, b) => {
      const getTime = (val) => {
        if (val?.toMillis) return val.toMillis();
        if (val?.seconds) return val.seconds * 1000;
        return new Date(val).getTime();
      };
      return getTime(b.createdAt || b.date) - getTime(a.createdAt || a.date);
    });

    return filtered;
  } catch (error) {
    console.error("Erro ao buscar transações:", error);
    throw error;
  }
};

/**
 * Marca uma comissão como paga.
 */
export const markCommissionAsPaid = async (transactionId) => {
  try {
    const ref = doc(db, "transactions", transactionId);
    await updateDoc(ref, { 
      status: 'paid',
      commission_status: 'paid',
      paidAt: Timestamp.now()
    });
    return { success: true };
  } catch (error) {
    console.error("Erro ao pagar comissão:", error);
    throw error;
  }
};
