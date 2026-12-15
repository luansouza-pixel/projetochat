import { describe, expect, test } from 'vitest';
import { lerWebhook } from '../lib/whatsapp/webhook';

/** Monta um corpo no formato da Cloud API (o mesmo que a 360dialog entrega). */
function corpo(value: Record<string, unknown>) {
  return {
    object: 'whatsapp_business_account',
    entry: [{ id: 'WABA', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', ...value } }] }],
  };
}

const contato = { contacts: [{ profile: { name: 'João' }, wa_id: '5511988887777' }] };

function mensagem(extra: Record<string, unknown>) {
  return corpo({ ...contato, messages: [{ from: '5511988887777', id: 'wamid.1', timestamp: '1765540800', ...extra }] });
}

describe('lerWebhook — mensagens', () => {
  test('texto', () => {
    const { mensagens, status } = lerWebhook(mensagem({ type: 'text', text: { body: 'oi' } }));
    expect(status).toEqual([]);
    expect(mensagens).toEqual([
      { wamid: 'wamid.1', de: '5511988887777', nomePerfil: 'João', tipo: 'texto', texto: 'oi', recebidaEm: new Date(1765540800 * 1000) },
    ]);
  });

  test('resposta de botão', () => {
    const { mensagens } = lerWebhook(
      mensagem({ type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'b1', title: 'Sim' } } }),
    );
    expect(mensagens[0]).toMatchObject({ tipo: 'escolha', idEscolha: 'b1', texto: 'Sim' });
  });

  test('resposta de lista', () => {
    const { mensagens } = lerWebhook(
      mensagem({ type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'l2', title: 'Consultar', description: 'x' } } }),
    );
    expect(mensagens[0]).toMatchObject({ tipo: 'escolha', idEscolha: 'l2', texto: 'Consultar' });
  });

  test('áudio vira mídia com marcador', () => {
    const { mensagens } = lerWebhook(mensagem({ type: 'audio', audio: { id: 'm1' } }));
    expect(mensagens[0]).toMatchObject({ tipo: 'midia', texto: '[áudio]' });
  });

  test('imagem com legenda usa a legenda', () => {
    const { mensagens } = lerWebhook(mensagem({ type: 'image', image: { id: 'm1', caption: 'foto' } }));
    expect(mensagens[0]).toMatchObject({ tipo: 'midia', texto: 'foto' });
  });

  test('figurinha vira mídia', () => {
    const { mensagens } = lerWebhook(mensagem({ type: 'sticker', sticker: { id: 'm1' } }));
    expect(mensagens[0]).toMatchObject({ tipo: 'midia', texto: '[figurinha]' });
  });

  test('tipo desconhecido vira outro sem texto', () => {
    const { mensagens } = lerWebhook(mensagem({ type: 'location', location: {} }));
    expect(mensagens[0]).toMatchObject({ tipo: 'outro' });
    expect(mensagens[0].texto).toBeUndefined();
  });
});

describe('lerWebhook — status', () => {
  test('entregue, lida e falha', () => {
    const { status, mensagens } = lerWebhook(
      corpo({
        statuses: [
          { id: 'w1', status: 'sent' },
          { id: 'w2', status: 'delivered' },
          { id: 'w3', status: 'read' },
          { id: 'w4', status: 'failed', errors: [{ code: 131047, title: 'Re-engagement message' }] },
        ],
      }),
    );
    expect(mensagens).toEqual([]);
    expect(status).toEqual([
      { wamid: 'w1', status: 'ENVIADA' },
      { wamid: 'w2', status: 'ENTREGUE' },
      { wamid: 'w3', status: 'LIDA' },
      { wamid: 'w4', status: 'ERRO', erro: 'Re-engagement message' },
    ]);
  });
});

describe('lerWebhook — entradas inválidas', () => {
  test('null e objetos estranhos devolvem listas vazias', () => {
    expect(lerWebhook(null)).toEqual({ mensagens: [], status: [] });
    expect(lerWebhook({ foo: 1 })).toEqual({ mensagens: [], status: [] });
    expect(lerWebhook({ entry: 'x' })).toEqual({ mensagens: [], status: [] });
    expect(lerWebhook(corpo({ messages: [{ type: 'text' }] }))).toEqual({ mensagens: [], status: [] });
  });
});
