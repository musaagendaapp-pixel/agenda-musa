import { describe, expect, it } from 'vitest';
import { appointmentTransactionId } from '../src/services/financeIdempotency.js';

describe('identidade idempotente do financeiro', () => {
  it('mantém o mesmo identificador para repetição do mesmo serviço', () => {
    expect(appointmentTransactionId('appt-123', 1)).toBe('appointment_appt-123_service_1');
    expect(appointmentTransactionId('appt-123', 1)).toBe('appointment_appt-123_service_1');
  });

  it('separa serviços distintos e rejeita agendamento ausente', () => {
    expect(appointmentTransactionId('appt-123', 0)).not.toBe(appointmentTransactionId('appt-123', 1));
    expect(() => appointmentTransactionId('')).toThrow('Agendamento inválido');
  });
});
