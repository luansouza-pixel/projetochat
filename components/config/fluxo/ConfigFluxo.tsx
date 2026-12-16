import React, { useEffect, useState } from 'react';
import { api, ErroApi, useDados } from '../../../lib/cliente';
import { colunasDoEditor, trocarPasso } from '../../../lib/fluxo/edicao';
import type { Definicao, Passo } from '../../../lib/fluxo/tipos';
import { podeSair, protegerSaida } from '../../../lib/saida';
import { Botao, Campo, Marcador, Mensagem, Modal, Painel, Selecao, Selo, useUi } from '../../ui';
import { EditorPasso } from './EditorPasso';
import { ListaPassos } from './ListaPassos';
import { Simulador } from './Simulador';

type ItemFluxo = {
  id: number;
  nome: string;
  ativo: boolean;
  versao: number;
  publicadoEm: string | null;
  temAlteracoes: boolean;
  canais: { id: number; nome: string }[];
};
type FluxoCompleto = Omit<ItemFluxo, 'canais'> & { rascunho: unknown; definicao: unknown };
export type Departamento = { id: number; nome: string };

const AVISO_SAIDA = 'Há alterações não salvas no fluxo. Sair mesmo assim?';
const NOME_PADRAO = 'Atendimento ao instalador';

/** Rascunho vindo do banco com a forma mínima para a tela (fluxo antigo sem passos vira vazio) */
function comoDefinicao(valor: unknown): Definicao {
  const d = valor as Partial<Definicao> | null;
  return { inicio: typeof d?.inicio === 'string' ? d.inicio : '', passos: Array.isArray(d?.passos) ? (d.passos as Passo[]) : [] };
}

/** Número mostrado na tela: quantas vezes o fluxo já foi publicado (a versão começa em 1 sem publicação) */
const numeroPublicacao = (versao: number) => versao - 1;

/** Colunas da área de edição: passos | edição do passo | simulador (o simulador desce em 2 colunas) */
const GRADES: Record<1 | 2 | 3, string> = {
  3: 'minmax(190px, 230px) minmax(0, 1fr) minmax(250px, 300px)',
  2: 'minmax(180px, 220px) minmax(0, 1fr)',
  1: 'minmax(0, 1fr)',
};

/** Largura atual do elemento (null até a primeira medida). Devolve o ref para pôr no elemento. */
function useLargura(): [(el: HTMLDivElement | null) => void, number | null] {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [largura, setLargura] = useState<number | null>(null);
  useEffect(() => {
    if (!el) return;
    const observador = new ResizeObserver(([e]) => setLargura(e.contentRect.width));
    observador.observe(el);
    return () => observador.disconnect();
  }, [el]);
  return [setEl, largura];
}

