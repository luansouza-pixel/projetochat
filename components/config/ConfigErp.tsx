import React, { useState } from 'react';
import { api, useDados } from '../../lib/cliente';
import { configPadrao, SQL_SANKHYA_PADRAO, type ConfigErp as Config, type ConfigOrcamento, type ProdutoErp, type TabelaPreco } from '../../lib/erp/tipos';
import { AreaTexto, Botao, Campo, Celula, Marcador, Mensagem, Painel, Selecao, Selo, Tabela, useUi } from '../ui';

type Tipo = 'SANKHYA' | 'REST';
/** O que todo usuário com acesso à tela recebe */
type StatusIntegracao = { tipo: Tipo; ativo: boolean; ultimoTesteEm: string | null; ultimoErroAmigavel: string | null; atualizadoEm: string | null };
/** Só o super admin recebe a configuração técnica */
type Integracao = StatusIntegracao & {
  completa: true;
  config: Config;
  credenciaisPreenchidas: string[];
  ultimoErro: string | null;
};
type RespostaIntegracao = Integracao | (StatusIntegracao & { completa: false });
type Cred = Record<'token' | 'usuario' | 'senha' | 'cabecalhoValor' | 'appkey' | 'clientId' | 'clientSecret', string>;
type ItemDiagnostico = { ok: boolean; mensagem: string };
type Diagnostico = { login: ItemDiagnostico; sql: ItemDiagnostico; servicos: ItemDiagnostico; orcamento: ItemDiagnostico };
type Teste = { produtos: ProdutoErp[]; amostra?: unknown; ms: number; tabelas: TabelaPreco[]; diagnostico?: Diagnostico; erro?: string };
type FilialPainel = { id: number; nome: string; codigo: string };

const ROTULOS_DIAGNOSTICO: Record<keyof Diagnostico, string> = { login: 'Login', sql: 'Consulta SQL', servicos: 'Serviços de leitura', orcamento: 'Orçamentos' };

/** Campo numérico de código do Sankhya: vazio = null */
const numeroOuNulo = (v: string) => (v.trim() ? Number(v.replace(/\D/g, '')) || null : null);

const CRED_VAZIA: Cred = { token: '', usuario: '', senha: '', cabecalhoValor: '', appkey: '', clientId: '', clientSecret: '' };

const ROTULOS_CRED: Record<keyof Cred, string> = {
  token: 'Token',
  usuario: 'Usuário',
  senha: 'Senha',
  cabecalhoValor: 'Valor do cabeçalho',
  appkey: 'AppKey',
  clientId: 'Client ID',
  clientSecret: 'Client secret',
};

const moeda = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));

// Configurações → Integração ERP: de onde vêm produto, quantidade disponível e os preços das tabelas.
export function ConfigErp() {
  const { dados, erro, recarregar } = useDados<RespostaIntegracao>('/api/integracoes/erp');
  if (erro && !dados) return <Mensagem>{erro}</Mensagem>;
  if (!dados) return <Mensagem>Carregando…</Mensagem>;
  if (!dados.completa) return <StatusErp status={dados} aoTestar={recarregar} />;
  // key: depois de salvar, o formulário recomeça do que ficou gravado
  return <Formulario key={dados.atualizadoEm ?? 'novo'} inicial={dados} aoSalvar={recarregar} />;
}

