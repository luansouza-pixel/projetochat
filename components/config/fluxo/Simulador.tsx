import React, { useEffect, useRef, useState } from 'react';
import { api, useDados } from '../../../lib/cliente';
import { tabelaDoEstado } from '../../../lib/erp/mapear';
import type { ProdutoErp, TabelaPreco } from '../../../lib/erp/tipos';
import { montarResultadoConsulta } from '../../../lib/fluxo/consulta';
import { avancar, continuarAposConsulta, continuarAposInterpretacao, continuarAposOrcamento, type AcaoFluxo, type FimOrcamento, type ResultadoConsultaFluxo, type ResultadoFluxo } from '../../../lib/fluxo/motor';
import type { Definicao, EstadoFluxo, Intencao } from '../../../lib/fluxo/tipos';
import { Botao, useUi } from '../../ui';
import type { Departamento } from './ConfigFluxo';

type Linha = { de: 'bot' | 'voce' | 'sistema'; texto: string };
type Props = { fluxoId: number; definicao: Definicao; departamentos: Departamento[] };

const CONTEXTO = { nome: 'Instalador Teste', vendedor: 'Vendedor Teste' };

/** A mesma consulta que o bot faz, pela API do painel (integração com o ERP de verdade) */
async function consultar(busca: string, tabela: string, uf: string): Promise<{ resultado: ResultadoConsultaFluxo; erro?: string }> {
  try {
    const r = await api<{ produtos: ProdutoErp[]; tabelas: TabelaPreco[] }>(`/api/erp/produtos?busca=${encodeURIComponent(busca)}`);
    return { resultado: montarResultadoConsulta(r.produtos, tabelaDoEstado(r.tabelas, tabela, uf), busca) };
  } catch (e) {
    return { resultado: { falhou: true }, erro: (e as Error).message };
  }
}

/** Passo de orçamento no servidor, em modo simulação (nada é gravado) */
async function orcamentoSimulado(corpo: { passo: unknown; texto?: string; variaveis: Record<string, string>; subestado: unknown; uf: string }) {
  return api<{ saidas: string[]; subestado: unknown; fim: FimOrcamento | null }>('/api/fluxos/orcamento-simulado', { corpo });
}

const ENTENDEU: Record<Intencao['tipo'], string> = {
  buscar: 'buscar',
  saudacao: 'saudação',
  orcamento: 'quer um orçamento',
  atendente: 'quer falar com uma pessoa',
  nao_entendi: 'não entendeu a mensagem',
};

function descreverAcao(acao: Exclude<AcaoFluxo, { tipo: 'consultar' | 'interpretar' | 'orcamento' }>, variaveis: Record<string, string>, departamentos: Departamento[]): string {
  if (acao.tipo === 'encerrar') return '→ Conversa encerrada.';
  if (acao.nota) return `→ Transferida para o vendedor. Nota: ${acao.nota}`;
  const d = acao.destino;
  const para =
    d.tipo === 'vendedor'
      ? `o vendedor do cadastro (${CONTEXTO.vendedor})`
      : d.tipo === 'padrao'
        ? 'o departamento padrão'
        : (departamentos.find((x) => x.id === d.departamentoId)?.nome ?? 'um departamento que não existe mais (vai para o padrão)');
  const respostas = Object.entries(variaveis).map(([k, v]) => `${k}: ${v}`);
  return `→ Transferido para ${para}.${respostas.length ? ` Respostas: ${respostas.join('; ')}` : ''}`;
}

