const MAX_BOOKINGS_PER_DAY = 3;
const DEFAULT_MAX_BOOKINGS_PER_MONTH = 5;
const BOOKING_COOLDOWN_MS = 2 * 60 * 1000;

function resolveMonthlyBookingLimit(requestedLimit, planId = "bronze") {
  const normalizedPlan = String(planId || "bronze").toLowerCase();
  const planMaximum = normalizedPlan === "gold" ? Infinity : normalizedPlan === "silver" ? 10 : 5;
  const parsedLimit = Number(requestedLimit);
  const safeRequestedLimit = Number.isFinite(parsedLimit) && parsedLimit >= 0
    ? parsedLimit
    : DEFAULT_MAX_BOOKINGS_PER_MONTH;

  if (safeRequestedLimit === 0) {
    return normalizedPlan === "gold" ? 0 : planMaximum;
  }

  return Math.min(safeRequestedLimit, planMaximum);
}

function asDate(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value.toDate === "function") return value.toDate();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function countsAgainstLimit(appointment) {
  const status = String(appointment.status || "scheduled").toLowerCase();
  const cancelledBy = String(appointment.cancelled_by || "").trim();
  const customerId = String(appointment.user_id || "").trim();
  return !(status === "cancelled" && cancelledBy && cancelledBy !== customerId);
}

function evaluateOnlineBookingLimits(appointments = [], now = new Date(), options = {}) {
  const monthlyLimitRaw = Number(options.monthlyLimit ?? DEFAULT_MAX_BOOKINGS_PER_MONTH);
  const monthlyLimit = Number.isFinite(monthlyLimitRaw) && monthlyLimitRaw >= 0
    ? monthlyLimitRaw
    : DEFAULT_MAX_BOOKINGS_PER_MONTH;
  const relevantAppointments = appointments.filter(countsAgainstLimit);
  const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0);
  const startOfTomorrow = new Date(startOfToday); startOfTomorrow.setDate(startOfTomorrow.getDate() + 1);
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const startOfNextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  const createdDates = relevantAppointments
    .map((appointment) => asDate(appointment.createdAt))
    .filter((createdAt) => createdAt && createdAt <= now)
    .sort((a, b) => b - a);

  const createdToday = createdDates.filter((createdAt) => createdAt >= startOfToday && createdAt < startOfTomorrow);
  if (createdToday.length >= MAX_BOOKINGS_PER_DAY) {
    return {
      allowed: false,
      reason: "daily-limit",
      message: `Limite de ${MAX_BOOKINGS_PER_DAY} agendamentos por dia atingido. Tente novamente amanhã.`,
    };
  }

  const createdThisMonth = createdDates.filter((createdAt) => createdAt >= startOfMonth && createdAt < startOfNextMonth);
  if (monthlyLimit > 0 && createdThisMonth.length >= monthlyLimit) {
    return {
      allowed: false,
      reason: "monthly-limit",
      message: `Limite de ${monthlyLimit} agendamentos neste mês atingido para este estabelecimento.`,
    };
  }

  if (createdDates[0] && now.getTime() - createdDates[0].getTime() < BOOKING_COOLDOWN_MS) {
    return {
      allowed: false,
      reason: "cooldown",
      message: "Aguarde dois minutos antes de criar outro agendamento.",
    };
  }

  return { allowed: true };
}

module.exports = {
  evaluateOnlineBookingLimits,
  resolveMonthlyBookingLimit,
  MAX_BOOKINGS_PER_DAY,
  DEFAULT_MAX_BOOKINGS_PER_MONTH,
  BOOKING_COOLDOWN_MS,
};
