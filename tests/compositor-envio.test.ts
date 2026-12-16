import { describe, expect, test } from 'vitest';
import { acaoDoEnvio } from '../lib/arquivosCliente';

// Regra do botão Enviar do compositor (components/chat/Compositor.tsx)
describe('acaoDoEnvio', () => {
  const foto = { name: 'a.jpg', type: 'image/jpeg' };
  const mp3 = { name: 'm.mp3', type: 'audio/mpeg' };

  test('em nota interna, um anexo pendente nunca é enviado (a nota não pode virar legenda ao cliente)', () => {
    expect(acaoDoEnvio({ pendente: foto, somenteTexto: true, texto: 'cliente irritado' })).toEqual({ tipo: 'texto', texto: 'cliente irritado' });
    expect(acaoDoEnvio({ pendente: foto, somenteTexto: true, texto: '  ' })).toEqual({ tipo: 'nada' });
  });

  test('anexo com legenda; áudio não leva legenda', () => {
    expect(acaoDoEnvio({ pendente: foto, somenteTexto: false, texto: ' peça ' })).toEqual({ tipo: 'arquivo', legenda: 'peça' });
    expect(acaoDoEnvio({ pendente: foto, somenteTexto: false, texto: '' })).toEqual({ tipo: 'arquivo' });
    expect(acaoDoEnvio({ pendente: mp3, somenteTexto: false, texto: 'ouça' })).toEqual({ tipo: 'arquivo' });
  });

  test('sem anexo: texto ou nada', () => {
    expect(acaoDoEnvio({ pendente: null, somenteTexto: false, texto: 'oi' })).toEqual({ tipo: 'texto', texto: 'oi' });
    expect(acaoDoEnvio({ pendente: null, somenteTexto: false, texto: '' })).toEqual({ tipo: 'nada' });
  });
});
