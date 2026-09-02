import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from './firebase';

const BACKUP_COLLECTIONS = [
  'appointments',
  'manual_clients',
  'services',
  'professionals',
  'transactions',
  'expenses',
  'anamnesis_templates',
];

const serializeValue = (value) => {
  if (value == null) return value;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(serializeValue);
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serializeValue(item)]));
  }
  return value;
};

export async function downloadEstablishmentBackup(establishment) {
  if (!establishment?.id) throw new Error('Estabelecimento não encontrado.');

  const results = await Promise.all(BACKUP_COLLECTIONS.map(async (collectionName) => {
    try {
      const snapshot = await getDocs(query(
        collection(db, collectionName),
        where('establishment_id', '==', establishment.id)
      ));
      return [collectionName, snapshot.docs.map((item) => ({ id: item.id, ...serializeValue(item.data()) }))];
    } catch (error) {
      console.warn(`Coleção não incluída no backup: ${collectionName}`, error);
      return [collectionName, []];
    }
  }));

  const createdAt = new Date();
  const backup = {
    format: 'musa-agenda-backup',
    version: 1,
    createdAt: createdAt.toISOString(),
    establishment: { id: establishment.id, ...serializeValue(establishment) },
    data: Object.fromEntries(results),
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const slug = String(establishment.slug || establishment.id).replace(/[^a-z0-9-]/gi, '-').toLowerCase();
  link.href = url;
  link.download = `backup-musa-${slug}-${createdAt.toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return Object.fromEntries(results.map(([name, items]) => [name, items.length]));
}
