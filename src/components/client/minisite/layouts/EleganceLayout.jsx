import { Sparkles, MapPin, Clock3, Scissors } from 'lucide-react';
import { motion } from 'framer-motion';
import { getWhatsAppUrl, getInstagramUrl } from '../../../../services/establishmentService';
import BookingCTA from '../../BookingCTA';
import InstagramLink from '../../InstagramLink';
import WhatsAppButton from '../../WhatsAppButton';

function formatDuration(min) {
  if (!min) return null;
  const mins = Number(min) || 0;
  if (mins < 1) return null;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}min`;
}

function formatCurrency(v) {
  const n = Number(v) || 0;
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export default function EleganceLayout({
  establishment,
  onBookClick,
  settings,
  palette,
  services = []
}) {
  const bannerUrl = settings?.bannerUrl || establishment.banner_url;
  const description = settings?.bioText || establishment.descricao || 'Experiência premium em estética avançada.';
  const safePalette = palette || {
    gradient: 'from-rose-200 via-pink-200 to-fuchsia-200',
    accent: 'text-pink-700',
    button: 'bg-pink-600 hover:bg-pink-700 text-white'
  };

  const enderecoCurto = (() => {
    const e = establishment.endereco;
    if (!e) return 'Endereço disponível no perfil';
    if (typeof e === 'string') return e.split(',')[0] || e;
    const parts = [e.cidade, e.uf].filter(Boolean);
    if (e.bairro) parts.unshift(e.bairro);
    return parts.join(' • ') || 'Endereço disponível';
  })();

  const hasServices = Array.isArray(services) && services.length > 0;

  return (
    <div className="w-full space-y-6 sm:space-y-10 pb-10">
      {/* ============ HERO / CAPA ELEGANTE ============ */}
      <div className="relative w-full overflow-hidden rounded-[2.5rem] border border-slate-100 bg-white shadow-[0_32px_64px_-16px_rgba(0,0,0,0.1)]">
        {/* Banner - altura fluida e responsiva (não %!) */}
        <div className="relative h-44 w-full overflow-hidden sm:h-56 md:h-72 lg:h-80">
          {bannerUrl ? (
            <img
              src={bannerUrl}
              alt="Banner"
              className="h-full w-full object-cover"
              loading="lazy"
            />
          ) : (
            <div className={`h-full w-full bg-gradient-to-br ${safePalette.gradient}`} />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-white via-white/20 to-transparent" />
          {/* Badge topo */}
          <div className="absolute left-4 top-4 sm:left-6 sm:top-6 inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/30 px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.2em] text-white backdrop-blur-md shadow-sm">
            <Sparkles size={12} />
            {settings?.heroBadge || 'Experiência Elegance'}
          </div>
        </div>

        {/* Conteúdo com logo flutuante */}
        <div className="relative px-5 pb-8 sm:px-8 sm:pb-12">
          {/* Logo com sobreposição no banner */}
          <div className="-mt-16 sm:-mt-20 md:-mt-24 mx-auto max-w-5xl">
            <div className="flex flex-col items-center text-center">
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 180, damping: 20 }}
                className="relative shrink-0"
              >
                <div className={`w-28 h-28 sm:w-36 sm:h-36 rounded-[2.5rem] p-1 bg-gradient-to-tr ${safePalette.gradient} shadow-2xl`}>
                  <div className="w-full h-full rounded-[2.3rem] p-1 bg-white">
                    <div className="w-full h-full rounded-[2rem] overflow-hidden bg-slate-50 flex items-center justify-center">
                      {establishment.logo_url ? (
                        <img
                          src={establishment.logo_url}
                          alt={establishment.nome}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <span className={`text-3xl sm:text-4xl font-black ${safePalette.accent}`}>
                          {String(establishment.nome || '✨').charAt(0)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </motion.div>

              {/* Título e bio */}
              <div className="mt-6 space-y-3 w-full">
                <h1 className="text-3xl font-black tracking-tighter text-slate-900 leading-tight break-words sm:text-4xl md:text-5xl">
                  {establishment.nome}
                </h1>
                {settings?.showDescription !== false && (
                  <p className="mx-auto max-w-2xl text-sm leading-7 font-medium text-slate-500 sm:text-base md:text-lg">
                    {description}
                  </p>
                )}
              </div>

              {/* Info Cards: Localização + Horário */}
              <div className="mt-6 grid w-full max-w-2xl gap-3 sm:grid-cols-2">
                <div className="flex items-center gap-3 rounded-[1.75rem] bg-white border border-slate-100 p-4 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.06)]">
                  <div className={`w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center bg-slate-50 ${safePalette.accent}`}>
                    <MapPin size={18} strokeWidth={2.3} />
                  </div>
                  <div className="text-left min-w-0">
                    <p className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-300 leading-none mb-1">
                      Localização
                    </p>
                    <p className="text-[12px] font-black text-slate-900 leading-tight break-words">
                      {enderecoCurto}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 rounded-[1.75rem] bg-white border border-slate-100 p-4 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.06)]">
                  <div className={`w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center bg-slate-50 ${safePalette.accent}`}>
                    <Clock3 size={18} strokeWidth={2.3} />
                  </div>
                  <div className="text-left min-w-0">
                    <p className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-300 leading-none mb-1">
                      Horário
                    </p>
                    <p className="text-[12px] font-black text-slate-900 leading-tight break-words line-clamp-2">
                      {establishment.horario_funcionamento || 'Seg a Sex • 09h às 19h'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Actions - CTA + WhatsApp + Instagram */}
              <div className="mt-7 w-full max-w-md space-y-3">
                <BookingCTA onClick={onBookClick} />
                <div className="grid grid-cols-2 gap-3">
                  <WhatsAppButton phone={establishment.telefone} className="w-full" />
                  <InstagramLink instagram={establishment.instagram} className="w-full" compact />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ============ SERVIÇOS ============ */}
      {hasServices && (
        <section className="mx-auto w-full max-w-6xl space-y-5">
          <div className="flex items-end justify-between gap-3 px-1">
            <div>
              <p className={`text-[11px] font-black uppercase tracking-[0.25em] ${safePalette.accent}`}>
                Nossos serviços
              </p>
              <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl md:text-4xl">
                Experiências selecionadas
              </h2>
            </div>
            <span className="hidden sm:inline text-[11px] font-bold uppercase tracking-widest text-slate-400">
              {services.length} {services.length === 1 ? 'serviço' : 'serviços'}
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {services.map(service => {
              const duracao = formatDuration(service.duracao || service.duration);
              const preco = formatCurrency(service.preco ?? service.price);

              return (
                <button
                  key={service.id}
                  type="button"
                  onClick={() => onBookClick && onBookClick(service)}
                  className="group relative w-full overflow-hidden rounded-[2rem] border border-slate-100 bg-white p-6 text-left shadow-sm transition-all hover:-translate-y-1 hover:shadow-[0_22px_50px_-20px_rgba(0,0,0,0.15)] hover:border-slate-200 focus:outline-none focus:ring-2 focus:ring-pink-300/60"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${safePalette.gradient} ${safePalette.accent} shadow-md`}>
                      <Scissors size={19} className="text-slate-900/80" />
                    </div>
                    {duracao && (
                      <span className="inline-flex items-center rounded-full bg-slate-50 px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">
                        {duracao}
                      </span>
                    )}
                  </div>

                  <div className="mt-5 space-y-2">
                    <h3 className="text-lg font-black tracking-tight text-slate-900 leading-snug break-words">
                      {service.nome || service.name}
                    </h3>
                    {(service.descricao || service.description) && (
                      <p className="text-sm leading-6 text-slate-500 line-clamp-3 break-words">
                        {service.descricao || service.description}
                      </p>
                    )}
                  </div>

                  <div className="mt-6 flex items-end justify-between gap-3 border-t border-slate-50 pt-5">
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                        a partir de
                      </p>
                      <p className="text-2xl font-black text-slate-900 tracking-tight">
                        {preco}
                      </p>
                    </div>
                    <span className={`inline-flex items-center gap-1 rounded-2xl px-4 py-2.5 text-[10px] font-black uppercase tracking-[0.18em] shadow-sm transition-all group-hover:brightness-110 ${safePalette.button}`}>
                      Agendar
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="pt-2 flex justify-center">
            <BookingCTA onClick={onBookClick} />
          </div>
        </section>
      )}
    </div>
  );
}
