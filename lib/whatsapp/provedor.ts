import type { ProvedorCanal } from '@prisma/client';
import { credenciaisDoCanal } from '../canais';
import { jidDoTelefone } from './qrcode/converter';
import { MSG_QRCODE_DESLIGADO, qrcodeHabilitado } from './qrcode/habilitado';
import { socketConectado } from './qrcode/sessao';
import type { ConteudoSaida, MidiaEntrada } from './tipos';

// Envio de mensagens pelo provedor do canal: 360dialog (Cloud API) ou, só em testes, WhatsApp comum por QR Code.

/** Bytes do arquivo de uma mensagem de mídia, carregados pela fila na hora do envio */
export type AnexoSaida = { dados: Buffer; mime: string; nome: string };

export interface ProvedorWhatsApp {
  enviar(para: string, conteudo: ConteudoSaida, anexo?: AnexoSaida): Promise<{ wamid: string }>;
  /** Baixa uma mídia recebida. Só é chamado depois da verificação de acesso do remetente. */
  baixarMidia(midia: MidiaEntrada): Promise<{ dados: Buffer; mime: string }>;
}

/** Maior mídia recebida que o painel aceita guardar */
export const LIMITE_MIDIA_RECEBIDA = 100 * 1024 * 1024;
export const MSG_ARQUIVO_AUSENTE = 'Arquivo não encontrado.';

/** Falha de envio. `definitivo` = não adianta tentar de novo (ex.: número inválido, parâmetro errado). */
export class ErroEnvio extends Error {
  constructor(
    mensagem: string,
    public status: number,
    public definitivo: boolean,
  ) {
    super(mensagem);
  }
}

const BASE_360 = 'https://waba-v2.360dialog.io';
const URL_360 = `${BASE_360}/messages`;
const URL_MIDIA_360 = `${BASE_360}/media`;

/** Nome do tipo de mídia na Cloud API */
const TIPO_CLOUD = { imagem: 'image', video: 'video', audio: 'audio', documento: 'document' } as const;
const TIMEOUT_MS = 15000;

/** Tempo para subir um arquivo à 360dialog: 60 s + 1 s por 100 KB (16 MB ≈ 4 min), para conexões lentas de escritório */
export function tempoLimiteUpload(bytes: number): number {
  return 60000 + Math.ceil(bytes / (100 * 1024)) * 1000;
}

/** Corpo de /messages. Mídia precisa do id devolvido por /media. */
export function montarCorpo(para: string, conteudo: ConteudoSaida, idMidia?: string, nomeArquivo?: string, mime?: string): object {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to: para };
  if (conteudo.tipo === 'texto') return { ...base, type: 'text', text: { body: conteudo.texto, preview_url: false } };
  if (conteudo.tipo === 'localizacao') {
    const l = conteudo.localizacao;
    return {
      ...base,
      type: 'location',
      location: { latitude: l.latitude, longitude: l.longitude, ...(l.nome ? { name: l.nome } : {}), ...(l.endereco ? { address: l.endereco } : {}) },
    };
  }
  const tipo = TIPO_CLOUD[conteudo.midia];
  // Áudio não aceita legenda; só ogg/opus vai como mensagem de voz
  const dados =
    conteudo.midia === 'audio'
      ? { id: idMidia, ...(mime === 'audio/ogg' ? { voice: true } : {}) }
      : {
          id: idMidia,
          ...(conteudo.legenda ? { caption: conteudo.legenda } : {}),
          ...(conteudo.midia === 'documento' && nomeArquivo ? { filename: nomeArquivo } : {}),
        };
  return { ...base, type: tipo, [tipo]: dados };
}

type Resposta360 = { messages?: { id?: string }[]; id?: string; url?: string; mime_type?: string; error?: { message?: string }; meta?: { developer_message?: string } };

