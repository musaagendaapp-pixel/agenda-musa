import { useState } from 'react';
import { Store, Phone, ArrowRight, Sparkles, CheckCircle2 } from 'lucide-react';
import { doc, updateDoc, Timestamp } from 'firebase/firestore';
import { motion } from 'framer-motion';
import { db } from '../../../services/firebase';
import { generateUniqueSlug } from '../../../services/establishmentService';
import { maskPhone, validatePhone } from '../../../utils/formatters';

export default function BusinessInfoStep({ establishment, onComplete }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [formData, setFormData] = useState({
    nome: establishment?.setup_steps?.info_basica ? (establishment?.nome || '') : '',
    telefone: establishment?.setup_steps?.info_basica ? (establishment?.telefone || '') : ''
  });

  const handleSave = async (event) => {
    event.preventDefault();
    setError('');
    const nome = formData.nome.trim();

    if (!nome) {
      setError('Digite o nome da sua estética.');
      return;
    }
    if (!validatePhone(formData.telefone)) {
      setError('Digite um WhatsApp comercial válido com DDD.');
      return;
    }

    setLoading(true);
    try {
      const uniqueSlug = await generateUniqueSlug(nome);
      await updateDoc(doc(db, 'establishments', establishment.id), {
        nome,
        name: nome,
        slug: uniqueSlug,
        telefone: formData.telefone,
        phone: formData.telefone,
        'setup_steps.info_basica': true,
        last_write_ts: Timestamp.now()
      });
      onComplete?.();
    } catch (saveError) {
      console.error('Erro ao salvar dados da estética:', saveError);
      setError('Não foi possível salvar agora. Confira sua conexão e tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-lg space-y-7 px-4 py-5 sm:py-7">
      <div className="text-center">
        <motion.div
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-pink-600 text-white shadow-lg shadow-pink-200"
        >
          <Sparkles size={30} />
        </motion.div>
        <p className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-pink-600">Etapa 1 de 5</p>
        <h1 className="text-2xl font-black tracking-tight text-gray-900 sm:text-3xl">Dados da sua estética</h1>
        <p className="mx-auto mt-2 max-w-sm text-sm font-medium leading-relaxed text-gray-500">
          Essas informações aparecerão para suas clientes no minisite.
        </p>
      </div>

      <motion.form
        initial={{ y: 10, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        onSubmit={handleSave}
        className="space-y-5"
      >
        {error && (
          <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-center text-sm font-semibold text-red-600">
            {error}
          </div>
        )}

        <div className="space-y-2">
          <label htmlFor="business-name" className="ml-2 text-[10px] font-black uppercase tracking-widest text-pink-600 sm:text-xs">Nome da estética</label>
          <div className="relative">
            <Store className="absolute left-4 top-1/2 -translate-y-1/2 text-pink-400" size={18} />
            <input
              id="business-name"
              type="text"
              required
              autoFocus
              autoComplete="organization"
              placeholder="Ex.: Studio Bella"
              value={formData.nome}
              onChange={(event) => setFormData(current => ({ ...current, nome: event.target.value }))}
              className="w-full rounded-2xl border-2 border-pink-50 bg-pink-50/30 py-4 pl-11 pr-4 text-sm font-bold text-gray-800 outline-none transition-all focus:border-pink-300 focus:bg-white sm:py-5 sm:text-base"
            />
          </div>
          <p className="ml-2 text-[10px] font-medium text-gray-400">Você poderá alterar esse nome depois nas configurações.</p>
        </div>

        <div className="space-y-2">
          <label htmlFor="business-phone" className="ml-2 text-[10px] font-black uppercase tracking-widest text-pink-600 sm:text-xs">WhatsApp comercial</label>
          <div className="relative">
            <Phone className="absolute left-4 top-1/2 -translate-y-1/2 text-pink-400" size={18} />
            <input
              id="business-phone"
              type="tel"
              required
              inputMode="tel"
              autoComplete="tel"
              placeholder="(00) 00000-0000"
              value={formData.telefone}
              onChange={(event) => setFormData(current => ({ ...current, telefone: maskPhone(event.target.value) }))}
              className="w-full rounded-2xl border-2 border-pink-50 bg-pink-50/30 py-4 pl-11 pr-4 text-sm font-bold text-gray-800 outline-none transition-all focus:border-pink-300 focus:bg-white sm:py-5 sm:text-base"
            />
          </div>
          <p className="ml-2 text-[10px] font-medium text-gray-400">Pode ser diferente do seu número pessoal.</p>
        </div>

        <div className="flex items-start gap-3 rounded-2xl border border-green-100 bg-green-50/70 p-4">
          <CheckCircle2 className="mt-0.5 shrink-0 text-green-600" size={18} />
          <p className="text-xs font-semibold leading-relaxed text-green-800">
            Depois, vamos cadastrar seu primeiro serviço e seus horários de atendimento.
          </p>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="flex w-full items-center justify-center gap-3 rounded-2xl bg-slate-950 p-4 text-sm font-bold text-white shadow-lg shadow-slate-200 transition-all hover:bg-slate-800 active:scale-[0.98] disabled:opacity-50 sm:p-5 sm:text-base"
        >
          {loading ? (
            <><span className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" /> Salvando...</>
          ) : (
            <>Continuar <ArrowRight size={18} /></>
          )}
        </button>
      </motion.form>
    </div>
  );
}