/** Situação da integração em linguagem simples (sem nada técnico) */
function CartaoStatus({ status, original }: { status: StatusIntegracao; original?: string | null }) {
  const { cores } = useUi();
  const [rotulo, cor] = !status.ativo ? ['DESLIGADA', cores.textMuted] : status.ultimoErroAmigavel ? ['COM PROBLEMA', cores.danger] : ['CONECTADO', cores.success];
  return (
    <div style={{ border: `1px solid ${cores.border}`, borderRadius: 10, padding: 14, marginBottom: 16 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <Selo cor={cor}>{rotulo}</Selo>
        <strong style={{ fontSize: 14, color: cores.textMain }}>{status.tipo === 'SANKHYA' ? 'Sankhya' : 'API REST'}</strong>
        <span style={{ fontSize: 12, color: cores.textMuted }}>
          {status.ultimoTesteEm ? `Último teste: ${new Date(status.ultimoTesteEm).toLocaleString('pt-BR')}` : 'Ainda não testada'}
        </span>
      </div>
      {status.ativo && status.ultimoErroAmigavel && (
        <div role="alert" style={{ marginTop: 10, padding: 10, borderRadius: 8, backgroundColor: cores.danger + '14', color: cores.danger, fontSize: 13 }}>
          {status.ultimoErroAmigavel}
          {original && original !== status.ultimoErroAmigavel && (
            <details style={{ marginTop: 6 }}>
              <summary style={{ cursor: 'pointer', fontSize: 12 }}>Ver mensagem original</summary>
              <div style={{ fontSize: 12, marginTop: 4, wordBreak: 'break-word' }}>{original}</div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

/** Linhas do diagnóstico do Sankhya e a contagem de produtos de um teste */
function ResultadoTeste({ teste, comBusca }: { teste: Teste; comBusca: boolean }) {
  const { cores } = useUi();
  return (
    <>
      {teste.diagnostico && (
        <ul aria-label="Diagnóstico do Sankhya" style={{ listStyle: 'none', padding: 0, margin: '0 0 12px', fontSize: 13 }}>
          {(Object.keys(ROTULOS_DIAGNOSTICO) as (keyof Diagnostico)[]).map((k) => (
            <li key={k} style={{ display: 'flex', gap: 8, padding: '4px 0', color: cores.textMain }}>
              <span aria-hidden style={{ color: teste.diagnostico![k].ok ? cores.success : cores.danger, fontWeight: 700 }}>{teste.diagnostico![k].ok ? '✓' : '✗'}</span>
              <span>
                <strong>{ROTULOS_DIAGNOSTICO[k]}:</strong> {teste.diagnostico![k].mensagem}
              </span>
            </li>
          ))}
        </ul>
      )}
      {teste.erro && <div role="alert" style={{ padding: 12, borderRadius: 8, backgroundColor: cores.danger + '14', color: cores.danger, fontSize: 13, marginBottom: 12 }}>{teste.erro}</div>}
      {(comBusca || !teste.diagnostico) && !teste.erro && (
        <p style={{ fontSize: 12, color: cores.textMuted, margin: '0 0 8px' }}>
          {teste.produtos.length} produto(s) em {teste.ms} ms.
        </p>
      )}
    </>
  );
}

/** Tela de quem não administra a plataforma: só o status e o teste da conexão gravada */
function StatusErp({ status, aoTestar }: { status: StatusIntegracao; aoTestar: () => void }) {
  const { cores } = useUi();
  const [busca, setBusca] = useState('');
  const [testando, setTestando] = useState(false);
  const [teste, setTeste] = useState<Teste | null>(null);
  const [erroTeste, setErroTeste] = useState<string | null>(null);

  const testar = async () => {
    setTestando(true);
    setErroTeste(null);
    setTeste(null);
    try {
      setTeste(await api<Teste>('/api/integracoes/erp/testar', { corpo: { salvo: true, busca } }));
    } catch (e) {
      setErroTeste((e as Error).message);
    } finally {
      setTestando(false);
      aoTestar();
    }
  };

  return (
    <Painel titulo="Integração com o ERP" subtitulo="Produto, quantidade disponível e preços consultados ao vivo no ERP.">
      <CartaoStatus status={status} />
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', maxWidth: 640 }}>
        <div style={{ flex: 1 }}>
          <Campo aria-label="Código ou nome para testar" placeholder="Código ou nome (opcional)" value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && testar()} />
        </div>
        <Botao variante="secundario" onClick={testar} disabled={testando}>{testando ? 'Testando…' : 'Testar conexão'}</Botao>
      </div>
      {erroTeste && <div role="alert" style={{ padding: 12, borderRadius: 8, backgroundColor: cores.danger + '14', color: cores.danger, fontSize: 13, marginBottom: 12 }}>{erroTeste}</div>}
      {teste && <ResultadoTeste teste={teste} comBusca={Boolean(busca.trim())} />}
      <p style={{ fontSize: 12, color: cores.textMuted, marginTop: 12 }}>A configuração técnica fica com o administrador da plataforma.</p>
    </Painel>
  );
}

function Formulario({ inicial, aoSalvar }: { inicial: Integracao; aoSalvar: () => void }) {
  const { cores, avisar, isMobile } = useUi();
  const { dados: filiaisPainel } = useDados<FilialPainel[]>('/api/filiais');
  const filiaisComCodigo = (filiaisPainel ?? []).filter((f) => /^\d{1,6}$/.test(f.codigo?.trim() ?? ''));
  const [tipo, setTipo] = useState<Tipo>(inicial.tipo);
  const [ativo, setAtivo] = useState(inicial.ativo);
  const [config, setConfig] = useState<Config>(inicial.config);
  const [cred, setCred] = useState<Cred>(CRED_VAZIA);
  const [salvando, setSalvando] = useState(false);
  const [busca, setBusca] = useState('');
  const [testando, setTestando] = useState(false);
  const [teste, setTeste] = useState<Teste | null>(null);
  const [erroTeste, setErroTeste] = useState<string | null>(null);

  const rest = config.rest;
  const sankhya = config.sankhya;
  const mudarRest = (parcial: Partial<Config['rest']>) => setConfig((c) => ({ ...c, rest: { ...c.rest, ...parcial } }));
  const mudarSankhya = (parcial: Partial<Config['sankhya']>) => setConfig((c) => ({ ...c, sankhya: { ...c.sankhya, ...parcial } }));
  const orc = sankhya.orcamento;
  const mudarOrcamento = (parcial: Partial<ConfigOrcamento>) => mudarSankhya({ orcamento: { ...orc, ...parcial } });
  const campoCodigo = (rotulo: string, chave: Exclude<keyof ConfigOrcamento, 'modoTeste' | 'validadeDias'>) => (
    <Campo key={chave} rotulo={rotulo} inputMode="numeric" value={orc[chave] ?? ''} onChange={(e) => mudarOrcamento({ [chave]: numeroOuNulo(e.target.value) })} />
  );

  const corpo = () => ({ tipo, ativo, config, credenciais: cred });

  const salvar = async () => {
    setSalvando(true);
    try {
      await api('/api/integracoes/erp', { metodo: 'PUT', corpo: corpo() });
      avisar('Integração salva.', 'ok');
      aoSalvar();
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setSalvando(false);
    }
  };

  const testar = async () => {
    setTestando(true);
    setErroTeste(null);
    setTeste(null);
    try {
      setTeste(await api<Teste>('/api/integracoes/erp/testar', { corpo: { ...corpo(), busca } }));
    } catch (e) {
      setErroTeste((e as Error).message);
    } finally {
      setTestando(false);
    }
  };

  /** Campo de segredo: em branco mantém o que está salvo */
  const campoCred = (chave: keyof Cred, rotulo = ROTULOS_CRED[chave]) => {
    const salvo = inicial.credenciaisPreenchidas.includes(chave);
    return (
      <Campo
        key={chave}
        rotulo={rotulo}
        type={chave === 'usuario' || chave === 'clientId' ? 'text' : 'password'}
        autoComplete="off"
        placeholder={salvo ? '•••••• salvo (em branco mantém; "-" apaga)' : ''}
        value={cred[chave]}
        onChange={(e) => setCred((c) => ({ ...c, [chave]: e.target.value }))}
      />
    );
  };

  const mudarTabela = (i: number, parcial: Partial<TabelaPreco>) =>
    setConfig((c) => {
      const antigo = c.tabelas[i].codigo;
      const tabelas = c.tabelas.map((t, j) =>
        j === i ? { ...t, ...parcial } : parcial.codigo !== undefined && t.variacaoDe === antigo ? { ...t, variacaoDe: parcial.codigo } : t,
      );
      // O caminho do preço acompanha o código da tabela
      const precos: Record<string, string> = {};
      tabelas.forEach((t, j) => (precos[t.codigo] = c.rest.precos[c.tabelas[j]?.codigo] ?? ''));
      return { ...c, tabelas, rest: { ...c.rest, precos } };
    });

  const grade = { display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', columnGap: 16 } as const;
  const secao = (titulo: string, children: React.ReactNode, ajuda?: React.ReactNode) => (
    <div style={{ marginBottom: 20 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: cores.textMuted, letterSpacing: 0.5, marginBottom: 8 }}>{titulo.toUpperCase()}</div>
      {ajuda && <p style={{ fontSize: 12, color: cores.textMuted, margin: '-2px 0 10px' }}>{ajuda}</p>}
      {children}
    </div>
  );
  const mono: React.CSSProperties = { fontFamily: 'Consolas, "Courier New", monospace', fontSize: 12 };

  return (
    <Painel
      titulo="Integração com o ERP"
      subtitulo="Produto, quantidade disponível e preços consultados ao vivo no ERP. Usada pela tela de Estoque e pelo passo “Consulta de produto” do fluxo."
      acao={<Botao onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</Botao>}
    >
      <CartaoStatus status={inicial} original={inicial.ultimoErro} />

      <details style={{ marginBottom: 20, border: `1px solid ${cores.border}`, borderRadius: 10, padding: '10px 14px' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 14, color: cores.textMain }}>Avançado (dados de conexão)</summary>
        <div style={{ marginTop: 14 }}>
      {secao(
        'Conexão',
        <>
          <Marcador rotulo="Integração ligada" descricao="Desligada, o bot responde que a consulta está indisponível e a tela de Estoque não busca." checked={ativo} onChange={setAtivo} />
          <div style={grade}>
            <Selecao rotulo="Tipo de ERP" value={tipo} onChange={(e) => { setTipo(e.target.value as Tipo); setTeste(null); setErroTeste(null); }}>
              <option value="SANKHYA">Sankhya</option>
              <option value="REST">API REST (JSON)</option>
            </Selecao>
            {tipo === 'SANKHYA' && (
              <Selecao rotulo="Acesso ao Sankhya" value={sankhya.modo} onChange={(e) => mudarSankhya({ modo: e.target.value as Config['sankhya']['modo'] })}>
                <option value="gateway">Gateway Sankhya (token + appkey)</option>
                <option value="oauth">Gateway Sankhya (OAuth: client ID/secret)</option>
                <option value="direto">Servidor Sankhya da empresa (usuário e senha)</option>
              </Selecao>
            )}
          </div>
        </>,
      )}

      {tipo === 'SANKHYA' &&
        secao(
          'Sankhya',
          <>
            {sankhya.modo === 'direto' && <Campo rotulo="Endereço do servidor" placeholder="http://10.0.0.5:8180" value={sankhya.url} onChange={(e) => mudarSankhya({ url: e.target.value })} />}
            <div style={grade}>
              {sankhya.modo === 'gateway' && (['token', 'appkey', 'usuario', 'senha'] as const).map((c) => campoCred(c))}
              {sankhya.modo === 'oauth' && [campoCred('token', 'X-Token'), campoCred('clientId'), campoCred('clientSecret')]}
              {sankhya.modo === 'direto' && (['usuario', 'senha'] as const).map((c) => campoCred(c))}
            </div>
            <AreaTexto rotulo="Consulta SQL" rows={14} spellCheck={false} value={sankhya.sql} onChange={(e) => mudarSankhya({ sql: e.target.value })} style={mono} />
            <p style={{ fontSize: 11, color: cores.textMuted, margin: '-6px 0 6px' }}>
              Colunas esperadas: <code>CODIGO</code>, <code>NOME</code>, <code>UNIDADE</code>, <code>ESTOQUE</code> e uma por tabela:{' '}
              {config.tabelas.map((t) => <code key={t.codigo} style={{ marginRight: 6 }}>PRECO_{t.codigo}</code>)}. <code>{'{busca}'}</code> vira o texto procurado (só letras, números e - . /, em maiúsculas).
              Use um usuário do Sankhya só com permissão de consulta.
            </p>
            <Botao variante="link" onClick={() => mudarSankhya({ sql: SQL_SANKHYA_PADRAO })}>Restaurar o modelo de consulta</Botao>
            <div style={{ ...grade, marginTop: 12 }}>
              <Selecao rotulo="Leitura de produtos" value={sankhya.leitura} onChange={(e) => mudarSankhya({ leitura: e.target.value as Config['sankhya']['leitura'] })}>
                <option value="auto">Automática (SQL; se o Sankhya recusar, serviços padrão)</option>
                <option value="sql">Só a consulta SQL</option>
                <option value="servicos">Só os serviços padrão (sem SQL)</option>
              </Selecao>
            </div>
            <div style={{ fontSize: 12, fontWeight: 600, color: cores.textMuted, margin: '4px 0 4px' }}>Filiais com estoque exibido (código da filial = CODEMP no Sankhya)</div>
            {filiaisComCodigo.length === 0 ? (
              <p style={{ fontSize: 12, color: cores.textMuted, margin: '0 0 8px' }}>Nenhuma filial com código numérico. Cadastre o CODEMP no código da filial em Configurações → Filiais.</p>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 18 }}>
                {filiaisComCodigo.map((f) => (
                  <Marcador
                    key={f.id}
                    rotulo={`${f.nome} (${f.codigo.trim()})`}
                    checked={!sankhya.filiais.length || sankhya.filiais.includes(f.codigo.trim())}
                    onChange={(marcado) => {
                      const atuais = sankhya.filiais.length ? sankhya.filiais : filiaisComCodigo.map((x) => x.codigo.trim());
                      const novas = marcado ? [...new Set([...atuais, f.codigo.trim()])] : atuais.filter((c) => c !== f.codigo.trim());
                      mudarSankhya({ filiais: novas.length === filiaisComCodigo.length ? [] : novas });
                    }}
                  />
                ))}
              </div>
            )}
          </>,
        )}

      {tipo === 'SANKHYA' &&
        secao(
          'Orçamentos pelo WhatsApp',
          <>
            <Marcador
              rotulo="Modo de teste"
              descricao="Ligado: os orçamentos vão para a TOP de teste e só números marcados como testador (Números autorizados) podem usar. Desligue depois de conferir a nota no Sankhya."
              checked={orc.modoTeste}
              onChange={(v) => mudarOrcamento({ modoTeste: v })}
            />
            <div style={grade}>
              {campoCodigo('TOP de teste (CODTIPOPER)', 'topTeste')}
              {campoCodigo('TOP de orçamento (CODTIPOPER)', 'topOrcamento')}
              {campoCodigo('Tipo de negociação (CODTIPVENDA)', 'tipoNegociacao')}
              {campoCodigo('Natureza (CODNAT)', 'natureza')}
              {campoCodigo('Centro de resultado (CODCENCUS)', 'centroResultado')}
              {campoCodigo('Empresa padrão (CODEMP)', 'empresaPadrao')}
              <Campo rotulo="Validade do orçamento (dias)" type="number" min={1} max={90} value={orc.validadeDias} onChange={(e) => mudarOrcamento({ validadeDias: Number(e.target.value) || 7 })} />
            </div>
          </>,
          'O preço de cada item é calculado pelo Sankhya (tabela do parceiro e regras da TOP). A empresa padrão vale para números sem filial com código.',
        )}

      {tipo === 'REST' &&
        secao(
          'API REST',
          <>
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '120px 1fr', columnGap: 16 }}>
              <Selecao rotulo="Método" value={rest.metodo} onChange={(e) => mudarRest({ metodo: e.target.value as 'GET' | 'POST' })}>
                <option value="GET">GET</option>
                <option value="POST">POST</option>
              </Selecao>
              <Campo rotulo="URL de busca" placeholder="https://erp.suaempresa.com.br/api/produtos?busca={busca}" value={rest.url} onChange={(e) => mudarRest({ url: e.target.value })} />
            </div>
            {rest.metodo === 'POST' && (
              <AreaTexto rotulo="Corpo (JSON)" rows={3} placeholder='{"busca": "{busca}"}' value={rest.corpo} onChange={(e) => mudarRest({ corpo: e.target.value })} style={mono} />
            )}
            <div style={grade}>
              <Selecao rotulo="Autenticação" value={rest.autenticacao} onChange={(e) => mudarRest({ autenticacao: e.target.value as Config['rest']['autenticacao'] })}>
                <option value="nenhuma">Nenhuma</option>
                <option value="bearer">Token Bearer</option>
                <option value="basic">Usuário e senha (Basic)</option>
                <option value="cabecalho">Cabeçalho próprio (ex.: x-api-key)</option>
              </Selecao>
              {rest.autenticacao === 'bearer' && campoCred('token')}
              {rest.autenticacao === 'cabecalho' && <Campo rotulo="Nome do cabeçalho" value={rest.cabecalhoNome} onChange={(e) => mudarRest({ cabecalhoNome: e.target.value })} />}
            </div>
            {rest.autenticacao === 'basic' && <div style={grade}>{(['usuario', 'senha'] as const).map((c) => campoCred(c))}</div>}
            {rest.autenticacao === 'cabecalho' && <div style={grade}>{campoCred('cabecalhoValor')}</div>}

            <div style={{ fontSize: 12, fontWeight: 600, color: cores.textMuted, margin: '6px 0 6px' }}>Onde está cada dado na resposta (caminho com pontos, ex.: estoque.disponivel)</div>
            <Campo rotulo="Caminho da lista de produtos (vazio = a resposta já é a lista)" placeholder="data.itens" value={rest.caminhoLista} onChange={(e) => mudarRest({ caminhoLista: e.target.value })} style={mono} />
            <div style={grade}>
              <Campo rotulo="Código" value={rest.campos.codigo} onChange={(e) => mudarRest({ campos: { ...rest.campos, codigo: e.target.value } })} style={mono} />
              <Campo rotulo="Nome / descrição" value={rest.campos.nome} onChange={(e) => mudarRest({ campos: { ...rest.campos, nome: e.target.value } })} style={mono} />
              <Campo rotulo="Unidade (opcional)" value={rest.campos.unidade} onChange={(e) => mudarRest({ campos: { ...rest.campos, unidade: e.target.value } })} style={mono} />
              <Campo rotulo="Quantidade disponível" value={rest.campos.estoque} onChange={(e) => mudarRest({ campos: { ...rest.campos, estoque: e.target.value } })} style={mono} />
              {config.tabelas.map((t) => (
                <Campo key={t.codigo} rotulo={`Preço ${t.nome}`} value={rest.precos[t.codigo] ?? ''} onChange={(e) => mudarRest({ precos: { ...rest.precos, [t.codigo]: e.target.value } })} style={mono} />
              ))}
            </div>
          </>,
          <>A URL é chamada a cada busca; <code>{'{busca}'}</code> vira o código ou nome procurado.</>,
        )}

      {secao(
        'Tabelas de preço',
        <>
          {config.tabelas.map((t, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: tipo === 'SANKHYA' ? '120px minmax(0, 1fr) 90px 60px 150px 32px' : '140px minmax(0, 1fr) 60px 150px 32px', gap: 10, alignItems: 'start' }}>
              <Campo aria-label={`Código da tabela ${i + 1}`} placeholder="Código" maxLength={20} value={t.codigo} onChange={(e) => mudarTabela(i, { codigo: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} style={mono} />
              <Campo aria-label={`Nome da tabela ${i + 1}`} placeholder="Nome exibido" maxLength={40} value={t.nome} onChange={(e) => mudarTabela(i, { nome: e.target.value })} />
              {tipo === 'SANKHYA' && (
                <Campo aria-label={`Código no Sankhya (CODTAB) da tabela ${i + 1}`} placeholder="CODTAB" inputMode="numeric" value={t.codTab ?? ''} onChange={(e) => mudarTabela(i, { codTab: numeroOuNulo(e.target.value) ?? undefined })} style={mono} />
              )}
              <Campo aria-label={`Estado da tabela ${i + 1}`} placeholder="UF" maxLength={2} value={t.uf ?? ''} onChange={(e) => mudarTabela(i, { uf: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') || undefined })} />
              <Selecao aria-label={`Tabela principal da tabela ${i + 1}`} value={t.variacaoDe ?? ''} onChange={(e) => mudarTabela(i, { variacaoDe: e.target.value || undefined })}>
                <option value="">Principal</option>
                {config.tabelas.filter((x, j) => j !== i && (!x.variacaoDe || x.codigo === t.variacaoDe)).map((x) => (
                  <option key={x.codigo} value={x.codigo}>Versão de {x.codigo}</option>
                ))}
              </Selecao>
              <button
                type="button"
                aria-label={`Remover a tabela ${t.nome || i + 1}`}
                disabled={config.tabelas.length <= 1}
                onClick={() => setConfig((c) => ({ ...c, tabelas: c.tabelas.filter((_, j) => j !== i).map((x) => (x.variacaoDe === t.codigo ? { ...x, variacaoDe: undefined } : x)) }))}
                style={{ marginTop: 6, height: 30, border: 'none', background: 'none', color: cores.danger, cursor: 'pointer', opacity: config.tabelas.length <= 1 ? 0.3 : 1 }}
              >
                ✕
              </button>
            </div>
          ))}
          {config.tabelas.length < 10 && (
            <Botao variante="link" onClick={() => setConfig((c) => ({ ...c, tabelas: [...c.tabelas, { codigo: `TAB${c.tabelas.length + 1}`, nome: '' }] }))}>+ tabela</Botao>
          )}
        </>,
        tipo === 'SANKHYA'
          ? 'O código é usado no SQL (PRECO_<código>) e no passo do fluxo; o nome é o que o cliente vê; CODTAB é a tabela no Sankhya, usada na leitura sem SQL. Com UF, o WhatsApp mostra a tabela do estado da filial do cliente: a do outro estado é “Versão de” a principal.'
          : 'O código é usado no SQL (PRECO_<código>) e no passo do fluxo; o nome é o que o cliente vê. Com UF, o WhatsApp mostra a tabela do estado da filial do cliente: a do outro estado é “Versão de” a principal.',
      )}

      {secao(
        'Desempenho',
        <div style={grade}>
          <Campo rotulo="Guardar cada consulta por (minutos, 0 = sempre ao vivo)" type="number" min={0} max={60} value={config.cacheMinutos} onChange={(e) => setConfig((c) => ({ ...c, cacheMinutos: Number(e.target.value) }))} />
          <Campo rotulo="Máximo de produtos por resposta no WhatsApp" type="number" min={1} max={10} value={config.maxResultados} onChange={(e) => setConfig((c) => ({ ...c, maxResultados: Number(e.target.value) }))} />
        </div>,
        'Protege o ERP de consultas repetidas: a mesma busca dentro desse tempo usa a resposta anterior.',
      )}
          <Botao variante="link" onClick={() => setConfig(configPadrao())}>Voltar todos os parâmetros ao padrão</Botao>
        </div>
      </details>

      {secao(
        'Testar conexão',
        <>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <div style={{ flex: 1 }}>
              <Campo aria-label="Código ou nome para testar" placeholder={tipo === 'SANKHYA' ? 'Código ou nome (opcional: sem ele, só confere a conexão)' : 'Código ou parte do nome do produto'} value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (busca.trim() || tipo === 'SANKHYA') && testar()} />
            </div>
            <Botao variante="secundario" onClick={testar} disabled={testando || (!busca.trim() && tipo !== 'SANKHYA')}>{testando ? 'Consultando…' : 'Testar'}</Botao>
          </div>
          {erroTeste && <div role="alert" style={{ padding: 12, borderRadius: 8, backgroundColor: cores.danger + '14', color: cores.danger, fontSize: 13, marginBottom: 12 }}>{erroTeste}</div>}
          {teste && <ResultadoTeste teste={teste} comBusca={Boolean(busca.trim())} />}
          {teste && (busca.trim() || !teste.diagnostico) && !teste.erro && (
            <>
              {teste.produtos.length > 0 && <TabelaProdutos produtos={teste.produtos} tabelas={teste.tabelas} />}
              {teste.amostra !== undefined && (
                <details style={{ marginTop: 10 }}>
                  <summary style={{ fontSize: 12, color: cores.accentTexto, cursor: 'pointer' }}>Ver a resposta crua do ERP (para conferir o mapeamento)</summary>
                  <pre style={{ ...mono, whiteSpace: 'pre-wrap', wordBreak: 'break-all', backgroundColor: cores.bgHover, padding: 10, borderRadius: 8, maxHeight: 260, overflow: 'auto', color: cores.textMain }}>
                    {JSON.stringify(teste.amostra, null, 2)}
                  </pre>
                </details>
              )}
            </>
          )}
        </>,
        'Testa o que está na tela, sem precisar salvar. Campos de senha em branco usam o que está salvo.',
      )}
    </Painel>
  );
}

/**
 * Tabela de produtos (Estoque, teste do ERP, assistente).
 * filial: mostra a quantidade daquela filial (código) em "Disponível"; porFilial: uma coluna por filial;
 * acao: última coluna (ex.: botão "+ Orçamento").
 */
export function TabelaProdutos({
  produtos,
  tabelas,
  filial,
  porFilial,
  acao,
}: {
  produtos: ProdutoErp[];
  tabelas: TabelaPreco[];
  filial?: string;
  porFilial?: boolean;
  acao?: (p: ProdutoErp) => React.ReactNode;
}) {
  const { cores } = useUi();
  const filiais = porFilial ? [...new Map(produtos.flatMap((p) => p.estoquePorFilial ?? []).map((f) => [f.codigo, f.nome])).entries()].sort((a, b) => Number(a[0]) - Number(b[0])) : [];
  const qtd = (n: number | null, unidade: string | null) => (
    <span style={{ color: n !== null && n <= 0 ? cores.danger : undefined, fontWeight: 600 }}>
      {n === null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}
      {n !== null && unidade ? ` ${unidade}` : ''}
    </span>
  );
  const disponivel = (p: ProdutoErp) => (filial ? (p.estoquePorFilial?.find((f) => f.codigo === filial)?.quantidade ?? 0) : p.estoque);
  return (
    <Tabela
      colunas={[
        { titulo: 'Código' },
        { titulo: 'Produto' },
        { titulo: 'Disponível', alinhar: 'right' },
        ...filiais.map(([, nome]) => ({ titulo: nome, alinhar: 'right' as const })),
        ...tabelas.map((t) => ({ titulo: t.nome, alinhar: 'right' as const })),
        ...(acao ? [{ titulo: '' }] : []),
      ]}
      larguraMinima={520 + (tabelas.length + filiais.length) * 90 + (acao ? 110 : 0)}
    >
      {produtos.map((p) => (
        <tr key={p.codigo}>
          <Celula>{p.codigo}</Celula>
          <Celula>{p.nome}</Celula>
          <Celula alinhar="right">{qtd(disponivel(p), p.unidade)}</Celula>
          {filiais.map(([codigo]) => (
            <Celula key={codigo} alinhar="right">{qtd(p.estoquePorFilial?.find((f) => f.codigo === codigo)?.quantidade ?? 0, null)}</Celula>
          ))}
          {tabelas.map((t) => (
            <Celula key={t.codigo} alinhar="right">{moeda(p.precos[t.codigo])}</Celula>
          ))}
          {acao && <Celula>{acao(p)}</Celula>}
        </tr>
      ))}
    </Tabela>
  );
}
