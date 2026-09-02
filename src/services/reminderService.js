import { db } from './firebase';
import { 
  collection, 
  addDoc, 
  getDocs, 
  query, 
  where, 
  deleteDoc, 
  doc, 
  updateDoc,
  serverTimestamp 
} from 'firebase/firestore';

export const reminderService = {
  async getReminders(establishmentId) {
    try {
      const q = query(
        collection(db, 'reminders'),
        where('establishment_id', '==', establishmentId)
      );
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (error) {
      console.error("Erro ao buscar lembretes:", error);
      return [];
    }
  },

  async saveReminder(establishmentId, reminderData) {
    console.group('%c🔔 [reminderService.saveReminder] INICIANDO',
      'background:#f59e0b;color:white;padding:3px 8px;border-radius:5px;font-weight:bold');
    console.log('establishment_id:', establishmentId);
    console.log('reminderData keys:', Object.keys(reminderData));
    try {
      // 🔬 Diagnóstico regras reminders create
      try {
        const WHITELIST_MSG_MAX = 10000;
        console.groupCollapsed('🔬 DIAGNÓSTICO REGRA reminders CREATE:');
        console.log('[regra 1] establishment_id no payload (reminderData.establishment_id) OU via parâmetro:', reminderData.establishment_id || establishmentId, '!= null?', !!(reminderData.establishment_id || establishmentId));
        console.log('[regra 2] isAdminOrStaff(establishment_id) → esperado TRUE pois quem chama é ADM logado.');
        console.log('[regra 3] message length:', String(reminderData.message || '').length, ` <= ${WHITELIST_MSG_MAX}?`, String(reminderData.message || '').length <= WHITELIST_MSG_MAX);
        console.log('[regra 4] hasRateLimit() → depende de users/{auth.uid} doc existir (o ADM deve ter!)');
        console.groupEnd();
      } catch (e) {
        // Diagnóstico opcional: não bloqueia a gravação do lembrete.
      }

      if (reminderData.id) {
        const ref = doc(db, 'reminders', reminderData.id);
        await updateDoc(ref, {
          ...reminderData,
          updatedAt: serverTimestamp()
        });
        console.log(`✅ reminderService.saveReminder: UPDATED reminder id=${reminderData.id}`);
        console.groupEnd();
        return reminderData.id;
      } else {
        const ref = await addDoc(collection(db, 'reminders'), {
          ...reminderData,
          establishment_id: establishmentId,
          createdAt: serverTimestamp()
        });
        console.log(`✅ reminderService.saveReminder: CREATED reminder id=${ref.id}`);
        console.groupEnd();
        return ref.id;
      }
    } catch (error) {
      console.group('%c❌ [reminderService.saveReminder] FALHA:',
        'background:#7f1d1d;color:white;padding:4px 10px;border-radius:6px;font-weight:bold');
      console.error("Erro ao salvar lembrete:", error);
      console.error("Código:", error?.code);
      console.error("Mensagem:", error?.message);
      if (/permission|insufficient/i.test(error?.message || '')) {
        console.log('%c💡 Diagnóstico Permission Denied:', 'color:#fbbf24;font-weight:bold');
        console.log('   → 99% de chance: RULES DE reminders NÃO FORAM DEPLOYADAS NO FIREBASE CONSOLE!');
        console.log('   → Ou: campo message tem mais de 10000 chars (raro!)');
        console.log('   → Ou: hasRateLimit() bloqueou.');
      }
      console.groupEnd();
      throw error;
    }
  },

  async deleteReminder(id) {
    try {
      await deleteDoc(doc(db, 'reminders', id));
    } catch (error) {
      console.error("Erro ao excluir lembrete:", error);
      throw error;
    }
  }
};
