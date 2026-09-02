import { Sparkles, MapPin, Clock3, Scissors, CalendarCheck2, ShieldCheck, BadgeCheck, ArrowUpRight } from 'lucide-react';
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

function polishText(value, fallback = '') {
  const text = String(value || fallback).trim();
  return text.replace(/^Realcando\b/i, 'Realçando');
}

function displayServiceName(value) {
  const text = String(value || 'Serviço').trim();
  return text ? text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1) : 'Serviço';
}

export default function EleganceLayout({
  establishment,
  onBookClick,
  settings,
  palette,
  services = []
}) {
  const bannerUrl = settings?.bannerUrl || establishment.banner_url;
  const description = polishText(
    settings?.bioText || establishment.descricao,
    'Cuidado profissional para realçar a sua beleza.'
  );
  const safePalette = palette || {
    gradient: 'from-rose-200 via-pink-200 to-fuchsia-200',
    accent: 'text-pink-700',
    button: 'bg-pink-600 hover:bg-pink-700 text-white'
  };

  const hasMapPoint = Number.isFinite(Number(establishment.location?.lat)) && Number.isFinite(Number(establishment.location?.lng));
  const mapUrl = hasMapPoint
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${establishment.location.lat},${establishment.location.lng}`)}`
    : '';
  const locationActionLabel = establishment.location?.privacy === 'after_booking'
    ? 'Disponível após agendar'
    : establishment.location?.privacy === 'approximate'
      ? 'Ver região no mapa'
      : mapUrl
        ? 'Abrir no mapa'
        : 'Localização não informada';
  const fullAddress = typeof establishment.endereco === 'string'
    ? establishment.endereco.trim()
    : [
        establishment.endereco?.logradouro,
        establishment.endereco?.numero,
        establishment.endereco?.bairro,
        establishment.endereco?.cidade,
        establishment.endereco?.uf,
      ].filter(Boolean).join(', ');
  const showFullAddress = establishment.location?.privacy === 'full' && Boolean(fullAddress);
  const showLocation = establishment.location?.privacy !== 'hidden';

  const hasServices = Array.isArray(services) && services.length > 0;

  return (
    <div className="w-full space-y-8 pb-8 sm:space-y-12 sm:pb-12">
      {/* ============ HERO / CAPA ELEGANTE ============ */}
      <div className="relative w-full overflow-hidden rounded-[1.75rem] border border-slate-100 bg-white shadow-[0_30px_80px_-32px_rgba(15,23,42,0.28)] sm:rounded-[2.75rem]">
        {/* Banner - altura fluida e responsiva (não %!) */}
        <div className="relative h-32 w-full overflow-hidden sm:h-48 md:h-60 lg:h-64">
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
          <div className="absolute inset-0 bg-gradient-to-t from-white via-white/10 to-slate-950/5" />
          {/* Badge topo */}
          <div className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-full border border-white/50 bg-white/25 px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.2em] text-white shadow-sm backdrop-blur-md sm:left-6 sm:top-6 sm:text-[10px]">
            <Sparkles size={12} />
            {settings?.heroBadge || 'Experiência Elegance'}
          </div>
        </div>

        {/* Conteúdo com logo flutuante */}
        <div className="relative px-4 pb-7 sm:px-8 sm:pb-11">
          {/* Logo com sobreposição no banner */}
          <div className="-mt-12 mx-auto max-w-5xl sm:-mt-16 md:-mt-20">
            <div className="flex flex-col items-center text-center">
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 180, damping: 20 }}
                className="relative shrink-0"
              >
                <div className={`h-24 w-24 rounded-[2rem] bg-gradient-to-tr p-1 shadow-2xl sm:h-32 sm:w-32 sm:rounded-[2.5rem] ${safePalette.gradient}`}>
                  <div className="h-full w-full rounded-[1.8rem] bg-white p-1 sm:rounded-[2.3rem]">
                    <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-[1.55rem] bg-slate-50 sm:rounded-[2rem]">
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
              <div className="mt-4 w-full space-y-2 sm:mt-5 sm:space-y-3">
                <h1 className="break-words text-3xl font-black leading-tight tracking-[-0.04em] text-slate-950 sm:text-4xl md:text-5xl">
                  {establishment.nome}
                </h1>
                {settings?.showDescription !== false && (
                  <p className="mx-auto max-w-2xl text-sm font-medium leading-6 text-slate-500 sm:text-base sm:leading-7 md:text-lg">
                    {description}
                  </p>
                )}
              </div>

              {/* Info Cards: Localização + Horário */}
              <div className={`mt-4 grid w-full gap-2.5 sm:mt-5 sm:gap-3 ${showLocation ? 'max-w-3xl sm:grid-cols-2' : 'max-w-xl grid-cols-1'}`}>
                {showLocation && <a
                  href={mapUrl || undefined}
                  target={mapUrl ? '_blank' : undefined}
                  rel={mapUrl ? 'noopener noreferrer' : undefined}
                  aria-disabled={!mapUrl}
                  title={showFullAddress ? fullAddress : locationActionLabel}
                  className={`flex h-[5.25rem] items-center gap-3 rounded-[1.4rem] border border-slate-100 bg-slate-50/60 px-3.5 text-left sm:rounded-[1.75rem] sm:px-4 ${mapUrl ? 'transition hover:-translate-y-0.5 hover:border-pink-200 hover:bg-white hover:shadow-md' : 'cursor-default'}`}
                >
                  <div className={`w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center bg-slate-50 ${safePalette.accent}`}>
                    <MapPin size={18} strokeWidth={2.3} />
                  </div>
                  <div className="text-left min-w-0">
                    <p className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-300 leading-none mb-1">
                      Localização
                    </p>
                    {showFullAddress ? (
                      <>
                        <p className="truncate text-[12px] font-black leading-tight text-slate-900">{fullAddress}</p>
                        <p className="mt-1 text-[10px] font-bold leading-none text-pink-600">Abrir no mapa</p>
                      </>
                    ) : (
                      <p className="truncate text-[12px] font-black leading-tight text-slate-900">{locationActionLabel}</p>
                    )}
                  </div>
                  {mapUrl && <ArrowUpRight size={15} className="ml-auto shrink-0 text-pink-500" />}
                </a>}

                <div className="flex h-[5.25rem] items-center gap-3 rounded-[1.4rem] border border-slate-100 bg-slate-50/60 px-3.5 sm:rounded-[1.75rem] sm:px-4">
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
              <div className="mt-4 w-full max-w-xl space-y-3 sm:mt-5">
                <BookingCTA onClick={onBookClick} className="w-full sm:text-base" />
                <div className={`grid gap-3 ${establishment.instagram ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
                  <WhatsAppButton phone={establishment.telefone} className="w-full" variant="secondary" />
                  <InstagramLink instagram={establishment.instagram} className="w-full" compact />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-5xl grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
        {[
          { icon: CalendarCheck2, title: 'Agenda em tempo real', text: 'Escolha apenas horários disponíveis' },
          { icon: BadgeCheck, title: 'Confirmação imediata', text: 'Sua reserva fica salva na hora' },
          { icon: ShieldCheck, title: 'Ambiente protegido', text: 'Seus dados tratados com segurança' },
        ].map(({ icon: Icon, title, text }) => (
          <div key={title} className="flex items-center gap-3 rounded-2xl border border-slate-100 bg-white/80 p-3.5 shadow-sm sm:p-4">
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${safePalette.gradient}`}>
              <Icon size={18} className="text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-black text-slate-900">{title}</p>
              <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{text}</p>
            </div>
          </div>
        ))}
      </div>

      {/* ============ SERVIÇOS ============ */}
      {hasServices && (
        <section className="mx-auto w-full max-w-6xl space-y-5">
          <div className="flex items-end justify-between gap-3 px-1">
            <div>
              <p className={`text-[11px] font-black uppercase tracking-[0.25em] ${safePalette.accent}`}>
                Nossos serviços
              </p>
              <h2 className="mt-1 text-2xl font-black tracking-[-0.035em] text-slate-900 sm:text-3xl md:text-4xl">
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
              const serviceDescription = service.descricao || service.description;

              return (
                <button
                  key={service.id}
                  type="button"
                  onClick={() => onBookClick && onBookClick(service.id)}
                  className={`group relative flex w-full flex-col overflow-hidden rounded-[1.75rem] border border-slate-100 bg-white p-5 text-left shadow-sm transition-all hover:-translate-y-1 hover:border-slate-200 hover:shadow-[0_22px_50px_-20px_rgba(0,0,0,0.15)] focus:outline-none focus:ring-2 focus:ring-pink-300/60 sm:p-6 ${serviceDescription ? 'min-h-[16rem]' : 'min-h-[13rem]'}`}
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
                      {displayServiceName(service.nome || service.name)}
                    </h3>
                    {serviceDescription && (
                      <p className="text-sm leading-6 text-slate-500 line-clamp-3 break-words">
                        {serviceDescription}
                      </p>
                    )}
                  </div>

                  <div className="mt-auto flex items-end justify-between gap-3 border-t border-slate-50 pt-5">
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
            <BookingCTA onClick={onBookClick} className="w-full max-w-sm" />
          </div>
        </section>
      )}
    </div>
  );
}
