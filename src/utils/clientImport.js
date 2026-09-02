const normalizeHeader = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .toLowerCase();

export const normalizePhone = (value) => String(value || '').replace(/\D/g, '');
export const normalizeEmail = (value) => String(value || '').trim().toLowerCase();

export function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const source = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = source.split(/\r?\n/, 1)[0] || '';
  const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '"' && quoted && source[index + 1] === '"') {
      cell += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === delimiter && !quoted) {
      row.push(cell.trim());
      cell = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && source[index + 1] === '\n') index += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += character;
    }
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

export function prepareClientImport(text, existingClients = []) {
  const rows = parseCsvRows(text);
  if (rows.length < 2) return { clients: [], duplicates: 0, invalid: 0 };

  const headers = rows[0].map(normalizeHeader);
  const findColumn = (...names) => headers.findIndex((header) => names.includes(header));
  const nameIndex = findColumn('nome', 'name', 'nome completo', 'given name');
  const phoneIndex = findColumn('telefone', 'celular', 'whatsapp', 'phone', 'phone 1 - value');
  const emailIndex = findColumn('email', 'e-mail', 'email 1 - value');
  const notesIndex = findColumn('observacoes', 'observação', 'observacao', 'notas', 'notes');
  if (nameIndex < 0 || (phoneIndex < 0 && emailIndex < 0)) {
    throw new Error('A planilha precisa ter a coluna Nome e pelo menos Telefone ou E-mail.');
  }

  const knownPhones = new Set(existingClients.map((client) => normalizePhone(client.telefone || client.phone)).filter(Boolean));
  const knownEmails = new Set(existingClients.map((client) => normalizeEmail(client.email)).filter(Boolean));
  const clients = [];
  let duplicates = 0;
  let invalid = 0;

  rows.slice(1).forEach((columns) => {
    const nome = String(columns[nameIndex] || '').trim();
    const telefone = phoneIndex >= 0 ? String(columns[phoneIndex] || '').trim() : '';
    const email = emailIndex >= 0 ? normalizeEmail(columns[emailIndex]) : '';
    const notes = notesIndex >= 0 ? String(columns[notesIndex] || '').trim() : '';
    const cleanPhone = normalizePhone(telefone);
    if (nome.length < 2 || (!cleanPhone && !email)) {
      invalid += 1;
      return;
    }
    if ((cleanPhone && knownPhones.has(cleanPhone)) || (email && knownEmails.has(email))) {
      duplicates += 1;
      return;
    }
    if (cleanPhone) knownPhones.add(cleanPhone);
    if (email) knownEmails.add(email);
    clients.push({
      nome,
      ...(telefone ? { telefone, telefone_clean: cleanPhone } : {}),
      ...(email ? { email } : {}),
      ...(notes ? { notes } : {}),
    });
  });

  return { clients, duplicates, invalid };
}