// Configurações → Fluxo do Bot: passos à esquerda, edição no meio, simulador à direita (spec §6.4).
export function ConfigFluxo() {
  const { cores, isMobile, avisar } = useUi();
  const lista = useDados<ItemFluxo[]>('/api/fluxos');
  const { dados: departamentos } = useDados<Departamento[]>('/api/departamentos');
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const idAtual = escolhido ?? lista.dados?.[0]?.id ?? null;
  const carregado = useDados<FluxoCompleto>(idAtual ? `/api/fluxos/${idAtual}` : null);
  const salvo = carregado.dados;

  // Edição em andamento; vale só para o fluxo carregado (trocar de fluxo descarta)
  const [edicao, setEdicao] = useState<{ id: number; nome: string; rascunho: Definicao } | null>(null);
  const emEdicao = edicao && salvo && edicao.id === salvo.id ? edicao : null;
  const atual = salvo ? (emEdicao ?? { id: salvo.id, nome: salvo.nome, rascunho: comoDefinicao(salvo.rascunho) }) : null;
  const sujo = Boolean(
    emEdicao && salvo && (emEdicao.nome !== salvo.nome || JSON.stringify(emEdicao.rascunho) !== JSON.stringify(comoDefinicao(salvo.rascunho))),
  );

  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [problemas, setProblemas] = useState<string[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [nomeNovo, setNomeNovo] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const [refGrade, larguraGrade] = useLargura();
  // antes da primeira medida, supõe tela larga (a medida chega logo em seguida)
  const colunas = colunasDoEditor(larguraGrade ?? 1000, isMobile);

  // Aviso ao sair com alterações não salvas: troca de tela no painel e fechar/recarregar a aba
  useEffect(() => {
    if (!sujo) return;
    const desfazer = protegerSaida(() => AVISO_SAIDA);
    const antesDeFechar = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', antesDeFechar);
    return () => {
      desfazer();
      window.removeEventListener('beforeunload', antesDeFechar);
    };
  }, [sujo]);

  const item = lista.dados?.find((f) => f.id === idAtual) ?? null;
  const passo = atual ? (atual.rascunho.passos.find((p) => p.id === selecionado) ?? atual.rascunho.passos[0] ?? null) : null;

  const mudarRascunho = (rascunho: Definicao) => atual && setEdicao({ ...atual, rascunho });
  const mudarPasso = (p: Passo) => atual && mudarRascunho(trocarPasso(atual.rascunho, p));

  const trocarFluxo = (id: number | null) => {
    if (id === idAtual || !podeSair()) return;
    setEscolhido(id);
    setEdicao(null);
    setSelecionado(null);
    setProblemas([]);
  };

  /** Salva o rascunho (e o nome). Devolve false se falhou. */
  const salvar = async (): Promise<boolean> => {
    if (!atual) return false;
    try {
      const r = await api<FluxoCompleto>(`/api/fluxos/${atual.id}`, { metodo: 'PUT', corpo: { nome: atual.nome, rascunho: atual.rascunho } });
      carregado.setDados(() => r);
      setEdicao(null);
      lista.recarregar();
      return true;
    } catch (e) {
      avisar((e as Error).message);
      return false;
    }
  };

  const salvarRascunho = async () => {
    setOcupado(true);
    if (await salvar()) avisar('Rascunho salvo. Ele só vale no WhatsApp depois de publicado.', 'ok');
    setOcupado(false);
  };

  // Publica o que está na tela: salva antes, se preciso
  const publicar = async () => {
    if (!atual) return;
    setOcupado(true);
    try {
      if (sujo && !(await salvar())) return;
      const r = await api<FluxoCompleto>(`/api/fluxos/${atual.id}?acao=publicar`, { metodo: 'POST' });
      carregado.setDados(() => r);
      setProblemas([]);
      lista.recarregar();
      avisar(`Fluxo publicado (v${numeroPublicacao(r.versao)}). As conversas no meio do fluxo recomeçam do início.`, 'ok');
    } catch (e) {
      const dados = e instanceof ErroApi ? (e.dados as { problemas?: string[] } | undefined) : undefined;
      if (dados?.problemas?.length) setProblemas(dados.problemas);
      avisar((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const alternarAtivo = async (ativo: boolean) => {
    if (!atual) return;
    try {
      const r = await api<FluxoCompleto>(`/api/fluxos/${atual.id}`, { metodo: 'PUT', corpo: { ativo } });
      carregado.setDados((s) => (s ? { ...s, ativo: r.ativo } : r));
      lista.recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const criar = async () => {
    if (nomeNovo === null) return;
    try {
      const r = await api<FluxoCompleto>('/api/fluxos', { metodo: 'POST', corpo: { nome: nomeNovo } });
      setNomeNovo(null);
      setEscolhido(r.id);
      setEdicao(null);
      setSelecionado(null);
      setProblemas([]);
      lista.recarregar();
      avisar('Fluxo criado a partir do modelo do instalador. Ajuste os passos e publique.', 'ok');
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const excluir = async () => {
    if (!atual) return;
    try {
      await api(`/api/fluxos/${atual.id}`, { metodo: 'DELETE' });
      setExcluindo(false);
      setEdicao(null);
      setEscolhido(null);
      setProblemas([]);
      lista.recarregar();
      avisar('Fluxo excluído.', 'ok');
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const situacao = () => {
    if (!salvo) return null;
    const partes = [salvo.publicadoEm ? `Publicado v${numeroPublicacao(salvo.versao)}` : 'Ainda não publicado (não roda no WhatsApp)'];
    if (sujo) partes.push('alterações não salvas');
    else if (salvo.publicadoEm && salvo.temAlteracoes) partes.push('alterações não publicadas');
    return partes.join(' · ');
  };

  const botaoNovo = <Botao onClick={() => podeSair() && setNomeNovo(NOME_PADRAO)}>+ Novo fluxo</Botao>;

  return (
    <Painel
      titulo="Fluxo do bot"
      subtitulo="O que o bot responde no WhatsApp depois que o instalador tem o acesso liberado."
      acao={
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {lista.dados && lista.dados.length > 0 && (
            <Selecao aria-label="Fluxo" value={idAtual ?? ''} onChange={(e) => trocarFluxo(Number(e.target.value))} style={{ minWidth: 220 }}>
              {lista.dados.map((f) => (
                <option key={f.id} value={f.id}>{f.nome}</option>
              ))}
            </Selecao>
          )}
          {botaoNovo}
        </div>
      }
    >
      {lista.erro && <p style={{ color: cores.danger }}>{lista.erro}</p>}
      {lista.dados && lista.dados.length === 0 && (
        <Mensagem>Nenhum fluxo ainda. Crie o primeiro: ele começa com o modelo de atendimento ao instalador.</Mensagem>
      )}
      {carregado.erro && <p style={{ color: cores.danger }}>{carregado.erro}</p>}

      {atual && salvo && (
        <>
          <div style={{ display: 'flex', gap: 16, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 8 }}>
            <div style={{ flex: '1 1 260px', maxWidth: 420 }}>
              <Campo rotulo="Nome do fluxo" value={atual.nome} maxLength={100} onChange={(e) => setEdicao({ ...atual, nome: e.target.value })} />
            </div>
            <div style={{ paddingBottom: 12 }}>
              <Marcador rotulo="Ligado" descricao="Desligado, as conversas vão direto para a fila" checked={salvo.ativo} onChange={alternarAtivo} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 16, fontSize: 13 }}>
            <Selo cor={salvo.publicadoEm ? (sujo || salvo.temAlteracoes ? cores.warning : cores.success) : cores.textMuted}>{situacao()}</Selo>
            {!salvo.ativo && <Selo cor={cores.danger}>Desligado</Selo>}
            <span style={{ color: cores.textMuted }}>
              {item?.canais.length
                ? `Usado em: ${item.canais.map((c) => c.nome).join(', ')}`
                : 'Nenhum canal usa este fluxo: escolha-o em Canais de WhatsApp → Editar.'}
            </span>
          </div>

          <div ref={refGrade} style={{ display: 'grid', gridTemplateColumns: GRADES[colunas], gap: 16, alignItems: 'start' }}>
            <ListaPassos definicao={atual.rascunho} selecionado={passo?.id ?? null} aoSelecionar={setSelecionado} aoMudar={mudarRascunho} />
            <div style={{ border: `1px solid ${cores.border}`, borderRadius: 12, padding: 16, minWidth: 0 }}>
              {passo ? (
                <EditorPasso key={passo.id} passo={passo} passos={atual.rascunho.passos} departamentos={departamentos ?? []} aoMudar={mudarPasso} />
              ) : (
                <Mensagem>Adicione um passo para começar.</Mensagem>
              )}
            </div>
            {/* em duas colunas o simulador ocupa a largura toda, embaixo */}
            <div style={{ minWidth: 0, gridColumn: colunas === 2 ? '1 / -1' : undefined }}>
              <Simulador key={atual.id} fluxoId={atual.id} definicao={atual.rascunho} departamentos={departamentos ?? []} />
            </div>
          </div>

          {problemas.length > 0 && (
            <div role="alert" style={{ marginTop: 16, padding: 14, borderRadius: 10, border: `1px solid ${cores.danger}55`, backgroundColor: cores.danger + '10' }}>
              <strong style={{ color: cores.danger, fontSize: 13 }}>O fluxo não foi publicado. Corrija:</strong>
              <ul style={{ margin: '8px 0 0', paddingLeft: 20, color: cores.textMain, fontSize: 13 }}>
                {problemas.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: 20 }}>
            <Botao variante="perigo" onClick={() => setExcluindo(true)} disabled={ocupado} style={{ marginRight: 'auto' }}>Excluir fluxo</Botao>
            <Botao variante="secundario" onClick={salvarRascunho} disabled={ocupado || !sujo}>Salvar rascunho</Botao>
            <Botao onClick={publicar} disabled={ocupado}>{ocupado ? 'Aguarde...' : 'Publicar'}</Botao>
          </div>
        </>
      )}

      {nomeNovo !== null && (
        <Modal
          titulo="Novo fluxo"
          subtitulo="Começa com o modelo de atendimento ao instalador"
          aoFechar={() => setNomeNovo(null)}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setNomeNovo(null)}>Cancelar</Botao>
              <Botao onClick={criar} disabled={!nomeNovo.trim()}>Criar</Botao>
            </>
          }
        >
          <Campo rotulo="Nome do fluxo" autoFocus maxLength={100} value={nomeNovo} onChange={(e) => setNomeNovo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && criar()} />
        </Modal>
      )}

      {excluindo && atual && (
        <Modal
          titulo="Excluir fluxo"
          subtitulo={atual.nome}
          aoFechar={() => setExcluindo(false)}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setExcluindo(false)}>Cancelar</Botao>
              <Botao variante="perigo" onClick={excluir}>Excluir</Botao>
            </>
          }
        >
          <p style={{ margin: 0, fontSize: 14, color: cores.textMain }}>
            O fluxo e o rascunho serão apagados e isso não pode ser desfeito.
            {item?.canais.length ? ` ${item.canais.map((c) => c.nome).join(', ')} ficará sem fluxo: as conversas irão direto para a fila.` : ''}
          </p>
        </Modal>
      )}
    </Painel>
  );
}
