import React, { useState } from 'react';
import { Store, Phone, ArrowRight, Sparkles, AlertCircle, CheckCircle2 } from 'lucide-react';
import { db, auth } from '../../../services/firebase';
import { doc, updateDoc, Timestamp, getDoc } from 'firebase/firestore';
import { motion } from 'framer-motion';
import { generateUniqueSlug } from '../../../services/establishmentService';
import { maskPhone, validatePhone } from '../../../utils/formatters';

async function diagnoseFirestorePermissions(establishmentId) {
  console.group('%c🔬 DIAGNÓSTICO PROFUNDO: Permissões Firestore',
    'background:#6366f1;color:white;padding:4px 10px;border-radius:6px;font-weight:bold');

  const uid = auth.currentUser?.uid;
  console.log('%c1) Autenticação', 'color:#a855f7;font-weight:bold', {
    uid,
    email: auth.currentUser?.email,
    emailVerified: auth.currentUser?.emailVerified,
  });

  let userDoc = null;
  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    userDoc = userSnap.exists() ? { id: userSnap.id, ...userSnap.data() } : null;
    console.log('%c2) Documento users/{uid}', 'color:#a855f7;font-weight:bold', {
      existe: userSnap.exists(),
      tipo: userDoc?.tipo,
      establishment_id: userDoc?.establishment_id,
      createdAt: userDoc?.createdAt?.toString?.() ?? userDoc?.createdAt,
      createdAtIsTimestamp: userDoc?.createdAt instanceof Timestamp,
      last_write_ts: userDoc?.last_write_ts?.toString?.() ?? userDoc?.last_write_ts,
      createdAt_raw: userDoc?.createdAt,
    });
    if (userDoc?.createdAt) {
      const idadeMs = Date.now() - (userDoc.createdAt.toDate?.() ? userDoc.createdAt.toDate().getTime() : new Date(userDoc.createdAt).getTime());
      console.log('%c   → Idade do user doc', 'color:#6366f1;font-weight:bold',
        `${(idadeMs/1000).toFixed(1)} segundos (janela onboarding 60s: ${idadeMs < 60000 ? '✅ DENTRO' : '❌ FORA'})`);
    }
  } catch (e) {
    console.error('%c2) FALHA ao ler users/{uid}', 'color:#ef4444;font-weight:bold', e);
  }

  let estDoc = null;
  try {
    const estSnap = await getDoc(doc(db, 'establishments', establishmentId));
    estDoc = estSnap.exists() ? { id: estSnap.id, ...estSnap.data() } : null;
    console.log('%c3) Documento establishments/{id}', 'color:#a855f7;font-weight:bold', {
      id: establishmentId,
      existe: estSnap.exists(),
      owner_id: estDoc?.owner_id,
      owner_id_match: estDoc?.owner_id === uid,
      nome: estDoc?.nome,
      'subscription.status': estDoc?.subscription?.status,
      'subscription.plan': estDoc?.subscription?.plan,
      'subscription.planId': estDoc?.subscription?.planId,
      plan_top_level: estDoc?.plan,
    });
  } catch (e) {
    console.error('%c3) FALHA ao ler establishments', 'color:#ef4444;font-weight:bold', e);
  }

  const estRef = doc(db, 'establishments', establishmentId);
  const testes = [
    {
      nome: 'TESTE A: write mínimo (1 campo permitido + last_write_ts)',
      payload: { last_write_ts: Timestamp.now() },
      hipotese: 'Se falhar: owner_id NÃO confere OU hasRateLimit bloqueia.',
    },
    {
      nome: 'TESTE B: write nome + name',
      payload: { nome: 'Diag Teste', name: 'Diag Teste', last_write_ts: Timestamp.now() },
      hipotese: 'Se A passar e B falhar: problema de whitelist de campos allowedEstablishmentKeys().',
    },
    {
      nome: 'TESTE C: write setup_steps.info_basica',
      payload: { 'setup_steps.info_basica': true, last_write_ts: Timestamp.now() },
      hipotese: 'Se falhar: changedKeysOnlyAllowed() rejeita setup_steps como top-level OU problema no payload aninhado.',
    },
    {
      nome: 'TESTE D: write telefone + phone',
      payload: { telefone: '(11) 99999-9999', phone: '(11) 99999-9999', last_write_ts: Timestamp.now() },
      hipotese: 'Validação isolada de campos permitidos.',
    },
    {
      nome: 'TESTE E: write slug',
      payload: { slug: `diag-slug-${Date.now()}`, last_write_ts: Timestamp.now() },
      hipotese: 'Validação isolada de slug.',
    },
    {
      nome: 'TESTE F: payload COMPLETO original (o que o handleSave tentava)',
      payload: null,
      hipotese: 'Se todos acima passarem e este falhar: problema de combinação (ex: slug alterado dispara algum caso).',
    },
  ];

  const resultados = [];
  for (const t of testes) {
    const payload = t.payload ?? {
      nome: 'Diag Nome Final',
      name: 'Diag Nome Final',
      slug: `diag-final-${Date.now()}`,
      telefone: '(11) 98888-8888',
      phone: '(11) 98888-8888',
      'setup_steps.info_basica': true,
      last_write_ts: Timestamp.now()
    };
    try {
      await updateDoc(estRef, payload);
      console.log(`%c✅ PASSOU — ${t.nome}`, 'color:#10b981;font-weight:bold');
      console.log('   Hipótese:', t.hipotese);
      resultados.push({ nome: t.nome, status: 'OK' });
    } catch (e) {
      console.error(`%c❌ FALHOU — ${t.nome}`, 'color:#ef4444;font-weight:bold');
      console.error('   Erro:', e);
      console.error('   Hipótese:', t.hipotese);
      resultados.push({ nome: t.nome, status: 'FALHOU', erro: e.message || String(e) });
    }
  }

  console.log('%c📊 RESUMO DOS TESTES', 'background:#fbbf24;color:#000;padding:4px 10px;border-radius:6px;font-weight:bold');
  console.table(resultados);

  const primeiroFalho = resultados.find(r => r.status === 'FALHOU');
  let conclusao = 'TODOS OS TESTES PASSARAM ✅ → problema não está nas Rules (talvez cache, ou o payload específico do generateUniqueSlug).';
  if (primeiroFalho?.nome.startsWith('TESTE A')) {
    conclusao = 'TESTE A falhou → Ou owner_id NÃO bate com uid autenticado, OU hasRateLimit bloqueou (fora da janela de 60s e userType() != admin).';
  } else if (resultados.find(r => r.nome === 'TESTE A')?.status === 'OK' && primeiroFalho) {
    conclusao = `TESTE A passou, mas ${primeiroFalho.nome} falhou → owner_id e rateLimit estão OK. O problema é em changedKeysOnlyAllowed() (whitelist de campos) ou subscriptionFieldsUnchanged() (plano/subscrição).`;
  }
  console.log('%c🎯 CONCLUSÃO', 'background:#ec4899;color:white;padding:6px 12px;border-radius:6px;font-weight:bold;font-size:1.1em');
  console.log(conclusao);

  console.groupEnd();
  return { resultados, conclusao, userDoc, estDoc };
}