/** Chamada à 360dialog com as mesmas regras de erro do envio (4xx definitivo, exceto 429) */
async function chamar360(fetchImpl: typeof fetch, url: string, init: RequestInit, acao: string, tempoMs = TIMEOUT_MS): Promise<Resposta360> {
  let resposta: Response;
  try {
    resposta = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(tempoMs) });
  } catch (erro) {
    throw new ErroEnvio(`Falha de conexão com a 360dialog: ${(erro as Error).message}`, 0, false);
  }
  const dados = (await resposta.json().catch(() => ({}))) as Resposta360;
  if (!resposta.ok) {
    const motivo = dados.error?.message || dados.meta?.developer_message || `HTTP ${resposta.status}`;
    const definitivo = resposta.status >= 400 && resposta.status < 500 && resposta.status !== 429;
    throw new ErroEnvio(`360dialog recusou ${acao}: ${motivo}`, resposta.status, definitivo);
  }
  return dados;
}

export function criarProvedor360(apiKey: string, fetchImpl: typeof fetch = fetch): ProvedorWhatsApp {
  const cabecalho = { 'D360-API-KEY': apiKey };
  return {
    async enviar(para, conteudo, anexo) {
      let idMidia: string | undefined;
      if (conteudo.tipo === 'midia') {
        if (!anexo) throw new ErroEnvio(MSG_ARQUIVO_AUSENTE, 0, true);
        const form = new FormData();
        form.append('messaging_product', 'whatsapp');
        form.append('type', anexo.mime);
        form.append('file', new Blob([new Uint8Array(anexo.dados)], { type: anexo.mime }), anexo.nome);
        const subida = await chamar360(fetchImpl, URL_MIDIA_360, { method: 'POST', headers: cabecalho, body: form }, 'o arquivo', tempoLimiteUpload(anexo.dados.length));
        idMidia = subida.id;
        if (!idMidia) throw new ErroEnvio('360dialog não devolveu o ID do arquivo', 200, false);
      }
      const dados = await chamar360(
        fetchImpl,
        URL_360,
        { method: 'POST', headers: { ...cabecalho, 'Content-Type': 'application/json' }, body: JSON.stringify(montarCorpo(para, conteudo, idMidia, anexo?.nome, anexo?.mime)) },
        'o envio',
      );
      const wamid = dados.messages?.[0]?.id;
      if (!wamid) throw new ErroEnvio('360dialog não devolveu o ID da mensagem', 200, false);
      return { wamid };
    },

    async baixarMidia(midia) {
      if (!midia.id) throw new Error('Mídia sem identificador');
      const info = await chamar360(fetchImpl, `${BASE_360}/${encodeURIComponent(midia.id)}`, { headers: cabecalho }, 'a mídia');
      if (!info.url) throw new Error('360dialog não devolveu o endereço da mídia');
      // A URL vem do servidor da Meta; o download passa pela 360dialog, no mesmo caminho, com a chave
      const original = new URL(info.url);
      const url = `${BASE_360}${original.pathname}${original.search}`;
      const resposta = await fetchImpl(url, { headers: cabecalho, signal: AbortSignal.timeout(60000) });
      if (!resposta.ok) throw new Error(`Falha ao baixar a mídia: HTTP ${resposta.status}`);
      if (Number(resposta.headers.get('content-length')) > LIMITE_MIDIA_RECEBIDA) throw new Error('Mídia maior que 100 MB');
      const dados = Buffer.from(await resposta.arrayBuffer());
      if (dados.length > LIMITE_MIDIA_RECEBIDA) throw new Error('Mídia maior que 100 MB');
      const mime = (resposta.headers.get('content-type') || info.mime_type || midia.mime || 'application/octet-stream').split(';')[0].trim();
      return { dados, mime };
    },
  };
}

/** Cabeçalho que a 360dialog manda em todo POST do webhook, com o segredo do canal */
export const CABECALHO_SEGREDO = 'X-FutureChat-Segredo';
const URL_WEBHOOK_360 = 'https://waba-v2.360dialog.io/v1/configs/webhook';

