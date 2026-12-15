// Postgres local para desenvolvimento/validação, guardado em .banco-local/ dentro do projeto.
// Uso:  npm run db:local   (deixe o terminal aberto; Ctrl+C para parar)
// Conexão: postgresql://postgres:local@localhost:5433/futurechat
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'fs';
import path from 'path';

const pasta = path.resolve('.banco-local', 'dados');
const PORTA = Number(process.env.BANCO_LOCAL_PORTA || 5433);
const NOME_BANCO = 'futurechat';

const pg = new EmbeddedPostgres({
  databaseDir: pasta,
  user: 'postgres',
  password: 'local',
  port: PORTA,
  persistent: true,
  // UTF8: mensagens do WhatsApp trazem emojis (o padrão do Windows seria WIN1252).
  // Só vale para bancos criados do zero; um .banco-local já existente mantém a codificação antiga.
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  onLog: () => {},
  onError: (erro) => console.error('[postgres]', String(erro).trim()),
});

const primeiraVez = !existsSync(path.join(pasta, 'PG_VERSION'));
if (primeiraVez) {
  console.log(`Criando banco local em ${pasta} ...`);
  await pg.initialise();
}

await pg.start();
if (primeiraVez) await pg.createDatabase(NOME_BANCO);

console.log(`Postgres local rodando: postgresql://postgres:local@localhost:${PORTA}/${NOME_BANCO}`);
console.log('Ctrl+C para parar.');

let parando = false;
const parar = async () => {
  if (parando) return;
  parando = true;
  console.log('\nParando o Postgres local...');
  await pg.stop().catch(() => undefined);
  process.exit(0);
};
process.on('SIGINT', parar);
process.on('SIGTERM', parar);

// mantém o processo vivo
setInterval(() => {}, 1 << 30);
