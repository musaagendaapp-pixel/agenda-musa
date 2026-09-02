import { useState } from 'react';
import { Bell, BellOff, CalendarClock, Megaphone, RefreshCw } from 'lucide-react';
import { updateUserDoc } from '../services/firebase';
import { requestNotificationPermission } from '../services/notificationService';

const DEFAULT_PREFERENCES = {
  reminders: true,
  appointment_updates: true,
  promotions: false,
};

const permissionState = () => {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try { return Notification.permission; } catch (_e) { return 'unsupported'; }
};

const STATUS = {
  granted: { label: 'Ativadas neste dispositivo', tone: 'bg-emerald-50 text-emerald-700' },
  denied: { label: 'Bloqueadas pelo navegador', tone: 'bg-amber-50 text-amber-700' },
  default: { label: 'Ainda não ativadas', tone: 'bg-slate-100 text-slate-600' },
  unsupported: { label: 'Não disponíveis neste dispositivo', tone: 'bg-slate-100 text-slate-500' },
};

export default function NotificationPreferences({ user, variant = 'admin' }) {
  const [permission, setPermission] = useState(permissionState);
  const [preferences, setPreferences] = useState({
    ...DEFAULT_PREFERENCES,
    ...(user?.notification_preferences || {}),
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  if (!user?.uid) return null;

  const savePreferences = async (next, extra = {}) => {
    setPreferences(next);
    setSaving(true);
    setMessage('');
    try {
      await updateUserDoc(user.uid, { notification_preferences: next, ...extra });
      setMessage('Preferências salvas.');
    } catch (error) {
      console.error('Erro ao salvar preferências de notificação:', error);
      setMessage('Não foi possível salvar. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const handleEnable = async () => {
    setSaving(true);
    setMessage('');
    const token = await requestNotificationPermission(user.uid);
    const nextPermission = permissionState();
    const pushReady = nextPermission === 'granted' && Boolean(token);
    setPermission(nextPermission);
    try {
      await updateUserDoc(user.uid, {
        notification_preferences: preferences,
        pushEnabled: pushReady,
      });
      if (pushReady) setMessage('Notificações e som ativados neste dispositivo.');
      else if (nextPermission === 'granted') setMessage('A permissão foi concedida, mas não foi possível cadastrar este dispositivo. Atualize o Musa e tente novamente.');
      else if (nextPermission === 'denied') setMessage('Libere as notificações nas configurações do navegador ou celular.');
      else setMessage('Este dispositivo não conseguiu ativar notificações.');
    } catch (error) {
      console.error('Erro ao atualizar notificações:', error);
      setMessage('Não foi possível concluir a ativação.');
    } finally {
      setSaving(false);
    }
  };

  const handleDisable = () => savePreferences(preferences, { pushEnabled: false });
  const status = STATUS[permission] || STATUS.unsupported;
  const clientStyle = variant === 'client';
  const embedded = variant === 'embedded';
  const items = [
    { key: 'reminders', title: 'Lembretes de agendamentos', description: 'Avisos antes do horário marcado.', icon: CalendarClock },
    { key: 'appointment_updates', title: 'Alterações e cancelamentos', description: 'Mudanças importantes nos seus horários.', icon: RefreshCw },
    { key: 'promotions', title: 'Promoções e novidades', description: 'Ofertas e novidades das suas estéticas.', icon: Megaphone },
  ];

  return (
    <section className={clientStyle
      ? 'rounded-[2.5rem] border-2 border-slate-950 bg-white p-6 shadow-xl shadow-slate-200 sm:p-8'
      : embedded
        ? 'px-6 pb-8 sm:px-8'
        : 'rounded-[2.5rem] border border-pink-100 bg-white p-6 shadow-sm sm:p-8'}>
      <div className={`flex items-start gap-4 ${embedded ? 'justify-end' : 'justify-between'}`}>
        {!embedded && (
          <div className="flex items-center gap-3">
            <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${clientStyle ? 'bg-slate-950 text-pink-400' : 'bg-pink-100 text-pink-600'}`}>
              {permission === 'granted' ? <Bell size={20} /> : <BellOff size={20} />}
            </div>
            <div>
              <h2 className="font-black text-slate-900">Notificações</h2>
              <p className="text-xs font-medium text-slate-500">Escolha o que deseja receber.</p>
            </div>
          </div>
        )}
        <span className={`rounded-full px-3 py-1 text-right text-[9px] font-black uppercase tracking-wide ${status.tone}`}>{status.label}</span>
      </div>

      <div className="mt-6 space-y-3">
        {items.map(({ key, title, description, icon: Icon }) => (
          <div key={key} className="flex items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50/60 p-3.5">
            <Icon size={18} className="shrink-0 text-pink-500" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-800">{title}</p>
              <p className="text-[11px] text-slate-400">{description}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={preferences[key]}
              aria-label={title}
              disabled={saving}
              onClick={() => savePreferences({ ...preferences, [key]: !preferences[key] })}
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${preferences[key] ? 'bg-pink-600' : 'bg-slate-200'}`}
            >
              <span className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${preferences[key] ? 'translate-x-5' : 'translate-x-0'}`} />
            </button>
          </div>
        ))}
      </div>

      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        {permission === 'default' && (
          <button type="button" disabled={saving} onClick={handleEnable} className="flex-1 rounded-2xl bg-pink-600 px-4 py-3 text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-50">
            Ativar neste dispositivo
          </button>
        )}
        {permission === 'granted' && (
          <button type="button" disabled={saving} onClick={handleDisable} className="flex-1 rounded-2xl bg-slate-100 px-4 py-3 text-[10px] font-black uppercase tracking-widest text-slate-600 disabled:opacity-50">
            Pausar notificações
          </button>
        )}
      </div>
      {permission === 'denied' && (
        <div className="mt-3 rounded-2xl bg-amber-50 p-3 text-xs font-medium leading-relaxed text-amber-800">
          <p className="font-bold">As notificações foram bloqueadas neste dispositivo.</p>
          <p className="mt-1">No Chrome ou Android, toque no cadeado ao lado do endereço e permita “Notificações”. No iPhone, abra Ajustes → Notificações → Musa Agenda. Depois, volte e atualize esta tela.</p>
        </div>
      )}
      {permission === 'unsupported' && <p className="mt-3 text-xs font-medium text-slate-400">Você ainda pode definir suas preferências; a ativação ficará disponível em um dispositivo compatível.</p>}
      {message && <p className="mt-3 text-xs font-bold text-slate-500">{message}</p>}
    </section>
  );
}
