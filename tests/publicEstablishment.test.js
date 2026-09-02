import { describe, expect, it } from 'vitest';
import profileModule from '../functions/publicEstablishment.js';

const { toPublicEstablishmentProfile, publicBookingAccess } = profileModule;

describe('catálogo público de estabelecimentos', () => {
  it('mantém só dados comerciais e de disponibilidade', () => {
    const profile = toPublicEstablishmentProfile('est-1', {
      nome: 'Musa', slug: 'musa', telefone: '65999999999', owner_id: 'private-owner',
      subscription: { status: 'active' }, setup_steps: { secret: true },
      settings: { horario_inicio: '08:00', horario_fim: '18:00', internal_flag: 'private' },
      blocked_slots: [{ date: '2026-08-20', start_time: '10:00', end_time: '11:00', reason: 'Consulta médica' }],
    });
    expect(profile.owner_id).toBeUndefined();
    expect(profile.subscription).toBeUndefined();
    expect(profile.settings).toEqual({ horario_inicio: '08:00', horario_fim: '18:00' });
    expect(profile.blocked_slots).toEqual([{ date: '2026-08-20', start_time: '10:00', end_time: '11:00' }]);
  });

  it('arredonda o ponto e oculta o endereço na localização aproximada', () => {
    const profile = toPublicEstablishmentProfile('est-2', {
      nome: 'Musa', endereco: 'Rua Privada, 123',
      location: { lat: -15.6014123, lng: -56.0979456, privacy: 'approximate', mapLabel: 'Rua Privada, 123' },
    });
    expect(profile.endereco).toBe('');
    expect(profile.location).toEqual({ privacy: 'approximate', lat: -15.6, lng: -56.1 });
  });

  it('não publica coordenadas quando a localização é revelada só após agendar', () => {
    const profile = toPublicEstablishmentProfile('est-3', {
      nome: 'Musa', endereco: 'Rua Privada, 123',
      location: { lat: -15.6014, lng: -56.0979, privacy: 'after_booking' },
    });
    expect(profile.endereco).toBe('');
    expect(profile.location).toEqual({ privacy: 'after_booking' });
  });

  it('remove endereço e coordenadas quando a localização está oculta', () => {
    const profile = toPublicEstablishmentProfile('est-4', {
      nome: 'Musa', endereco: 'Rua Privada, 123',
      location: { lat: -15.6014, lng: -56.0979, privacy: 'hidden' },
    });
    expect(profile.endereco).toBe('');
    expect(profile.location).toEqual({ privacy: 'hidden' });
  });

  it('mantém os agendamentos durante os três dias de tolerância', () => {
    const now = new Date('2026-09-04T12:00:00.000Z');
    const access = publicBookingAccess({
      status: 'past_due',
      current_period_end: new Date('2026-09-02T12:00:00.000Z')
    }, now);
    expect(access).toEqual({ accepting_bookings: true, booking_status: 'grace' });
  });

  it('suspende novos agendamentos após a tolerância sem expor dados da assinatura', () => {
    const now = new Date('2026-09-06T12:00:00.000Z');
    const profile = toPublicEstablishmentProfile('est-5', {
      nome: 'Musa',
      subscription: {
        status: 'past_due',
        current_period_end: new Date('2026-09-02T12:00:00.000Z'),
        payer_email: 'privado@teste.com'
      }
    });
    const access = publicBookingAccess({
      status: 'past_due',
      current_period_end: new Date('2026-09-02T12:00:00.000Z')
    }, now);
    expect(access).toEqual({ accepting_bookings: false, booking_status: 'suspended' });
    expect(profile.subscription).toBeUndefined();
  });
});
