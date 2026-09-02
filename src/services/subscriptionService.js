import { auth, callFunction } from './firebase';

/**
 * Serviço para gerenciar assinaturas e pagamentos via Mercado Pago
 */

const firebaseProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID || 'estetica-f543c';
// Cobrança é uma função HTTP publicada em us-central1. Ela não deve herdar
// VITE_FUNCTIONS_REGION, usado pelos callables operacionais em southamerica-east1.
const billingFunctionsRegion = import.meta.env.VITE_BILLING_FUNCTIONS_REGION || 'us-central1';
const DEFAULT_SUBSCRIPTION_API_URL = `https://${billingFunctionsRegion}-${firebaseProjectId}.cloudfunctions.net/createSubscriptionPreference`;
const SUBSCRIPTION_API_URL =
  import.meta.env.VITE_SUBSCRIPTION_API_URL || DEFAULT_SUBSCRIPTION_API_URL;

export const subscriptionService = {
  // Configurações dos Planos (Sincronizado com AdminDashboard)
  PLANS: {
    bronze: {
      id: 'bronze',
      name: 'Essencial',
      price: 19.99,
      limit: 100
    },
    silver: {
      id: 'silver',
      name: 'Profissional',
      price: 29.99,
      limit: Infinity
    },
    gold: {
      id: 'gold',
      name: 'Premium VIP',
      price: 44.99,
      limit: Infinity
    }
  },

  /**
   * Verifica se a assinatura do estabelecimento é válida
   */
  checkSubscriptionStatus(establishment) {
    if (!establishment) return { active: false, reason: 'no_establishment' };
    
    const sub = establishment.subscription;
    if (!sub) return { active: false, reason: 'no_subscription' };

    const now = new Date();
    const graceMs = 3 * 24 * 60 * 60 * 1000;
    const withGrace = (end) => {
      if (!end || Number.isNaN(end.getTime())) return null;
      const graceEnd = new Date(end.getTime() + graceMs);
      if (end <= now && graceEnd > now) {
        return {
          active: true,
          status: 'grace',
          reason: 'payment_grace',
          graceDaysRemaining: Math.max(1, Math.ceil((graceEnd - now) / (1000 * 60 * 60 * 24)))
        };
      }
      return null;
    };

    // 1. Verificar Trial
    if (sub.status === 'trial') {
      const trialEnd = sub.trial_ends_at?.toDate ? sub.trial_ends_at.toDate() : new Date(sub.trial_ends_at);
      if (trialEnd > now) {
        return { 
          active: true, 
          status: 'trial', 
          daysRemaining: Math.ceil((trialEnd - now) / (1000 * 60 * 60 * 24)) 
        };
      }
      const grace = withGrace(trialEnd);
      if (grace) return grace;
      return { active: false, reason: 'trial_expired' };
    }

    // 2. Verificar Assinatura Ativa ou Cancelada (mas ainda no prazo)
    if (sub.status === 'active' || sub.status === 'trialing' || sub.status === 'cancelled') {
      // Mesmo ativa ou cancelada, verificamos se o período não expirou (segurança extra)
      if (sub.current_period_end) {
        const periodEnd = sub.current_period_end?.toDate ? sub.current_period_end.toDate() : new Date(sub.current_period_end);
        if (periodEnd < now) {
          const grace = withGrace(periodEnd);
          if (grace) return grace;
          return { active: false, reason: 'expired' };
        }
      }
      
      // Se o status for 'cancelled', mas passou na checagem de data acima, 
      // retornamos active: true para garantir o acesso até o fim.
      return { 
        active: true, 
        status: sub.status,
        isCancelled: sub.status === 'cancelled'
      };
    }

    if (sub.status === 'past_due' || sub.status === 'paused') {
      const periodEnd = sub.current_period_end?.toDate ? sub.current_period_end.toDate() : new Date(sub.current_period_end);
      const grace = withGrace(periodEnd);
      if (grace) return grace;
    }

    // 3. Caso contrário, inativa
    return { active: false, reason: sub.status || 'inactive' };
  },

  /**
   * Gera a URL de pagamento do Mercado Pago (Checkout Pro)
   */
  async createPaymentPreference(establishment, planId) {
    const plan = this.PLANS[planId];
    if (!plan) throw new Error("Plano inválido");

    try {
      const currentUser = auth?.currentUser;
      if (!currentUser) throw new Error('Faça login como administradora para iniciar o pagamento.');
      const idToken = await currentUser.getIdToken();
      const response = await fetch(SUBSCRIPTION_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`
        },
        body: JSON.stringify({ 
          establishmentId: establishment.id, 
          planId: planId
        })
      });

      if (!response.ok) {
        let errorMsg = `Erro ${response.status}`;
        try {
          const errorData = await response.json();
          errorMsg = errorData.message || errorData.error || JSON.stringify(errorData);
        } catch (e) {
          errorMsg = await response.text();
        }
        
        console.error("Erro detalhado da API:", errorMsg);
        throw new Error(errorMsg);
      }

      const payload = await response.json();

      if (!payload?.init_point && !payload?.updated) {
        throw new Error("A API de pagamento não retornou um link válido.");
      }

      return payload;
    } catch (error) {
      console.error("Erro ao criar preferência:", error);
      throw new Error(error.message || "Não foi possível iniciar o pagamento.");
    }
  },

  /**
   * Atualiza o status da assinatura
   * ✅ SEGURANÇA E PRODUTIVIDADE: Em produção, a ativação de assinatura ocorre 
   *    AUTOMATICAMENTE no servidor via Webhook do Mercado Pago (`mercadopagoWebhook` Cloud Function com Admin SDK),
   *    garantindo que pagamentos não possam ser forjados pelo navegador.
   */
  async activateSubscription(establishmentId, planId) {
    console.info(
      `[subscriptionService] Solicitação de ativação para estab: ${establishmentId}, plano: ${planId}. ` +
      `O status é atualizado automaticamente pelo servidor assim que o Mercado Pago confirma o pagamento.`
    );
  },

  /**
   * Cancela a assinatura atual (Mantém acesso até o fim do período pago)
   * ✅ SEGURANÇA: Não pode ser client-side devido a regra firestore.rules `subscriptionFieldsUnchanged()`.
   *             Delega para Cloud Function onCall `cancelSubscriptionCallable` (Admin SDK).
   */
  async cancelSubscription(establishmentId) {
    const resp = await callFunction('cancelSubscriptionCallable', { establishmentId });
    if (!resp?.data?.ok) {
      throw new Error((resp?.data?.message) || "Falha ao cancelar assinatura.");
    }
    return resp.data;
  }
};
