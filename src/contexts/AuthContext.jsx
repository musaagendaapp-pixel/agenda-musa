import React, { createContext, useContext, useEffect, useState, useMemo, useCallback, useRef } from 'react';
import {
  auth,
  db,
  googleProvider,
  firebaseBootstrapMissingKeys,
  firebaseBootstrapHealthy,
  authFailsafe
} from '../services/firebase';
import {
  signInWithPopup,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider
} from 'firebase/auth';
import { doc, getDoc, setDoc, collection, addDoc, Timestamp, onSnapshot, updateDoc, query, where, getDocs, limit } from 'firebase/firestore';
import { buildEstablishmentPayload, normalizeEstablishmentData, generateUniqueSlug } from '../services/establishmentService';
import { completeProfessionalFirstAccess } from '../services/teamService';
import { AlertTriangle, Copy, CheckCircle2 } from 'lucide-react';
import { debugConsole as console } from '../utils/debugConsole';

const AuthContext = createContext();

function FirebaseConfigMissingScreen() {
  const missing = firebaseBootstrapMissingKeys || [];
  const [copied, setCopied] = useState(false);
  const copyModelo = async () => {
    const modelo = `# ====== Cole ESTES valores no arquivo .env.local na RAIZ do projeto ======
# Console Firebase → ⚙️ Configurações do projeto → Geral → Seus apps → App Web → firebaseConfig
VITE_FIREBASE_API_KEY=COLE_AQUI
VITE_FIREBASE_AUTH_DOMAIN=COLE_AQUI
VITE_FIREBASE_PROJECT_ID=COLE_AQUI
VITE_FIREBASE_STORAGE_BUCKET=COLE_AQUI
VITE_FIREBASE_MESSAGING_SENDER_ID=COLE_AQUI
VITE_FIREBASE_APP_ID=COLE_AQUI

# (Opcional) FCM Push
VITE_FIREBASE_VAPID_KEY=

# Functions região
VITE_FUNCTIONS_REGION=southamerica-east1

# Mercado Pago
VITE_MERCADO_PAGO_PUBLIC_KEY=
VITE_SUBSCRIPTION_API_URL=
`;
    try {
      await navigator.clipboard.writeText(modelo);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (e) {
      alert('Copie manualmente:\n\n' + modelo);
    }
  };
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-gradient-to-br from-pink-50 via-rose-50 to-orange-50 px-4 py-10">
      <div className="w-full max-w-2xl rounded-[2rem] bg-white shadow-2xl shadow-pink-100/60 ring-1 ring-pink-100 border border-pink-100 overflow-hidden">
        <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-pink-500 text-white px-6 py-5 flex items-center gap-3">
          <div className="shrink-0 w-11 h-11 rounded-2xl bg-white/20 backdrop-blur flex items-center justify-center">
            <AlertTriangle size={22} strokeWidth={2.3} />
          </div>
          <div className="min-w-0">
            <p className="font-black text-lg sm:text-xl leading-tight">
              Configuração necessária antes de usar o Musa Agenda
            </p>
            <p className="text-xs sm:text-sm font-bold text-white/85 leading-relaxed mt-0.5">
              Firebase está sem as chaves de API. O login e o banco de dados não funcionam sem elas.
            </p>
          </div>
        </div>

        <div className="p-5 sm:p-7 space-y-5 text-slate-700">
          <div className="rounded-2xl bg-amber-50 border border-amber-200/80 p-4">
            <p className="text-xs font-black uppercase tracking-wider text-amber-800 mb-2">
              Passo a passo (3 minutos)
            </p>
            <ol className="list-decimal list-inside space-y-2 text-sm font-semibold text-amber-900/90 leading-relaxed">
              <li>Abra <strong>console.firebase.google.com</strong> e entre no projeto.</li>
              <li>No menu <strong>⚙️ Configurações do projeto → Geral</strong>, role até <strong>Seus apps</strong> e clique no app Web <code className="px-1.5 py-0.5 rounded-md bg-amber-100 text-[11px] font-black tracking-wider text-amber-900">&lt;/&gt;</code>.</li>
              <li>Copie os 6 valores de <code className="px-1.5 py-0.5 rounded-md bg-amber-100 text-[11px] font-black text-amber-900">firebaseConfig</code> (apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId).</li>
              <li>Cole esses 6 valores no arquivo <code className="px-1.5 py-0.5 rounded-md bg-amber-100 text-[11px] font-black tracking-wider text-amber-900">.env.local</code> na PASTA RAIZ do projeto.</li>
              <li>Reinicie o servidor de desenvolvimento: <code className="px-1.5 py-0.5 rounded-md bg-amber-100 text-[11px] font-black text-amber-900">npm run dev</code>.</li>
            </ol>
          </div>

          <div>
            <p className="text-sm font-black text-slate-900 mb-2 flex items-center gap-2">
              <span className="text-rose-500">✕</span> Variáveis ausentes detectadas:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {missing.map(k => (
                <div key={k} className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-100 px-3 py-2.5">
                  <span className="shrink-0 w-5 h-5 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center leading-none">!</span>
                  <code className="text-[11px] sm:text-xs font-mono font-black text-rose-800 truncate">{k}</code>
                </div>
              ))}
            </div>
            {authFailsafe?.errors?.length > 0 && (
              <div className="mt-4 rounded-2xl bg-slate-50 border border-slate-200 p-4">
                <p className="text-xs font-black uppercase tracking-wider text-slate-500 mb-1">Detalhes técnicos do erro Firebase:</p>
                {authFailsafe.errors.map((e, i) => (
                  <pre key={i} className="whitespace-pre-wrap break-words font-mono text-[11px] text-rose-700 leading-relaxed">{e}</pre>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
            <button
              onClick={copyModelo}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-950 text-white px-5 py-3 text-xs font-black uppercase tracking-widest hover:bg-slate-800 active:scale-[0.98] transition-all shadow-lg shadow-slate-900/20"
            >
              {copied ? <CheckCircle2 size={16} /> : <Copy size={16} />}
              {copied ? 'Modelo copiado!' : 'Copiar modelo .env.local'}
            </button>
            <a
              href="https://console.firebase.google.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-white border-2 border-slate-200 text-slate-700 px-5 py-3 text-xs font-black uppercase tracking-widest hover:bg-slate-50 hover:border-slate-300 transition-all"
            >
              Abrir Console Firebase
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [establishment, setEstablishment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [googleAuthError, setGoogleAuthError] = useState(null);
  /** Evita race entre onAuthStateChanged e loginWithGoogle/signUp durante criação do perfil */
  const profileBootstrapRef = useRef(null);

  const createAdminEstablishment = useCallback(async (adminUid, options = {}) => {
    console.group('%c🏗 [createAdminEstablishment] CRIANDO ESTABELECIMENTO',
      'background:#0ea5e9;color:white;padding:3px 8px;border-radius:5px;font-weight:bold');
    console.log('adminUid (esperado como owner_id no doc):', adminUid);
    try {
      const uniqueSlug = await generateUniqueSlug(
        options.slugBase || `estetica-${adminUid.slice(0, 6)}`
      );
      console.log('uniqueSlug gerado:', uniqueSlug);
      const payloadFull = buildEstablishmentPayload(adminUid, {
        nome: options.nome || '',
        slug: uniqueSlug,
        telefone: options.telefone || '',
        endereco: options.endereco || '',
        logo_url: options.photoURL || '',
        subscription: {
          status: 'trial',
          trial_ends_at: Timestamp.fromDate(new Date(Date.now() + 15 * 24 * 60 * 60 * 1000)),
          plan: 'silver'
        },
        setup_steps: {
          info_basica: !!(options.nome && options.telefone),
          logo: !!options.photoURL,
          schedule: false,
          first_service: false,
          policy: false
        },
        profile_completed: false,
        createdAt: Timestamp.now()
      });
      console.log('🔹 payload enviado no addDoc establishments (keys do primeiro nível):', Object.keys(payloadFull));
      console.log('   → owner_id no payload:', payloadFull.owner_id, '=== auth.uid?', payloadFull.owner_id === adminUid);

      // 🔬 Diagnóstico diferencial changedKeysOnlyAllowed vs allowedEstablishmentKeys()
      try {
        const EST_WHITELIST = ['name','nome','slug','telefone','phone','owner_id','endereco','address','location','descricao','description','photoURL','logo_url','banner_url','instagram','horario_funcionamento','politica_cancelamento','createdAt','profile_completed','setup_steps','settings','business_settings','minisite_settings','horario_inicio','horario_fim','dias_trabalho','professionalName','especialidades','aceita_cartao','aceita_pix','outras_formas_pagamento','tem_estacionamento','tem_wifi','publico_alvo','ambiente','plan','subscription','last_write_ts'];
        const allKeys = Object.keys(payloadFull);
        const badKeys = allKeys.filter(k => !EST_WHITELIST.includes(k));
        console.groupCollapsed('🔬 DIAGNÓSTICO ESTABLISHMENT RULES allowedEstablishmentKeys:');
        console.log('ALL KEYS:', allKeys);
        console.log('BAD KEYS (fora da whitelist, que causariam onlyAllowedKeys FALSE):', badKeys.length? badKeys : 'NENHUM ✅');
        if (badKeys.length) {
          console.error('🔥 CAMPOS FORA DA WHITELIST DE establishments → ESSA É A CAUSA RAIZ DO ERRO NO CREATE establishments!');
          console.error('→ Remova estes campos do buildEstablishmentPayload ou adicione na whitelist allowedEstablishmentKeys() das rules.');
        }
        console.groupEnd();
      } catch (e) { /* ignore */ }

      const estRef = await addDoc(
        collection(db, 'establishments'),
        payloadFull
      );
      console.log('%c✅ ESTABELECIMENTO CRIADO! id =',
        'color:#10b981;font-weight:bold', estRef.id);
      console.groupEnd();
      return estRef.id;
    } catch (errCreateEst) {
      console.group('%c❌ FALHA createAdminEstablishment:',
        'background:#7f1d1d;color:white;padding:4px 10px;border-radius:6px;font-weight:bold');
      console.error('Erro:', errCreateEst);
      console.error('Código:', errCreateEst?.code);
      console.error('Mensagem:', errCreateEst?.message);
      console.log('%c💡 Diagnóstico:', 'color:#fbbf24;font-weight:bold');
      if (/permission|insufficient/i.test(errCreateEst?.message || '')) {
        console.log('   → 99% de chance: RULES DE establishments NÃO FORAM DEPLOYADAS NO FIREBASE CONSOLE!');
        console.log('   → Ou: bug no buildEstablishmentPayload de modo que request.resource.data.owner_id !== adminUid');
        console.log('   → Ou: campo do payload que NÃO ESTÁ NA allowedEstablishmentKeys() whitelist (expandir grupo acima de diagnóstico).');
      }
      console.groupEnd();
      console.groupEnd();
      throw errCreateEst;
    }
  }, []);

  // Helper para verificar se um e-mail pertence a um profissional convidado
  const checkProfessionalInvite = useCallback(async (email) => {
    if (!email) return null;
    if (!db) return null; // failsafe Firebase não inicializado (ainda na tela de setup)
    const cleanEmail = email.trim().toLowerCase();
    console.log("Verificando convite para:", cleanEmail);
    
    try {
      // Tenta buscar pelo campo 'email'
      const q = query(
        collection(db, "professionals"),
        where("email", "==", cleanEmail),
        limit(2)
      );
      const querySnapshot = await getDocs(q);
      
      if (!querySnapshot.empty) {
        const profDoc = querySnapshot.docs[0];
        console.log("Convite encontrado (email):", profDoc.id, profDoc.data());
        return { id: profDoc.id, ...profDoc.data() };
      }

      // Fallback para e-mail com hífen (legado)
      const qLegacy = query(
        collection(db, "professionals"),
        where("e-mail", "==", cleanEmail),
        limit(2)
      );
      const querySnapshotLegacy = await getDocs(qLegacy);
      if (!querySnapshotLegacy.empty) {
        const profDoc = querySnapshotLegacy.docs[0];
        console.log("Convite encontrado (e-mail):", profDoc.id, profDoc.data());
        return { id: profDoc.id, ...profDoc.data() };
      }

      console.log("Nenhum convite encontrado para:", cleanEmail);
      return null;
    } catch (error) {
      console.error("Erro ao verificar convite de profissional:", error);
      return null;
    }
  }, []);

  /**
   * Bootstrap de perfil para usuário recém-autenticado sem documento em users/{uid}.
   * ORDEM ATÔMICA CORRIGIDA (evita establishment órfão + garante getUserData() !== null para Rules):
   *   1. Cria users/{uid} MÍNIMO (placeholder temporário) — Rules passam a ter getUserData() válido
   *   2. Verifica convite de profissional (agora Rules permitem leitura com documento existente)
   *   3. Cria estabelecimento se admin (usuário já existe como dono)
   *   4. ATUALIZA users/{uid} com papel final, establishment_id e professional_id
   */
  const diagnoseUserWhitelist = useCallback((payload) => {
    const USER_WHITELIST_HARD = [
      'uid','nome','email','tipo','estabelecimento_ids','establishment_id',
      'avatar_url','fcm_tokens','fcmTokens','pushEnabled',
      'createdAt','last_write_ts','telefone','owner_email',
      'requirePasswordChange','aceitou_lgpd_em','aceitou_lgpd_version',
      'professional_id','saved_establishments','last_establishment_slug',
      'photoURL','updatedAt','notification_preferences'
    ];
    const sentKeys = Object.keys(payload);
    const bad = sentKeys.filter(k => !USER_WHITELIST_HARD.includes(k));
    const missingMandatory = ['uid','nome','email','tipo','createdAt','last_write_ts']
      .filter(mk => !(mk in payload));
    return { sentKeys, bad, missingMandatory, ok: bad.length === 0 };
  }, []);

  const bootstrapNewUserProfile = useCallback(async (firebaseUser, role = 'cliente', options = {}) => {
    console.group('%c🚀 [bootstrapNewUserProfile] INICIADO',
      'background:#f59e0b;color:white;padding:4px 10px;border-radius:6px;font-weight:bold');
    console.log('firebaseUser:', {
      uid: firebaseUser.uid,
      email: firebaseUser.email,
      displayName: firebaseUser.displayName,
    });
    console.log('role solicitada:', role);

    const userRef = doc(db, 'users', firebaseUser.uid);
    const displayName = options.nome || firebaseUser.displayName || '';
    const email = (firebaseUser.email || options.email || '').trim().toLowerCase();
    const now = Timestamp.now();

    let finalRole = role;
    let establishmentId = null;
    let professionalId = null;

    console.log('%cPASSO 1A/4: setDoc(users) MÍNIMO',
      'color:#0ea5e9;font-weight:bold');
    try {
      const minimalPayload = {
        uid: firebaseUser.uid,
        nome: displayName || 'sem-nome',
        email,
        tipo: role,
        establishment_id: null,
        professional_id: null,
      };
      console.log('   → payload mínimo:', JSON.stringify(minimalPayload));
      console.log('   → auth.uid === doc.id?', firebaseUser.uid === userRef.id,
        `(${firebaseUser.uid} vs ${userRef.id})`);
      await setDoc(userRef, minimalPayload);
      console.log('%c✅ PASSO 1A OK! (write mínimo passou)',
        'color:#10b981;font-weight:bold');
    } catch (err1A) {
      console.group('%c❌ FALHA PASSO 1A (MÍNIMO) — Diagnóstico severo:',
        'background:#7f1d1d;color:white;padding:4px 10px;border-radius:6px;font-weight:bold');
      console.error('Erro:', err1A);
      console.error('Código:', err1A?.code);
      console.error('Mensagem:', err1A?.message);
      console.log('%c💡 Diagnóstico automático:', 'color:#fbbf24;font-weight:bold');
      if (/permission|insufficient/i.test(err1A?.message || '')) {
        console.log('   → 99% de chance: AS RULES NOVAS NÃO FORAM DEPLOYADAS NO FIREBASE.');
        console.log('   → Ou: existe um bug na condição isSignedIn()/request.auth.uid==userId.');
        console.log('   → AÇÃO OBRIGATÓRIA:');
        console.log('      1) Abra https://console.firebase.google.com');
        console.log('      2) Firestore Database → Regras');
        console.log('      3) Cole o conteúdo atualizado de firestore.rules');
        console.log('      4) Clique em PUBLICAR');
        console.log('      Ou CLI: firebase deploy --only firestore:rules');
      }
      console.groupEnd();
      console.groupEnd();
      throw err1A;
    }

    console.log('%cPASSO 1B/4: updateDoc(users) com TODOS os campos restantes + Timestamps',
      'color:#0ea5e9;font-weight:bold');
    try {
      const restPayload = {
        establishment_id: null,
        professional_id: null,
        telefone: options.telefone || '',
        photoURL: firebaseUser.photoURL || options.photoURL || '',
        createdAt: now,
        last_write_ts: now,
        aceitou_lgpd_em: now.toDate().toISOString(),
        aceitou_lgpd_version: 1,
      };
      const diag = diagnoseUserWhitelist({
        nome: displayName || 'sem-nome', email, tipo: role, ...restPayload
      });
      console.log('   → whitelist check (apenas payload novo):', diag);

      // 🔬 DIAGNÓSTICO DIFERENCIAL DA REGRA (onlyAllowedKeys vs changedKeysOnlyAllowed):
      // A antiga regra usava onlyAllowedKeys(request.resource.data, LISTA) que falhava se QUALQUER
      // campo existente no documento (incluindo campos legacy) NÃO estivesse na whitelist!
      // Vamos imprimir exatamente os campos que causariam a falha, se houver.
      try {
        const currentDocSnap = await getDoc(userRef);
        const currentData = currentDocSnap.exists() ? (currentDocSnap.data() || {}) : {};
        const currentKeys = Object.keys(currentData);
        const mergedKeys = Array.from(new Set([...currentKeys, ...Object.keys(restPayload)]));
        const mergedData = { ...currentData, ...restPayload };
        const RULES_WHITELIST_HARD = [
          'uid','nome','email','tipo','estabelecimento_ids','establishment_id',
          'avatar_url','fcm_tokens','fcmTokens','pushEnabled',
          'createdAt','last_write_ts','telefone','owner_email',
          'requirePasswordChange','aceitou_lgpd_em','aceitou_lgpd_version',
          'professional_id','saved_establishments','last_establishment_slug',
          'photoURL','updatedAt','notification_preferences'
        ];
        const onlyAllowedKeys_fail = mergedKeys.filter(k => !RULES_WHITELIST_HARD.includes(k));
        const changedKeysOnlyAllowed_fail = Object.keys(restPayload).filter(k => !RULES_WHITELIST_HARD.includes(k));

        // 🔬 DIAGNÓSTICO DA sensitiveUserFieldsUnchangedOrValidPromotion():
        // Mesma lógica da regra do Firestore, reproduzida aqui no cliente para printar o que daria erro!
        const _isString = (v) => typeof v === 'string';
        const oldTipo_raw = currentData.tipo;
        const newTipo_raw = mergedData.tipo;
        const oldEstab_raw = currentData.establishment_id;
        const newEstab_raw = mergedData.establishment_id;
        const oldTipo = _isString(oldTipo_raw) ? oldTipo_raw : null;
        const newTipo = _isString(newTipo_raw) ? newTipo_raw : null;
        const oldEstab = _isString(oldEstab_raw) ? oldEstab_raw : null;
        const newEstab = _isString(newEstab_raw) ? newEstab_raw : null;
        const sameTipo = oldTipo === newTipo;
        const sameEstab = oldEstab === newEstab;
        const sameFields = sameTipo && sameEstab;

        const _validPromotion_oldTipoCliente = oldTipo === 'cliente';
        const _validPromotion_newTipoAdmin = newTipo === 'admin';
        const _validPromotion_oldEstabNull = oldEstab === null;
        const _validPromotion_newEstabNotNull = newEstab !== null;
        // isOwnerOfEstablishment(newEstab) não conseguimos reproduzir client-side sem docId específico
        // mas já temos o suficiente para diagnóstico
        let validPromotion_preliminar = _validPromotion_oldTipoCliente
          && _validPromotion_newTipoAdmin
          && _validPromotion_oldEstabNull
          && _validPromotion_newEstabNotNull;
        let _ruleFinal = sameFields || validPromotion_preliminar;

        console.groupCollapsed('%c🔬 DIAGNÓSTICO DAS REGRAS (Causa Raiz do bloqueio antigo):',
          'background:#b45309;color:white;padding:3px 8px;border-radius:5px;font-weight:bold');
        console.log('   → current doc keys (após PASSO 1A):', currentKeys, '→ data=', currentData);
        console.log('   → merged keys final (após update) [que a regra antiga onlyAllowedKeys avaliava TUDO]:', mergedKeys);
        console.log('   → whitelist HARD da regra:', RULES_WHITELIST_HARD);
        console.log('%c   → onlyAllowedKeys (regra ANTIGA): campos FORA da whitelist (causavam PERMISSION DENIED):',
          onlyAllowedKeys_fail.length ? 'color:#ef4444;font-weight:bold' : 'color:#10b981;font-weight:bold',
          onlyAllowedKeys_fail.length ? onlyAllowedKeys_fail : '[] NENHUM (suspeita: só no bootstrap de user EXISTENTE com campos legacy)');
        console.log('%c   → changedKeysOnlyAllowed (regra NOVA): campos alterados FORA da whitelist:',
          changedKeysOnlyAllowed_fail.length ? 'color:#ef4444;font-weight:bold' : 'color:#10b981;font-weight:bold',
          changedKeysOnlyAllowed_fail.length ? changedKeysOnlyAllowed_fail : '[] NENHUM (✅ deve passar!)');

        console.groupCollapsed('   🔍 sensitiveUserFieldsUnchangedOrValidPromotion() DIAGNÓSTICO POR CONDIÇÕES:');
        console.log('      oldTipo (resource.data.tipo):', JSON.stringify(oldTipo_raw), '→ tratado como:', oldTipo, '(tipo isString='+_isString(oldTipo_raw)+')');
        console.log('      newTipo (request.resource.data.tipo):', JSON.stringify(newTipo_raw), '→ tratado como:', newTipo, '(tipo isString='+_isString(newTipo_raw)+')');
        console.log('      oldEstab (resource.data.establishment_id):', JSON.stringify(oldEstab_raw), '→ tratado como:', oldEstab, '(tipo isString='+_isString(oldEstab_raw)+')');
        console.log('      newEstab (request.resource.data.establishment_id):', JSON.stringify(newEstab_raw), '→ tratado como:', newEstab, '(tipo isString='+_isString(newEstab_raw)+')');
        console.log('      sameFields = (oldTipo===newTipo)['+sameTipo+'] && (oldEstab===newEstab)['+sameEstab+'] → result: '+sameFields);
        console.log('      validPromotion PRELIMINAR (sem isOwnerOfEstablishment):');
        console.log('         oldTipo === "cliente"?', _validPromotion_oldTipoCliente);
        console.log('         newTipo === "admin"?', _validPromotion_newTipoAdmin);
        console.log('         oldEstab === null?', _validPromotion_oldEstabNull);
        console.log('         newEstab !== null?', _validPromotion_newEstabNotNull);
        console.log('         → validPromotion preliminary:', validPromotion_preliminar,
          (validPromotion_preliminar ? ' (falta apenas isOwnerOfEstablishment(newEstab) ser true)' : ''));
        console.log('      🏁 RESULTADO ESPERADO DA FUNÇÃO NA REGRA:',
          _ruleFinal ? '✅ true (LIBERA)' : '❌ false (BLOQUEIA → Permission Denied)');
        if (!_ruleFinal) {
          console.error('⚠️  🔥 🔥 🔥 CONFIRMADO: Esta função retorna FALSE → por isso a regra original SEM o MODO DEBUG estaria BLOQUEANDO o update!');
        }
        console.groupEnd();

        console.log('   → 💡 Resumo do diagnóstico:');
        if (onlyAllowedKeys_fail.length) {
          console.log('   🔥 ORIGEM DO ERRO CONFIRMADA! A regra antiga ONLYALLOWEDKEYS bloqueava pois existiam campos no doc (merged) fora da whitelist:', onlyAllowedKeys_fail);
          console.log('      → CORREÇÃO APLICADA NAS RULES: trocamos para changedKeysOnlyAllowed que só verifica campos SENDO ALTERADOS agora.');
        } else {
          console.log('   ⚠️ Campos merged não mostram lixo agora. A falha antiga pode ter sido em USER EXISTENTE com campos legacy (ex: displayName, etc), ou bug de Timestamp tipo.');
        }
        if (changedKeysOnlyAllowed_fail.length === 0) {
          console.log('   ✅ changedKeysOnlyAllowed deve PASSAR SEM ERROS (todos os campos enviados são whitelistados).');
        }
        console.groupEnd();
      } catch (e) {
        console.warn('   ⚠️ Não foi possível rodar diagnóstico diferencial de regras (ignorar):', e);
      }

      if (!diag.ok) {
        console.warn('   ⚠️ CAMPOS FORA DA WHITELIST DETECTADOS:', diag.bad,
          '→ o update a seguir provavelmente seria bloqueado por onlyAllowedKeys na regra antiga.');
      }
      console.log('   → payload resto:', JSON.stringify(restPayload, null, 2));
      await updateDoc(userRef, restPayload);
      console.log('%c✅ PASSO 1B OK! (campos adicionais + Timestamps passaram)',
        'color:#10b981;font-weight:bold');
    } catch (err1B) {
      console.group('%c❌ FALHA PASSO 1B (COMPLETO) — Diagnóstico:',
        'background:#7f1d1d;color:white;padding:4px 10px;border-radius:6px;font-weight:bold');
      console.error('Erro:', err1B);
      console.error('Código:', err1B?.code);
      console.log('%c💡 Diagnóstico automático:', 'color:#fbbf24;font-weight:bold');
      if (/permission|insufficient/i.test(err1B?.message || '')) {
        console.log('   → PASSO 1A passou, 1B falhou → CAMPO INVÁLIDO NA WHITELIST.');
        console.log('   → Verifique a whitelist acima (bad[] não vazio? Ou regra onlyAllowedKeys está desatualizada no servidor).');
        console.log('   → SUSPEITA PRINCIPAL: Rules não deployadas (createdAt/last_write_ts não aceitos como Timestamp ou não na whitelist).');
      }
      console.groupEnd();
      console.groupEnd();
      throw err1B;
    }

    console.log('%cPASSO 2/4: checkProfessionalInvite()',
      'color:#0ea5e9;font-weight:bold');
    let professionalData = null;
    try {
      professionalData = await checkProfessionalInvite(email);
      console.log('%cResultado convite:', 'color:#0ea5e9;font-weight:bold',
        professionalData ? { id: professionalData.id, establishment_id: professionalData.establishment_id } : 'nenhum convite');
    } catch (err2) {
      console.group('%c⚠️ FALHA PASSO 2 (checkProfessionalInvite):',
        'background:#78350f;color:white;padding:4px 10px;border-radius:6px;font-weight:bold');
      console.error(err2);
      console.log('Continuando mesmo assim como role=admin (sem convite de profissional)...');
      console.groupEnd();
    }

    if (professionalData) {
      finalRole = 'staff';
      establishmentId = professionalData.establishment_id;
      professionalId = professionalData.id;
    } else if (role === 'admin') {
      console.log('%cPASSO 3/4: createAdminEstablishment()',
        'color:#0ea5e9;font-weight:bold');
      try {
        establishmentId = await createAdminEstablishment(firebaseUser.uid, {
          // Nome da proprietária e nome do negócio são dados diferentes.
          // Contas novas completam os dados públicos no onboarding.
          // O Firestore exige um nome técnico na criação do documento.
          // `setup_steps.info_basica` continua falso, então este valor nunca
          // substitui o nome comercial informado pela dona no onboarding.
          nome: options.nomeEstetica || 'Minha Estética',
          telefone: '',
          endereco: options.endereco || '',
          photoURL: firebaseUser.photoURL || '',
          slugBase: options.nomeEstetica
            ? undefined
            : `estetica-${firebaseUser.uid.slice(0, 6)}`
        });
        finalRole = 'admin';
        console.log('%c✅ PASSO 3/4: establishment criado',
          'color:#10b981;font-weight:bold', { establishmentId, finalRole });
      } catch (err3) {
        console.group('%c❌ FALHA PASSO 3 (createAdminEstablishment):',
          'background:#7f1d1d;color:white;padding:4px 10px;border-radius:6px;font-weight:bold');
        console.error(err3);
        console.groupEnd();
        console.groupEnd();
        throw err3;
      }
    } else {
      finalRole = 'cliente';
    }

    console.log('%cPASSO 4/4: ATUALIZA users/{uid} com valores finais (tipo+estab+prof)',
      'color:#0ea5e9;font-weight:bold');
    try {
      const finalData = {
        tipo: finalRole,
        establishment_id: establishmentId,
        professional_id: professionalId,
        last_write_ts: Timestamp.now(),
      };
      const diagFinal = diagnoseUserWhitelist({ nome: 'x', email:'x@x.com', tipo:'x', ...finalData });
      console.log('   → payload final:', finalData);
      console.log('   → whitelist check final campos novos:', diagFinal);
      await updateDoc(userRef, finalData);
      const userSnap = await getDoc(userRef);
      const userFinal = { uid: firebaseUser.uid, ...(userSnap.data() || {}) };
      console.log('%c🏁 [bootstrapNewUserProfile] FINALIZADO COM SUCESSO',
        'background:#10b981;color:white;padding:4px 10px;border-radius:6px;font-weight:bold',
        { tipo: userFinal.tipo, establishment_id: userFinal.establishment_id });
      console.groupEnd();
      return userFinal;
    } catch (err4) {
      console.group('%c❌ FALHA PASSO 4 (atualiza valores finais):',
        'background:#7f1d1d;color:white;padding:4px 10px;border-radius:6px;font-weight:bold');
      console.error(err4);
      console.groupEnd();
      console.groupEnd();
      throw err4;
    }
  }, [checkProfessionalInvite, createAdminEstablishment, diagnoseUserWhitelist]);

  const upgradeClienteToAdmin = useCallback(async (firebaseUser, existingData) => {
    const userRef = doc(db, 'users', firebaseUser.uid);
    const establishmentId = await createAdminEstablishment(firebaseUser.uid, {
      photoURL: firebaseUser.photoURL || existingData.photoURL || '',
      slugBase: `estetica-${firebaseUser.uid.slice(0, 6)}`
    });

    const updateData = {
      tipo: 'admin',
      establishment_id: establishmentId,
      last_write_ts: Timestamp.now()
    };

    await updateDoc(userRef, updateData);
    return { uid: firebaseUser.uid, ...existingData, ...updateData };
  }, [createAdminEstablishment]);

  const recoverAdminEstablishmentMissing = useCallback(async (uid, nomeFallback) => {
    console.group('%c🔧 [RECOVERY ENGINE] Iniciando recuperação (admin sem establishment_id)',
      'background:#7c3aed;color:white;padding:4px 12px;border-radius:8px;font-weight:bold');
    console.log('uid alvo:', uid);
    try {
      console.log('🔍 PASSO R1: buscando estabelecimento da própria conta...');
      const ownEstablishments = await getDocs(query(
        collection(db, 'establishments'),
        where('owner_id', '==', uid),
        limit(1)
      ));

      let establishmentId;
      let method;
      if (!ownEstablishments.empty) {
        establishmentId = ownEstablishments.docs[0].id;
        method = 'vinculado_existente';
      } else {
        console.warn('⚠️ Nenhum estabelecimento próprio encontrado. Vamos criar o primeiro agora.');
        establishmentId = await createAdminEstablishment(uid, {
          nome: nomeFallback || 'Minha Estética',
          telefone: '',
          endereco: '',
          slugBase: `estetica-${uid.slice(0, 6)}`,
        });
        method = 'criado_novo';
      }

      await updateDoc(doc(db, 'users', uid), {
        establishment_id: establishmentId,
        tipo: 'admin',
        last_write_ts: Timestamp.now(),
      });
      setUser(current => current ? { ...current, establishment_id: establishmentId, tipo: 'admin' } : current);
      console.log('%c✅ RECOVERY ENGINE SUCESSO: estabelecimento vinculado!',
        'color:#10b981;font-weight:bold');
      console.groupEnd();
      return { ok: true, method, establishment_id: establishmentId };
    } catch (error) {
      console.group('%c❌ RECOVERY ENGINE FALHOU:',
        'background:#7f1d1d;color:white;padding:3px 8px;border-radius:5px');
      console.error(error);
      console.error('Código:', error?.code);
      console.groupEnd();
      console.groupEnd();
      return { ok: false, error, code: error?.code };
    }
  }, [createAdminEstablishment]);

  useEffect(() => {
    let unsubscribeEst = () => {};
    let recoveryTimer = null;
    console.log('%c🏢 [useEffect establishment] RODOU',
      'background:#0ea5e9;color:white;padding:3px 8px;border-radius:5px;font-weight:bold');
    console.log('user?.establishment_id recebido:', user?.establishment_id);
    console.log('user?.tipo:', user?.tipo);
    console.log('user?.uid:', user?.uid);

    if (user?.establishment_id) {
      console.log('⏳ Assinando onSnapshot(establishments/%s)...', user.establishment_id);
      unsubscribeEst = onSnapshot(doc(db, 'establishments', user.establishment_id), (snap) => {
        if (snap.exists()) {
          const estData = normalizeEstablishmentData({ id: snap.id, ...snap.data() });
          console.log('%c✅ onSnapshot recebeu establishment válido:',
            'color:#10b981;font-weight:bold',
            { id: estData.id, nome: estData.nome || estData.name, profile_completed: estData.profile_completed, setup_steps_info_basica: estData.setup_steps?.info_basica });
          setEstablishment(estData);
        } else {
          console.warn('⚠️ onSnapshot(establishments/%s) não existe! user está com establishment_id apontando para documento inexistente (órfão).', user.establishment_id);
          setEstablishment(null);
        }
      }, (error) => {
        console.group('%c❌ ERRO na escuta do estabelecimento:',
          'background:#7f1d1d;color:white;padding:3px 8px;border-radius:5px;font-weight:bold');
        console.error(error);
        console.error('Código:', error?.code);
        console.error('Isso normalmente indica PERMISSION DENIED ou falha na regra /match establishments (leAdminOrStaff falhou!)');
        console.groupEnd();
        setEstablishment(null);
      });
    } else if (user && (user.tipo === 'admin' || user.tipo === 'staff') && user.uid) {
      console.warn('⚠️ user é admin/staff mas user.establishment_id está vazio! Esperando dados do user doc ainda não chegaram?');
      setEstablishment(null);
      console.log('⏰ Agendando RECOVERY ENGINE em 1.2s para auto-recuperar (evita múltiplas chamadas)...');
      recoveryTimer = setTimeout(async () => {
        await recoverAdminEstablishmentMissing(user.uid, user.nome || (user.displayName) || 'Minha Estética');
      }, 1200);
    } else {
      console.log('ℹ️ Sem establishment_id → limpando establishment (usuário cliente).');
      setEstablishment(null);
    }

    return () => {
      console.log('🧹 Limpando onSnapshot anterior de establishment');
      unsubscribeEst();
      if (recoveryTimer) clearTimeout(recoveryTimer);
    };
  }, [user, user?.establishment_id, user?.tipo, user?.uid, recoverAdminEstablishmentMissing]);

  const completeGoogleLogin = useCallback(async (firebaseUser, role = 'cliente') => {
    console.group('%c🔐 [completeGoogleLogin] INICIADO (role=%s)',
      'background:#7c3aed;color:white;padding:4px 14px;border-radius:6px;font-weight:bold',
      role);
    console.log('⏰ Criando Deferred Promise ANTES do signIn...');
    let resolveBootstrap = null;
    let rejectBootstrap = null;
    const bootstrapDeferred = new Promise((res, rej) => {
      resolveBootstrap = res;
      rejectBootstrap = rej;
    });
    profileBootstrapRef.current = bootstrapDeferred;
    console.log('✅ Deferred Promise salvo em profileBootstrapRef.current (antes do signIn!)');

    try {
      const result = { user: firebaseUser };
      console.log('✅ Retorno do Google recebido:', { uid: result.user.uid, email: result.user.email });
      const userRef = doc(db, 'users', result.user.uid);
      let userSnap;

      try {
        userSnap = await getDoc(userRef);
        console.log('📖 getDoc(users/{uid}) retornou:', { existe: userSnap.exists() });
      } catch (e) {
        console.warn('⚠️ getDoc(users/{uid}) falhou, tratando como não-existe:', e);
        userSnap = { exists: () => false };
      }

      const existingData = userSnap.exists() ? userSnap.data() : null;
      const profileWasInterrupted = userSnap.exists()
        && (!(existingData?.createdAt instanceof Timestamp) || !('last_write_ts' in existingData));

      if (!userSnap.exists() || profileWasInterrupted) {
        console.log(profileWasInterrupted
          ? '🔄 Perfil incompleto detectado: retomando bootstrapNewUserProfile...'
          : '🚨 Usuário NOVO: rodando bootstrapNewUserProfile...');
        try {
          const finalUser = await bootstrapNewUserProfile(result.user, role);
          console.log('✅ bootstrapNewUserProfile finalizado, resolvendo Deferred Promise');
          resolveBootstrap(finalUser);
          setUser(finalUser);
          console.groupEnd();
          return finalUser;
        } catch (err) {
          console.error('❌ bootstrapNewUserProfile FALHOU, rejeitando Deferred:', err);
          rejectBootstrap(err);
          throw err;
        } finally {
          profileBootstrapRef.current = null;
          console.log('🧹 profileBootstrapRef.current limpo para null');
        }
      }

      console.log('👤 Usuário EXISTENTE: resolvendo Deferred para null (sem bootstrap).');
      resolveBootstrap(null);
      profileBootstrapRef.current = null;

      const data = userSnap.data();
      if (role === 'admin' && data.tipo === 'cliente' && !data.establishment_id) {
        console.log('⭐ Upgrade cliente→admin detectado...');
        const finalUser = await upgradeClienteToAdmin(result.user, data);
        setUser(finalUser);
        console.groupEnd();
        return finalUser;
      }

      const finalUser = { uid: result.user.uid, ...data };
      setUser(finalUser);
      console.log('🏁 [loginWithGoogle] Finalizado (usuário existente):',
        { tipo: finalUser.tipo, establishment_id: finalUser.establishment_id });
      console.groupEnd();
      return finalUser;
    } catch (error) {
      if (rejectBootstrap) rejectBootstrap(error);
      profileBootstrapRef.current = null;
      console.error('❌ [completeGoogleLogin] ERRO GERAL:', error);
      console.groupEnd();
      throw error;
    }
  }, [bootstrapNewUserProfile, upgradeClienteToAdmin]);

  const loginWithGoogle = useCallback(async (role = 'cliente') => {
    setGoogleAuthError(null);
    const timeoutError = new Error('A janela do Google demorou demais para responder.');
    timeoutError.code = 'auth/popup-timeout';
    let timer;

    try {
      const result = await Promise.race([
        signInWithPopup(auth, googleProvider),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(timeoutError), 60000);
        }),
      ]);
      return await completeGoogleLogin(result.user, role);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }, [completeGoogleLogin]);

  useEffect(() => {
    let cancelled = false;

    const finishRedirectLogin = async () => {
      try {
        const result = await getRedirectResult(auth);
        if (!result || cancelled) return;

        const savedRole = sessionStorage.getItem('musa_google_auth_role') || 'cliente';
        await completeGoogleLogin(result.user, savedRole);
        setGoogleAuthError(null);
        sessionStorage.removeItem('musa_google_auth_error');
      } catch (error) {
        console.error('Erro no retorno do Google:', error);
        setGoogleAuthError(error?.code || 'auth/unknown');
        sessionStorage.setItem(
          'musa_google_last_role',
          sessionStorage.getItem('musa_google_auth_role') || 'cliente'
        );
        sessionStorage.setItem('musa_google_auth_error', error?.code || 'auth/unknown');
      } finally {
        sessionStorage.removeItem('musa_google_auth_pending');
        sessionStorage.removeItem('musa_google_auth_role');
      }
    };

    finishRedirectLogin();
    return () => { cancelled = true; };
  }, [completeGoogleLogin]);

  const signUpWithEmail = useCallback(async (email, password, nome, role = 'cliente', extraData = {}) => {
    let resolveBootstrap = null;
    let rejectBootstrap = null;
    const bootstrapDeferred = new Promise((res, rej) => {
      resolveBootstrap = res;
      rejectBootstrap = rej;
    });
    profileBootstrapRef.current = bootstrapDeferred;

    try {
      const result = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(result.user, { displayName: nome });

      try {
        const finalUser = await bootstrapNewUserProfile(result.user, role, {
          nome,
          email,
          telefone: extraData?.telefone || '',
          nomeEstetica: extraData.nomeEstetica || '',
          endereco: extraData.endereco || ''
        });
        resolveBootstrap(finalUser);
        setUser(finalUser);
        return result.user;
      } catch (err) {
        rejectBootstrap(err);
        throw err;
      } finally {
        profileBootstrapRef.current = null;
      }
    } catch (error) {
      if (rejectBootstrap) rejectBootstrap(error);
      profileBootstrapRef.current = null;
      console.error("Erro detalhado no cadastro:", error);
      throw error;
    }
  }, [bootstrapNewUserProfile]);

  const signInWithEmail = useCallback(async (email, password, role = 'cliente') => {
    try {
      const result = await signInWithEmailAndPassword(auth, email, password);

      if (role === 'admin') {
        const userRef = doc(db, 'users', result.user.uid);
        const userSnap = await getDoc(userRef);

        if (userSnap.exists()) {
          const data = userSnap.data();

          if (data.tipo === 'cliente' && !data.establishment_id) {
            const finalUser = await upgradeClienteToAdmin(result.user, data);
            setUser(finalUser);
          }
        }
      }

      return result.user;
    } catch (error) {
      console.error("Erro ao fazer login:", error);
      throw error;
    }
  }, [upgradeClienteToAdmin]);

  const resetPassword = useCallback((email) => {
    return sendPasswordResetEmail(auth, email);
  }, []);

  const logout = useCallback(() => signOut(auth), []);

  const updateUserPassword = useCallback(async (newPassword, currentPassword) => {
    if (!auth.currentUser) throw new Error("Usuário não autenticado");
    
    // Se fornecer a senha atual, tenta reautenticar antes de trocar
    if (currentPassword) {
      const credentials = EmailAuthProvider.credential(auth.currentUser.email, currentPassword);
      await reauthenticateWithCredential(auth.currentUser, credentials);
    }
    
    await updatePassword(auth.currentUser, newPassword);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      try {
        console.group('%c🔔 [onAuthStateChanged] DISPARADO',
          'background:#0284c7;color:white;padding:4px 10px;border-radius:6px;font-weight:bold');
        console.log('firebaseUser:', firebaseUser ? {
          uid: firebaseUser.uid, email: firebaseUser.email, anon: firebaseUser.isAnonymous
        } : 'null (deslogado)');
        console.log('profileBootstrapRef.current neste momento:',
          profileBootstrapRef.current ? '✅ EXISTE (Promise pendente) — VOU aguardar!' : 'null — não há bootstrap em curso');

        if (firebaseUser) {
          const userRef = doc(db, 'users', firebaseUser.uid);
          let userSnap;

          try {
            console.log('⏳ Tentando getDoc(users/{uid})...');
            userSnap = await getDoc(userRef);
            console.log('📖 getDoc(users/{uid}) resultado:', { existe: userSnap.exists() });
          } catch (error) {
            console.warn("Erro ao buscar documento do usuário (possivelmente offline):", error);
            setUser({
              uid: firebaseUser.uid,
              nome: firebaseUser.displayName,
              email: firebaseUser.email,
              tipo: 'cliente',
              photoURL: firebaseUser.photoURL,
              isOffline: true
            });
            setLoading(false);
            console.groupEnd();
            return;
          }

          if (!userSnap.exists() && profileBootstrapRef.current) {
            console.log('⏸️  user doc NÃO existe + Ref promise pendente! await profileBootstrapRef.current...');
            try {
              const bootstrapResult = await profileBootstrapRef.current;
              console.log('✅ bootstrap resolvido via Ref:', bootstrapResult);
              if (bootstrapResult) {
                setUser(bootstrapResult);
                setLoading(false);
                console.groupEnd();
                return;
              }
              userSnap = await getDoc(userRef);
              console.log('📖 getDoc(users/{uid}) após bootstrap:', { existe: userSnap.exists() });
            } catch (bootstrapErr) {
              console.error("Erro aguardando bootstrap de perfil:", bootstrapErr);
            }
          } else if (!userSnap.exists()) {
            console.log('⚠️  user doc NÃO existe, mas Ref = null. setUser com _profilePending=true (estado fallback temporário).');
          }

          if (userSnap.exists()) {
            const rawData = userSnap.data();
            const data = { ...rawData };
            if (!(data.createdAt instanceof Timestamp) && typeof data.createdAt === 'string') {
              try {
                data.createdAt = Timestamp.fromDate(new Date(data.createdAt));
              } catch { /* ignora */ }
            }
            console.log('✅ User doc existe. setUser com:', {
              tipo: data.tipo,
              establishment_id: data.establishment_id,
              createdAt_instanceof_Timestamp: data.createdAt instanceof Timestamp,
            });
            setUser({ uid: firebaseUser.uid, ...data });
          } else {
            setUser({
              uid: firebaseUser.uid,
              nome: firebaseUser.displayName || '',
              email: firebaseUser.email || '',
              tipo: 'cliente',
              photoURL: firebaseUser.photoURL || '',
              _profilePending: true
            });
            console.log('✅ setUser fallback (_profilePending=true) concluído');
          }
        } else {
          console.log('🚪 Deslogado. setUser(null)');
          setUser(null);
        }
      } catch (error) {
        console.error("Erro no onAuthStateChanged:", error);
      } finally {
        setLoading(false);
        console.log('🧹 setLoading(false) — UI liberada para renderizar');
        console.groupEnd();
      }
    });
    return unsubscribe;
  }, []);

  const changePassword = useCallback(async (newPassword) => {
    if (!auth.currentUser) throw new Error("Usuário não autenticado");
    
    // Importante: para trocar senha, o Firebase exige reautenticação se o login for antigo.
    // Como aqui é o primeiro acesso, o login é recente, então deve funcionar direto.
    await updatePassword(auth.currentUser, newPassword);
    
    // Se for staff, precisamos atualizar o Firestore também
    if (user?.tipo === 'staff' && user?.professional_id) {
      await completeProfessionalFirstAccess(user.uid, user.professional_id, newPassword);
      
      // Atualiza o estado local do usuário
      setUser(prev => ({ ...prev, requirePasswordChange: false }));
    } else {
      // Para outros tipos de usuários, apenas remove a flag se existir
      const userRef = doc(db, 'users', user.uid);
      await updateDoc(userRef, {
        requirePasswordChange: false,
        last_write_ts: Timestamp.now()
      });
      setUser(prev => ({ ...prev, requirePasswordChange: false }));
    }
  }, [user]);

  const value = useMemo(() => ({
    user,
    setUser,
    establishment,
    loading,
    loginWithGoogle,
    signUpWithEmail,
    signInWithEmail,
    logout,
    updateUserPassword,
    resetPassword,
    changePassword,
    firebaseBootstrapMissingKeys,
    firebaseBootstrapHealthy,
    authFailsafe,
    googleAuthError,
    recoverAdminEstablishmentMissing
  }), [user, establishment, loading, loginWithGoogle, signUpWithEmail, signInWithEmail, logout, updateUserPassword, resetPassword, changePassword, googleAuthError, recoverAdminEstablishmentMissing]);

  if (!firebaseBootstrapHealthy) {
    return <FirebaseConfigMissingScreen />;
  }

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
