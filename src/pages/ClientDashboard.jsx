import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { 
  HeartHandshake,
  MessageCircle,
  ShieldCheck,
  Sparkles
} from 'lucide-react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../services/firebase';
import {
  getEstablishmentBySlug,
  getWhatsAppUrl
} from '../services/establishmentService';
import { getServices } from '../services/appointmentService';
import MiniSiteRenderer from '../components/client/minisite/MiniSiteRenderer';

const trustItems = [
  {
    icon: ShieldCheck,
    title: 'Agendamento online seguro',
    description: 'Fluxo simples, rápido e confiável para reservar seu horário.'
  },
  {
    icon: Sparkles,
    title: 'Atendimento profissional',
    description: 'Experiência pensada para transmitir cuidado, organização e excelência.'
  },
  {
    icon: HeartHandshake,
    title: 'Clientes satisfeitas',
    description: 'Comunicação clara, serviços bem apresentados e jornada premium.'
  }
];

export default function ClientDashboard() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [establishment, setEstablishment] = useState(null);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadInitialData() {
      if (!slug || slug === 'login') return;

      const cleanSlug = slug.replace('estetica/', '');
      localStorage.setItem('last_estetica_slug', cleanSlug);

      try {
        setLoading(true);
        const estData = await getEstablishmentBySlug(cleanSlug);

        if (!estData) {
          setEstablishment('not_found');
          return;
        }

        setEstablishment(estData);

        // Busca serviços reais
        const servicesData = await getServices(estData.id);
        setServices(servicesData);

        if (user?.uid && user?.tipo !== 'admin') {
          try {
            const userRef = doc(db, 'users', user.uid);
            const snap = await getDoc(userRef);
            if (!snap.exists()) return;

            const data = snap.data() || {};
            const saved = data.saved_establishments || {};
            const isFirst = !saved || Object.keys(saved).length === 0;

            const establishmentInfo = {
              slug: cleanSlug,
              nome: estData.nome || '',
              logo_url: estData.logo_url || '',
              lastVisitedAt: Date.now()
            };

            if (isFirst) {
              establishmentInfo.favorite = true;
            }

            await setDoc(
              userRef,
              {
                last_establishment_slug: cleanSlug,
                saved_establishments: {
                  [estData.id]: establishmentInfo
                }
              },
              { merge: true }
            );
          } catch (e) {
            console.error('Erro ao salvar estética recente (Firestore):', e);
          }
        }
      } catch (error) {
        console.error('Erro ao carregar dados do estabelecimento:', error);
      } finally {
        setLoading(false);
      }
    }

    loadInitialData();
  }, [slug, user?.uid, user?.tipo]);

  const handlePrimaryBooking = (serviceOrId = null) => {
    if (establishment?.accepting_bookings === false || establishment?.booking_status === 'suspended') return;
    const serviceId = typeof serviceOrId === 'object' ? serviceOrId?.id : serviceOrId;
    if (serviceId) {
      navigate(`/${slug}/agendar?serviceId=${encodeURIComponent(serviceId)}`);
    } else {
      navigate(`/${slug}/agendar`);
    }
  };

  const bookingSuspended = establishment?.accepting_bookings === false || establishment?.booking_status === 'suspended';
  const suspendedCard = bookingSuspended ? (
    <section className="mx-auto mt-8 w-full max-w-4xl px-4">
      <div className="rounded-[2.25rem] border-2 border-amber-100 bg-white p-6 text-center shadow-xl shadow-slate-200 sm:p-8">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
          <Sparkles size={26} />
        </div>
        <h2 className="mt-5 text-xl font-black tracking-tight text-slate-900 sm:text-2xl">Agendamentos temporariamente indisponíveis</h2>
        <p className="mx-auto mt-3 max-w-xl text-sm font-medium leading-relaxed text-slate-500">
          Este estabelecimento não está recebendo novos agendamentos online no momento. Entre em contato diretamente para mais informações.
        </p>
        {establishment?.telefone && (
          <a href={getWhatsAppUrl(establishment.telefone)} target="_blank" rel="noreferrer" className="mt-6 inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-6 py-4 text-sm font-black text-white shadow-lg shadow-emerald-100 hover:bg-emerald-600">
            <MessageCircle size={19} />
            Falar pelo WhatsApp
          </a>
        )}
      </div>
    </section>
  ) : null;

  if (loading) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 py-20">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-pink-200 border-t-pink-600" />
        <p className="font-medium text-pink-600 italic">Musa Agenda...</p>
      </div>
    );
  }

  if (establishment === 'not_found') {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 py-20 text-center">
        <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-pink-50 text-pink-400">
          <Sparkles size={40} />
        </div>
        <h2 className="text-2xl font-bold text-slate-800">Estética não encontrada</h2>
        <p className="mt-2 max-w-md text-slate-500">
          O link que você acessou não parece estar correto. Verifique com a profissional.
        </p>
        <button
          onClick={() => navigate('/')}
          className="mt-6 rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
        >
          Ir para o início
        </button>
      </div>
    );
  }

  // Se for um dos novos layouts premium, renderiza o sistema de mini site
  if (establishment.minisite_settings?.layoutId && establishment.minisite_settings?.layoutId !== 'legacy') {
    return (
      <div className="min-h-screen w-full bg-white">
        <MiniSiteRenderer
          establishment={establishment}
          onBookClick={handlePrimaryBooking}
          settings={establishment.minisite_settings}
          services={services}
        >
          {suspendedCard}
        </MiniSiteRenderer>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 pb-14">
      <MiniSiteRenderer
        establishment={establishment}
        onBookClick={handlePrimaryBooking}
        settings={establishment.minisite_settings || { layoutId: 'legacy' }}
        services={services}
      >
        {suspendedCard}
        <section className="mt-8">
          <div className="rounded-[2.25rem] border-2 border-slate-950 bg-white p-6 shadow-2xl shadow-slate-200 sm:p-8">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-pink-600">
              Confiança e Credibilidade
            </p>
            <h2 className="mt-2 text-xl font-black tracking-tight text-slate-900 sm:text-2xl">
              Uma experiência moderna, comercial e acolhedora desde o primeiro clique
            </h2>
            <div className="mt-6 grid gap-4 sm:grid-cols-3">
              {trustItems.map((item) => (
                <article
                  key={item.title}
                  className="rounded-[1.75rem] border-2 border-slate-100 bg-slate-50/50 p-5 transition-all hover:border-pink-100 hover:bg-white"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-slate-950 shadow-sm border border-slate-100">
                    <item.icon size={20} />
                  </div>
                  <h3 className="mt-4 text-sm font-black tracking-tight text-slate-900">{item.title}</h3>
                  <p className="mt-2 text-sm font-medium leading-relaxed text-slate-600">{item.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
      </MiniSiteRenderer>
    </div>
  );
}
