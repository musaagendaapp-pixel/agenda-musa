import { describe, expect, it } from 'vitest';
import { prepareClientImport } from '../src/utils/clientImport';

describe('importação de clientes', () => {
  it('lê CSV e ignora telefone já cadastrado com outra formatação', () => {
    const csv = 'Nome,Telefone,E-mail\nAna,65999990000,ana@teste.com\nBia,(65) 98888-0000,bia@teste.com';
    const result = prepareClientImport(csv, [{ nome: 'Ana antiga', telefone: '(65) 99999-0000' }]);
    expect(result.clients).toHaveLength(1);
    expect(result.clients[0].nome).toBe('Bia');
    expect(result.duplicates).toBe(1);
  });

  it('aceita planilha brasileira separada por ponto e vírgula', () => {
    const csv = 'Nome;Telefone;E-mail\nCarla;65977770000;carla@teste.com';
    expect(prepareClientImport(csv).clients[0].nome).toBe('Carla');
  });

  it('aceita contato somente com e-mail', () => {
    const csv = 'Nome,E-mail\nDora,dora@teste.com';
    expect(prepareClientImport(csv).clients[0]).toEqual({ nome: 'Dora', email: 'dora@teste.com' });
  });
});
