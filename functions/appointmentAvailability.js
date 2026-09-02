/**
 * Validação autoritativa de disponibilidade para Cloud Functions.
 *
 * A interface calcula os horários para orientar a cliente, mas esta regra é
 * executada no servidor imediatamente antes da reserva. Assim uma chamada
 * direta à API não consegue gravar horários fora do expediente, em pausas ou
 * em bloqueios manuais.
 */

const DEFAULT_TIME_ZONE = "America/Cuiaba";

function getZonedParts(value, timeZone) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "long",
  }).formatToParts(date);
  const values = Object.fromEntries(parts
    .filter((part) => part.type !== "literal")
    .map((part) => [part.type, part.value]));

  return {
    date: `${values.year}-${values.month}-${values.day}`,
    minutes: Number(values.hour) * 60 + Number(values.minute),
    weekday: String(values.weekday || "").toLowerCase(),
  };
}

function timeToMinutes(value) {
  if (typeof value !== "string" || !/^\d{2}:\d{2}$/.test(value)) return null;
  const [hour, minute] = value.split(":").map(Number);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

function overlaps(start, end, blockedStart, blockedEnd) {
  return start < blockedEnd && end > blockedStart;
}

/**
 * Impede que a mesma cliente tenha dois atendimentos sobrepostos, mesmo que
 * eles estejam atribuídos a profissionais diferentes.
 */
function hasCustomerTimeConflict(candidateSlots, existingSlots) {
  return candidateSlots.some((candidate) =>
    existingSlots.some((existing) =>
      candidate.start < existing.end && candidate.end > existing.start
    )
  );
}

function normalizedPhoneIdentity(value) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15 ? `phone:${digits}` : null;
}

// Uma cliente autenticada é identificada pelo UID. O telefone é mantido como
// chave adicional para impedir duplicidade quando a equipe registra a mesma
// pessoa manualmente. Sem telefone válido, um lançamento manual não recebe
// identidade e não é confundido com outros lançamentos manuais.
function customerIdentityKeys({ userId, phone } = {}) {
  const keys = new Set();
  const uid = String(userId || "").trim();
  if (uid && uid !== "manual") keys.add(`uid:${uid}`);
  const phoneKey = normalizedPhoneIdentity(phone);
  if (phoneKey) keys.add(phoneKey);
  return [...keys];
}

function shareCustomerIdentity(leftKeys, rightKeys) {
  const right = new Set(Array.isArray(rightKeys) ? rightKeys : []);
  return Array.isArray(leftKeys) && leftKeys.some((key) => right.has(key));
}

/**
 * @returns {{ valid: boolean, reason?: string }}
 */
function validateAppointmentAvailability({
  start,
  services,
  establishment,
  professionalsBreakTime = {},
  now = new Date(),
}) {
  if (!(start instanceof Date) || Number.isNaN(start.getTime())) {
    return { valid: false, reason: "Data do agendamento inválida." };
  }
  if (start.getTime() <= now.getTime()) {
    return { valid: false, reason: "Não é possível reservar um horário que já passou." };
  }

  const timeZone = establishment?.settings?.timezone || establishment?.timezone || DEFAULT_TIME_ZONE;
  let startParts;
  try {
    startParts = getZonedParts(start, timeZone);
  } catch (_error) {
    return { valid: false, reason: "Fuso horário do estabelecimento inválido." };
  }
  if (!startParts) return { valid: false, reason: "Data do agendamento inválida." };

  const settings = establishment?.settings || {};
  const dayRule = establishment?.availability_rules?.[startParts.weekday] || null;
  if (dayRule?.enabled === false) {
    return { valid: false, reason: "O estabelecimento não atende neste dia." };
  }

  const opening = timeToMinutes(dayRule?.start || settings.horario_inicio || "08:00");
  const closing = timeToMinutes(dayRule?.end || settings.horario_fim || "18:00");
  if (opening == null || closing == null || opening >= closing) {
    return { valid: false, reason: "O horário de funcionamento está configurado de forma inválida." };
  }

  let cursor = new Date(start);
  const blocks = Array.isArray(establishment?.blocked_slots) ? establishment.blocked_slots : [];
  const servicesToValidate = Array.isArray(services) ? services : [];
  for (const service of servicesToValidate) {
    const duration = Number(service?.duracao || service?.duration || 0);
    if (!Number.isFinite(duration) || duration <= 0) {
      return { valid: false, reason: "Serviço com duração inválida." };
    }
    const end = new Date(cursor.getTime() + duration * 60 * 1000);
    const slotStart = getZonedParts(cursor, timeZone);
    const slotEnd = getZonedParts(end, timeZone);
    if (!slotStart || !slotEnd || slotStart.date !== startParts.date || slotEnd.date !== startParts.date) {
      return { valid: false, reason: "O atendimento não pode ultrapassar o dia de funcionamento." };
    }
    if (slotStart.minutes < opening || slotEnd.minutes > closing) {
      return { valid: false, reason: "O horário selecionado está fora do expediente." };
    }

    const generalBreakStart = dayRule?.break_enabled ? timeToMinutes(dayRule.break_start) : null;
    const generalBreakEnd = dayRule?.break_enabled ? timeToMinutes(dayRule.break_end) : null;
    if (generalBreakStart != null && generalBreakEnd != null &&
      overlaps(slotStart.minutes, slotEnd.minutes, generalBreakStart, generalBreakEnd)) {
      return { valid: false, reason: "O horário selecionado coincide com o intervalo do estabelecimento." };
    }

    const professionalId = String(service?.professional_id || "owner");
    const professionalBreak = professionalsBreakTime[professionalId];
    const professionalBreakStart = professionalBreak?.enabled ? timeToMinutes(professionalBreak.start) : null;
    const professionalBreakEnd = professionalBreak?.enabled ? timeToMinutes(professionalBreak.end) : null;
    if (professionalBreakStart != null && professionalBreakEnd != null &&
      overlaps(slotStart.minutes, slotEnd.minutes, professionalBreakStart, professionalBreakEnd)) {
      return { valid: false, reason: "O horário selecionado coincide com a pausa da profissional." };
    }

    for (const block of blocks) {
      if (block?.date !== startParts.date) continue;
      const blockStart = timeToMinutes(block.start_time);
      const blockEnd = timeToMinutes(block.end_time);
      if (blockStart != null && blockEnd != null && overlaps(slotStart.minutes, slotEnd.minutes, blockStart, blockEnd)) {
        return { valid: false, reason: "O horário selecionado está bloqueado pelo estabelecimento." };
      }
    }
    cursor = end;
  }

  return { valid: true };
}

module.exports = {
  validateAppointmentAvailability,
  hasCustomerTimeConflict,
  customerIdentityKeys,
  shareCustomerIdentity,
};
