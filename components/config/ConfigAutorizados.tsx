import React, { useEffect, useRef, useState } from 'react';
import { enviarArquivo, urlArquivo } from '../../lib/arquivosCliente';
import { api, formatarTelefone, useDados } from '../../lib/cliente';
import { AreaTexto, Botao, Campo, Celula, Marcador, Mensagem, Modal, Painel, Selecao, Selo, Tabela, useUi } from '../ui';

type Situacao = 'ATIVO' | 'AGUARDANDO_CODIGO' | 'CODIGO_EXPIRADO' | 'BLOQUEADO' | 'INATIVO';
type Tipo = 'INSTALADOR' | 'CLIENTE';
type Ref = { id: number; nome: string };

type Autorizado = {
  id: number;
  nome: string;
  telefone: string;
  tipo: Tipo;
  codParc: number | null;
  testador: boolean;
  assistente: boolean;
  ativo: boolean;
  observacao: string | null;
  endereco: string | null;
  logoArquivoId: number | null;
  situacao: Situacao;
  vendedor: Ref | null;
  filial: Ref | null;
};

type Opcoes = { vendedores: Ref[]; filiais: Ref[]; departamentos: Ref[] };
type ConfigBot = { exigirCodigoAtivacao: boolean; diasValidadeCodigo: number; departamentoPadraoId: number | null };
type RespostaCodigo = { codigo: string; codigoExpiraEm: string; autorizado: Autorizado };
/** Edição: o código vem quando o telefone mudou (o número precisa ativar de novo) */
type RespostaEdicao = { autorizado: Autorizado; codigo?: string; codigoExpiraEm?: string };
type ResultadoImportacao = { aceitos: number; rejeitados: number; erros: { linha: number; motivo: string }[] };

type Form = { id: number; nome: string; telefone: string; tipo: Tipo; codParc: string; vendedorId: string; filialId: string; observacao: string; endereco: string; logoArquivoId: number | null; testador: boolean; assistente: boolean };

const FORM_VAZIO: Form = { id: 0, nome: '', telefone: '', tipo: 'INSTALADOR', codParc: '', vendedorId: '', filialId: '', observacao: '', endereco: '', logoArquivoId: null, testador: false, assistente: false };

const NOME_SITUACAO: Record<Situacao, string> = {
  ATIVO: 'Ativo',
  AGUARDANDO_CODIGO: 'Aguardando código',
  CODIGO_EXPIRADO: 'Código expirado',
  BLOQUEADO: 'Bloqueado (tentativas)',
  INATIVO: 'Inativo',
};

const MODELO_CSV = 'telefone;nome;tipo;codparc;email_vendedor;codigo_filial\n(11) 98888-7777;João Instalador;instalador;1234;vendedor@empresa.com;01';

function ConfigAcesso({ opcoes }: { opcoes: Opcoes | null }) {
  const { dados } = useDados<ConfigBot>('/api/config-bot');
  return dados ? <FormAcesso inicial={dados} opcoes={opcoes} /> : null;
}

