import { describe, expect, it } from 'vitest';
import { isKnownRole, isRoleAllowed } from '../src/components/ProtectedRoute';

describe('isRoleAllowed', () => {
  it('permite somente clientes nas rotas pessoais', () => {
    const clientRoles = ['cliente', 'client'];

    expect(isRoleAllowed(clientRoles, 'cliente')).toBe(true);
    expect(isRoleAllowed(clientRoles, 'client')).toBe(true);
    expect(isRoleAllowed(clientRoles, 'admin')).toBe(false);
    expect(isRoleAllowed(clientRoles, 'staff')).toBe(false);
  });

  it('mantém a semântica explícita de any para rotas compartilhadas', () => {
    expect(isRoleAllowed(['any'], 'admin')).toBe(true);
    expect(isRoleAllowed([], 'staff')).toBe(true);
  });

  it('rejeita papéis ausentes ou desconhecidos antes do redirecionamento', () => {
    expect(isKnownRole('admin')).toBe(true);
    expect(isKnownRole('staff')).toBe(true);
    expect(isKnownRole('')).toBe(false);
    expect(isKnownRole('professional')).toBe(false);
  });
});
