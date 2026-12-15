import { randomBytes } from 'crypto';
import { describe, expect, test } from 'vitest';
import { conferirCodigo, gerarCodigo, hashCodigo } from '../lib/acesso/codigo';
import { decidirAcesso, type EstadoAcesso } from '../lib/acesso/decidir';
import { TEXTOS_ACESSO } from '../lib/acesso/textos';

process.env.CHAVE_MESTRA = randomBytes(32).toString('base64');

const agora = new Date('2026-12-12T12:00:00Z');
const horasAtras = (h: number) => new Date(agora.getTime() - h * 3600000);
const emDias = (d: number) => new Date(agora.getTime() + d * 86400000);

const ID = 7;
const CODIGO = '482913';

type Parcial = Omit<Partial<EstadoAcesso>, 'autorizado'> & { autorizado?: Partial<NonNullable<EstadoAcesso['autorizado']>> | null };

function estado(parcial: Parcial = {}): EstadoAcesso {
  const { autorizado, ...resto } = parcial;
  return {
    exigirCodigo: true,
    ultimoNegadoEm: null,
    ...resto,
    autorizado:
      autorizado === null
        ? null
        : {
            id: ID,
            ativo: true,
            ativadoEm: null,
            codigoHash: hashCodigo(CODIGO, ID),
            codigoExpiraEm: emDias(7),
            tentativasCodigo: 0,
            ...autorizado,
          },
  };
}

describe('decidirAcesso — números não autorizados', () => {
  test('número não cadastrado é negado', () => {
    expect(decidirAcesso(estado({ autorizado: null }), 'oi', agora)).toEqual({ acao: 'negar' });
  });

  test('negado há 2h é ignorado (não responde de novo)', () => {
    expect(decidirAcesso(estado({ autorizado: null, ultimoNegadoEm: horasAtras(2) }), 'oi', agora)).toEqual({ acao: 'ignorar' });
  });

  test('negado há 25h é negado de novo', () => {
    expect(decidirAcesso(estado({ autorizado: null, ultimoNegadoEm: horasAtras(25) }), 'oi', agora)).toEqual({ acao: 'negar' });
  });

  test('autorizado inativo é negado, mesmo já ativado', () => {
    expect(decidirAcesso(estado({ autorizado: { ativo: false, ativadoEm: horasAtras(100) } }), 'oi', agora)).toEqual({ acao: 'negar' });
  });

  test('autorizado inativo não consegue ativar com o código certo', () => {
    expect(decidirAcesso(estado({ autorizado: { ativo: false } }), CODIGO, agora)).toEqual({ acao: 'negar' });
  });
});

describe('decidirAcesso — autorizados', () => {
  test('já ativado é liberado', () => {
    expect(decidirAcesso(estado({ autorizado: { ativadoEm: horasAtras(1) } }), 'oi', agora)).toEqual({ acao: 'liberado' });
  });

  test('sem exigência de código é liberado sem ativação', () => {
    expect(decidirAcesso(estado({ exigirCodigo: false }), 'oi', agora)).toEqual({ acao: 'liberado' });
  });

  test('código certo ativa', () => {
    expect(decidirAcesso(estado(), CODIGO, agora)).toEqual({ acao: 'ativar' });
  });

  test('código certo com espaços ativa', () => {
    expect(decidirAcesso(estado(), ' 482 913 ', agora)).toEqual({ acao: 'ativar' });
  });

  test('código errado informa as tentativas restantes', () => {
    expect(decidirAcesso(estado(), '111111', agora)).toEqual({ acao: 'codigoErrado', restantes: 4 });
  });

  test('quinta tentativa errada bloqueia', () => {
    expect(decidirAcesso(estado({ autorizado: { tentativasCodigo: 4 } }), '111111', agora)).toEqual({ acao: 'codigoBloqueado' });
  });

  test('bloqueado continua bloqueado mesmo com o código certo', () => {
    expect(decidirAcesso(estado({ autorizado: { tentativasCodigo: 5 } }), CODIGO, agora)).toEqual({ acao: 'codigoBloqueado' });
  });

  test('código expirado, mesmo certo, pede um novo', () => {
    expect(decidirAcesso(estado({ autorizado: { codigoExpiraEm: horasAtras(1) } }), CODIGO, agora)).toEqual({ acao: 'codigoExpirado' });
  });

  test('sem código gerado pede um novo', () => {
    expect(decidirAcesso(estado({ autorizado: { codigoHash: null, codigoExpiraEm: null } }), 'oi', agora)).toEqual({ acao: 'codigoExpirado' });
  });

  test('texto qualquer pede o código', () => {
    expect(decidirAcesso(estado(), 'oi', agora)).toEqual({ acao: 'pedirCodigo' });
  });

  test('mídia sem texto pede o código', () => {
    expect(decidirAcesso(estado(), undefined, agora)).toEqual({ acao: 'pedirCodigo' });
  });

  test('número com mais de 6 dígitos não conta como tentativa', () => {
    expect(decidirAcesso(estado(), '11988887777', agora)).toEqual({ acao: 'pedirCodigo' });
  });
});

describe('código de ativação', () => {
  test('gerarCodigo sempre tem 6 dígitos', () => {
    for (let i = 0; i < 100; i++) expect(gerarCodigo()).toMatch(/^\d{6}$/);
  });

  test('conferirCodigo aceita o código certo', () => {
    expect(conferirCodigo(CODIGO, ID, hashCodigo(CODIGO, ID))).toBe(true);
  });

  test('conferirCodigo não aceita o mesmo código de outro número', () => {
    expect(conferirCodigo(CODIGO, ID + 1, hashCodigo(CODIGO, ID))).toBe(false);
  });

  test('conferirCodigo não aceita hash malformado', () => {
    expect(conferirCodigo(CODIGO, ID, 'abc')).toBe(false);
  });
});

describe('textos', () => {
  test('textos exatos do plano', () => {
    expect(TEXTOS_ACESSO.negado).toBe('Este canal é exclusivo para parceiros cadastrados. Fale com seu vendedor para solicitar acesso.');
    expect(TEXTOS_ACESSO.pedirCodigo).toBe('Olá! Para ativar seu acesso, envie o código de 6 dígitos que seu vendedor passou.');
    expect(TEXTOS_ACESSO.codigoErrado).toBe('Código incorreto. Você ainda tem {restantes} tentativa(s).');
    expect(TEXTOS_ACESSO.codigoBloqueado).toBe('Muitas tentativas incorretas. Peça um novo código ao seu vendedor.');
    expect(TEXTOS_ACESSO.codigoExpirado).toBe('Seu código de ativação expirou. Peça um novo código ao seu vendedor.');
    expect(TEXTOS_ACESSO.ativado).toBe('Acesso ativado! ✅ Um vendedor vai te atender em instantes.');
  });
});
