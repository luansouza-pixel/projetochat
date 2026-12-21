import { empresaDa, ErroHttp, rota } from '../../../../lib/api';
import { decifrarCredenciais, executarConsulta, mesclarCredenciaisErp, nomesFiliaisErp, SO_ADMIN } from '../../../../lib/erp/consultar';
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
      // { salvo: true }: testa a integração gravada (quem não é super admin só pode isso)
      const salvo = b.salvo === true;
      if (!salvo && !ctx.usuario.superAdmin) throw new ErroHttp(403, SO_ADMIN);
      const atual = await prisma.integracaoErp.findUnique({ where: { empresaId }, select: { credenciais: true, tipo: true, config: true } });
      if (salvo && !atual) throw new ErroHttp(400, 'Integração ERP ainda não configurada.');
      const tipo = salvo ? atual!.tipo : lerTipo(b.tipo);
      const config = lerConfig(salvo ? atual!.config : b.config);
      const cred = decifrarCredenciais(salvo ? atual!.credenciais : mesclarCredenciaisErp(atual?.credenciais, b.credenciais));
      const busca = String(b.busca ?? '').trim();

      // A resposta crua do ERP é para conferir o mapeamento: só o super admin a recebe
      const semAmostra = <T extends { amostra?: unknown }>(r: T) => {
        if (!ctx.usuario.superAdmin) delete r.amostra;
        return r;
      };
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
        return semAmostra({ ...consulta, diagnostico, ms: Date.now() - inicio, tabelas: config.tabelas });
      }

      const resultado = await executarConsulta(empresaId, tipo, config, cred, busca);
      await marcarTeste();
      return semAmostra({ ...resultado, ms: Date.now() - inicio, tabelas: config.tabelas });
    },
  },
});
