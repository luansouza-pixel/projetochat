import { auditar, empresaDa, ErroHttp, rota } from '../../../lib/api';
import { lerCsvAutorizados } from '../../../lib/autorizados';
import { prisma } from '../../../lib/prisma';
import { chaveTelefone } from '../../../lib/telefone';

// POST { csv } — importa a planilha. Números importados entram já ativados (sem código):
// a planilha vem de quem administra o cadastro, não do instalador.
export default rota({
  POST: {
    permissao: 'acesso.autorizados',
    executar: async (req, ctx) => {
      const empresaId = empresaDa(ctx);
      const csv = req.body?.csv;
      if (typeof csv !== 'string' || !csv.trim()) throw new ErroHttp(400, 'Envie o conteúdo da planilha.');
      if (csv.length > 500_000) throw new ErroHttp(400, 'Planilha grande demais (máximo 500 KB).');

      const { linhas, erros } = lerCsvAutorizados(csv);
      const [usuarios, filiais] = await Promise.all([
        prisma.usuario.findMany({ where: { empresaId }, select: { id: true, email: true } }),
        prisma.filial.findMany({ where: { empresaId }, select: { id: true, codigo: true } }),
      ]);
      const vendedorPorEmail = new Map(usuarios.map((u) => [u.email.toLowerCase(), u.id]));
      const filialPorCodigo = new Map(filiais.map((f) => [f.codigo, f.id]));
      const agora = new Date();
      let aceitos = 0;

      for (const l of linhas) {
        const vendedorId = l.emailVendedor ? vendedorPorEmail.get(l.emailVendedor) : null;
        if (vendedorId === undefined) {
          erros.push({ linha: l.linha, motivo: `Vendedor não encontrado: ${l.emailVendedor}` });
          continue;
        }
        const filialId = l.codigoFilial ? filialPorCodigo.get(l.codigoFilial) : null;
        if (filialId === undefined) {
          erros.push({ linha: l.linha, motivo: `Filial não encontrada: ${l.codigoFilial}` });
          continue;
        }

        const telefoneChave = chaveTelefone(l.telefone);
        const dados = { nome: l.nome, tipo: l.tipo, codParc: l.codParc, vendedorId, filialId };
        const existente = await prisma.numeroAutorizado.findUnique({
          where: { empresaId_telefoneChave: { empresaId, telefoneChave } },
          select: { id: true, ativadoEm: true },
        });
        if (existente) {
          // Não reativa quem foi desativado; só ativa quem ainda esperava o código
          await prisma.numeroAutorizado.update({
            where: { id: existente.id },
            data: { ...dados, ativadoEm: existente.ativadoEm ?? agora, codigoHash: null, codigoExpiraEm: null },
          });
        } else {
          await prisma.numeroAutorizado.create({
            data: { ...dados, empresaId, telefone: l.telefone, telefoneChave, ativadoEm: agora },
          });
        }
        aceitos++;
      }

      erros.sort((a, b) => a.linha - b.linha);
      auditar(req, ctx, 'importar', 'numeroAutorizado', undefined, { aceitos, rejeitados: erros.length });
      return { aceitos, rejeitados: erros.length, erros };
    },
  },
});
