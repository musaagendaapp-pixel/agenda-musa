import { BadgeCheck, Clock3, MapPin, ShieldCheck, Sparkles, Star, Scissors } from 'lucide-react';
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

export default function LegacyLayout({
  establishment,
  onBookClick,
  settings,
  palette,
  services = []
}) {
  const bannerUrl = settings?.bannerUrl || establishment.banner_url;
  const description = settings?.bioText || establishment.descricao;

  const heroSubtitle = 'Página profissional da estética';
  const badgeText = 'Agendamento online seguro';
  const experienceText = 'Experiência premium';
  const welcomeText = 'Atendimento profissional e acolhedor';

  const bannerStyle = bannerUrl
    ? {
        backgroundImage: `linear-gradient(135deg, rgba(15, 23, 42, 0.72), rgba(190, 24, 93, 0.38)), url(${bannerUrl})`
      }
    : {
        backgroundImage:
          'radial-gradient(circle at top left, rgba(251, 207, 232, 0.95), transparent 32%), linear-gradient(135deg, rgba(15, 23, 42, 0.98), rgba(88, 28, 135, 0.9) 55%, rgba(225, 29, 72, 0.82))'
      };

  const hasServices = Array.isArray(services) && services.length > 0;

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
              <div className="flex items-center gap-4">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-[1.75rem] border border-white/15 bg-white/90 shadow-lg shadow-black/20 sm:h-24 sm:w-24">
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

                <div className="space-y-2 min-w-0">
                  <div className="inline-flex items-center gap-2 rounded-full bg-emerald-400/15 px-3 py-1 text-xs font-semibold text-emerald-100">
                    <BadgeCheck size={14} />
                    <span>{badgeText}</span>
                  </div>
                  <h1 className="max-w-xl text-3xl font-black leading-tight tracking-tight sm:text-4xl md:text-5xl break-words">
                    {establishment.nome}
                  </h1>
                </div>
              </div>

              {settings?.showDescription !== false && (
                <p className="max-w-2xl text-sm leading-7 text-white/85 sm:text-base md:text-lg">
                  {description || welcomeText}
                </p>
              )}

              <div className="grid gap-3 text-sm text-white/90 sm:grid-cols-2">
                <div className="flex items-start gap-2">
                  <MapPin size={16} className="mt-0.5 shrink-0 text-pink-200" />
                  <span className="leading-6 break-words">
                    {establishment.endereco?.logradouro
                      ? [
                          establishment.endereco.logradouro,
                          establishment.endereco.numero,
                          establishment.endereco.bairro,
                          [establishment.endereco.cidade, establishment.endereco.uf].filter(Boolean).join(' - ')
                        ].filter(Boolean).join(', ')
                      : establishment.endereco?.cidade
                        ? [establishment.endereco.cidade, establishment.endereco.uf].filter(Boolean).join(' - ')
                        : (establishment.endereco || 'Endereço em destaque no perfil da estética')}
                  </span>
                </div>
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
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ============ SERVIÇOS ============ */}
      {hasServices && (
        <section className="space-y-4">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-black uppercase tracking-[0.25em] text-pink-600">
                Nossos serviços
              </p>
              <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">
                Escolha o seu atendimento
              </h2>
            </div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
              {services.length} {services.length === 1 ? 'serviço' : 'serviços'}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {services.map(service => {
              const duracao = formatDuration(service.duracao || service.duration);
              const preco = formatCurrency(service.preco ?? service.price);

              return (
                <button
                  key={service.id}
                  type="button"
                  onClick={() => onBookClick && onBookClick(service)}
                  className="group w-full rounded-3xl border border-slate-100 bg-white p-5 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-pink-200 hover:shadow-xl hover:shadow-pink-100/60 focus:outline-none focus:ring-2 focus:ring-pink-300/60"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-pink-500 to-rose-600 text-white shadow-md shadow-pink-200/60">
                      <Scissors size={18} />
                    </div>
                    <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400 group-hover:text-pink-600 transition-colors">
                      {duracao || 'Consulta'}
                    </span>
                  </div>
                  <div className="mt-4 space-y-2">
                    <h3 className="text-base font-black tracking-tight text-slate-900 leading-snug break-words">
                      {service.nome || service.name}
                    </h3>
                    {(service.descricao || service.description) && (
                      <p className="text-xs leading-6 text-slate-500 line-clamp-3 break-words">
                        {service.descricao || service.description}
                      </p>
                    )}
                  </div>
                  <div className="mt-5 flex items-end justify-between gap-3 border-t border-slate-50 pt-4">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">a partir de</p>
                      <p className="text-xl font-black text-slate-900 tracking-tight">
                        {preco}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-xl bg-pink-600 px-3 py-2 text-[11px] font-black uppercase tracking-widest text-white shadow-sm transition-all group-hover:bg-pink-700">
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
