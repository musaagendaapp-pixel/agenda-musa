import { describe, expect, it } from 'vitest';
import rateLimitModule from '../functions/appointmentRateLimit.js';

const { evaluateOnlineBookingLimits, resolveMonthlyBookingLimit } = rateLimitModule;
const now = new Date('2026-09-01T12:00:00.000Z');

describe('proteção contra agendamentos em massa', () => {
  it('permite uma reserva normal', () => {
    expect(evaluateOnlineBookingLimits([], now)).toEqual({ allowed: true });
  });

  it('bloqueia três agendamentos criados no mesmo dia', () => {
    const appointments = [1, 2, 3].map((hour) => ({
      status: 'scheduled',
      start_time: new Date('2026-09-10T12:00:00.000Z'),
      createdAt: new Date(now.getTime() - hour * 60 * 60 * 1000),
    }));
    expect(evaluateOnlineBookingLimits(appointments, now).reason).toBe('daily-limit');
  });

  it('não desconta do limite um cancelamento feito pela estética', () => {
    const appointments = [1, 2, 3].map((hour) => ({
      status: 'cancelled',
      user_id: 'cliente-1',
      cancelled_by: 'admin-1',
      start_time: new Date('2026-09-10T12:00:00.000Z'),
      createdAt: new Date(now.getTime() - hour * 60 * 60 * 1000),
    }));
    expect(evaluateOnlineBookingLimits(appointments, now)).toEqual({ allowed: true });
  });

  it('bloqueia cinco criações no mesmo mês mesmo em dias diferentes', () => {
    const monthNow = new Date('2026-09-30T12:00:00.000Z');
    const appointments = [20, 21, 22, 23, 24].map((day) => ({
      status: 'scheduled',
      start_time: new Date('2026-10-20T12:00:00.000Z'),
      createdAt: new Date(`2026-09-${day}T12:00:00.000Z`),
    }));
    expect(evaluateOnlineBookingLimits(appointments, monthNow).reason).toBe('monthly-limit');
  });

  it('aceita limite mensal personalizado', () => {
    const monthNow = new Date('2026-09-30T12:00:00.000Z');
    const appointments = [20, 21, 22].map((day) => ({
      status: 'scheduled',
      createdAt: new Date(`2026-09-${day}T12:00:00.000Z`),
    }));
    expect(evaluateOnlineBookingLimits(appointments, monthNow, { monthlyLimit: 3 }).reason).toBe('monthly-limit');
  });

  it('exige dois minutos entre duas reservas', () => {
    const appointments = [{
      status: 'cancelled',
      start_time: new Date('2026-08-30T12:00:00.000Z'),
      createdAt: new Date(now.getTime() - 90 * 1000),
    }];
    expect(evaluateOnlineBookingLimits(appointments, now).reason).toBe('cooldown');
  });
});

describe('limite mensal disponível em cada plano', () => {
  it('impede limite ilimitado no Essencial', () => {
    expect(resolveMonthlyBookingLimit(0, 'bronze')).toBe(5);
  });

  it('limita o Profissional a dez agendamentos', () => {
    expect(resolveMonthlyBookingLimit(50, 'silver')).toBe(10);
  });

  it('permite ilimitado apenas no Premium VIP', () => {
    expect(resolveMonthlyBookingLimit(0, 'gold')).toBe(0);
  });
});
