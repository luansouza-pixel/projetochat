import { MARCADORES_MIDIA, type MensagemEntrada, type StatusEntrega, type TipoMidia } from './tipos';

// Leitura do corpo do webhook no formato da Cloud API do WhatsApp (o mesmo da 360dialog).
// Nunca lança erro: o que não for reconhecido é ignorado.

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** type da Cloud API → tipo de mídia do painel */
const MIDIAS: Record<string, TipoMidia> = {
  image: 'imagem',
  audio: 'audio',
  video: 'video',
  document: 'documento',
  sticker: 'figurinha',
};

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const STATUS: Record<string, StatusEntrega['status']> = {
  sent: 'ENVIADA',
  delivered: 'ENTREGUE',
  read: 'LIDA',
  failed: 'ERRO',
};

function lerMensagem(bruta: unknown, nomes: Map<string, string>): MensagemEntrada | null {
  const m = obj(bruta);
  const wamid = str(m?.id);
  const de = str(m?.from);
  const tipoBruto = str(m?.type);
  if (!m || !wamid || !de || !tipoBruto) return null;

  const segundos = Number(m.timestamp);
  const base = {
    wamid,
    de,
    nomePerfil: nomes.get(de),
    recebidaEm: Number.isFinite(segundos) && segundos > 0 ? new Date(segundos * 1000) : new Date(),
  };

  if (tipoBruto === 'text') {
    return { ...base, tipo: 'texto', texto: str(obj(m.text)?.body) ?? '' };
  }
  if (tipoBruto === 'interactive' || tipoBruto === 'button') {
    const interativo = obj(m.interactive);
    const resposta = obj(interativo?.button_reply) ?? obj(interativo?.list_reply);
    if (resposta) return { ...base, tipo: 'escolha', idEscolha: str(resposta.id), texto: str(resposta.title) ?? '' };
    // botão de template (type "button"): { button: { payload, text } }
    const botao = obj(m.button);
    if (botao) return { ...base, tipo: 'escolha', idEscolha: str(botao.payload), texto: str(botao.text) ?? '' };
  }
  const tipoMidia = MIDIAS[tipoBruto];
  if (tipoMidia) {
    const dados = obj(m[tipoBruto]);
    const legenda = str(dados?.caption);
    const id = str(dados?.id);
    const mime = str(dados?.mime_type);
    const nome = str(dados?.filename);
    return {
      ...base,
      tipo: 'midia',
      texto: legenda ?? MARCADORES_MIDIA[tipoMidia],
      midia: { tipo: tipoMidia, ...(id ? { id } : {}), ...(mime ? { mime } : {}), ...(nome ? { nome } : {}) },
    };
  }
  if (tipoBruto === 'location') {
    const l = obj(m.location);
    const latitude = num(l?.latitude);
    const longitude = num(l?.longitude);
    if (latitude !== undefined && longitude !== undefined) {
      const nome = str(l?.name);
      const endereco = str(l?.address);
      return { ...base, tipo: 'localizacao', localizacao: { latitude, longitude, ...(nome ? { nome } : {}), ...(endereco ? { endereco } : {}) } };
    }
  }
  return { ...base, tipo: 'outro' };
}

function lerStatus(bruto: unknown): StatusEntrega | null {
  const s = obj(bruto);
  const wamid = str(s?.id);
  const status = STATUS[str(s?.status) ?? ''];
  if (!s || !wamid || !status) return null;
  const erro = obj(lista(s.errors)[0]);
  const textoErro = str(erro?.title) ?? str(erro?.message);
  return status === 'ERRO' ? { wamid, status, erro: textoErro ?? 'Falha na entrega' } : { wamid, status };
}

export function lerWebhook(corpo: unknown): { mensagens: MensagemEntrada[]; status: StatusEntrega[] } {
  const mensagens: MensagemEntrada[] = [];
  const status: StatusEntrega[] = [];

  for (const entrada of lista(obj(corpo)?.entry)) {
    for (const mudanca of lista(obj(entrada)?.changes)) {
      const valor = obj(obj(mudanca)?.value);
      if (!valor) continue;

      const nomes = new Map<string, string>();
      for (const c of lista(valor.contacts)) {
        const waId = str(obj(c)?.wa_id);
        const nome = str(obj(obj(c)?.profile)?.name);
        if (waId && nome) nomes.set(waId, nome);
      }

      for (const m of lista(valor.messages)) {
        const lida = lerMensagem(m, nomes);
        if (lida) mensagens.push(lida);
      }
      for (const s of lista(valor.statuses)) {
        const lido = lerStatus(s);
        if (lido) status.push(lido);
      }
    }
  }
  return { mensagens, status };
}
