import { describe, expect, it } from 'vitest';
import availabilityModule from '../functions/appointmentAvailability.js';

const {
  validateAppointmentAvailability,
  hasCustomerTimeConflict,
  customerIdentityKeys,
  shareCustomerIdentity,
} = availabilityModule;
const timeZone = 'America/Cuiaba';
const atCuiaba = (isoLocal) => new Date(`${isoLocal}-04:00`);
const establishment = (overrides = {}) => ({
  settings: { horario_inicio: '08:00', horario_fim: '18:00', timezone: timeZone },
  ...overrides,
});
const service = (overrides = {}) => ({ duracao: 60, professional_id: 'owner', ...overrides });

describe('validação autoritativa de disponibilidade', () => {
  it('rejeita um horário no passado', () => {
    const result = validateAppointmentAvailability({
      start: atCuiaba('2026-08-13T09:00:00'), services: [service()], establishment: establishment(),
      now: atCuiaba('2026-08-13T10:00:00'),
    });
    expect(result.valid).toBe(false);
  });

  it('rejeita dia fechado, horário fora do expediente e atendimento que termina após fechar', () => {
    const closed = validateAppointmentAvailability({
      start: atCuiaba('2026-08-16T09:00:00'), services: [service()],
      establishment: establishment({ availability_rules: { sunday: { enabled: false } } }), now: atCuiaba('2026-08-01T09:00:00'),
    });
    const outside = validateAppointmentAvailability({
      start: atCuiaba('2026-08-17T17:30:00'), services: [service()], establishment: establishment(), now: atCuiaba('2026-08-01T09:00:00'),
    });
    expect(closed.valid).toBe(false);
    expect(outside.valid).toBe(false);
  });

  it('rejeita pausa geral, pausa da profissional e bloqueio manual', () => {
    const paused = validateAppointmentAvailability({
      start: atCuiaba('2026-08-17T12:00:00'), services: [service()],
      establishment: establishment({ availability_rules: { monday: { enabled: true, start: '08:00', end: '18:00', break_enabled: true, break_start: '12:00', break_end: '13:00' } } }), now: atCuiaba('2026-08-01T09:00:00'),
    });
    const professionalPaused = validateAppointmentAvailability({
      start: atCuiaba('2026-08-17T14:00:00'), services: [service({ professional_id: 'p1' })], establishment: establishment(),
      professionalsBreakTime: { p1: { enabled: true, start: '14:00', end: '15:00' } }, now: atCuiaba('2026-08-01T09:00:00'),
    });
    const blocked = validateAppointmentAvailability({
      start: atCuiaba('2026-08-17T16:00:00'), services: [service()],
      establishment: establishment({ blocked_slots: [{ date: '2026-08-17', start_time: '16:00', end_time: '17:00' }] }), now: atCuiaba('2026-08-01T09:00:00'),
    });
    expect(paused.valid).toBe(false);
    expect(professionalPaused.valid).toBe(false);
    expect(blocked.valid).toBe(false);
  });

  it('aceita uma sequência dentro do expediente', () => {
    const result = validateAppointmentAvailability({
      start: atCuiaba('2026-08-17T10:00:00'), services: [service({ duracao: 30 }), service({ duracao: 45 })],
      establishment: establishment(), now: atCuiaba('2026-08-01T09:00:00'),
    });
    expect(result).toEqual({ valid: true });
  });

  it('bloqueia a mesma cliente em dois atendimentos simultâneos, mesmo com profissionais diferentes', () => {
    const candidateWithAna = [
      { professionalId: 'ana', start: atCuiaba('2026-08-17T08:00:00'), end: atCuiaba('2026-08-17T09:00:00') },
    ];
    const existingWithLiza = [
      { professionalId: 'owner', start: atCuiaba('2026-08-17T08:00:00'), end: atCuiaba('2026-08-17T09:00:00') },
    ];

    expect(hasCustomerTimeConflict(candidateWithAna, existingWithLiza)).toBe(true);
  });

  it('aceita a mesma cliente quando os horários não se sobrepõem', () => {
    const candidate = [
      { professionalId: 'ana', start: atCuiaba('2026-08-17T09:00:00'), end: atCuiaba('2026-08-17T10:00:00') },
    ];
    const existing = [
      { professionalId: 'owner', start: atCuiaba('2026-08-17T08:00:00'), end: atCuiaba('2026-08-17T09:00:00') },
    ];

    expect(hasCustomerTimeConflict(candidate, existing)).toBe(false);
  });

  it('identifica a mesma cliente entre agendamento online e lançamento manual pelo telefone', () => {
    const online = customerIdentityKeys({
      userId: 'cliente-a-uid',
      phone: '(65) 99999-8888',
    });
    const manual = customerIdentityKeys({
      userId: 'manual',
      phone: '65999998888',
    });

    expect(shareCustomerIdentity(online, manual)).toBe(true);
  });

  it('não confunde dois lançamentos manuais sem telefone válido', () => {
    const first = customerIdentityKeys({ userId: 'manual', phone: '' });
    const second = customerIdentityKeys({ userId: 'manual', phone: '' });

    expect(shareCustomerIdentity(first, second)).toBe(false);
  });
});