// Coluna da direita: conversa de teste com o motor rodando no navegador sobre o RASCUNHO
// (nada é enviado nem gravado).
export function Simulador({ fluxoId, definicao, departamentos }: Props) {
  const { cores } = useUi();
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [estado, setEstado] = useState<EstadoFluxo | null>(null);
  const [texto, setTexto] = useState('');
  const [quando, setQuando] = useState('');
  const fimRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fimRef.current?.scrollIntoView({ block: 'nearest' });
  }, [linhas.length]);

  const { dados: erp } = useDados<{ tabelas: TabelaPreco[] }>('/api/erp/tabelas');
  const estados = [...new Set((erp?.tabelas ?? []).flatMap((t) => (t.uf ? [t.uf] : [])))];
  // null = ainda não escolheu: o primeiro estado; '' = cliente sem filial
  const [ufEscolhida, setUf] = useState<string | null>(null);
  const uf = ufEscolhida ?? estados[0] ?? '';

  const temAssistente = definicao.passos.some((p) => p.tipo === 'assistente');
  const [assistente, setAssistente] = useState(true);

  const [consultando, setConsultando] = useState(false);

  const enviar = async () => {
    const conteudo = texto.trim();
    if (!conteudo || consultando) return;
    setTexto('');
    const agora = quando ? new Date(quando) : new Date();
    const balao = (t: string): Linha => ({ de: 'bot', texto: t });
    let novas: Linha[] = [{ de: 'voce', texto: conteudo }];
    try {
      const ctx = { fluxoId, versao: 0, agora, ...CONTEXTO, assistente };
      let r: ResultadoFluxo = avancar(definicao, estado, { texto: conteudo }, ctx);
      if (r.acao?.tipo === 'interpretar') {
        setLinhas((l) => [...l, ...novas]);
        novas = [];
        setConsultando(true);
        const intencao = await api<Intencao>('/api/fluxos/assistente-simulado', { corpo: { falas: r.acao.falas } });
        novas.push({ de: 'sistema', texto: `IA entendeu: ${ENTENDEU[intencao.tipo]}${intencao.tipo === 'buscar' ? ` “${intencao.busca}”` : ''}` });
        r = continuarAposInterpretacao(definicao, r.estado, intencao, ctx);
      }
      const pedido = r.acao?.tipo === 'consultar' ? r.acao : null;
      if (pedido) {
        // Mostra o que já saiu e avisa que está consultando; a resposta do ERP chega depois
        const antes = [...novas, ...r.saidas.map(balao), { de: 'sistema' as const, texto: `Consultando “${pedido.busca}” no ERP…` }];
        setLinhas((l) => [...l, ...antes]);
        novas = [];
        setConsultando(true);
        const { resultado, erro } = await consultar(pedido.busca, pedido.tabela, uf);
        if (erro) novas.push({ de: 'sistema', texto: `ERP: ${erro}` });
        r = continuarAposConsulta(definicao, r.estado, resultado, ctx);
      }
      novas.push(...r.saidas.map(balao));
      // Passos de orçamento: conduzidos no servidor em modo simulação
      for (let voltas = 0; r.acao?.tipo === 'orcamento' && voltas < 5; voltas++) {
        const acao = r.acao;
        const passo = definicao.passos.find((x) => x.id === acao.passo);
        const o = await orcamentoSimulado({ passo, texto: acao.texto, variaveis: r.estado.variaveis, subestado: r.estado.orcamento, uf });
        novas.push(...o.saidas.map(balao));
        if (acao.texto === undefined) delete r.estado.variaveis.produtoEscolhido;
        if (!o.fim) {
          r = { estado: { ...r.estado, orcamento: o.subestado }, saidas: [] };
          break;
        }
        r = continuarAposOrcamento(definicao, r.estado, o.fim, ctx);
        novas.push(...r.saidas.map(balao));
      }
      const fim = r.acao && r.acao.tipo !== 'consultar' && r.acao.tipo !== 'interpretar' && r.acao.tipo !== 'orcamento' ? r.acao : null;
      if (fim) {
        novas.push({ de: 'sistema', texto: descreverAcao(fim, r.estado.variaveis, departamentos) });
        novas.push({ de: 'sistema', texto: 'Fim da simulação. Envie outra mensagem para recomeçar.' });
      }
      setEstado(fim ? null : r.estado);
    } catch (e) {
      novas.push({ de: 'sistema', texto: `O fluxo travou aqui (${(e as Error).message}). Corrija o passo e tente de novo.` });
      setEstado(null);
    } finally {
      setConsultando(false);
    }
    setLinhas((l) => [...l, ...novas]);
  };

  const reiniciar = () => {
    setLinhas([]);
    setEstado(null);
  };

  const corBalao = { bot: cores.bgChatBot, voce: cores.bgChatUsuario, sistema: 'transparent' };

  return (
    <div style={{ border: `1px solid ${cores.border}`, borderRadius: 12, display: 'flex', flexDirection: 'column', height: 520, overflow: 'hidden', backgroundColor: cores.bgScreen }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', borderBottom: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: cores.textMuted, letterSpacing: 0.5 }}>SIMULADOR</div>
          <div style={{ fontSize: 11, color: cores.textMuted }}>Usa o rascunho · {CONTEXTO.nome}</div>
        </div>
        <Botao variante="link" onClick={reiniciar}>Reiniciar</Botao>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
        {linhas.length === 0 && <p style={{ fontSize: 12, color: cores.textMuted, textAlign: 'center', marginTop: 24 }}>Escreva como se fosse o instalador (ex.: “oi”).</p>}
        {linhas.map((l, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: l.de === 'voce' ? 'flex-end' : 'flex-start', marginBottom: 8 }}>
            <div
              style={{
                maxWidth: l.de === 'sistema' ? '100%' : '88%',
                padding: l.de === 'sistema' ? '2px 4px' : '8px 11px',
                borderRadius: 10,
                fontSize: l.de === 'sistema' ? 12 : 13,
                lineHeight: 1.45,
                whiteSpace: 'pre-wrap',
                backgroundColor: corBalao[l.de],
                color: l.de === 'voce' ? '#FFF' : l.de === 'sistema' ? cores.accentTexto : cores.textMain,
                fontWeight: l.de === 'sistema' ? 600 : 400,
                border: l.de === 'bot' ? `1px solid ${cores.border}` : 'none',
              }}
            >
              {l.texto}
            </div>
          </div>
        ))}
        <div ref={fimRef} />
      </div>
      <div style={{ padding: 10, borderTop: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            aria-label="Mensagem de teste"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && enviar()}
            placeholder="Mensagem do instalador..."
            style={{ flex: 1, minWidth: 0, padding: '9px 12px', borderRadius: 18, border: `1px solid ${cores.border}`, fontSize: 13, outline: 'none', backgroundColor: cores.bgHover, color: cores.textMain }}
          />
          <Botao onClick={enviar} disabled={consultando}>{consultando ? '…' : 'Enviar'}</Botao>
        </div>
        {temAssistente && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, fontSize: 11, color: cores.textMuted }}>
            <input type="checkbox" checked={assistente} onChange={(e) => setAssistente(e.target.checked)} />
            Assistente de IA ligado para este número
          </label>
        )}
        {estados.length > 0 && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, fontSize: 11, color: cores.textMuted }}>
            Filial do cliente em
            <select
              value={uf}
              onChange={(e) => setUf(e.target.value)}
              style={{ fontSize: 11, padding: '3px 6px', borderRadius: 6, border: `1px solid ${cores.border}`, backgroundColor: cores.bgHover, color: cores.textMain }}
            >
              {estados.map((e) => <option key={e} value={e}>{e}</option>)}
              <option value="">sem filial</option>
            </select>
          </label>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, fontSize: 11, color: cores.textMuted }}>
          Simular em
          <input
            type="datetime-local"
            aria-label="Data e hora simuladas"
            value={quando}
            onChange={(e) => setQuando(e.target.value)}
            style={{ fontSize: 11, padding: '3px 6px', borderRadius: 6, border: `1px solid ${cores.border}`, backgroundColor: cores.bgHover, color: cores.textMain }}
          />
          {quando ? <Botao variante="link" onClick={() => setQuando('')}>agora</Botao> : <span>(vazio = agora)</span>}
        </label>
      </div>
    </div>
  );
}
