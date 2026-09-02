import { defineConfig } from 'vitest/config';

// Os testes de regras exigem o emulador do Firebase e possuem um comando
// próprio (`npm run test:rules`). Assim, a verificação normal do projeto
// continua inteiramente local e não depende de Java nem de serviços extras.
export default defineConfig({
  test: {
    exclude: process.env.FIRESTORE_EMULATOR_HOST
      ? ['**/node_modules/**']
      : ['**/node_modules/**', 'tests/firestore.rules.test.js'],
  },
});
