/**
 * Adiciona professional_ids aos agendamentos legados para que as regras
 * consigam limitar cada profissional aos próprios atendimentos.
 */
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.firestore();

function professionalIds(appointment) {
  const services = Array.isArray(appointment.services) ? appointment.services : [];
  const ids = services
    .map((service) => service?.professional_id)
    .filter((id) => typeof id === 'string' && id.length > 0);
  if (typeof appointment.professional_id === 'string' && appointment.professional_id) {
    ids.push(appointment.professional_id);
  }
  return [...new Set(ids)];
}

async function main() {
  const snapshot = await db.collection('appointments').get();
  let batch = db.batch();
  let pending = 0;
  let updated = 0;

  for (const appointment of snapshot.docs) {
    const data = appointment.data();
    const ids = professionalIds(data);
    if (ids.length === 0 || (Array.isArray(data.professional_ids)
      && ids.every((id) => data.professional_ids.includes(id)))) continue;

    batch.update(appointment.ref, { professional_ids: ids });
    pending += 1;
    updated += 1;
    if (pending === 400) {
      await batch.commit();
      batch = db.batch();
      pending = 0;
    }
  }

  if (pending) await batch.commit();
  console.log(`Agendamentos atualizados: ${updated}.`);
}

main().catch((error) => {
  console.error('Falha ao atualizar profissionais dos agendamentos:', error);
  process.exitCode = 1;
});
