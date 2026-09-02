import { getAuth, updatePassword } from "firebase/auth";
import { getFunctions, httpsCallable, connectFunctionsEmulator } from "firebase/functions";
import { getApp } from "firebase/app";
import { db } from "./firebase";
import { doc, updateDoc, Timestamp, deleteField } from "firebase/firestore";

const FUNCTIONS_REGION = "southamerica-east1";
const functions = getFunctions(getApp(), FUNCTIONS_REGION);

if (import.meta.env.VITE_USE_FUNCTIONS_EMULATOR === "true") {
  connectFunctionsEmulator(functions, "localhost", 5001);
}

const createStaffAccountFn = httpsCallable(functions, "createStaffAccount");
const deleteStaffAccountFn = httpsCallable(functions, "deleteStaffAccount");

export const createManagedStaffAccount = async (memberData) => {
  try {
    const result = await createStaffAccountFn({
      nome: memberData.nome,
      cargo: memberData.cargo,
      servicos: memberData.servicos || [],
      email: memberData.email,
    });

    const data = result.data || {};

    return {
      success: true,
      email: data.email,
      password: data.temporaryPassword,
      professionalId: data.professionalId,
      passwordResetLink: data.passwordResetLink,
    };
  } catch (error) {
    console.error("Erro ao criar conta gerenciada:", error);

    const code = error?.code || error?.details?.code;

    if (code === "already-exists") {
      throw new Error("Este e-mail já está em uso por outro profissional.");
    }
    if (code === "permission-denied") {
      throw new Error("Você não tem permissão para criar profissionais.");
    }
    if (code === "invalid-argument") {
      throw new Error(error.message || "Dados inválidos para criar profissional.");
    }

    throw error;
  }
};

export const completeProfessionalFirstAccess = async (uid, professionalId, newPassword) => {
  console.group('%c👤 [teamService.completeProfessionalFirstAccess] INICIANDO',
    'background:#1d4ed8;color:white;padding:3px 10px;border-radius:6px;font-weight:bold');
  console.log('uid (staff logado):', uid);
  console.log('professionalId (doc professionals):', professionalId);

  try {
    const currentUser = getAuth().currentUser;
    if (!currentUser || currentUser.uid !== uid) {
      throw new Error("Usuário não autenticado corretamente");
    }

    // 🔬 Diagnóstico regra professionals UPDATE
    try {
      console.groupCollapsed('🔬 DIAGNÓSTICO REGRA professionals UPDATE:');
      console.log('[regra 1] resource.data.auth_uid deve ser == request.auth.uid (a sua uid logada)', uid);
      console.log('[regra 2] OU isAdminOrStaff(resource.data.establishment_id) → você é staff, não admin → esperado FALSE.');
      console.log('[regra 3] hasRateLimit() → depende de doc users/' + uid + ' EXISTIR.');
      console.log('💡 MODO DEBUG adicionado na regra: isSignedIn() && resource.data.auth_uid==request.auth.uid || DEBUG fallback');
      console.groupEnd();
    } catch (eDiag) {
      // Diagnóstico opcional: não bloqueia a atualização da senha.
    }

    console.log('🔐 1/3 updatePassword do Firebase Auth...');
    await updatePassword(currentUser, newPassword);
    console.log('✅ updatePassword ok.');

    const profRef = doc(db, "professionals", professionalId);
    console.log('📝 2/3 updateDoc professionals/' + professionalId + ' (apagar password + requirePasswordChange=false)...');
    await updateDoc(profRef, {
      // Mantemos deleteField() para compatibilidade com profissionais criados ANTES
      // da correção C4, que tinham senha gravada. Para os novos, não terá efeito.
      password: deleteField(),
      requirePasswordChange: false,
      passwordUpdatedAt: Timestamp.now(),
    });
    console.log('✅ updateDoc professionals ok.');

    const userRef = doc(db, "users", uid);
    console.log('📝 3/3 updateDoc users/' + uid + ' (requirePasswordChange=false)...');
    await updateDoc(userRef, {
      requirePasswordChange: false,
    });
    console.log('✅ updateDoc users ok.');

    console.groupEnd();
    return { success: true };
  } catch (error) {
    console.group('%c❌ [teamService.completeProfessionalFirstAccess] FALHA:',
      'background:#7f1d1d;color:white;padding:4px 10px;border-radius:6px;font-weight:bold');
    console.error("Erro ao completar primeiro acesso:", error);
    console.error("Código:", error?.code);
    console.error("Mensagem:", error?.message);
    if (/permission|insufficient/i.test(error?.message || '')) {
      console.log('%c💡 Diagnóstico Permission Denied:', 'color:#fbbf24;font-weight:bold');
      console.log('   → 99%: RULES professionals NÃO FORAM DEPLOYADAS NO FIREBASE CONSOLE!');
      console.log('   → Ou: hasRateLimit() bloqueou (users/' + uid + ' doc NÃO EXISTE? staff doc users não criado!).');
      console.log('   → Ou: resource.data.auth_uid do professional doc NÃO BATE com uid atual do usuário.');
    }
    console.groupEnd();
    throw error;
  }
};

export const deleteManagedStaffAccount = async (professionalId) => {
  try {
    await deleteStaffAccountFn({ professionalId });
    return { success: true };
  } catch (error) {
    console.error("Erro ao deletar conta gerenciada:", error);

    const code = error?.code || error?.details?.code;
    if (code === "not-found") {
      throw new Error("Profissional não encontrado.");
    }
    if (code === "permission-denied") {
      throw new Error("Você não tem permissão para excluir este profissional.");
    }

    throw error;
  }
};