/** Cadastra na 360dialog a URL do webhook do número, com o cabeçalho secreto que a rota confere. */
export async function registrarWebhook360(apiKey: string, url: string, segredo: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  let resposta: Response;
  try {
    resposta = await fetchImpl(URL_WEBHOOK_360, {
      method: 'POST',
      headers: { 'D360-API-KEY': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, headers: { [CABECALHO_SEGREDO]: segredo } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (erro) {
    throw new Error(`Falha de conexão com a 360dialog: ${(erro as Error).message}`);
  }
  if (!resposta.ok) {
    const dados = (await resposta.json().catch(() => ({}))) as { error?: { message?: string }; meta?: { developer_message?: string } };
    const motivo = dados.error?.message || dados.meta?.developer_message || `HTTP ${resposta.status}`;
    throw new Error(`360dialog recusou o webhook: ${motivo}`);
  }
}

export const MSG_QRCODE_DESCONECTADO = 'WhatsApp (QR Code) desconectado. Conecte em Configurações → Canais.';

/** Conteúdo no formato do sendMessage da biblioteca do WhatsApp comum */
export function conteudoBaileys(conteudo: ConteudoSaida, anexo?: AnexoSaida): Record<string, unknown> {
  if (conteudo.tipo === 'texto') return { text: conteudo.texto };
  if (conteudo.tipo === 'localizacao') {
    const l = conteudo.localizacao;
    return {
      location: { degreesLatitude: l.latitude, degreesLongitude: l.longitude, ...(l.nome ? { name: l.nome } : {}), ...(l.endereco ? { address: l.endereco } : {}) },
    };
  }
  if (!anexo) throw new ErroEnvio(MSG_ARQUIVO_AUSENTE, 0, true);
  const legenda = conteudo.legenda ? { caption: conteudo.legenda } : {};
  switch (conteudo.midia) {
    case 'imagem':
      return { image: anexo.dados, ...legenda, mimetype: anexo.mime };
    case 'video':
      return { video: anexo.dados, ...legenda, mimetype: anexo.mime };
    case 'audio':
      return { audio: anexo.dados, mimetype: anexo.mime === 'audio/ogg' ? 'audio/ogg; codecs=opus' : anexo.mime, ptt: anexo.mime === 'audio/ogg' };
    case 'documento':
      return { document: anexo.dados, mimetype: anexo.mime, fileName: anexo.nome, ...legenda };
  }
}

/** Envio pelo WhatsApp comum conectado por QR Code (só testes) */
export function criarProvedorQrcode(canalId: number): ProvedorWhatsApp {
  return {
    async enviar(para, conteudo, anexo) {
      if (!qrcodeHabilitado()) throw new ErroEnvio(MSG_QRCODE_DESLIGADO, 0, true);
      const corpo = conteudoBaileys(conteudo, anexo);
      const sock = socketConectado(canalId);
      if (!sock) throw new ErroEnvio(MSG_QRCODE_DESCONECTADO, 0, false);
      let resposta;
      try {
        resposta = await sock.sendMessage(jidDoTelefone(para), corpo);
      } catch (erro) {
        throw new ErroEnvio(`Falha ao enviar pelo WhatsApp (QR Code): ${(erro as Error).message}`, 0, false);
      }
      const wamid = resposta?.key?.id;
      if (!wamid) throw new ErroEnvio('O WhatsApp (QR Code) não devolveu o ID da mensagem', 0, false);
      return { wamid };
    },

    async baixarMidia(midia) {
      if (!midia.bruta) throw new Error('Mídia sem a mensagem original');
      const { baixarMidiaBaileys } = await import('./qrcode/baileys');
      const dados = await baixarMidiaBaileys(midia.bruta);
      if (dados.length > LIMITE_MIDIA_RECEBIDA) throw new Error('Mídia maior que 100 MB');
      return { dados, mime: (midia.mime || 'application/octet-stream').split(';')[0].trim() };
    },
  };
}

export function provedorDoCanal(canal: { id: number; provedor: ProvedorCanal; credenciais: unknown }): ProvedorWhatsApp {
  if (canal.provedor === 'WHATSAPP_QRCODE') return criarProvedorQrcode(canal.id);
  if (canal.provedor !== 'DIALOG360') throw new Error('Provedor não suportado');
  const { apiKey } = credenciaisDoCanal(canal.credenciais);
  if (!apiKey) throw new Error('Canal sem apiKey');
  return criarProvedor360(apiKey);
}
