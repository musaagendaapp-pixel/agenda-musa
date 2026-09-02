/**
 * Um mesmo serviço de um agendamento possui sempre o mesmo ID financeiro.
 * Isso transforma uma repetição de clique, reconexão ou tela em uma operação
 * idempotente: o lançamento é criado uma única vez.
 */
export const appointmentTransactionId = (appointmentId, serviceIndex = 0) => {
  const safeAppointmentId = String(appointmentId || '').trim();
  if (!safeAppointmentId) throw new Error('Agendamento inválido para o lançamento financeiro.');
  const index = Number.isInteger(Number(serviceIndex)) && Number(serviceIndex) >= 0
    ? Number(serviceIndex)
    : 0;
  return `appointment_${safeAppointmentId}_service_${index}`;
};
