import { defineConfig } from 'vitest/config';

// `npm test` roda os testes unitários (sem banco).
// `npm run test:banco` (scripts/testar-banco.mjs) define TESTE_BANCO=1 e roda só os *.banco.test.ts
// contra DATABASE_URL_TESTE, um arquivo por vez.
const comBanco = process.env.TESTE_BANCO === '1';

export default defineConfig({
  test: {
    environment: 'node',
    include: comBanco ? ['tests/**/*.banco.test.ts'] : ['tests/**/*.test.ts'],
    exclude: comBanco ? [] : ['tests/**/*.banco.test.ts'],
    fileParallelism: !comBanco,
    // Testes de banco limpam e recriam a empresa a cada caso (TRUNCATE em cascata): mais lentos que os unitários
    testTimeout: comBanco ? 20000 : 5000,
  },
});