export default function BusinessInfoStep({ establishment, onComplete }) {
  const [loading, setLoading] = useState(false);
  const [diagnosticoResult, setDiagnosticoResult] = useState(null);
  const [showDiagButton, setShowDiagButton] = useState(true);
  const [formData, setFormData] = useState({
    nome: '',
    telefone: establishment?.telefone || ''
  });

  const rodarDiagnostico = async () => {
    if (!establishment?.id) {
      alert('Sem establishment.id ainda — aguarde o carregamento.');
      return;
    }
    setLoading(true);
    try {
      const res = await diagnoseFirestorePermissions(establishment.id);
      setDiagnosticoResult(res);
      alert(`Diagnóstico concluído! Abra o console (F12 → aba Console).\n\nConclusão preliminar:\n${res.conclusao}`);
    } catch (e) {
      console.error(e);
      alert('Erro no diagnóstico — veja console.');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!formData.nome.trim() || !formData.telefone.trim()) {
      return alert("Por favor, preencha o nome da estética e o WhatsApp.");
    }

    if (!validatePhone(formData.telefone)) {
      return alert("Por favor, insira um WhatsApp válido com DDD.");
    }
    setLoading(true);
    try {
      console.log('%c💾 [BusinessInfoStep] Iniciando save',
        'background:#ec4899;color:white;padding:3px 8px;border-radius:5px;font-weight:bold');
      console.log('Dados do form:', { ...formData });
      console.log('Contexto establishment:', { id: establishment?.id, owner_id: establishment?.owner_id });
      console.log('Auth atual:', { uid: auth.currentUser?.uid, email: auth.currentUser?.email });

      const uniqueSlug = await generateUniqueSlug(formData.nome);
      console.log('Slug gerado:', uniqueSlug);

      const estRef = doc(db, 'establishments', establishment.id);
      const finalPayload = {
        nome: formData.nome,
        name: formData.nome,
        slug: uniqueSlug,
        telefone: formData.telefone,
        phone: formData.telefone,
        'setup_steps.info_basica': true,
        last_write_ts: Timestamp.now()
      };
      console.log('Payload do updateDoc:', JSON.stringify(finalPayload, null, 2));

      await updateDoc(estRef, finalPayload);
      console.log('%c✅ [BusinessInfoStep] SAVE CONCLUÍDO',
        'background:#10b981;color:white;padding:3px 8px;border-radius:5px;font-weight:bold');
      if (onComplete) onComplete();
    } catch (error) {
      console.group('%c❌ [BusinessInfoStep] ERRO NO SAVE',
        'background:#ef4444;color:white;padding:4px 10px;border-radius:6px;font-weight:bold');
      console.error("Erro completo:", error);
      console.error("Nome do erro:", error?.name);
      console.error("Mensagem:", error?.message);
      console.error("Código:", error?.code);
      console.error("Stack:", error?.stack);
      console.groupEnd();
      alert(`Erro ao salvar.\n\nCódigo: ${error?.code || 'n/a'}\nMensagem: ${error?.message || error}\n\nClique no botão AZUL para rodar o diagnóstico automático.`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-lg mx-auto space-y-8 py-6 px-4">
      {showDiagButton && (
        <div className="rounded-2xl border-2 border-blue-100 bg-blue-50/70 p-4">
          <div className="flex items-start gap-3">
            <div className="shrink-0 w-10 h-10 rounded-xl bg-blue-500 text-white flex items-center justify-center">
              <AlertCircle size={20} />
            </div>
            <div className="flex-1 space-y-3">
              <div>
                <p className="text-sm font-black text-blue-900 tracking-tight">
                  Diagnóstico Automático de Permissões 🔬
                </p>
                <p className="text-xs font-semibold text-blue-700 mt-0.5 leading-relaxed">
                  Clique abaixo para rodar 6 testes isolados no Firestore. O resultado vai mostrar
                  <strong> exatamente qual regra está bloqueando</strong> (owner_id, rate limit, campos proibidos, etc).
                </p>
              </div>
              <button
                type="button"
                onClick={rodarDiagnostico}
                disabled={loading || !establishment?.id}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-black uppercase tracking-widest hover:bg-blue-700 transition-all disabled:opacity-50 shadow-lg shadow-blue-200"
              >
                {loading ? (
                  <><div className="w-4 h-4 border-2 border-white/30 border-t-white animate-spin rounded-full" /> Rodando...</>
                ) : (
                  <>🔬 Rodar Diagnóstico</>
                )}
              </button>
              {diagnosticoResult && (
                <div className="mt-3 rounded-xl bg-white border border-blue-100 p-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={16} className="text-green-500" />
                    <span className="text-xs font-black text-slate-800">Diagnóstico concluído</span>
                  </div>
                  <p className="text-[11px] font-bold text-slate-700 leading-relaxed">
                    {diagnosticoResult.conclusao}
                  </p>
                  <p className="text-[10px] font-semibold text-slate-500">
                    Abra o Console do Navegador (F12 → aba Console) para o relatório completo com tabela de testes.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowDiagButton(false)}
                    className="text-[10px] font-bold uppercase tracking-widest text-slate-400 hover:text-slate-600"
                  >
                    Ocultar caixa de diagnóstico
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="text-center space-y-4">
        <motion.div 
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="w-16 h-16 bg-pink-600 text-white rounded-2xl flex items-center justify-center mx-auto shadow-lg shadow-pink-200 sm:w-20 sm:h-20"
        >
          <Sparkles size={32} className="sm:w-10 sm:h-10" />
        </motion.div>
        <motion.div
          initial={{ y: 10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.2 }}
          className="space-y-2"
        >
          <h1 className="text-2xl font-black text-gray-900 tracking-tight sm:text-3xl">Boas-vindas!</h1>
          <p className="text-sm text-gray-500 font-medium sm:text-base max-w-xs mx-auto">
            Defina o nome da sua estética e seu WhatsApp para liberar o painel.
          </p>
        </motion.div>
      </div>

      <motion.form 
        initial={{ y: 10, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.3 }}
        onSubmit={handleSave} 
        className="space-y-6"
      >
        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest text-pink-600 ml-2 sm:text-xs">Nome da Estética</label>
          <div className="relative group">
            <Store className="absolute left-4 top-1/2 -translate-y-1/2 text-pink-400 group-focus-within:text-pink-600 transition-colors" size={18} />
            <input
              type="text"
              required
              placeholder="Ex: Studio Bella"
              value={formData.nome}
              onChange={(e) => setFormData({ ...formData, nome: e.target.value })}
              className="w-full pl-11 pr-4 py-4 bg-pink-50/30 border-2 border-pink-50 rounded-2xl outline-none focus:border-pink-300 focus:bg-white transition-all font-bold text-gray-800 text-sm sm:text-base sm:py-5"
            />
          </div>
          <p className="text-[10px] text-gray-400 font-medium ml-2">Esse nome vai aparecer para suas clientes.</p>
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest text-pink-600 ml-2 sm:text-xs">WhatsApp de Contato</label>
          <div className="relative group">
            <Phone className="absolute left-4 top-1/2 -translate-y-1/2 text-pink-400 group-focus-within:text-pink-600 transition-colors" size={18} />
            <input
              type="tel"
              required
              placeholder="(00) 00000-0000"
              value={formData.telefone}
              onChange={(e) => setFormData({ ...formData, telefone: maskPhone(e.target.value) })}
              className="w-full pl-11 pr-4 py-4 bg-pink-50/30 border-2 border-pink-50 rounded-2xl outline-none focus:border-pink-300 focus:bg-white transition-all font-bold text-gray-800 text-sm sm:text-base sm:py-5"
            />
          </div>
          <p className="text-[10px] text-gray-400 font-medium ml-2">Este número será usado pelas suas clientes.</p>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full flex items-center justify-center gap-3 p-4 bg-slate-950 text-white rounded-2xl font-bold hover:bg-slate-800 transition-all active:scale-[0.98] disabled:opacity-50 shadow-lg shadow-slate-200 text-sm sm:text-base sm:p-5"
        >
          {loading ? (
            <div className="w-5 h-5 border-2 border-white/30 border-t-white animate-spin rounded-full" />
          ) : (
            <>
              <span>Continuar</span>
              <ArrowRight size={18} />
            </>
          )}
        </button>
      </motion.form>
    </div>
  );
}
