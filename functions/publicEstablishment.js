const PUBLIC_MINISITE_KEYS = [
  "layoutId", "paletteId", "bannerUrl", "bioText", "showDescription", "identityMode",
];
const SUBSCRIPTION_GRACE_MS = 3 * 24 * 60 * 60 * 1000;

function asDate(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value.toDate === "function") return value.toDate();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function publicBookingAccess(subscription, now = new Date()) {
  if (!subscription || typeof subscription !== "object") {
    return { accepting_bookings: false, booking_status: "suspended" };
  }
  const status = String(subscription.status || "").toLowerCase();
  const end = asDate(subscription.current_period_end || subscription.trial_ends_at);
  const normallyActive = ["trial", "active", "trialing", "cancelled"].includes(status);
  const eligibleForGrace = [...new Set(["trial", "active", "trialing", "cancelled", "past_due", "paused"])].includes(status);

  if ((status === "active" || status === "trialing") && !end) {
    return { accepting_bookings: true, booking_status: "active" };
  }
  if (normallyActive && end && end > now) {
    return { accepting_bookings: true, booking_status: "active" };
  }
  if (eligibleForGrace && end && end.getTime() + SUBSCRIPTION_GRACE_MS > now.getTime()) {
    return { accepting_bookings: true, booking_status: "grace" };
  }
  return { accepting_bookings: false, booking_status: "suspended" };
}

function pick(object, keys) {
  return Object.fromEntries(keys
    .filter((key) => object && Object.prototype.hasOwnProperty.call(object, key))
    .map((key) => [key, object[key]]));
}

function publicLocation(establishment) {
  const location = establishment?.location || {};
  const lat = Number(location.lat);
  const lng = Number(location.lng);
  const privacy = ["full", "approximate", "after_booking", "hidden"].includes(location.privacy)
    ? location.privacy
    : "full";
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { privacy };
  if (privacy === "after_booking" || privacy === "hidden") return { privacy };
  if (privacy === "approximate") {
    return { privacy, lat: Number(lat.toFixed(2)), lng: Number(lng.toFixed(2)) };
  }
  return {
    privacy,
    lat,
    lng,
    mapLabel: String(location.mapLabel || "").slice(0, 300),
  };
}

/** Campos comerciais necessários ao minisite e ao cálculo público de agenda. */
function toPublicEstablishmentProfile(id, establishment) {
  if (!id || !establishment) return null;
  const settings = pick(establishment.settings || {}, [
    "horario_inicio", "horario_fim", "dias_trabalho", "buffer_time", "slot_interval", "timezone", "owner_breaks",
    "min_cancel_hours", "delay_tolerance", "booking_advance_days", "client_monthly_booking_limit",
  ]);
  const blocks = Array.isArray(establishment.blocked_slots)
    ? establishment.blocked_slots.map((block) => pick(block, ["date", "start_time", "end_time"])).slice(0, 500)
    : [];
  const location = publicLocation(establishment);
  const publicAddress = location.privacy === "full"
    ? (establishment.endereco || establishment.address || "")
    : "";
  const bookingAccess = publicBookingAccess(establishment.subscription);

  return {
    id: String(id),
    nome: String(establishment.nome || establishment.name || "Estética").slice(0, 120),
    name: String(establishment.name || establishment.nome || "Estética").slice(0, 120),
    slug: String(establishment.slug || "").slice(0, 120),
    telefone: String(establishment.telefone || establishment.phone || "").slice(0, 30),
    phone: String(establishment.phone || establishment.telefone || "").slice(0, 30),
    endereco: publicAddress,
    address: publicAddress,
    location,
    descricao: String(establishment.descricao || establishment.description || "").slice(0, 2000),
    description: String(establishment.description || establishment.descricao || "").slice(0, 2000),
    logo_url: String(establishment.logo_url || "").slice(0, 2000),
    photoURL: String(establishment.photoURL || "").slice(0, 2000),
    banner_url: String(establishment.banner_url || "").slice(0, 2000),
    instagram: String(establishment.instagram || "").slice(0, 120),
    horario_funcionamento: String(establishment.horario_funcionamento || "").slice(0, 300),
    politica_cancelamento: String(establishment.politica_cancelamento || "").slice(0, 2000),
    professionalName: String(establishment.professionalName || "").slice(0, 120),
    ...bookingAccess,
    settings,
    availability_rules: establishment.availability_rules || {},
    blocked_slots: blocks,
    minisite_settings: pick(establishment.minisite_settings || {}, PUBLIC_MINISITE_KEYS),
  };
}

module.exports = { toPublicEstablishmentProfile, publicBookingAccess };
