import { Clock3, MapPin, ShieldCheck, Sparkles, Star } from 'lucide-react';
import BookingCTA from '../../BookingCTA';
import InstagramLink from '../../InstagramLink';
import WhatsAppButton from '../../WhatsAppButton';

export default function LegacyLayout({
  establishment,
  onBookClick,
  settings
}) {
  const bannerUrl = settings?.bannerUrl || establishment.banner_url;
  const description = String(settings?.bioText || establishment.descricao || '')
    .trim()
    .replace(/^Realcando\b/i, 'Realçando');

  const heroSubtitle = 'Página profissional da estética';
  const experienceText = 'Experiência premium';
  const welcomeText = 'Atendimento profissional e acolhedor';

  const bannerStyle = bannerUrl
    ? {
        backgroundImage: `linear-gradient(135deg, rgba(15, 23, 42, 0.72), rgba(190, 24, 93, 0.38)), url(${bannerUrl})`
      }
    : {
        backgroundImage:
          'radial-gradient(circle at top left, rgba(251, 207, 232, 0.78), transparent 34%), linear-gradient(135deg, rgba(15, 23, 42, 0.96), rgba(88, 28, 135, 0.82) 56%, rgba(225, 29, 72, 0.68))'
      };

  const fullAddress = typeof establishment.endereco === 'string'
    ? establishment.endereco.trim()
    : [
        establishment.endereco?.logradouro,
        establishment.endereco?.numero,
        establishment.endereco?.bairro,
        [establishment.endereco?.cidade, establishment.endereco?.uf].filter(Boolean).join(' - ')
      ].filter(Boolean).join(', ');
  const locationPrivacy = establishment.location?.privacy;
  const showLocation = locationPrivacy !== 'hidden';
  const hasCoordinates = Number.isFinite(Number(establishment.location?.lat)) && Number.isFinite(Number(establishment.location?.lng));
  const mapQuery = hasCoordinates ? `${establishment.location.lat},${establishment.location.lng}` : fullAddress;
  const mapUrl = mapQuery && locationPrivacy !== 'after_booking'
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`
    : '';
  const isLongName = String(establishment.nome || '').trim().length > 22;

  return (
    <div className="w-full space-y-6 sm:space-y-8 pb-8">
      {/* ============ HERO ============ */}
      <section
        className="relative overflow-hidden rounded-[2rem] border border-white/40 bg-slate-950 px-5 py-6 text-white shadow-[0_30px_80px_-30px_rgba(15,23,42,0.8)] sm:rounded-[2.5rem] sm:px-8 sm:py-10"
        style={{
          ...bannerStyle,
          backgroundSize: 'cover',
          backgroundPosition: 'center'
        }}
      >
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.18),transparent_24%)]" />
        <div className="relative space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur">
            <Sparkles size={14} />
            <span>{heroSubtitle}</span>
          </div>

          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
            <div className="space-y-5">
              <div className={`flex gap-4 ${isLongName ? 'flex-col items-center text-center sm:flex-row sm:text-left' : 'items-center'}`}>
                <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-[1.75rem] border border-white/15 bg-white/90 shadow-lg shadow-black/20 sm:h-28 sm:w-28">
                  {establishment.logo_url ? (
                    <img
                      src={establishment.logo_url}
                      alt={establishment.nome}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <span className="text-3xl font-black text-slate-800 sm:text-4xl">
                      {String(establishment.nome || '').charAt(0) || '✨'}
                    </span>
                  )}
                </div>

                <div className={`min-w-0 space-y-2 ${isLongName ? 'w-full sm:w-auto' : ''}`}>
                  <h1 className={`max-w-xl font-black leading-tight tracking-tight break-words ${isLongName ? 'text-2xl sm:text-4xl md:text-5xl' : 'text-3xl sm:text-4xl md:text-5xl'}`}>
                    {establishment.nome}
                  </h1>
                </div>
              </div>

              {settings?.showDescription !== false && (
                <p className="max-w-2xl text-center text-sm leading-7 text-white/85 sm:text-base md:text-lg">
                  {description || welcomeText}
                </p>
              )}

              <div className="flex justify-center text-sm text-white/90 sm:justify-start">
                <div className="flex items-start gap-2">
                  <Clock3 size={16} className="mt-0.5 shrink-0 text-pink-200" />
                  <span className="leading-6 break-words">
                    {establishment.horario_funcionamento || 'Horário de atendimento informado no perfil'}
                  </span>
                </div>
              </div>
            </div>

            <div className="w-full shrink-0 rounded-[1.75rem] border border-white/15 bg-white/10 p-5 backdrop-blur-xl md:min-w-[280px] lg:w-[320px]">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <ShieldCheck size={16} className="text-emerald-200" />
                <span>{experienceText}</span>
              </div>

              <div className="mt-3 flex items-center gap-2 text-sm text-white/85">
                <Star size={14} className="fill-amber-300 text-amber-300" />
                <span>{welcomeText}</span>
              </div>

              <div className="mt-5 flex flex-col gap-3">
                <BookingCTA onClick={onBookClick} />
                <WhatsAppButton phone={establishment.telefone} className="w-full" />
                <InstagramLink instagram={establishment.instagram} className="w-full" compact />
                {showLocation && (mapUrl ? (
                  <a
                    href={mapUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-5 py-4 text-sm font-bold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-white/15"
                  >
                    <MapPin size={18} />
                    Abrir localização
                  </a>
                ) : (
                  <div className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-5 py-4 text-sm font-bold text-white/75">
                    <MapPin size={18} />
                    Localização após agendar
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
