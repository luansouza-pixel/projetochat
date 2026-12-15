import { spawnSync } from 'child_process';
import ffmpeg from 'ffmpeg-static';
import { describe, expect, test } from 'vitest';
import { detectarTipo } from '../lib/arquivos/tipo';
import { converterParaVoz } from '../lib/arquivos/voz';

/** 1 s de áudio em webm/opus, como o Chrome grava */
function webmDeTeste(): Buffer {
  const r = spawnSync(ffmpeg as unknown as string, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:a', 'libopus', '-f', 'webm', 'pipe:1'], {
    maxBuffer: 10 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(String(r.stderr));
  return r.stdout;
}

describe('converterParaVoz', () => {
  test('webm vira ogg/opus (mensagem de voz do WhatsApp)', async () => {
    const entrada = webmDeTeste();
    expect(detectarTipo(entrada, 'voz.webm')?.mime).toBe('audio/webm');
    const saida = await converterParaVoz(entrada);
    expect(saida.subarray(0, 4).toString('latin1')).toBe('OggS');
    expect(detectarTipo(saida, 'voz.ogg')?.mime).toBe('audio/ogg');
  }, 30000);

  test('conteúdo que não é áudio é recusado', async () => {
    await expect(converterParaVoz(Buffer.from('lixo'))).rejects.toThrow('Não foi possível converter o áudio.');
  }, 30000);
});
