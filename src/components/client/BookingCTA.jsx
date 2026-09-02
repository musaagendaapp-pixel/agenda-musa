import { ArrowRight, CalendarHeart } from 'lucide-react';

export default function BookingCTA({ onClick, serviceName, label, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-pink-600 via-rose-500 to-amber-400 px-6 py-4 text-sm font-bold text-white shadow-2xl shadow-pink-300/50 transition-all hover:-translate-y-0.5 hover:shadow-pink-300/70 focus:outline-none focus:ring-4 focus:ring-pink-200 ${className}`}
    >
      <CalendarHeart size={18} />
      <span>{label || (serviceName ? `Agendar ${serviceName}` : 'Agendar horário')}</span>
      <ArrowRight size={16} />
    </button>
  );
}
