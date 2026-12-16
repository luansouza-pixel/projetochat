import { empresaDa, rota } from '../../../../lib/api';
import { decifrarCredenciais, executarConsulta, mesclarCredenciaisErp, nomesFiliaisErp } from '../../../../lib/erp/consultar';
import { lerConfig, lerTipo } from '../../../../lib/erp/mapear';
import { diagnosticarSankhya } from '../../../../lib/erp/sankhya';
import { ErroErp } from '../../../../lib/erp/tipos';
import { prisma } from '../../../../lib/prisma';

// POST { busca, tipo, config, credenciais } — testa a configuração que está NA TELA (sem salvar),
// usando as credenciais gravadas quando o campo foi deixado em branco. Não usa cache.
// Sankhya: devolve também o diagnóstico (login, SQL, serviços, orçamento); a busca é opcional e,
// se falhar, o erro vem junto do diagnóstico em vez de derrubar o teste.
export default rota({
  POST: {
    permissao: 'integracoes.gerenciar',
    executar: async (req, ctx) => {
      const empresaId = empresaDa(ctx);
      const b = (req.body ?? {}) as Record<string, unknown>;
      const tipo = lerTipo(b.tipo);
      const config = lerConfig(b.config);
      const atual = await prisma.integracaoErp.findUnique({ where: { empresaId }, select: { credenciais: true } });
      const cred = decifrarCredenciais(mesclarCredenciaisErp(atual?.credenciais, b.credenciais));
      const busca = String(b.busca ?? '').trim();

      const inicio = Date.now();
      const marcarTeste = async () => {
        if (atual) await prisma.integracaoErp.update({ where: { empresaId }, data: { ultimoTesteEm: new Date() } });
      };

      if (tipo === 'SANKHYA') {
        const diagnostico = await diagnosticarSankhya(empresaId, config, cred, await nomesFiliaisErp(empresaId));
        let consulta: { produtos: unknown[]; amostra?: unknown; erro?: string } = { produtos: [] };
        if (busca && diagnostico.login.ok) {
          try {
            consulta = await executarConsulta(empresaId, tipo, config, cred, busca);
          } catch (e) {
            if (!(e instanceof ErroErp)) throw e;
            consulta = { produtos: [], erro: e.message };
          }
        }
        await marcarTeste();
        return { ...consulta, diagnostico, ms: Date.now() - inicio, tabelas: config.tabelas };
      }

      const resultado = await executarConsulta(empresaId, tipo, config, cred, busca);
      await marcarTeste();
      return { ...resultado, ms: Date.now() - inicio, tabelas: config.tabelas };
    },
  },
});
