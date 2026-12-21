import { vi } from 'vitest';

// Sankhya falso (fetch simulado, com estado) para os testes de orçamento: login OAuth, parceiro, incluirNota e leitura da nota.
// Desfazer com vi.unstubAllGlobals() no afterEach.

type Nota = { nunota: number; observacao: string; corpo: unknown };
/** Opções lidas a cada chamada (o teste pode mudar no meio) */
type Opcoes = { parceiroAtivo?: boolean; parceiroErro?: boolean; falharAposGravar?: number; falharSemGravar?: number; falharTotais?: number };

export function sankhyaFalso(opcoes: Opcoes = {}) {
  const notas: Nota[] = [];
  const s = { incluirNota: 0, notas, opcoes, buscasPorMarca: [] as string[][] };
  vi.stubGlobal('fetch', async (url: URL | string, init: RequestInit = {}) => {
    const json = (dados: unknown) => new Response(JSON.stringify(dados), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const registros = (campos: string[], linhas: unknown[][]) =>
      json({
        status: '1',
        responseBody: {
          entities: {
            total: String(linhas.length),
            metadata: { fields: { field: campos.map((name) => ({ name })) } },
            entity: linhas.map((l) => Object.fromEntries(l.map((v, i) => [`f${i}`, { $: String(v) }]))),
          },
        },
      });
    if (String(url).endsWith('/authenticate')) return json({ access_token: 'AT1', expires_in: 300 });
    const corpo = JSON.parse(String(init.body ?? '{}'));
    const dataSet = corpo.requestBody?.dataSet;
    if (corpo.serviceName === 'CACSP.incluirNota') {
      s.incluirNota++;
      await new Promise((r) => setTimeout(r, 30)); // dá tempo de uma segunda confirmação chegar junto
      if (opcoes.falharSemGravar && s.incluirNota <= opcoes.falharSemGravar) throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
      const nota = { nunota: 5000 + s.incluirNota, observacao: corpo.requestBody.nota.cabecalho.OBSERVACAO.$, corpo: corpo.requestBody };
      notas.push(nota);
      if (opcoes.falharAposGravar && s.incluirNota <= opcoes.falharAposGravar) throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
      return json({ status: '1', responseBody: { pk: { NUNOTA: { $: String(nota.nunota) } } } });
    }
    switch (dataSet?.rootEntity) {
      case 'Parceiro':
        if (opcoes.parceiroErro) return json({ status: '0', statusMessage: 'Erro interno do Sankhya' });
        return registros(['CODPARC', 'ATIVO', 'BLOQUEAR'], [[77, opcoes.parceiroAtivo === false ? 'N' : 'S', 'N']]);
      case 'CabecalhoNota':
        if (dataSet.criteria.expression.$.includes('OBSERVACAO')) {
          s.buscasPorMarca.push(dataSet.criteria.parameter.map((p: { $: string }) => p.$));
          return registros(['NUNOTA', 'OBSERVACAO'], notas.map((n) => [n.nunota, n.observacao]));
        }
        if (opcoes.falharTotais) {
          opcoes.falharTotais--;
          return json({ status: '0', statusMessage: 'Falha ao ler a nota' });
        }
        return registros(['NUNOTA', 'VLRNOTA'], [[dataSet.criteria.parameter[0].$, '1234.5']]);
      case 'ItemNota':
        return registros(['NUNOTA', 'SEQUENCIA', 'CODPROD', 'VLRUNIT', 'VLRTOT'], [
          [dataSet.criteria.parameter[0].$, 1, 10234, '100.45', '1004.5'],
          [dataSet.criteria.parameter[0].$, 2, 555, '92', '230'],
        ]);
    }
    return json({ status: '0', statusMessage: `inesperado: ${corpo.serviceName}` });
  });
  return s;
}

