import { describe, expect, it } from 'vitest';
import { jidDoTelefone, lerMensagemBaileys, lerStatusBaileys, telefoneDoJid, type MensagemBaileys } from '../lib/whatsapp/qrcode/converter';

const agora = new Date('2026-12-12T13:00:00Z');
const DE = '5511988887777@s.whatsapp.net';
const msg = (message: MensagemBaileys['message'], key: Partial<MensagemBaileys['key']> = {}): MensagemBaileys => ({
  key: { id: 'ID1', remoteJid: DE, fromMe: false, ...key },
  message,
  pushName: 'João',
});

describe('telefoneDoJid / jidDoTelefone', () => {
  it('tira o sufixo e o aparelho', () => {
    expect(telefoneDoJid(DE)).toBe('5511988887777');
    expect(telefoneDoJid('5511988887777:12@s.whatsapp.net')).toBe('5511988887777');
  });
  it('outros tipos de endereço não são telefone', () => {
    for (const jid of ['123@lid', '1203630@g.us', 'status@broadcast', '1@newsletter', null, undefined, '']) {
      expect(telefoneDoJid(jid)).toBeNull();
    }
  });
  it('monta o endereço de envio', () => {
    expect(jidDoTelefone('5511988887777')).toBe(DE);
  });
});

describe('lerMensagemBaileys', () => {
  it('texto simples', () => {
    expect(lerMensagemBaileys(msg({ conversation: 'oi' }), agora)).toEqual({
      wamid: 'ID1',
      de: '5511988887777',
      nomePerfil: 'João',
      tipo: 'texto',
      texto: 'oi',
      recebidaEm: agora,
    });
  });

  it('texto estendido, legenda de mídia e mídia sem texto', () => {
    expect(lerMensagemBaileys(msg({ extendedTextMessage: { text: 'link aqui' } }), agora)).toMatchObject({ tipo: 'texto', texto: 'link aqui' });
    expect(lerMensagemBaileys(msg({ imageMessage: { caption: 'foto' } }), agora)).toMatchObject({ tipo: 'midia', texto: 'foto' });
    const audio = lerMensagemBaileys(msg({ audioMessage: {} }), agora);
    expect(audio).toMatchObject({ tipo: 'midia', texto: '[áudio]' });
  });

  it('mídia traz tipo, mime, nome e a mensagem original para baixar', () => {
    const m = msg({ imageMessage: { mimetype: 'image/jpeg', caption: 'x' } });
    expect(lerMensagemBaileys(m, agora)).toMatchObject({ tipo: 'midia', texto: 'x', midia: { tipo: 'imagem', mime: 'image/jpeg', bruta: m } });
    const doc = msg({ documentMessage: { mimetype: 'application/pdf', fileName: 'orc.pdf' } });
    expect(lerMensagemBaileys(doc, agora)).toMatchObject({ texto: '[documento]', midia: { tipo: 'documento', nome: 'orc.pdf', mime: 'application/pdf' } });
    expect(lerMensagemBaileys(msg({ stickerMessage: {} }), agora)).toMatchObject({ texto: '[figurinha]', midia: { tipo: 'figurinha' } });
    expect(lerMensagemBaileys(msg({ videoMessage: {} }), agora)).toMatchObject({ texto: '[vídeo]', midia: { tipo: 'video' } });
    expect(lerMensagemBaileys(msg({ audioMessage: { mimetype: 'audio/ogg; codecs=opus' } }), agora)).toMatchObject({ midia: { tipo: 'audio' } });
  });

  it('localização (fixa e em tempo real) sem texto', () => {
    const fixa = lerMensagemBaileys(msg({ locationMessage: { degreesLatitude: -23.5, degreesLongitude: -46.6, name: 'Obra', address: 'Rua X' } }), agora);
    expect(fixa).toMatchObject({ tipo: 'localizacao', localizacao: { latitude: -23.5, longitude: -46.6, nome: 'Obra', endereco: 'Rua X' } });
    expect(fixa?.texto).toBeUndefined();
    expect(lerMensagemBaileys(msg({ liveLocationMessage: { degreesLatitude: 1, degreesLongitude: 2 } }), agora)).toMatchObject({
      tipo: 'localizacao',
      localizacao: { latitude: 1, longitude: 2 },
    });
  });

  it('desembrulha mensagem temporária e de visualização única', () => {
    expect(lerMensagemBaileys(msg({ ephemeralMessage: { message: { conversation: 'some' } } }), agora)).toMatchObject({ texto: 'some' });
    expect(lerMensagemBaileys(msg({ viewOnceMessageV2: { message: { imageMessage: { caption: 'uma vez' } } } }), agora)).toMatchObject({
      tipo: 'midia',
      texto: 'uma vez',
    });
  });

  it('remetente por LID usa o telefone alternativo', () => {
    const m = msg({ conversation: 'oi' }, { remoteJid: '987654@lid', remoteJidAlt: DE });
    expect(lerMensagemBaileys(m, agora)).toMatchObject({ de: '5511988887777' });
    expect(lerMensagemBaileys(msg({ conversation: 'oi' }, { remoteJid: '987654@lid' }), agora)).toBeNull();
  });

  it('ignora o que não é conversa individual nova', () => {
    expect(lerMensagemBaileys(msg({ conversation: 'eu' }, { fromMe: true }), agora)).toBeNull();
    expect(lerMensagemBaileys(msg({ conversation: 'grupo' }, { remoteJid: '1203630@g.us' }), agora)).toBeNull();
    expect(lerMensagemBaileys(msg({ conversation: 'status' }, { remoteJid: 'status@broadcast' }), agora)).toBeNull();
    expect(lerMensagemBaileys(msg({ conversation: 'canal' }, { remoteJid: '1@newsletter' }), agora)).toBeNull();
    expect(lerMensagemBaileys(msg({ reactionMessage: { text: '👍' } }), agora)).toBeNull();
    expect(lerMensagemBaileys(msg({ protocolMessage: { type: 0 } }), agora)).toBeNull();
    expect(lerMensagemBaileys(msg(null), agora)).toBeNull();
    expect(lerMensagemBaileys(msg({ conversation: 'x' }, { id: null }), agora)).toBeNull();
  });

  it('tipo desconhecido vira "outro"', () => {
    expect(lerMensagemBaileys(msg({ locationMessage: { degreesLatitude: 1 } }), agora)).toMatchObject({ tipo: 'outro' });
  });
});

describe('lerStatusBaileys', () => {
  const st = (status: number | null | undefined, fromMe = true) => lerStatusBaileys({ key: { id: 'ID9', fromMe }, update: { status } });

  it('converte os status de entrega', () => {
    expect(st(2)).toEqual({ wamid: 'ID9', status: 'ENVIADA' });
    expect(st(3)).toEqual({ wamid: 'ID9', status: 'ENTREGUE' });
    expect(st(4)).toEqual({ wamid: 'ID9', status: 'LIDA' });
    expect(st(5)).toEqual({ wamid: 'ID9', status: 'LIDA' });
    expect(st(0)).toEqual({ wamid: 'ID9', status: 'ERRO', erro: 'Falha no envio pelo WhatsApp' });
  });

  it('ignora mensagens recebidas e atualizações sem status', () => {
    expect(st(3, false)).toBeNull();
    expect(st(undefined)).toBeNull();
    expect(st(1)).toBeNull();
  });
});
