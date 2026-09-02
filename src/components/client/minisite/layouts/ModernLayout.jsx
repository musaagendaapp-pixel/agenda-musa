import { MapPin, Clock3, ArrowUpRight, Zap, Sparkles, Scissors } from 'lucide-react';
import { motion } from 'framer-motion';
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

export default function ModernLayout({
  establishment,
  onBookClick,
  settings,
  palette,
  services = []
}) {
  const bannerUrl = settings?.bannerUrl || establishment.banner_url;
  const description = String(settings?.bioText || establishment.descricao || 'Transformando beleza em arte. ✨')
    .trim()
    .replace(/^Realcando\b/i, 'Realçando');
  const safePalette = palette || {
    gradient: 'from-pink-500 via-rose-500 to-amber-400',
    primary: 'bg-pink-500',
    accent: 'text-pink-600',
    button: 'bg-pink-600 hover:bg-pink-700 text-white'
  };

  const enderecoCurto = (() => {
    const e = establishment.endereco;
    if (!e) return 'Localização';
    if (typeof e === 'string') return e.split(',')[0] || e;
    const parts = [e.cidade, e.uf].filter(Boolean);
    if (e.bairro) parts.unshift(e.bairro);
    return parts.join(' • ') || 'Localização';
  })();

  const horarioCurto = (() => {
    const h = establishment.horario_funcionamento;
    if (!h) return 'Horário disponível';
    if (typeof h === 'string') return h.split(' • ')[0] || h;
    return h;
  })();

  const enderecoCompleto = typeof establishment.endereco === 'string'
    ? establishment.endereco.trim()
    : [
        establishment.endereco?.logradouro,
        establishment.endereco?.numero,
        establishment.endereco?.bairro,
        establishment.endereco?.cidade,
        establishment.endereco?.uf
      ].filter(Boolean).join(', ');
  const hasCoordinates = Number.isFinite(Number(establishment.location?.lat)) && Number.isFinite(Number(establishment.location?.lng));
  const mapQuery = hasCoordinates ? `${establishment.location.lat},${establishment.location.lng}` : enderecoCompleto;
  const mapUrl = mapQuery && establishment.location?.privacy !== 'after_booking'
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`
    : '';

  const hasServices = Array.isArray(services) && services.length > 0;

  return (
    <div className="w-full space-y-6 sm:space-y-10 pb-10">
      {/* ============ 1. HERO SECTION - ALTURA FLUIDA ============ */}
      <div className="relative w-full overflow-hidden rounded-[2.5rem] bg-white shadow-[0_30px_70px_-25px_rgba(0,0,0,0.2)] border border-slate-50">
        {/* Banner com altura fixa responsiva (NÃO %!) */}
        <div className="relative h-44 w-full overflow-hidden sm:h-52 md:h-60 lg:h-64">
          <motion.div
            initial={{ scale: 1.15, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 1.4, ease: 'easeOut' }}
            className="h-full w-full"
          >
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
          </motion.div>

          {/* Overlay moderno */}
          <div className="absolute inset-0 bg-gradient-to-t from-white/90 via-white/10 to-black/20 sm:from-white sm:to-black/25" />

        </div>

        {/* 2. BRAND CARD FLUTUANTE */}
        <div className="relative z-10 px-5 pb-10 sm:px-8 sm:pb-14">
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.35, type: 'spring', stiffness: 160, damping: 22 }}
            className="-mt-14 sm:-mt-16 md:-mt-20 mx-auto max-w-3xl rounded-[2.25rem] border border-slate-100 bg-white p-6 shadow-[0_20px_60px_-15px_rgba(0,0,0,0.15)] sm:p-10"
          >
            {/* Logo circular com glow */}
            <div className="relative -mt-10 mb-6 flex justify-center sm:-mt-14">
              <div className={`absolute inset-0 m-auto h-32 w-32 rounded-full blur-2xl opacity-30 sm:h-40 sm:w-40 ${safePalette.primary}`} />
              <div className="relative h-32 w-32 rounded-full bg-slate-950 p-1 shadow-2xl sm:h-40 sm:w-40">
                <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-slate-50">
                  {establishment.logo_url ? (
                    <img
                      src={establishment.logo_url}
                      alt={establishment.nome}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <span className={`text-4xl font-black sm:text-5xl ${safePalette.accent}`}>
                      {String(establishment.nome || '✨').charAt(0)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Nome + bio */}
            <div className="mb-8 space-y-4 text-center">
              <div className="space-y-2">
                <span className={`text-[10px] font-black uppercase tracking-[0.3em] ${safePalette.accent}`}>
                  <Sparkles size={11} className="inline mr-1.5 -mt-0.5" />
                  {settings?.certBadge || 'Profissional Certificada'}
                </span>
                <h1 className="text-3xl font-black tracking-tight leading-tight text-slate-900 break-words sm:text-4xl md:text-5xl">
                  {establishment.nome}
                </h1>
              </div>
              {settings?.showDescription !== false && (
                <p className="mx-auto max-w-xl text-sm leading-7 font-medium text-slate-500 sm:text-base md:text-lg">
                  {description}
                </p>
              )}
            </div>

            {/* Action Grid: CTA principal + WhatsApp + Instagram */}
            <div className="mx-auto w-full max-w-md space-y-3">
              <motion.button
                whileHover={{ scale: 1.015, translateY: -1 }}
                whileTap={{ scale: 0.99 }}
                onClick={onBookClick}
                className={`relative w-full overflow-hidden rounded-2xl py-4.5 px-6 py-4 font-black text-sm uppercase tracking-[0.18em] shadow-xl flex items-center justify-center gap-3 group ${safePalette.button}`}
              >
                <Zap size={17} className="fill-current shrink-0" />
                <span>Agendar Agora</span>
                <ArrowUpRight size={16} className="shrink-0 opacity-0 -translate-x-1 translate-y-1 transition-all group-hover:opacity-100 group-hover:translate-x-0 group-hover:-translate-y-0" />
              </motion.button>

              <div className="grid grid-cols-2 gap-3">
                <WhatsAppButton phone={establishment.telefone} label="WhatsApp" className="w-full" />
                <InstagramLink instagram={establishment.instagram} className="w-full" compact />
              </div>
            </div>
          </motion.div>

          {/* Minimal Info Chips (Localização + Horário) */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <a
              href={mapUrl || undefined}
              target={mapUrl ? '_blank' : undefined}
              rel={mapUrl ? 'noreferrer' : undefined}
              aria-disabled={!mapUrl}
              className={`inline-flex items-center gap-2 rounded-full bg-slate-100/80 px-4 py-2 ${mapUrl ? 'transition hover:bg-pink-50 hover:text-pink-700' : 'cursor-default'}`}
            >
              <MapPin size={13} className="shrink-0 text-slate-500" />
              <span className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-600 break-words">
                {enderecoCurto}
              </span>
              {mapUrl && <ArrowUpRight size={12} className="shrink-0 text-pink-500" />}
            </a>
            <div className="inline-flex items-center gap-2 rounded-full bg-slate-100/80 px-4 py-2">
              <Clock3 size={13} className="shrink-0 text-slate-500" />
              <span className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-600 break-words line-clamp-2 max-w-[70vw] sm:max-w-none">
                {horarioCurto}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ============ 3. SERVIÇOS ============ */}
      {hasServices && (
        <section className="mx-auto w-full max-w-6xl space-y-5">
          <div className="flex items-end justify-between gap-3 px-1">
            <div>
              <p className={`text-[11px] font-black uppercase tracking-[0.25em] ${safePalette.accent}`}>
                Serviços disponíveis
              </p>
              <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl md:text-4xl">
                Escolha sua experiência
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
                <motion.button
                  key={service.id}
                  type="button"
                  whileHover={{ y: -4 }}
                  onClick={() => onBookClick && onBookClick(service)}
                  className="group relative w-full overflow-hidden rounded-[1.75rem] border border-slate-100 bg-white p-5 text-left shadow-sm transition-all hover:shadow-[0_22px_50px_-20px_rgba(0,0,0,0.18)] hover:border-slate-200 focus:outline-none focus:ring-2 focus:ring-pink-300/60"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${safePalette.gradient} ${safePalette.accent} shadow-md`}>
                      <Scissors size={18} className="text-slate-900/80" />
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
                </motion.button>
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
