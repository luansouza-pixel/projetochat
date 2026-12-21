import type { NextApiResponse } from 'next';
import { expect, test } from 'vitest';
import { responderErro } from '../lib/api';
import { ErroConexaoErp, ErroErp, ErroSemPermissao } from '../lib/erp/tipos';

function resposta() {
  const r = { status: 0, corpo: undefined as unknown, headersSent: false };
  const res = {
    get headersSent() {
      return r.headersSent;
    },
    status(c: number) {
      r.status = c;
      return res;
    },
    json(d: unknown) {
      r.corpo = d;
      return res;
    },
  } as unknown as NextApiResponse;
  return { r, res };
}

test.each([
  ['ErroErp', new ErroErp('Mapeamento errado')],
  ['ErroSemPermissao', new ErroSemPermissao('O Sankhya recusou a leitura de Produto: Acesso negado')],
  ['ErroConexaoErp', new ErroConexaoErp('O ERP não respondeu em 15 segundos (x).')],
])('%s vira 400 com a mensagem', (_nome, erro) => {
  const { r, res } = resposta();
  responderErro(res, erro);
  expect(r.status).toBe(400);
  expect(r.corpo).toEqual({ erro: erro.message });
});
