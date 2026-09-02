import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Calendar, Clock, Crown, Save } from 'lucide-react';
import WeeklyAvailabilityEditor from '../../settings/WeeklyAvailabilityEditor';
import AvailabilityCalendar from '../../settings/AvailabilityCalendar';
import { db } from '../../../../services/firebase';
import { doc, updateDoc } from 'firebase/firestore';

const HorariosSection = ({
  showWeeklyEditor,
  showIntervalEditor,
  setShowWeeklyEditor,
  setShowIntervalEditor,
  establishment,
  userPlan = 'bronze',
  setView,
  tempInterval,
  setTempInterval,
  handleSaveInterval,
  isSavingInterval,
}) => {
  const [advanceDays, setAdvanceDays] = useState(60);
  const [monthlyLimit, setMonthlyLimit] = useState(5);
  const [savingProtection, setSavingProtection] = useState(false);
  const [protectionSaved, setProtectionSaved] = useState(false);
  const [showBookingRules, setShowBookingRules] = useState(false);
  const isProfessionalOrVip = userPlan === 'silver' || userPlan === 'gold';
  const isVip = userPlan === 'gold';

  useEffect(() => {
    setAdvanceDays(Number(establishment?.settings?.booking_advance_days || 60));
    const savedLimit = Number(establishment?.settings?.client_monthly_booking_limit ?? 5);
    const visibleLimit = userPlan === 'gold'
      ? savedLimit
      : userPlan === 'silver'
        ? (savedLimit === 0 || savedLimit > 10 ? 10 : savedLimit)
        : 5;
    setMonthlyLimit(visibleLimit);
  }, [establishment?.settings?.booking_advance_days, establishment?.settings?.client_monthly_booking_limit, userPlan]);

  const saveBookingProtection = async () => {
    if (!establishment?.id) return;
    const allowedMonthlyLimit = isVip
      ? Number(monthlyLimit)
      : isProfessionalOrVip
        ? Math.min(Number(monthlyLimit) || 10, 10)
        : 5;
    try {
      setSavingProtection(true);
      await updateDoc(doc(db, 'establishments', establishment.id), {
        'settings.booking_advance_days': Number(advanceDays),
        'settings.client_monthly_booking_limit': allowedMonthlyLimit,
      });
      setMonthlyLimit(allowedMonthlyLimit);
      setProtectionSaved(true);
      setTimeout(() => setProtectionSaved(false), 2500);
    } finally {
      setSavingProtection(false);
    }
  };

  return (
    <div className="animate-in fade-in slide-in-from-right-4 duration-500 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-black text-gray-900 tracking-tight">Gerenciar Horários</h2>
          <p className="text-gray-500 font-medium">Controle sua agenda semanal e bloqueios pontuais.</p>
        </div>
        <div className="flex flex-col gap-2">
          <button
            onClick={() => {
              setShowWeeklyEditor(!showWeeklyEditor);
              setShowIntervalEditor(false);
              setShowBookingRules(false);
            }}
            className={`flex items-center justify-center gap-2 px-6 py-3 rounded-2xl font-bold transition-all shadow-sm ${
              showWeeklyEditor
                ? 'bg-slate-900 text-white shadow-slate-200'
                : 'bg-white border-2 border-pink-100 text-pink-600 hover:bg-pink-50 shadow-pink-100'
            }`}
          >
            <Calendar size={20} />
            <span>{showWeeklyEditor ? 'Voltar para Calendário' : 'Escala Semanal'}</span>
          </button>

          {!showWeeklyEditor && (
            <button
              onClick={() => {
                setShowIntervalEditor(!showIntervalEditor);
                setShowWeeklyEditor(false);
                setShowBookingRules(false);
              }}
              className={`flex items-center justify-center gap-2 px-6 py-3 rounded-2xl font-bold transition-all shadow-sm ${
                showIntervalEditor
                  ? 'bg-slate-900 text-white shadow-slate-200'
                  : 'bg-white border-2 border-indigo-100 text-indigo-600 hover:bg-indigo-50 shadow-indigo-100'
              }`}
            >
              <Clock size={20} />
              <span>{showIntervalEditor ? 'Voltar para Calendário' : 'Grade de Horários'}</span>
            </button>
          )}

          {!showWeeklyEditor && !showIntervalEditor && (
            <button
              onClick={() => setShowBookingRules(!showBookingRules)}
              className={`flex items-center justify-center gap-2 px-6 py-3 rounded-2xl font-bold transition-all shadow-sm ${
                showBookingRules
                  ? 'bg-slate-900 text-white shadow-slate-200'
                  : 'bg-white border-2 border-violet-100 text-violet-600 hover:bg-violet-50 shadow-violet-100'
              }`}
            >
              <Calendar size={20} />
              <span>{showBookingRules ? 'Voltar para Calendário' : 'Regras de Agendamento'}</span>
            </button>
          )}
        </div>
      </div>

      {showBookingRules && (
      <div className="rounded-[2.5rem] border border-violet-100 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-violet-50 text-violet-600">
            <Calendar size={23} />
          </div>
          <div>
            <h3 className="text-xl font-black text-slate-900">Regras do agendamento online</h3>
            <p className="mt-1 text-sm font-medium text-slate-500">Proteja a agenda contra reservas em excesso e datas muito distantes.</p>
          </div>
        </div>

        <div className="mt-7 grid gap-5 md:grid-cols-2">
          <label className="space-y-2">
            <span className="text-xs font-black uppercase tracking-widest text-slate-500">Agenda disponível por</span>
            <select value={advanceDays} onChange={(event) => setAdvanceDays(Number(event.target.value))} className="w-full rounded-2xl border-2 border-slate-100 bg-slate-50 px-4 py-4 text-sm font-bold text-slate-700 outline-none focus:border-violet-300">
              <option value={30}>30 dias</option>
              <option value={60}>60 dias — recomendado</option>
              <option value={90}>90 dias</option>
              <option value={180}>6 meses</option>
              <option value={365}>12 meses</option>
            </select>
          </label>

          <label className="space-y-2">
            <span className="text-xs font-black uppercase tracking-widest text-slate-500">Limite mensal por cliente</span>
            <select value={monthlyLimit} onChange={(event) => setMonthlyLimit(Number(event.target.value))} className="w-full rounded-2xl border-2 border-slate-100 bg-slate-50 px-4 py-4 text-sm font-bold text-slate-700 outline-none focus:border-violet-300">
              <option value={5}>5 agendamentos ao mês — padrão</option>
              <option value={10} disabled={!isProfessionalOrVip}>10 agendamentos ao mês{!isProfessionalOrVip ? ' — Profissional' : ''}</option>
              <option value={0} disabled={!isVip}>Ilimitado ao mês — Premium VIP</option>
            </select>
          </label>
        </div>

        {!isVip && (
          <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Crown className="mt-0.5 shrink-0 text-amber-600" size={19} />
              <p className="text-xs font-semibold leading-relaxed">
                O limite ilimitado por cliente é exclusivo do Premium VIP. As proteções diárias continuam ativas em todos os planos.
              </p>
            </div>
            <button type="button" onClick={() => setView?.('assinatura')} className="shrink-0 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-black uppercase tracking-wide text-white hover:bg-amber-700">
              Ver Premium VIP
            </button>
          </div>
        )}

        <div className="mt-5 rounded-2xl border border-violet-100 bg-violet-50/60 p-4 text-xs font-medium leading-relaxed text-violet-800">
          Todas as opções mantêm o limite de 3 reservas por dia e exigem 2 minutos entre dois agendamentos da mesma cliente.
        </div>

        <button onClick={saveBookingProtection} disabled={savingProtection} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-violet-600 px-5 py-4 text-xs font-black uppercase tracking-widest text-white transition-colors hover:bg-violet-700 disabled:opacity-50">
          <Save size={17} />
          {savingProtection ? 'Salvando...' : protectionSaved ? 'Salvo!' : 'Salvar regras de agendamento'}
        </button>
      </div>
      )}

      <AnimatePresence mode="wait">
        {showWeeklyEditor ? (
          <motion.div
            key="weekly"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="bg-white p-6 sm:p-8 rounded-[2.5rem] sm:rounded-[3rem] border border-pink-100 shadow-sm"
          >
            <WeeklyAvailabilityEditor
              establishment={establishment}
              onSave={() => setShowWeeklyEditor(false)}
            />
          </motion.div>
        ) : showIntervalEditor ? (
          <motion.div
            key="interval"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="bg-white p-6 sm:p-8 rounded-[2.5rem] sm:rounded-[3rem] border border-indigo-100 shadow-sm"
          >
            <div className="flex items-center gap-4 mb-8">
              <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center shrink-0">
                <Clock size={24} />
              </div>
              <div>
                <h3 className="text-xl font-bold text-gray-800">Intervalo de Agendamento</h3>
                <p className="text-sm text-gray-500">
                  Defina de quanto em quanto tempo novos horários podem começar.
                </p>
              </div>
            </div>

            <div className="space-y-8">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {[15, 30, 45, 60].map(interval => (
                  <button
                    key={interval}
                    onClick={() => setTempInterval(interval)}
                    className={`p-6 rounded-[2rem] border-2 transition-all flex flex-col items-center gap-2 ${
                      tempInterval === interval
                        ? 'bg-indigo-600 border-indigo-600 text-white shadow-xl scale-[1.02]'
                        : 'bg-gray-50 border-transparent text-gray-500 hover:bg-white hover:border-indigo-200'
                    }`}
                  >
                    <span className="text-3xl font-black">{interval}</span>
                    <span className="text-[10px] font-black uppercase tracking-widest opacity-80">
                      minutos
                    </span>
                  </button>
                ))}
              </div>

              <div className="p-6 bg-indigo-50/50 rounded-3xl border border-indigo-100">
                <p className="text-xs text-indigo-700 font-medium leading-relaxed">
                  <strong>Dica:</strong> Se você escolher 15 minutos, suas clientes terão opções como 08:00,
                  08:15, 08:30. Se escolher 60 minutos, as opções serão apenas em horas cheias (08:00, 09:00, etc).
                </p>
              </div>

              <button
                onClick={handleSaveInterval}
                disabled={isSavingInterval || tempInterval === establishment?.settings?.slot_interval}
                className="w-full flex items-center justify-center gap-3 p-5 bg-slate-950 text-white rounded-[2rem] font-black uppercase tracking-widest text-[10px] hover:bg-slate-800 transition-all disabled:opacity-50 shadow-lg shadow-slate-100"
              >
                {isSavingInterval ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white animate-spin rounded-full" />
                ) : (
                  <Save size={18} />
                )}
                {isSavingInterval ? 'Salvando...' : 'Salvar Configuração de Grade'}
              </button>
            </div>
          </motion.div>
        ) : showBookingRules ? null : (
          <motion.div
            key="calendar"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="bg-white p-6 sm:p-8 rounded-[2.5rem] sm:rounded-[3rem] border border-pink-100 shadow-sm"
          >
            <AvailabilityCalendar establishment={establishment} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default HorariosSection;
