import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import { Timestamp, deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { readFile } from 'node:fs/promises';

const projectId = 'musa-rules-test';
const establishmentId = 'establishment-a';
let testEnvironment;

const appointment = (userId = 'client-a', professionalId = 'professional-a') => ({
  establishment_id: establishmentId,
  user_id: userId,
  status: 'scheduled',
  start_time: Timestamp.fromDate(new Date('2026-09-15T12:00:00.000Z')),
  total_duration: 30,
  total_price: 50,
  services: [],
  professional_id: professionalId,
  professional_ids: [professionalId],
});

async function seed() {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const now = Timestamp.now();
    await setDoc(doc(db, 'establishments', establishmentId), {
      owner_id: 'admin-a',
      nome: 'Estética de Teste',
    });
    await setDoc(doc(db, 'users', 'client-a'), {
      uid: 'client-a', tipo: 'cliente', createdAt: now, last_write_ts: now,
    });
    await setDoc(doc(db, 'users', 'client-b'), {
      uid: 'client-b', tipo: 'cliente', createdAt: now, last_write_ts: now,
    });
    await setDoc(doc(db, 'users', 'staff-a'), {
      uid: 'staff-a', tipo: 'staff', establishment_id: establishmentId,
      professional_id: 'professional-a', createdAt: now, last_write_ts: now,
    });
    await setDoc(doc(db, 'users', 'admin-a'), {
      uid: 'admin-a', tipo: 'admin', establishment_id: establishmentId, createdAt: now, last_write_ts: now,
    });
    await setDoc(doc(db, 'appointments', 'appointment-a'), appointment());
    await setDoc(doc(db, 'appointments', 'appointment-other'), appointment('client-b', 'professional-b'));
    await setDoc(doc(db, 'transactions', 'transaction-a'), {
      establishment_id: establishmentId, professional_id: 'professional-a', total_value: 50, createdAt: now,
    });
    await setDoc(doc(db, 'transactions', 'transaction-other'), {
      establishment_id: establishmentId, professional_id: 'professional-b', total_value: 70, createdAt: now,
    });
    await setDoc(doc(db, 'expenses', 'expense-a'), {
      establishment_id: establishmentId, value: 20, description: 'Material', createdAt: now,
    });
    await setDoc(doc(db, 'manual_clients', 'manual-client-a'), {
      establishment_id: establishmentId, nome: 'Cliente manual',
    });
    await setDoc(doc(db, 'professionals', 'professional-a'), {
      establishment_id: establishmentId,
      auth_uid: 'staff-a',
      nome: 'Profissional de Teste',
      commission_percentage: 10,
      active: true,
      requirePasswordChange: true,
    });
  });
}

beforeAll(async () => {
  testEnvironment = await initializeTestEnvironment({
    projectId,
    firestore: {
      host: '127.0.0.1',
      port: 8085,
      rules: await readFile('firestore.rules', 'utf8'),
    },
  });
});

beforeEach(async () => {
  await testEnvironment.clearFirestore();
  await seed();
});

afterAll(async () => {
  await testEnvironment?.cleanup();
});

describe('Regras do Firestore — isolamento de dados', () => {
  it('impede visitante de ler um agendamento', async () => {
    const db = testEnvironment.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'appointments', 'appointment-a')));
  });

  it('permite que a cliente leia somente o próprio agendamento', async () => {
    const ownerDb = testEnvironment.authenticatedContext('client-a').firestore();
    const otherDb = testEnvironment.authenticatedContext('client-b').firestore();

    await assertSucceeds(getDoc(doc(ownerDb, 'appointments', 'appointment-a')));
    await assertFails(getDoc(doc(otherDb, 'appointments', 'appointment-a')));
  });

  it('impede criação direta de agendamento pelo navegador', async () => {
    const db = testEnvironment.authenticatedContext('client-a').firestore();
    await assertFails(setDoc(doc(db, 'appointments', 'forged-appointment'), appointment('client-a')));
  });

  it('permite que a cliente cancele, mas não edite outros campos do próprio agendamento', async () => {
    const db = testEnvironment.authenticatedContext('client-a').firestore();
    const ref = doc(db, 'appointments', 'appointment-a');

    await assertSucceeds(updateDoc(ref, {
      status: 'cancelled',
      cancelled_at: Timestamp.now(),
      cancelled_by: 'client-a',
      cancelled_via: 'client',
    }));
    await assertFails(updateDoc(ref, { total_price: 1 }));
  });

  it('impede que a profissional altere a própria comissão', async () => {
    const db = testEnvironment.authenticatedContext('staff-a').firestore();
    await assertFails(updateDoc(doc(db, 'professionals', 'professional-a'), {
      commission_percentage: 99,
    }));
  });

  it('permite que a profissional conclua somente o primeiro acesso', async () => {
    const db = testEnvironment.authenticatedContext('staff-a').firestore();
    await assertSucceeds(updateDoc(doc(db, 'professionals', 'professional-a'), {
      requirePasswordChange: false,
      passwordUpdatedAt: Timestamp.now(),
    }));
  });

  it('permite que a profissional leia apenas os próprios agendamentos', async () => {
    const db = testEnvironment.authenticatedContext('staff-a').firestore();
    await assertSucceeds(getDoc(doc(db, 'appointments', 'appointment-a')));
    await assertFails(getDoc(doc(db, 'appointments', 'appointment-other')));
  });

  it('limita a profissional às próprias comissões sem permitir alterações', async () => {
    const db = testEnvironment.authenticatedContext('staff-a').firestore();
    const ownRef = doc(db, 'transactions', 'transaction-a');
    await assertSucceeds(getDoc(ownRef));
    await assertFails(getDoc(doc(db, 'transactions', 'transaction-other')));
    await assertFails(updateDoc(ownRef, { total_value: 999 }));
  });

  it('impede a profissional de acessar despesas e clientes privados', async () => {
    const db = testEnvironment.authenticatedContext('staff-a').firestore();
    await assertFails(getDoc(doc(db, 'expenses', 'expense-a')));
    await assertFails(getDoc(doc(db, 'manual_clients', 'manual-client-a')));
  });

  it('impede que a cliente apague o próprio agendamento', async () => {
    const db = testEnvironment.authenticatedContext('client-a').firestore();
    await assertFails(deleteDoc(doc(db, 'appointments', 'appointment-a')));
  });

  it('permite exclusão apenas pela administradora', async () => {
    const db = testEnvironment.authenticatedContext('admin-a').firestore();
    await assertSucceeds(deleteDoc(doc(db, 'appointments', 'appointment-a')));
  });
});
