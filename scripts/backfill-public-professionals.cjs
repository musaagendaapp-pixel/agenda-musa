/**
 * Cria o catálogo público seguro a partir dos profissionais existentes.
 * Execute uma vez, com credencial Admin configurada, ANTES de publicar as
 * novas regras do Firestore que fecham a coleção privada.
 */
const admin = require('firebase-admin');
const { toPublicProfessionalProfile } = require('../functions/publicProfessional');

admin.initializeApp();
const db = admin.firestore();

async function main() {
  const source = await db.collection('professionals').get();
  let batch = db.batch();
  let pending = 0;
  let published = 0;

  for (const professional of source.docs) {
    const target = db.collection('public_professionals').doc(professional.id);
    const profile = toPublicProfessionalProfile(professional.id, professional.data());
    if (profile?.establishment_id) {
      batch.set(target, profile);
      published += 1;
    } else {
      batch.delete(target);
    }
    pending += 1;
    if (pending === 400) {
      await batch.commit();
      batch = db.batch();
      pending = 0;
    }
  }
  if (pending) await batch.commit();
  console.log(`Catálogo público atualizado: ${published} profissional(is).`);
}

main().catch((error) => {
  console.error('Falha ao atualizar catálogo público:', error);
  process.exitCode = 1;
});
