// Roda os testes que usam banco (tests/**/*.banco.test.ts) contra DATABASE_URL_TESTE.
// Uso: npm run test:banco [-- filtro]
// Antes: deixe o Postgres local rodando (npm run db:local).
import { PrismaClient } from '@prisma/client';
import { spawnSync } from 'child_process';
import { existsSync } from 'fs';

if (existsSync('.env')) process.loadEnvFile('.env');

const url = process.env.DATABASE_URL_TESTE;
if (!url) {
  console.error('Defina DATABASE_URL_TESTE no .env (veja .env.example).');
  process.exit(1);
}
if (url === process.env.DATABASE_URL) {
  console.error('DATABASE_URL_TESTE não pode ser igual a DATABASE_URL: os testes esvaziam o banco.');
  process.exit(1);
}

// O banco de teste precisa ser UTF8 (mensagens do WhatsApp trazem emojis).
// No Windows o Postgres local nasce em WIN1252, então criamos o banco explicitamente.
const alvo = new URL(url);
const nomeBanco = decodeURIComponent(alvo.pathname.slice(1));
if (!/^[A-Za-z0-9_]+$/.test(nomeBanco)) {
  console.error(`Nome de banco de teste inválido: ${nomeBanco}`);
  process.exit(1);
}
const manutencao = new URL(url);
manutencao.pathname = '/postgres';
const admin = new PrismaClient({ datasources: { db: { url: manutencao.toString() } } });
try {
  const [existente] = await admin.$queryRawUnsafe(
    `select pg_encoding_to_char(encoding) as enc from pg_database where datname = '${nomeBanco}'`,
  );
  if (!existente) {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${nomeBanco}" ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'`);
    console.log(`Banco de teste ${nomeBanco} criado em UTF8.`);
  } else if (existente.enc !== 'UTF8') {
    console.error(`O banco de teste ${nomeBanco} está em ${existente.enc}. Apague-o (DROP DATABASE "${nomeBanco}") para ser recriado em UTF8.`);
    process.exit(1);
  }
} finally {
  await admin.$disconnect();
}

const env = { ...process.env, DATABASE_URL: url, TESTE_BANCO: '1' };
const rodar = (args) => spawnSync(process.execPath, args, { stdio: 'inherit', env });

// Aplica as migrations pendentes. Cada teste esvazia as tabelas com limparBanco().
const migracao = rodar(['node_modules/prisma/build/index.js', 'migrate', 'deploy']);
if (migracao.status !== 0) process.exit(migracao.status ?? 1);

const testes = rodar(['node_modules/vitest/vitest.mjs', 'run', ...process.argv.slice(2)]);
process.exit(testes.status ?? 1);
