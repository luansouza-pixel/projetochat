import React, { useEffect, useRef, useState } from 'react';
import { api, ErroApi, formatarTelefone, useDados } from '../../lib/cliente';
import { formatarMoeda, formatarQuantidade, tabelaDoEstado } from '../../lib/erp/mapear';
import type { ProdutoErp, TabelaPreco } from '../../lib/erp/tipos';
import { lembrarBusca } from '../../lib/historicoBusca';
import { lerQuantidadeItem, totalDoItem } from '../../lib/orcamento/montar';
import { podeSair, protegerSaida } from '../../lib/saida';
import { FotoProduto } from '../FotoProduto';
import { Icones } from '../Icones';
import { useSessao } from '../Sessao';
import { Botao, Campo, estiloCampo, Mensagem, Selecao, useUi } from '../ui';
import { ModalEnviarOrcamento } from './ModalEnviarOrcamento';

// Novo orçamento: busca no ERP à esquerda, itens e total à direita, cada lado com a própria rolagem.
// Aberto pela tela Orçamentos ou por uma conversa (conversaId: o instalador já vem escolhido e o PDF pode sair ali mesmo).

type Instalador = { id: number; nome: string; telefone: string; filial: string | null; uf: string | null; temEndereco: boolean; temLogo: boolean };
type Opcoes = { numeroId: number | null; tabelas: TabelaPreco[]; instaladores: Instalador[] };
type Resultado = { produtos: ProdutoErp[]; total: number };
type Item = { produto: ProdutoErp; quantidade: string };
type Criado = { id: number; numero: number; total: number; arquivoId: number | null };

const LIMITE_ITENS = 30;

