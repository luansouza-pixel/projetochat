import React, { useState } from 'react';
import { api, formatarTelefone, useDados } from '../../lib/cliente';
import { useSessao } from '../Sessao';
import { Botao, Campo, Celula, Modal, Painel, Selecao, Selo, Tabela, useUi } from '../ui';
import { ModalQrCode } from './ModalQrCode';

type Canal = {
  id: number;
  nome: string;
  numero: string;
  provedor: 'DIALOG360' | 'META_CLOUD' | 'OUTRO' | 'WHATSAPP_QRCODE';
  status: 'CONECTADO' | 'DESCONECTADO' | 'PENDENTE' | 'ERRO';
  ativo: boolean;
  filialId: number | null;
  fluxoId: number | null;
  filial: { id: number; nome: string } | null;
  webhookPath: string;
  credenciaisPreenchidas: string[];
  webhookRegistrado: boolean;
};

type Form = { id: number; nome: string; numero: string; provedor: Canal['provedor']; filialId: string; fluxoId: string; apiKey: string; phoneNumberId: string; accessToken: string };
type ItemFluxo = { id: number; nome: string; ativo: boolean; publicadoEm: string | null };

const NOMES_PROVEDOR = { DIALOG360: '360dialog', META_CLOUD: 'Meta Cloud API', OUTRO: 'Outro', WHATSAPP_QRCODE: 'WhatsApp comum (QR Code)' };
const VAZIO: Form = { id: 0, nome: '', numero: '', provedor: 'DIALOG360', filialId: '', fluxoId: '', apiKey: '', phoneNumberId: '', accessToken: '' };

