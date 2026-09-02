import { describe, expect, it } from 'vitest';
import profileModule from '../functions/publicProfessional.js';

const { toPublicProfessionalProfile } = profileModule;

describe('catálogo público de profissionais', () => {
  it('remove identificadores, contato e dados financeiros', () => {
    const profile = toPublicProfessionalProfile('prof-1', {
      establishment_id: 'est-1', nome: 'Ana', cargo: 'Esteticista', foto: 'https://cdn.example/ana.jpg',
      servicos: ['svc-1'], break_time: { enabled: true, start: '12:00', end: '13:00' },
      email: 'ana@example.com', auth_uid: 'firebase-uid', commission_percentage: 30, password: 'never',
    });
    expect(profile).toEqual({
      id: 'prof-1', establishment_id: 'est-1', nome: 'Ana', cargo: 'Esteticista', especialidade: '',
      foto: 'https://cdn.example/ana.jpg', servicos: ['svc-1'],
      break_time: { enabled: true, start: '12:00', end: '13:00' }, active: true,
    });
    expect(profile).not.toHaveProperty('email');
    expect(profile).not.toHaveProperty('auth_uid');
  });

  it('não publica profissional desativado', () => {
    expect(toPublicProfessionalProfile('prof-1', { active: false })).toBeNull();
  });
});
