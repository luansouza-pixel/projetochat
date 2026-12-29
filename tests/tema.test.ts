import { describe, expect, test } from 'vitest';
import { contraste, criarCores, variaveisCss } from '../lib/tema';

describe.each([['claro', false], ['escuro', true]] as const)('tema %s', (_nome, escuro) => {
  const c = criarCores(escuro);
  test.each([
    ['texto no cartão', c.textMain, c.bgPanel],
    ['texto secundário no fundo', c.textMuted, c.bgScreen],
    ['texto secundário no realce', c.textMuted, c.bgSubtle],
    ['branco no botão principal', '#FFFFFF', c.accent],
    ['branco no botão de sucesso', '#FFFFFF', c.sucessoFundo],
    ['branco no aviso de erro', '#FFFFFF', c.perigoFundo],
    ['branco na pendência', '#FFFFFF', c.pendencia],
    ['branco no chat interno', '#FFFFFF', c.internoFundo],
    ['destaque no cartão', c.accentTexto, c.bgPanel],
    ['destaque no item selecionado', c.accentTexto, c.bgSelecionado],
    ['sucesso no cartão', c.success, c.bgPanel],
    ['alerta no cartão', c.warning, c.bgPanel],
    ['perigo no cartão', c.danger, c.bgPanel],
    ['texto no balão do bot', c.textMain, c.bgChatBot],
    ['selo do bot', c.bot, c.bgPanel],
  ])('%s tem contraste de pelo menos 4,5', (_caso, texto, fundo) => {
    expect(contraste(texto, fundo)).toBeGreaterThanOrEqual(4.5);
  });
});

test('as cores pedidas valem no tema claro e viram variáveis CSS', () => {
  const c = criarCores(false);
  expect(c).toMatchObject({ bgScreen: '#F8FAFC', bgPanel: '#FFFFFF', border: '#E2E8F0', accent: '#1D4ED8' });
  expect(variaveisCss(c)).toContain('--accent:#1D4ED8');
  expect(variaveisCss(c)).toContain('--bg-panel:#FFFFFF');
});