function FormAcesso({ inicial, opcoes }: { inicial: ConfigBot; opcoes: Opcoes | null }) {
  const { cores, avisar } = useUi();
  const [config, setConfig] = useState<ConfigBot>(inicial);

  const salvar = async () => {
    try {
      await api('/api/config-bot', { metodo: 'PUT', corpo: config });
      avisar('Configuração salva.', 'ok');
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  return (
    <div style={{ border: `1px solid ${cores.border}`, borderRadius: 10, padding: 16, marginBottom: 20 }}>
      <div style={{ fontWeight: 700, color: cores.textMain, marginBottom: 8 }}>Acesso pelo WhatsApp</div>
      <Marcador
        rotulo="Exigir código de ativação"
        descricao="O instalador precisa enviar, na primeira conversa, o código que o vendedor passou. Protege contra número digitado errado ou reciclado pela operadora."
        checked={config.exigirCodigoAtivacao}
        onChange={(v) => setConfig({ ...config, exigirCodigoAtivacao: v })}
      />
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 8 }}>
        <div style={{ width: 180 }}>
          <Campo
            rotulo="Validade do código (dias)"
            type="number"
            min={1}
            max={90}
            value={config.diasValidadeCodigo}
            onChange={(e) => setConfig({ ...config, diasValidadeCodigo: Number(e.target.value) })}
          />
        </div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <Selecao
            rotulo="Departamento que recebe os autorizados"
            value={config.departamentoPadraoId ?? ''}
            onChange={(e) => setConfig({ ...config, departamentoPadraoId: e.target.value ? Number(e.target.value) : null })}
          >
            <option value="">Sem departamento (fila geral)</option>
            {(opcoes?.departamentos || []).map((d) => (
              <option key={d.id} value={d.id}>{d.nome}</option>
            ))}
          </Selecao>
        </div>
        <div style={{ marginBottom: 12 }}>
          <Botao onClick={salvar}>Salvar</Botao>
        </div>
      </div>
    </div>
  );
}

const LIMITE_LOGO = 2 * 1024 * 1024;

