import { spawn } from 'child_process';
import ffmpeg from 'ffmpeg-static';

// O navegador grava em webm/opus; o WhatsApp só toca como mensagem de voz em ogg/opus.
// O ffmpeg vem no pacote ffmpeg-static (sem instalação manual).

const TEMPO_MAXIMO_MS = 60000;
const ERRO = 'Não foi possível converter o áudio.';

export function converterParaVoz(dados: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (!ffmpeg) return reject(new Error(ERRO));
    const processo = spawn(ffmpeg as unknown as string, [
      '-hide_banner', '-loglevel', 'error',
      '-i', 'pipe:0',
      '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k',
      '-f', 'ogg', 'pipe:1',
    ]);
    const partes: Buffer[] = [];
    let terminou = false;
    const fim = (erro?: Error, saida?: Buffer) => {
      if (terminou) return;
      terminou = true;
      clearTimeout(relogio);
      if (erro) reject(erro);
      else resolve(saida!);
    };
    const relogio = setTimeout(() => {
      processo.kill('SIGKILL');
      fim(new Error(ERRO));
    }, TEMPO_MAXIMO_MS);

    processo.stdout.on('data', (p: Buffer) => partes.push(p));
    processo.stderr.on('data', () => undefined);
    processo.on('error', () => fim(new Error(ERRO)));
    processo.on('close', (codigo) => {
      const saida = Buffer.concat(partes);
      if (codigo !== 0 || saida.length < 4 || saida.subarray(0, 4).toString('latin1') !== 'OggS') return fim(new Error(ERRO));
      fim(undefined, saida);
    });
    // ffmpeg pode fechar a entrada antes de ler tudo (conteúdo inválido): ignora EPIPE
    processo.stdin.on('error', () => undefined);
    processo.stdin.end(dados);
  });
}
