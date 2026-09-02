/** Execute antes de publicar as regras que fecham /establishments. */
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { toPublicEstablishmentProfile } = require('../functions/publicEstablishment');

initializeApp({ projectId: process.env.GOOGLE_CLOUD_PROJECT || 'estetica-f543c' });
const db = getFirestore();

async function main() {
  const source = await db.collection('establishments').get();
  let batch = db.batch();
  let pending = 0;
  for (const establishment of source.docs) {
    batch.set(
      db.collection('public_establishments').doc(establishment.id),
      toPublicEstablishmentProfile(establishment.id, establishment.data())
    );
    pending += 1;
    if (pending === 400) {
      await batch.commit();
      batch = db.batch();
      pending = 0;
    }
  }
  if (pending) await batch.commit();
  console.log(`Catálogo público atualizado: ${source.size} estabelecimento(s).`);
}

main().catch((error) => {
  console.error('Falha ao atualizar catálogo público:', error);
  process.exitCode = 1;
});