export function ConfigCanais() {
  const { cores, avisar } = useUi();
  const { sessao } = useSessao();
  const { dados, erro, recarregar } = useDados<Canal[]>('/api/canais');
  const [form, setForm] = useState<Form | null>(null);
  const [webhook, setWebhook] = useState<Canal | null>(null);
  const [qrcode, setQrcode] = useState<Canal | null>(null);
  const { dados: recursos } = useDados<{ qrcode: boolean }>('/api/canais/recursos');
  const { dados: fluxos } = useDados<ItemFluxo[]>('/api/fluxos');
  const nomeFluxo = (id: number) => fluxos?.find((f) => f.id === id)?.nome ?? 'Fluxo';
  const [registrando, setRegistrando] = useState(false);

  const registrarWebhook = async (c: Canal) => {
    setRegistrando(true);
    try {
      const r = await api<{ url: string }>(`/api/canais/${c.id}/webhook`, { metodo: 'POST' });
      avisar(`Webhook registrado na 360dialog: ${r.url}`, 'ok');
      setWebhook(null);
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setRegistrando(false);
    }
  };

  const corStatus = { CONECTADO: cores.success, DESCONECTADO: cores.textMuted, PENDENTE: cores.warning, ERRO: cores.danger };

  const salvar = async () => {
    if (!form) return;
    try {
      const { id, apiKey, phoneNumberId, accessToken, filialId, fluxoId, ...resto } = form;
      const corpo = { ...resto, filialId: filialId ? Number(filialId) : null, fluxoId: fluxoId ? Number(fluxoId) : null, credenciais: { apiKey, phoneNumberId, accessToken } };
      await api(id ? `/api/canais/${id}` : '/api/canais', { metodo: id ? 'PUT' : 'POST', corpo });
      avisar('Canal salvo.', 'ok');
      setForm(null);
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const alternar = async (c: Canal) => {
    try {
      await api(`/api/canais/${c.id}`, { metodo: 'PUT', corpo: { ativo: !c.ativo } });
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const urlWebhook = (c: Canal) => (typeof window !== 'undefined' ? window.location.origin : '') + c.webhookPath;

  return (
    <Painel
      titulo="Canais de WhatsApp"
      subtitulo="Cadastre quantos números quiser e vincule cada um a uma filial."
      acao={<Botao onClick={() => setForm(VAZIO)}>+ Novo Número</Botao>}
    >
      {erro && <p style={{ color: cores.danger }}>{erro}</p>}
      <Tabela colunas={[{ titulo: 'CANAL' }, { titulo: 'PROVEDOR' }, { titulo: 'FILIAL' }, { titulo: 'STATUS' }, { titulo: 'AÇÕES', alinhar: 'right' }]}>
        {(dados || []).map((c) => (
          <tr key={c.id} style={{ opacity: c.ativo ? 1 : 0.55 }}>
            <Celula>
              <div style={{ fontWeight: 600 }}>{c.nome}</div>
              <div style={{ color: cores.textMuted, fontSize: 12 }}>{formatarTelefone(c.numero)}</div>
              <div style={{ color: cores.textMuted, fontSize: 11 }}>{c.fluxoId ? `Fluxo: ${nomeFluxo(c.fluxoId)}` : 'Sem fluxo: direto para a fila'}</div>
            </Celula>
            <Celula>
              {NOMES_PROVEDOR[c.provedor]}
              <div style={{ color: cores.textMuted, fontSize: 11 }}>{c.provedor === 'WHATSAPP_QRCODE' ? 'Só para testes' : c.credenciaisPreenchidas.length ? `Credenciais: ${c.credenciaisPreenchidas.join(', ')}` : 'Sem credenciais'}</div>
            </Celula>
            <Celula>{c.filial?.nome || 'Todas'}</Celula>
            <Celula><Selo cor={corStatus[c.status]}>{c.status}</Selo></Celula>
            <Celula alinhar="right">
              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                {c.provedor === 'WHATSAPP_QRCODE' ? (
                  <Botao variante="secundario" onClick={() => setQrcode(c)} disabled={!recursos?.qrcode || !c.ativo}>Conectar</Botao>
                ) : (
                  <Botao variante="secundario" onClick={() => setWebhook(c)}>Webhook</Botao>
                )}
                <Botao variante="secundario" onClick={() => setForm({ ...VAZIO, id: c.id, nome: c.nome, numero: c.numero, provedor: c.provedor, filialId: c.filialId ? String(c.filialId) : '', fluxoId: c.fluxoId ? String(c.fluxoId) : '' })}>Editar</Botao>
                <Botao variante={c.ativo ? 'perigo' : 'secundario'} onClick={() => alternar(c)}>{c.ativo ? 'Desativar' : 'Ativar'}</Botao>
              </div>
            </Celula>
          </tr>
        ))}
      </Tabela>

      {form && (
        <Modal
          titulo={form.id ? 'Editar Número' : 'Novo Número'}
          aoFechar={() => setForm(null)}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setForm(null)}>Cancelar</Botao>
              <Botao onClick={salvar}>Salvar</Botao>
            </>
          }
        >
          <Campo rotulo="Nome de exibição" placeholder="WhatsApp Loja Centro" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          <Campo rotulo="Número com DDI e DDD" placeholder="5511999999999" value={form.numero} onChange={(e) => setForm({ ...form, numero: e.target.value })} />
          <Selecao rotulo="Provedor" value={form.provedor} onChange={(e) => setForm({ ...form, provedor: e.target.value as Form['provedor'] })}>
            <option value="DIALOG360">360dialog</option>
            <option value="META_CLOUD">Meta Cloud API (direto)</option>
            <option value="OUTRO">Outro</option>
            {(recursos?.qrcode || form.provedor === 'WHATSAPP_QRCODE') && <option value="WHATSAPP_QRCODE">WhatsApp comum (QR Code) — só testes</option>}
          </Selecao>
          <Selecao rotulo="Filial" value={form.filialId} onChange={(e) => setForm({ ...form, filialId: e.target.value })}>
            <option value="">Todas / nenhuma específica</option>
            {sessao.filiais.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
          </Selecao>
          <Selecao rotulo="Fluxo do bot" value={form.fluxoId} onChange={(e) => setForm({ ...form, fluxoId: e.target.value })}>
            <option value="">Nenhum: as conversas vão direto para a fila</option>
            {(fluxos || []).map((f) => (
              <option key={f.id} value={f.id}>
                {f.nome}
                {!f.publicadoEm ? ' (ainda não publicado)' : !f.ativo ? ' (desligado)' : ''}
              </option>
            ))}
          </Selecao>
          {form.provedor === 'WHATSAPP_QRCODE' ? (
            <p style={{ fontSize: 12, color: cores.warning, margin: '4px 0 10px' }}>
              Sem credenciais: depois de salvar, use o botão Conectar e leia o QR Code com o celular. Só para testes — o WhatsApp pode bloquear o número.
            </p>
          ) : (
          <p style={{ fontSize: 12, color: cores.textMuted, margin: '4px 0 10px' }}>
            Credenciais são guardadas no servidor e nunca voltam para a tela. Deixe em branco para manter as atuais.
          </p>
          )}
          {form.provedor === 'DIALOG360' && (
            <Campo rotulo="API Key 360dialog (D360-API-KEY)" type="password" autoComplete="off" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />
          )}
          {form.provedor === 'META_CLOUD' && (
            <>
              <Campo rotulo="Phone Number ID" value={form.phoneNumberId} onChange={(e) => setForm({ ...form, phoneNumberId: e.target.value })} />
              <Campo rotulo="Access Token" type="password" autoComplete="off" value={form.accessToken} onChange={(e) => setForm({ ...form, accessToken: e.target.value })} />
            </>
          )}
        </Modal>
      )}

      {qrcode && <ModalQrCode canal={qrcode} aoFechar={() => { setQrcode(null); recarregar(); }} />}

      {webhook && (
        <Modal
          titulo="Webhook da 360dialog"
          subtitulo={webhook.nome}
          aoFechar={() => setWebhook(null)}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setWebhook(null)}>Fechar</Botao>
              <Botao onClick={() => registrarWebhook(webhook)} disabled={registrando || webhook.provedor !== 'DIALOG360'}>
                {registrando ? 'Registrando...' : webhook.webhookRegistrado ? 'Registrar de novo' : 'Registrar na 360dialog'}
              </Botao>
            </>
          }
        >
          <p style={{ fontSize: 13, color: cores.textMain, marginTop: 0 }}>A 360dialog entrega as mensagens deste número no caminho:</p>
          <code style={{ display: 'block', padding: 12, borderRadius: 8, backgroundColor: cores.bgSubtle, color: cores.textMain, fontSize: 12, wordBreak: 'break-all' }}>{urlWebhook(webhook)}</code>
          <p style={{ fontSize: 12, color: cores.textMuted }}>
            O botão cadastra essa URL na 360dialog junto com um cabeçalho secreto, gerado e guardado pelo painel. Sem ele, o webhook recusa as chamadas.
            O endereço usado é o de <code>URL_PUBLICA</code> no .env, que precisa ser HTTPS e acessível pela internet.
          </p>
          <p style={{ fontSize: 13, color: webhook.webhookRegistrado ? cores.success : cores.warning, marginBottom: 0 }}>
            {webhook.webhookRegistrado ? 'Webhook já registrado com o cabeçalho secreto.' : 'Webhook ainda não registrado: este número não recebe mensagens.'}
          </p>
        </Modal>
      )}
    </Painel>
  );
}