/** Logo do instalador, usada no topo do PDF de orçamento */
function CampoLogo({ arquivoId, aoMudar }: { arquivoId: number | null; aoMudar: (id: number | null) => void }) {
  const { cores, avisar } = useUi();
  const [enviando, setEnviando] = useState(false);
  const seletor = useRef<HTMLInputElement>(null);
  const escolher = async (arquivo: File | undefined) => {
    if (!arquivo) return;
    if (!['image/jpeg', 'image/png'].includes(arquivo.type) || arquivo.size > LIMITE_LOGO) return avisar('A logo precisa ser uma imagem JPG ou PNG de até 2 MB.');
    setEnviando(true);
    try {
      aoMudar((await enviarArquivo(arquivo, arquivo.name)).id);
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setEnviando(false);
    }
  };
  return (
    <div style={{ marginBottom: 12 }}>
      <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: cores.textMuted, marginBottom: 4 }}>Logo (sai no PDF do orçamento)</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {arquivoId && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={urlArquivo(arquivoId)} alt="Logo do instalador" style={{ width: 96, height: 56, objectFit: 'contain', borderRadius: 8, border: `1px solid ${cores.border}`, backgroundColor: '#FFF' }} />
        )}
        <Botao variante="secundario" disabled={enviando} onClick={() => seletor.current?.click()}>{enviando ? 'Enviando…' : arquivoId ? 'Trocar' : 'Escolher imagem'}</Botao>
        {arquivoId && <Botao variante="link" onClick={() => aoMudar(null)}>Remover</Botao>}
        <input
          ref={seletor}
          type="file"
          accept="image/jpeg,image/png"
          hidden
          aria-label="Logo do instalador"
          onChange={(e) => {
            escolher(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
    </div>
  );
}

export function ConfigAutorizados() {
  const { cores, avisar } = useUi();
  const [busca, setBusca] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');
  const { dados, erro, recarregar } = useDados<Autorizado[]>(`/api/autorizados${buscaAplicada ? `?busca=${encodeURIComponent(buscaAplicada)}` : ''}`);
  const { dados: opcoes } = useDados<Opcoes>('/api/autorizados/opcoes');
  const [form, setForm] = useState<Form | null>(null);
  const [codigo, setCodigo] = useState<{ nome: string; codigo: string; validade: string } | null>(null);
  const [importando, setImportando] = useState(false);
  const [csv, setCsv] = useState('');
  const [resultado, setResultado] = useState<ResultadoImportacao | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setBuscaAplicada(busca.trim()), 300);
    return () => clearTimeout(t);
  }, [busca]);

  const corSituacao: Record<Situacao, string> = {
    ATIVO: cores.success,
    AGUARDANDO_CODIGO: cores.warning,
    CODIGO_EXPIRADO: cores.warning,
    BLOQUEADO: cores.danger,
    INATIVO: cores.textMuted,
  };

  const mostrarCodigo = (nome: string, r: RespostaCodigo) =>
    setCodigo({ nome, codigo: r.codigo, validade: new Date(r.codigoExpiraEm).toLocaleDateString('pt-BR') });

  const salvar = async () => {
    if (!form) return;
    const corpo = {
      nome: form.nome,
      telefone: form.telefone,
      tipo: form.tipo,
      codParc: form.codParc ? Number(form.codParc) : null,
      vendedorId: form.vendedorId ? Number(form.vendedorId) : null,
      filialId: form.filialId ? Number(form.filialId) : null,
      observacao: form.observacao || null,
      endereco: form.endereco.trim() || null,
      logoArquivoId: form.logoArquivoId,
      testador: form.testador,
      assistente: form.assistente,
    };
    try {
      if (form.id) {
        const r = await api<RespostaEdicao>(`/api/autorizados/${form.id}`, { metodo: 'PUT', corpo });
        if (r.codigo && r.codigoExpiraEm) mostrarCodigo(form.nome, { codigo: r.codigo, codigoExpiraEm: r.codigoExpiraEm, autorizado: r.autorizado });
        else avisar('Cadastro salvo.', 'ok');
      } else {
        const r = await api<RespostaCodigo>('/api/autorizados', { metodo: 'POST', corpo });
        mostrarCodigo(form.nome, r);
      }
      setForm(null);
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const gerarCodigo = async (a: Autorizado) => {
    if (!window.confirm(`Gerar um novo código para ${a.nome}? O código anterior deixa de valer, o número precisa ser ativado de novo e as conversas abertas dele serão encerradas.`)) return;
    try {
      const r = await api<RespostaCodigo>(`/api/autorizados/${a.id}?acao=novo-codigo`, { metodo: 'POST' });
      mostrarCodigo(a.nome, r);
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const alternar = async (a: Autorizado) => {
    if (a.ativo && !window.confirm(`Desativar ${a.nome}? As conversas abertas dele serão encerradas e nada mais será enviado a esse número.`)) return;
    try {
      await api(`/api/autorizados/${a.id}`, { metodo: 'PUT', corpo: { ativo: !a.ativo } });
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const importar = async () => {
    try {
      const r = await api<ResultadoImportacao>('/api/autorizados/importar', { metodo: 'POST', corpo: { csv } });
      setResultado(r);
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const lerArquivo = (arquivo: File | undefined) => {
    if (!arquivo) return;
    const leitor = new FileReader();
    leitor.onload = () => setCsv(String(leitor.result || ''));
    leitor.readAsText(arquivo, 'utf-8');
  };

  const editar = (a: Autorizado) =>
    setForm({
      id: a.id,
      nome: a.nome,
      telefone: a.telefone,
      tipo: a.tipo,
      codParc: a.codParc ? String(a.codParc) : '',
      vendedorId: a.vendedor ? String(a.vendedor.id) : '',
      filialId: a.filial ? String(a.filial.id) : '',
      observacao: a.observacao || '',
      endereco: a.endereco || '',
      logoArquivoId: a.logoArquivoId,
      testador: a.testador,
      assistente: a.assistente,
    });

  return (
    <Painel
      titulo="Números autorizados"
      subtitulo="Só estes números recebem informações pelo WhatsApp. Os demais recebem uma recusa padrão."
      acao={
        <div style={{ display: 'flex', gap: 8 }}>
          <Botao variante="secundario" onClick={() => { setCsv(''); setResultado(null); setImportando(true); }}>Importar planilha</Botao>
          <Botao onClick={() => setForm({ ...FORM_VAZIO })}>+ Novo número</Botao>
        </div>
      }
    >
      <ConfigAcesso opcoes={opcoes} />

      <div style={{ maxWidth: 360 }}>
        <Campo placeholder="Buscar por nome ou telefone" value={busca} onChange={(e) => setBusca(e.target.value)} />
      </div>
      {erro && <p style={{ color: cores.danger }}>{erro}</p>}

      <Tabela
        larguraMinima={820}
        colunas={[{ titulo: 'NOME' }, { titulo: 'TELEFONE' }, { titulo: 'TIPO' }, { titulo: 'VENDEDOR' }, { titulo: 'FILIAL' }, { titulo: 'SITUAÇÃO' }, { titulo: 'AÇÕES', alinhar: 'right' }]}
      >
        {(dados || []).map((a) => (
          <tr key={a.id}>
            <Celula>
              <strong>{a.nome}</strong>
              {a.codParc ? <div style={{ fontSize: 12, color: cores.textMuted }}>Parceiro {a.codParc}</div> : null}
              {a.testador ? <div style={{ fontSize: 12, color: cores.warning }}>Testador de orçamento</div> : null}
              {a.assistente ? <div style={{ fontSize: 12, color: cores.accentTexto }}>Assistente de IA</div> : null}
            </Celula>
            <Celula>{formatarTelefone(a.telefone)}</Celula>
            <Celula>{a.tipo === 'INSTALADOR' ? 'Instalador' : 'Cliente'}</Celula>
            <Celula>{a.vendedor?.nome || '—'}</Celula>
            <Celula>{a.filial?.nome || '—'}</Celula>
            <Celula><Selo cor={corSituacao[a.situacao]}>{NOME_SITUACAO[a.situacao]}</Selo></Celula>
            <Celula alinhar="right">
              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                <Botao variante="secundario" onClick={() => editar(a)}>Editar</Botao>
                {a.ativo && <Botao variante="secundario" onClick={() => gerarCodigo(a)}>Novo código</Botao>}
                <Botao variante={a.ativo ? 'perigo' : 'secundario'} onClick={() => alternar(a)}>{a.ativo ? 'Desativar' : 'Ativar'}</Botao>
              </div>
            </Celula>
          </tr>
        ))}
      </Tabela>
      {dados && !dados.length && <Mensagem>{buscaAplicada ? 'Nenhum número encontrado.' : 'Nenhum número cadastrado ainda.'}</Mensagem>}

      {form && (
        <Modal
          titulo={form.id ? 'Editar número' : 'Novo número autorizado'}
          aoFechar={() => setForm(null)}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setForm(null)}>Cancelar</Botao>
              <Botao onClick={salvar}>Salvar</Botao>
            </>
          }
        >
          <Campo rotulo="Nome" autoFocus value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          <Campo rotulo="Telefone (WhatsApp)" placeholder="(11) 98888-7777" value={form.telefone} onChange={(e) => setForm({ ...form, telefone: e.target.value })} />
          <Selecao rotulo="Tipo" value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value as Tipo })}>
            <option value="INSTALADOR">Instalador</option>
            <option value="CLIENTE">Cliente</option>
          </Selecao>
          <Campo rotulo="Código do parceiro no Sankhya (opcional)" inputMode="numeric" value={form.codParc} onChange={(e) => setForm({ ...form, codParc: e.target.value.replace(/\D/g, '') })} />
          <Marcador rotulo="Testador de orçamento" descricao="Pode fazer orçamentos pelo WhatsApp enquanto a Integração ERP está em modo de teste." checked={form.testador} onChange={(v) => setForm({ ...form, testador: v })} />
          <Marcador rotulo="Assistente de IA" descricao="Responde sozinho o que este número escrever, no passo Assistente de IA do fluxo." checked={form.assistente} onChange={(v) => setForm({ ...form, assistente: v })} />
          <Selecao rotulo="Vendedor responsável" value={form.vendedorId} onChange={(e) => setForm({ ...form, vendedorId: e.target.value })}>
            <option value="">—</option>
            {(opcoes?.vendedores || []).map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}
          </Selecao>
          <Selecao rotulo="Filial preferida" value={form.filialId} onChange={(e) => setForm({ ...form, filialId: e.target.value })}>
            <option value="">—</option>
            {(opcoes?.filiais || []).map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
          </Selecao>
          <Campo rotulo="Endereço (sai no PDF do orçamento)" placeholder="Rua, número, bairro, cidade/UF" maxLength={200} value={form.endereco} onChange={(e) => setForm({ ...form, endereco: e.target.value })} />
          <CampoLogo arquivoId={form.logoArquivoId} aoMudar={(logoArquivoId) => setForm((f) => f && { ...f, logoArquivoId })} />
          <AreaTexto rotulo="Observação" rows={2} value={form.observacao} onChange={(e) => setForm({ ...form, observacao: e.target.value })} />
          <p style={{ fontSize: 12, color: cores.textMuted, margin: 0 }}>
            {form.id
              ? 'Se trocar o telefone, o número perde a ativação, as conversas abertas são encerradas e um novo código é gerado.'
              : 'Ao salvar, um código de ativação será gerado para você passar ao instalador.'}
          </p>
        </Modal>
      )}

      {codigo && (
        <Modal titulo="Código de ativação" aoFechar={() => setCodigo(null)} rodape={<Botao onClick={() => setCodigo(null)}>Entendi</Botao>}>
          <p style={{ color: cores.textMain, marginTop: 0 }}>Passe este código a <strong>{codigo.nome}</strong>:</p>
          <div style={{ fontSize: 36, fontWeight: 800, letterSpacing: 8, textAlign: 'center', color: cores.accentTexto, padding: '12px 0' }}>{codigo.codigo}</div>
          <p style={{ color: cores.textMain }}>Ele deve enviá-lo no WhatsApp ao iniciar a conversa. Válido até {codigo.validade}.</p>
          <p style={{ color: cores.danger, fontSize: 13, marginBottom: 0 }}>O código não será mostrado novamente.</p>
        </Modal>
      )}

      {importando && (
        <Modal
          titulo="Importar planilha"
          largura={620}
          aoFechar={() => setImportando(false)}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setImportando(false)}>Fechar</Botao>
              <Botao onClick={importar} disabled={!csv.trim()}>Importar</Botao>
            </>
          }
        >
          <p style={{ fontSize: 13, color: cores.textMuted, marginTop: 0 }}>
            Arquivo CSV (separado por ; ou ,) com as colunas <code>telefone</code> e <code>nome</code> e, opcionalmente, <code>tipo</code>, <code>codparc</code>, <code>email_vendedor</code> e <code>codigo_filial</code>.
          </p>
          <p style={{ fontSize: 13, color: cores.warning }}>Números importados entram já ativados, sem código.</p>
          <input type="file" accept=".csv,text/csv,text/plain" onChange={(e) => lerArquivo(e.target.files?.[0])} style={{ marginBottom: 12, color: cores.textMain }} />
          <AreaTexto rotulo="Ou cole o conteúdo" rows={7} placeholder={MODELO_CSV} value={csv} onChange={(e) => setCsv(e.target.value)} style={{ fontFamily: 'monospace', fontSize: 12 }} />
          {resultado && (
            <div style={{ fontSize: 13, color: cores.textMain }}>
              <strong style={{ color: cores.success }}>{resultado.aceitos} aceitos</strong>
              {' · '}
              <strong style={{ color: resultado.rejeitados ? cores.danger : cores.textMuted }}>{resultado.rejeitados} rejeitados</strong>
              {resultado.erros.length > 0 && (
                <ul style={{ margin: '8px 0 0', paddingLeft: 18, color: cores.danger }}>
                  {resultado.erros.map((e) => <li key={`${e.linha}-${e.motivo}`}>Linha {e.linha}: {e.motivo}</li>)}
                </ul>
              )}
            </div>
          )}
        </Modal>
      )}
    </Painel>
  );
}
