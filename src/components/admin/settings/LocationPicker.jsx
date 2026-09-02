import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, LocateFixed, MapPin, ShieldCheck } from 'lucide-react';

const DEFAULT_CENTER = [-15.6014, -56.0979];

const markerIcon = L.divIcon({
  className: '',
  html: '<div style="width:34px;height:34px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:linear-gradient(135deg,#db2777,#fb7185);border:4px solid white;box-shadow:0 8px 22px rgba(190,24,93,.35)"><div style="width:8px;height:8px;border-radius:50%;background:white;margin:9px"></div></div>',
  iconSize: [34, 34],
  iconAnchor: [17, 32],
});

function validCoordinates(value) {
  return Number.isFinite(Number(value?.lat)) && Number.isFinite(Number(value?.lng));
}

export default function LocationPicker({ address, value, onChange }) {
  const mapElementRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState('Clique no mapa ou arraste o marcador para ajustar a entrada.');
  const locationLat = Number(value?.lat);
  const locationLng = Number(value?.lng);

  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  useEffect(() => { valueRef.current = value; }, [value]);

  useEffect(() => {
    if (!mapElementRef.current || mapRef.current) return undefined;
    const initial = validCoordinates(value) ? [Number(value.lat), Number(value.lng)] : DEFAULT_CENTER;
    const map = L.map(mapElementRef.current, { zoomControl: true }).setView(initial, validCoordinates(value) ? 17 : 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);
    const marker = L.marker(initial, { draggable: true, icon: markerIcon }).addTo(map);

    const updatePoint = ({ lat, lng }) => {
      marker.setLatLng([lat, lng]);
      onChangeRef.current?.({
        ...(valueRef.current || {}),
        lat: Number(lat.toFixed(7)),
        lng: Number(lng.toFixed(7)),
        privacy: valueRef.current?.privacy || 'full',
      });
    };
    map.on('click', (event) => updatePoint(event.latlng));
    marker.on('dragend', () => updatePoint(marker.getLatLng()));
    mapRef.current = map;
    markerRef.current = marker;
    setTimeout(() => map.invalidateSize(), 0);

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // O mapa é criado uma única vez; atualizações usam as refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!mapRef.current || !markerRef.current || !Number.isFinite(locationLat) || !Number.isFinite(locationLng)) return;
    const next = [locationLat, locationLng];
    markerRef.current.setLatLng(next);
  }, [locationLat, locationLng]);

  async function locateAddress() {
    if (!String(address || '').trim()) {
      setMessage('Preencha o endereço completo antes de localizar.');
      return;
    }
    setLocating(true);
    setMessage('Localizando o endereço...');
    try {
      const query = encodeURIComponent(`${address}, Brasil`);
      const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=br&q=${query}`);
      if (!response.ok) throw new Error('Falha ao consultar o mapa.');
      const results = await response.json();
      if (!results.length) {
        setMessage('Endereço não encontrado. Confira os dados ou marque manualmente no mapa.');
        return;
      }
      const lat = Number(results[0].lat);
      const lng = Number(results[0].lon);
      mapRef.current?.setView([lat, lng], 18);
      markerRef.current?.setLatLng([lat, lng]);
      onChange?.({
        ...(value || {}), lat, lng,
        privacy: value?.privacy || 'full',
        mapLabel: String(results[0].display_name || address).slice(0, 300),
      });
      setMessage('Local encontrado. Ajuste o marcador sobre a entrada, se necessário.');
    } catch (_error) {
      setMessage('Não foi possível localizar agora. Você ainda pode clicar no mapa para marcar.');
    } finally {
      setLocating(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-[2rem] border border-pink-100 bg-pink-50/30">
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <div className="flex items-center gap-2 text-sm font-black text-slate-900">
            <MapPin size={17} className="text-pink-600" />
            Marque a entrada no mapa
          </div>
          <p className="mt-1 text-xs leading-5 text-slate-500">{message}</p>
        </div>
        <button
          type="button"
          onClick={locateAddress}
          disabled={locating}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-3 text-[10px] font-black uppercase tracking-widest text-white transition hover:bg-slate-800 disabled:opacity-60"
        >
          {locating ? <Crosshair size={15} className="animate-spin" /> : <LocateFixed size={15} />}
          {locating ? 'Localizando' : 'Localizar endereço'}
        </button>
      </div>

      <div ref={mapElementRef} className="h-72 w-full border-y border-pink-100 sm:h-80" aria-label="Mapa para marcar a localização" />

      <div className="space-y-3 p-4 sm:p-5">
        <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-slate-500">
          <ShieldCheck size={15} className="text-pink-600" />
          Privacidade no minisite
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['full', 'Endereço completo', 'Mostra o ponto exato para todas as clientes.'],
            ['approximate', 'Somente região', 'Mostra uma área aproximada no minisite.'],
            ['after_booking', 'Após agendar', 'Revela o ponto exato somente para quem reservou.'],
            ['hidden', 'Não exibir', 'Remove a localização do minisite e dos agendamentos.'],
          ].map(([id, title, description]) => (
            <button
              key={id}
              type="button"
              onClick={() => onChange?.({ ...(value || {}), privacy: id })}
              className={`rounded-2xl border p-3 text-left transition ${
                (value?.privacy || 'full') === id
                  ? 'border-pink-400 bg-white shadow-sm ring-2 ring-pink-100'
                  : 'border-slate-100 bg-white/70 hover:border-pink-200'
              }`}
            >
              <p className="text-xs font-black text-slate-900">{title}</p>
              <p className="mt-1 text-[10px] leading-4 text-slate-500">{description}</p>
            </button>
          ))}
        </div>
        {validCoordinates(value) && (
          <p className="text-[10px] font-bold text-emerald-600">
            Ponto marcado: {Number(value.lat).toFixed(5)}, {Number(value.lng).toFixed(5)}
          </p>
        )}
      </div>
    </div>
  );
}
