import { ErroApi } from './cliente';

// Envio de arquivos do navegador para o painel (POST /api/arquivos). Usado pelo chat.

export type ArquivoResumo = { id: number; nome: string; mime: string; tamanho: number };

export const LIMITE_UPLOAD_CLIENTE = 16 * 1024 * 1024;
export const MSG_ARQUIVO_GRANDE = 'Arquivo maior que 16 MB.';

/** Tipos que o seletor de arquivos oferece (o servidor confere o conteúdo de verdade) */
export const ACEITOS = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,audio/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.zip,.txt,.csv';

export async function enviarArquivo(arquivo: Blob, nome: string, voz = false): Promise<ArquivoResumo> {
  if (arquivo.size > LIMITE_UPLOAD_CLIENTE) throw new ErroApi(413, MSG_ARQUIVO_GRANDE);
  const resposta = await fetch(`/api/arquivos${voz ? '?voz=1' : ''}`, {
    method: 'POST',
    headers: { 'X-Nome-Arquivo': encodeURIComponent(nome) },
    body: arquivo,
    credentials: 'same-origin',
  });
  if (resposta.status === 401 && typeof window !== 'undefined') window.location.href = '/login';
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new ErroApi(resposta.status, dados.erro || `Erro ${resposta.status}`, dados);
  return dados as ArquivoResumo;
}

export function formatarTamanho(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

export const urlArquivo = (id: number) => `/api/arquivos/${id}`;