/** Últimas buscas guardadas no navegador; corrompido = vazio */
function lerHistorico(chave: string): string[] {
  try {
    const salvo = JSON.parse(localStorage.getItem(chave) ?? '[]');
    return Array.isArray(salvo) ? salvo.filter((x): x is string => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function NovoOrcamento({ conversaId, aoFechar, aoEnviar }: { conversaId?: number; aoFechar: () => void; aoEnviar?: () => void }) {
  const { cores, isMobile, avisar } = useUi();
  const { sessao, pode } = useSessao();
  const { dados: opcoes, erro: erroOpcoes } = useDados<Opcoes>(`/api/orcamentos/opcoes${conversaId ? `?conversaId=${conversaId}` : ''}`);
  const [instaladorId, setInstaladorId] = useState('');
  const [tabelaEscolhida, setTabelaEscolhida] = useState('');
  const [itens, setItens] = useState<Item[]>([]);
  const [clienteNome, setClienteNome] = useState('');
  const [clienteTelefone, setClienteTelefone] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [criado, setCriado] = useState<Criado | null>(null);
  const [lado, setLado] = useState<'produtos' | 'itens'>('produtos');

  const instalador = opcoes?.instaladores.find((i) => i.id === (conversaId ? opcoes.numeroId : Number(instaladorId))) ?? null;
  const principais = opcoes?.tabelas.filter((t) => !t.variacaoDe) ?? [];
  const tabela = tabelaEscolhida || principais[0]?.codigo || '';
  // Mesma regra do servidor: a UF da filial do instalador define a versão da tabela
  const tabelaUsada = opcoes && instalador ? tabelaDoEstado(opcoes.tabelas, tabela, instalador.uf) : null;
  const precoDe = (p: ProdutoErp) => (tabelaUsada ? (p.precos[tabelaUsada.codigo] ?? null) : null);

  const pendente = itens.length > 0 && !criado;
  useEffect(() => {
    if (!pendente) return;
    const aoRecarregar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', aoRecarregar);
    const liberar = protegerSaida(() => 'O orçamento ainda não foi salvo. Descartar os itens?');
    return () => {
      window.removeEventListener('beforeunload', aoRecarregar);
      liberar();
    };
  }, [pendente]);

  const adicionar = (p: ProdutoErp) => {
    if (itens.some((i) => i.produto.codigo === p.codigo)) {
      setItens(itens.map((i) => (i.produto.codigo === p.codigo ? { produto: p, quantidade: formatarSimples((lerQuantidadeItem(i.quantidade) ?? 0) + 1) } : i)));
    } else if (itens.length >= LIMITE_ITENS) avisar(`O orçamento aceita até ${LIMITE_ITENS} produtos.`);
    else setItens([...itens, { produto: p, quantidade: '1' }]);
  };

  const linhas = itens.map((i) => {
    const quantidade = lerQuantidadeItem(i.quantidade);
    const preco = precoDe(i.produto);
    return { ...i, qtd: quantidade, preco, total: quantidade !== null && preco ? totalDoItem(preco, quantidade) : null };
  });
  const total = linhas.reduce((s, l) => s + (l.total ?? 0), 0);
  const impedimento = !opcoes
    ? 'Carregando…'
    : !instalador
      ? conversaId
        ? 'Cadastre este contato em Números autorizados para fazer o orçamento.'
        : 'Escolha o instalador.'
      : !principais.length
        ? 'Nenhuma tabela de preço configurada em Integração ERP.'
        : !tabelaUsada
          ? instalador.uf
            ? `Não há tabela de preço para o estado ${instalador.uf}.`
            : 'Escolha a filial deste instalador em Números autorizados: ela define a tabela de preço.'
          : !itens.length
            ? 'Adicione os produtos.'
            : linhas.some((l) => l.qtd === null)
              ? 'Confira as quantidades.'
              : linhas.some((l) => !l.preco)
                ? 'Há produto sem preço nesta tabela.'
                : '';

  const salvar = async () => {
    if (!instalador || !tabelaUsada) return;
    setSalvando(true);
    try {
      const r = await api<Criado>('/api/orcamentos', {
        corpo: { numeroId: instalador.id, tabela, clienteNome, clienteTelefone, conversaId, itens: linhas.map((l) => ({ codigo: l.produto.codigo, quantidade: l.qtd, precoVisto: l.preco })) },
      });
      setCriado(r);
      avisar(`Orçamento nº ${r.numero} salvo.`, 'ok');
    } catch (e) {
      const precos = e instanceof ErroApi && e.status === 409 ? (e.dados as { precos?: Record<string, number> } | undefined)?.precos : undefined;
      if (precos) setItens((atuais) => atuais.map((i) => (precos[i.produto.codigo] === undefined ? i : { ...i, produto: { ...i.produto, precos: { ...i.produto.precos, [tabelaUsada.codigo]: precos[i.produto.codigo] } } })));
      avisar((e as Error).message);
    } finally {
      setSalvando(false);
    }
  };

  const recomecar = () => {
    setCriado(null);
    setItens([]);
    setClienteNome('');
    setClienteTelefone('');
    setLado('produtos');
  };

  const semMargem: React.CSSProperties = { marginBottom: -12 };
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 12, minHeight: 0 }}>
      <div className="fc-cartao" style={{ padding: isMobile ? 12 : '14px 18px', display: 'flex', flexWrap: 'wrap', gap: isMobile ? 10 : 16, alignItems: 'flex-end', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, alignSelf: 'center', width: isMobile ? '100%' : undefined }}>
          <button type="button" aria-label="Voltar" title="Voltar" onClick={() => podeSair() && aoFechar()} style={{ background: 'none', border: 'none', color: cores.textMuted, cursor: 'pointer', display: 'flex', padding: 4 }}>{conversaId ? Icones.fechar : Icones.voltar}</button>
          <h2 style={{ margin: 0, fontSize: 18, color: cores.textMain, whiteSpace: 'nowrap' }}>Novo orçamento</h2>
        </div>
        {!criado && (
          <>
            <div style={{ flex: '2 1 220px', minWidth: 0, ...semMargem }}>
              {conversaId ? (
                <Campo rotulo="Instalador" readOnly value={instalador ? instalador.nome : opcoes ? 'Contato sem cadastro' : 'Carregando…'} />
              ) : (
                <Selecao rotulo="Instalador" value={instaladorId} onChange={(e) => setInstaladorId(e.target.value)}>
                  <option value="">Escolha…</option>
                  {opcoes?.instaladores.map((i) => <option key={i.id} value={i.id}>{i.nome} · {formatarTelefone(i.telefone)}</option>)}
                </Selecao>
              )}
            </div>
            <div style={{ flex: '1 1 150px', minWidth: 0, ...semMargem }}>
              <Selecao rotulo={tabelaUsada ? `Tabela (${tabelaUsada.uf ?? 'única'})` : 'Tabela de preço'} value={tabela} onChange={(e) => setTabelaEscolhida(e.target.value)}>
                {principais.map((t) => <option key={t.codigo} value={t.codigo}>{t.nome}</option>)}
              </Selecao>
            </div>
          </>
        )}
      </div>

      {erroOpcoes && <p role="alert" style={{ margin: 0, color: cores.danger, fontSize: 13 }}>{erroOpcoes}</p>}
      {!criado && instalador && (!instalador.temLogo || !instalador.temEndereco) && (
        <p style={{ margin: 0, fontSize: 12, color: cores.textMuted, flexShrink: 0 }}>
          {instalador.nome} está sem {[!instalador.temLogo && 'logo', !instalador.temEndereco && 'endereço'].filter(Boolean).join(' e ')} no cadastro: o PDF sai sem isso. Complete em Configurações → Números autorizados.
        </p>
      )}

      {criado ? (
        <Salvo criado={criado} conversaId={conversaId} aoNovo={recomecar} aoFechar={aoFechar} aoEnviar={aoEnviar} podeEnviar={pode('atendimento.responder')} />
      ) : (
        <>
          {isMobile && (
            <div role="tablist" style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              {(['produtos', 'itens'] as const).map((l) => (
                <button key={l} type="button" role="tab" aria-selected={lado === l} onClick={() => setLado(l)} style={{ flex: 1, padding: '9px 0', borderRadius: 8, border: `1px solid ${lado === l ? cores.accent : cores.border}`, backgroundColor: lado === l ? cores.accent : cores.bgPanel, color: lado === l ? '#FFF' : cores.textMain, fontWeight: 600, fontSize: 13, cursor: 'pointer' }}>
                  {l === 'produtos' ? 'Produtos' : `Itens (${itens.length})`}
                </button>
              ))}
            </div>
          )}
          <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: 14 }}>
            {/* No celular a busca fica montada (só escondida), para não perder o resultado ao ver os itens */}
            <div className="fc-cartao" style={{ flex: 1, minWidth: 0, display: isMobile && lado !== 'produtos' ? 'none' : 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <BuscaProdutos usuarioId={sessao.usuario.id} filial={instalador?.filial ?? null} precoDe={precoDe} noOrcamento={new Map(itens.map((i) => [i.produto.codigo, i.quantidade]))} aoAdicionar={adicionar} />
            </div>

            <div className="fc-cartao" style={{ flex: isMobile ? 1 : '0 0 clamp(320px, 38%, 460px)', minWidth: 0, display: isMobile && lado !== 'itens' ? 'none' : 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
                {!itens.length && <Mensagem>Nenhum item ainda. Busque um produto e clique em Adicionar.</Mensagem>}
                {linhas.map((l) => (
                  <div key={l.produto.codigo} style={{ display: 'flex', gap: 10, padding: '12px 14px', borderBottom: `1px solid ${cores.border}` }}>
                    <FotoProduto codigo={l.produto.codigo} nome={l.produto.nome} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                        <div style={{ flex: 1, fontSize: 13, fontWeight: 600, color: cores.textMain }}>{l.produto.nome}</div>
                        <button type="button" aria-label={`Tirar ${l.produto.nome}`} title="Tirar do orçamento" onClick={() => setItens(itens.filter((i) => i.produto.codigo !== l.produto.codigo))} style={{ background: 'none', border: 'none', color: cores.textMuted, cursor: 'pointer', display: 'flex', padding: 2 }}>{Icones.lixeira}</button>
                      </div>
                      <div className="fc-num" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 8px', whiteSpace: 'nowrap', marginTop: 6, fontSize: 13, color: cores.textMuted }}>
                        <input
                          aria-label={`Quantidade de ${l.produto.nome}`}
                          inputMode="decimal"
                          value={l.quantidade}
                          onChange={(e) => setItens(itens.map((i) => (i.produto.codigo === l.produto.codigo ? { ...i, quantidade: e.target.value } : i)))}
                          style={{ ...estiloCampo(cores), width: 64, padding: '6px 8px', textAlign: 'right', borderColor: l.qtd === null ? cores.danger : cores.border }}
                        />
                        <span>{l.produto.unidade ?? ''} × {l.preco ? formatarMoeda(l.preco) : '—'}</span>
                        <strong style={{ marginLeft: 'auto', color: cores.textMain, fontWeight: 600 }}>{l.total === null ? '—' : formatarMoeda(l.total)}</strong>
                      </div>
                      {tabelaUsada && !l.preco && <div style={{ fontSize: 12, color: cores.danger, marginTop: 4 }}>Sem preço na tabela {tabelaUsada.nome}</div>}
                      {l.qtd !== null && l.produto.estoque !== null && l.qtd > l.produto.estoque && <div style={{ fontSize: 12, color: cores.warning, marginTop: 4 }}>Acima do saldo: {formatarQuantidade(Math.max(0, l.produto.estoque))} {l.produto.unidade ?? ''}</div>}
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ padding: 14, borderTop: `1px solid ${cores.border}`, backgroundColor: cores.bgScreen, flexShrink: 0 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 8 }}>
                  <Campo rotulo="Cliente final (opcional)" maxLength={120} value={clienteNome} onChange={(e) => setClienteNome(e.target.value)} />
                  <Campo rotulo="Telefone" maxLength={30} value={clienteTelefone} onChange={(e) => setClienteTelefone(e.target.value)} />
                </div>
                <div className="fc-num" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10, color: cores.textMain }}>
                  <span style={{ fontSize: 13, color: cores.textMuted }}>Total</span>
                  <strong style={{ fontSize: 20, fontWeight: 700 }}>{formatarMoeda(total)}</strong>
                </div>
                <Botao onClick={salvar} disabled={salvando || Boolean(impedimento)} style={{ width: '100%' }}>{salvando ? 'Conferindo preços e salvando…' : 'Salvar orçamento'}</Botao>
                {impedimento && <p style={{ margin: '8px 0 0', fontSize: 12, color: cores.textMuted, textAlign: 'center' }}>{impedimento}</p>}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const formatarSimples = (n: number) => String(Math.round(n * 1000) / 1000).replace('.', ',');

/** Busca no ERP com foto, saldo por filial e o preço da tabela do instalador */
function BuscaProdutos({ usuarioId, filial, precoDe, noOrcamento, aoAdicionar }: {
  usuarioId: number;
  filial: string | null;
  precoDe: (p: ProdutoErp) => number | null;
  noOrcamento: Map<string, string>;
  aoAdicionar: (p: ProdutoErp) => void;
}) {
  const { cores } = useUi();
  const chave = `futurechat:buscas:${usuarioId}`;
  const [busca, setBusca] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [resultado, setResultado] = useState<(Resultado & { termo: string }) | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [historico, setHistorico] = useState<string[]>(() => lerHistorico(chave));
  // Só a resposta da última busca vale, mesmo que uma anterior chegue depois
  const vez = useRef(0);

  const buscar = async (texto = busca) => {
    const termo = texto.trim();
    if (!termo) return;
    const minha = ++vez.current;
    setBusca(termo);
    setBuscando(true);
    setErro(null);
    try {
      const r = await api<Resultado>(`/api/erp/produtos?lista=completa&busca=${encodeURIComponent(termo)}`);
      if (minha !== vez.current) return;
      setResultado({ ...r, termo });
      const novo = lembrarBusca(historico, termo);
      setHistorico(novo);
      localStorage.setItem(chave, JSON.stringify(novo));
    } catch (e) {
      if (minha !== vez.current) return;
      setResultado(null);
      setErro((e as Error).message);
    } finally {
      if (minha === vez.current) setBuscando(false);
    }
  };

  return (
    <>
      <div style={{ padding: '14px 14px 10px', borderBottom: `1px solid ${cores.border}`, flexShrink: 0 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: historico.length ? 0 : -12 }}>
          <div style={{ flex: 1 }}>
            <Campo autoFocus aria-label="Código ou nome do produto" placeholder="Código ou parte do nome do produto" maxLength={100} value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && buscar()} />
          </div>
          <div>
            <Botao onClick={() => buscar()} disabled={buscando || !busca.trim()}>{buscando ? 'Buscando…' : 'Buscar'}</Botao>
          </div>
        </div>
        {historico.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 26, overflow: 'hidden' }}>
            {historico.map((h) => (
              <button key={h} type="button" className="fc-botao" onClick={() => buscar(h)} style={{ flexShrink: 0, padding: '3px 10px', borderRadius: 99, border: `1px solid ${cores.border}`, backgroundColor: cores.bgSubtle, color: cores.textMuted, fontSize: 12, cursor: 'pointer' }}>{h}</button>
            ))}
          </div>
        )}
      </div>
      <div aria-busy={buscando} style={{ flex: 1, minHeight: 0, overflowY: 'auto', opacity: buscando ? 0.6 : 1 }}>
        {erro && <p role="alert" style={{ margin: 0, padding: 18, color: cores.danger, fontSize: 13 }}>{erro}</p>}
        {!resultado && !erro && <Mensagem>{buscando ? 'Consultando o ERP…' : 'Busque pelo código ou pelo nome, por exemplo “cabo 6mm”.'}</Mensagem>}
        {resultado?.produtos.length === 0 && <Mensagem>Nenhum produto encontrado para “{resultado.termo}”.</Mensagem>}
        {resultado?.produtos.map((p) => {
          const preco = precoDe(p);
          const saldos = (p.estoquePorFilial ?? []).filter((f) => f.quantidade > 0);
          const quantidade = noOrcamento.get(p.codigo);
          return (
            <div key={p.codigo} style={{ display: 'flex', flexWrap: 'wrap', gap: 12, padding: '12px 14px', borderBottom: `1px solid ${cores.border}`, alignItems: 'flex-start' }}>
              <FotoProduto codigo={p.codigo} nome={p.nome} lado={56} />
              <div style={{ flex: '1 1 210px', minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 13, color: cores.textMain }}>{p.nome}</div>
                <div className="fc-num" style={{ fontSize: 12, color: cores.textMuted, marginTop: 2 }}>
                  Cód. {p.codigo}{p.unidade ? ` · ${p.unidade}` : ''} ·{' '}
                  {p.estoque === null ? 'saldo não informado' : p.estoque > 0 ? <strong style={{ color: cores.success, fontWeight: 600 }}>{formatarQuantidade(p.estoque)} em estoque</strong> : <strong style={{ color: cores.danger, fontWeight: 600 }}>sem saldo</strong>}
                </div>
                {saldos.length > 0 && (
                  <div className="fc-num" style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 10px', fontSize: 11, color: cores.textMuted, marginTop: 3 }}>
                    {saldos.map((f) => <span key={f.codigo} style={f.nome === filial ? { color: cores.textMain, fontWeight: 600 } : undefined}>{f.nome}: {formatarQuantidade(f.quantidade)}</span>)}
                  </div>
                )}
              </div>
              <div style={{ marginLeft: 'auto', alignSelf: 'center', display: 'flex', alignItems: 'center', gap: 12 }}>
                <strong className="fc-num" style={{ fontWeight: 600, fontSize: 14, color: preco ? cores.textMain : cores.textMuted, whiteSpace: 'nowrap' }}>{preco ? formatarMoeda(preco) : 'Sem preço'}</strong>
                <Botao variante={quantidade ? 'secundario' : undefined} onClick={() => aoAdicionar(p)} title={quantidade ? 'Soma mais 1' : undefined}>{quantidade ? `+1 (${quantidade})` : 'Adicionar'}</Botao>
              </div>
            </div>
          );
        })}
        {resultado && resultado.total > resultado.produtos.length && <p style={{ margin: 0, padding: 14, fontSize: 12, color: cores.textMuted, textAlign: 'center' }}>Mostrando {resultado.produtos.length} de {resultado.total}. Escreva mais do nome para afinar.</p>}
      </div>
    </>
  );
}

function Salvo({ criado, conversaId, podeEnviar, aoNovo, aoFechar, aoEnviar }: { criado: Criado; conversaId?: number; podeEnviar: boolean; aoNovo: () => void; aoFechar: () => void; aoEnviar?: () => void }) {
  const { cores, avisar } = useUi();
  const [escolhendo, setEscolhendo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const enviarAqui = async () => {
    setEnviando(true);
    try {
      await api(`/api/conversas/${conversaId}/orcamentos`, { corpo: { orcamentoId: criado.id } });
      avisar(`Orçamento nº ${criado.numero} enviado ao cliente.`, 'ok');
      aoEnviar?.();
      aoFechar();
    } catch (e) {
      avisar((e as Error).message);
      setEnviando(false);
    }
  };
  return (
    <div className="fc-cartao" style={{ padding: 32, textAlign: 'center' }}>
      <div style={{ display: 'inline-flex', padding: 12, borderRadius: '50%', backgroundColor: cores.success + '1A', color: cores.success }}>{Icones.check}</div>
      <h3 className="fc-num" style={{ margin: '12px 0 4px', fontSize: 18, color: cores.textMain }}>Orçamento nº {criado.numero} salvo</h3>
      <p className="fc-num" style={{ margin: '0 0 20px', color: cores.textMuted, fontSize: 14 }}>{formatarMoeda(criado.total)} · fica em Pendentes até você marcar como atendido</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
        {podeEnviar && (conversaId ? <Botao onClick={enviarAqui} disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar nesta conversa'}</Botao> : <Botao onClick={() => setEscolhendo(true)}>Enviar por mensagem</Botao>)}
        {criado.arquivoId && (
          <a href={`/api/arquivos/${criado.arquivoId}`} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
            <Botao variante="secundario">Abrir PDF</Botao>
          </a>
        )}
        <Botao variante="secundario" onClick={aoNovo}>Novo orçamento</Botao>
        <Botao variante="secundario" onClick={aoFechar}>{conversaId ? 'Voltar à conversa' : 'Ver a lista'}</Botao>
      </div>
      {escolhendo && <ModalEnviarOrcamento id={criado.id} numero={criado.numero} aoFechar={() => setEscolhendo(false)} />}
    </div>
  );
}
