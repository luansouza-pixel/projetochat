// Dados iniciais: super admin da plataforma + empresa de demonstração.
// Rode com:  npx prisma db seed
// É idempotente: se a empresa de demonstração já existir, não duplica.
import 'dotenv/config';
import { randomBytes, scrypt } from 'crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Mesmo formato de lib/senha.ts
function gerarHashSenha(senha) {
  const salt = randomBytes(16);
  return new Promise((resolve, reject) =>
    scrypt(senha, salt, 64, (erro, chave) =>
      erro ? reject(erro) : resolve(`scrypt$${salt.toString('base64')}$${chave.toString('base64')}`),
    ),
  );
}

// Manter em sincronia com PERFIS_PADRAO de lib/permissoes.ts
// (o Administrador padrão recebe todas as permissões automaticamente em lib/auth.ts)
const PERFIS_PADRAO = [
  { nome: 'Administrador', descricao: 'Acesso total à empresa', permissoes: [] },
  {
    nome: 'Supervisor',
    descricao: 'Acompanha a equipe, vê todas as conversas e relatórios',
    permissoes: ['atendimento.ver', 'atendimento.responder', 'atendimento.todas', 'atendimento.transferir', 'interno.usar', 'contatos.gerenciar', 'supervisao.ver', 'relatorios.ver', 'produtos.ver', 'orcamentos.ver'],
  },
  {
    nome: 'Operador',
    descricao: 'Atende a fila e as próprias conversas',
    permissoes: ['atendimento.ver', 'atendimento.responder', 'interno.usar', 'contatos.gerenciar', 'produtos.ver'],
  },
];

const token = () => randomBytes(24).toString('base64url');

async function main() {
  const adminEmail = (process.env.SEED_ADMIN_EMAIL || '').toLowerCase();
  const adminSenha = process.env.SEED_ADMIN_SENHA || '';
  const demoEmail = (process.env.SEED_DEMO_EMAIL || 'demo@chat.com').toLowerCase();
  const senhaDemo = process.env.SEED_DEMO_SENHA || '';
  if (!adminEmail || adminSenha.length < 8) {
    throw new Error('Defina SEED_ADMIN_EMAIL e SEED_ADMIN_SENHA (mín. 8 caracteres) no .env. Veja .env.example.');
  }
  // Senha curta aceita só para a empresa de demonstração (validação local)
  if (senhaDemo.length < 6) throw new Error('Defina SEED_DEMO_SENHA (mín. 6 caracteres) no .env.');

  await prisma.usuario.upsert({
    where: { email: adminEmail },
    update: {},
    create: { nome: 'Administrador da Plataforma', email: adminEmail, senhaHash: await gerarHashSenha(adminSenha), superAdmin: true },
  });
  console.log(`Super admin: ${adminEmail}`);

  if (await prisma.empresa.findUnique({ where: { cnpj: '11222333000181' } })) {
    console.log('Empresa de demonstração já existe. Nada mais a fazer.');
    return;
  }

  const empresa = await prisma.empresa.create({ data: { nome: 'TechCorp Soluções', cnpj: '11222333000181', plano: 'FutureChat Pro' } });
  const empresaId = empresa.id;
  const matriz = await prisma.filial.create({ data: { empresaId, nome: 'TechCorp - Matriz', codigo: 'MATRIZ', matriz: true, cidade: 'São Paulo', uf: 'SP' } });
  const loja = await prisma.filial.create({ data: { empresaId, nome: 'TechCorp - Loja Centro', codigo: 'LOJA01', cidade: 'Campinas', uf: 'SP' } });

  const perfis = {};
  for (const p of PERFIS_PADRAO) perfis[p.nome] = await prisma.perfil.create({ data: { ...p, empresaId, padrao: true } });

  const deps = {};
  for (const nome of ['Vendas', 'Suporte', 'Financeiro']) deps[nome] = await prisma.departamento.create({ data: { empresaId, nome } });
  // Contatos autorizados no WhatsApp caem na fila de Vendas
  await prisma.configBot.create({ data: { empresaId, departamentoPadraoId: deps.Vendas.id } });

  await prisma.canal.create({
    data: { empresaId, filialId: matriz.id, nome: 'WhatsApp Matriz', numero: '5511900000001', provedor: 'DIALOG360', webhookToken: token() },
  });
  await prisma.canal.create({
    data: { empresaId, filialId: loja.id, nome: 'WhatsApp Loja Centro', numero: '5519900000002', provedor: 'DIALOG360', webhookToken: token() },
  });

  const hashDemo = await gerarHashSenha(senhaDemo);
  await prisma.usuario.create({
    data: { empresaId, nome: 'Usuário Demo', email: demoEmail, senhaHash: hashDemo, perfilId: perfis.Administrador.id },
  });
  await prisma.usuario.create({
    data: {
      empresaId, nome: 'Ana Clara', email: 'ana@techcorp.local', senhaHash: hashDemo, perfilId: perfis.Supervisor.id,
      departamentos: { create: [{ departamentoId: deps.Vendas.id }] },
    },
  });
  await prisma.usuario.create({
    data: {
      empresaId, nome: 'Carlos TI', email: 'carlos@techcorp.local', senhaHash: hashDemo, perfilId: perfis.Operador.id,
      todasFiliais: false, filiais: { create: [{ filialId: loja.id }] },
      departamentos: { create: [{ departamentoId: deps.Suporte.id }] },
    },
  });

  // Sem contatos nem conversas fictícias: o atendimento começa vazio e se enche com as mensagens reais dos canais.

  console.log(`Empresa de demonstração criada: TechCorp Soluções (usuários ${demoEmail}, ana@ e carlos@techcorp.local com SEED_DEMO_SENHA)`);
}

main()
  .catch((erro) => {
    console.error(erro);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
