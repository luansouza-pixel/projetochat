import React from 'react';
import { useDados } from '../../../lib/cliente';
import { NOMES_TIPO, novaOpcao } from '../../../lib/fluxo/edicao';
import { textoDoMenu } from '../../../lib/fluxo/motor';
import type { TabelaPreco } from '../../../lib/erp/tipos';
import type { DestinoTransferencia, Passo } from '../../../lib/fluxo/tipos';
import { AreaTexto, Botao, Campo, Selecao, useUi } from '../../ui';
import type { Departamento } from './ConfigFluxo';

type Props = {
  passo: Passo;
  passos: Passo[];
  departamentos: Departamento[];
  aoMudar: (passo: Passo) => void;
};

const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** Nome de variável no formato aceito: minúsculas, números e _ */
const limparVariavel = (valor: string) =>
  valor
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 30);

function valorDestino(d: DestinoTransferencia): string {
  return d.tipo === 'departamento' ? `dep:${d.departamentoId}` : d.tipo;
}

function lerDestino(valor: string): DestinoTransferencia {
  if (valor.startsWith('dep:')) return { tipo: 'departamento', departamentoId: Number(valor.slice(4)) };
  return valor === 'vendedor' ? { tipo: 'vendedor' } : { tipo: 'padrao' };
}

// Coluna do meio: campos do passo selecionado, conforme o tipo.
export function EditorPasso({ passo, passos, departamentos, aoMudar }: Props) {
  const { cores } = useUi();
  const { dados: erp } = useDados<{ ativo: boolean; configurada: boolean; tabelas: TabelaPreco[] }>(passo.tipo === 'consulta_produto' || passo.tipo === 'assistente' || passo.tipo === 'orcamento' ? '/api/erp/tabelas' : null);
  const variaveis = passos.flatMap((p) => (p.tipo === 'pergunta' && p.variavel ? [`{${p.variavel}}`] : []));
  const dica = `Pode usar {nome} (nome do cadastro), {vendedor} (vendedor do cadastro)${variaveis.length ? ` e as respostas: ${variaveis.join(', ')}` : ''}.`;

  const seletorProximo = (rotulo: string | undefined, valor: string | null, mudar: (id: string | null) => void) => (
    <Selecao rotulo={rotulo} aria-label={rotulo ?? 'Vai para'} value={valor ?? ''} onChange={(e) => mudar(e.target.value || null)} style={{ border: `1px solid ${valor ? cores.border : cores.warning}` }}>
      <option value="">— escolha o próximo passo —</option>
      {valor && !passos.some((p) => p.id === valor) && <option value={valor}>(passo que não existe mais)</option>}
      {passos.map((p) => (
        <option key={p.id} value={p.id}>
          {p.nome || p.id}
        </option>
      ))}
    </Selecao>
  );

  const seletorTabela = (valor: string, mudar: (tabela: string) => void, rotulo = 'Preço mostrado (tabela do ERP)') => (
    <Selecao rotulo={rotulo} value={valor} onChange={(e) => mudar(e.target.value)}>
      {erp && !erp.tabelas.some((t) => t.codigo === valor) && <option value={valor}>{valor} (não existe na integração)</option>}
      {/* Versões por estado aparecem juntas: o bot escolhe pela filial do cliente */}
      {(erp?.tabelas ?? [{ codigo: valor, nome: valor } as TabelaPreco]).filter((t) => !t.variacaoDe || t.codigo === valor).map((t, _, lista) => (
        <option key={t.codigo} value={t.codigo}>
          {[t, ...(erp?.tabelas ?? []).filter((v) => v.variacaoDe === t.codigo && !lista.includes(v))].map((v) => v.nome).join(' / ')}
        </option>
      ))}
    </Selecao>
  );
  const avisoErpDesligado = erp && !erp.ativo && (
    <p style={{ fontSize: 12, color: cores.warning, margin: '-6px 0 12px' }}>
      A integração com o ERP está {erp.configurada ? 'desligada' : 'sem configurar'} (Configurações → Integração ERP). Até ligar, o bot avisa que está indisponível e chama um atendente.
    </p>
  );
  const passosDeOrcamento = passos.filter((p) => p.tipo === 'orcamento');

  const campoTexto = (rotulo: string, valor: string, mudar: (texto: string) => void, opcional = false) => (
    <>
      <AreaTexto rotulo={rotulo} rows={4} maxLength={1000} value={valor} placeholder={opcional ? 'Opcional' : undefined} onChange={(e) => mudar(e.target.value)} style={{ marginBottom: 0 }} />
      <p style={{ fontSize: 11, color: cores.textMuted, margin: '-6px 0 12px' }}>{dica}</p>
    </>
  );

  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 700, color: cores.textMuted, marginBottom: 10, letterSpacing: 0.5 }}>{(NOMES_TIPO[passo.tipo] ?? passo.tipo).toUpperCase()}</div>
      <Campo rotulo="Nome do passo (só aparece no painel)" maxLength={60} value={passo.nome} onChange={(e) => aoMudar({ ...passo, nome: e.target.value })} />

      {passo.tipo === 'mensagem' && (
        <>
          {campoTexto('Texto enviado', passo.texto, (texto) => aoMudar({ ...passo, texto }))}
          {seletorProximo('Depois vai para', passo.proximo, (proximo) => aoMudar({ ...passo, proximo }))}
        </>
      )}

      {passo.tipo === 'menu' && (
        <>
          {campoTexto('Texto antes das opções', passo.texto, (texto) => aoMudar({ ...passo, texto }))}
          <div style={{ fontSize: 12, fontWeight: 600, color: cores.textMuted, marginBottom: 6 }}>Opções (o instalador responde com o número ou o texto)</div>
          {passo.opcoes.map((o, i) => (
            <div
              key={o.id}
              style={{ display: 'grid', gridTemplateColumns: '22px minmax(0, 1fr) 28px', columnGap: 8, alignItems: 'start', paddingBottom: 4, marginBottom: 8, borderBottom: `1px dashed ${cores.border}` }}
            >
              <span style={{ fontSize: 13, fontWeight: 700, color: cores.textMuted, paddingTop: 10, textAlign: 'center' }}>{i + 1}</span>
              <Campo
                aria-label={`Texto da opção ${i + 1}`}
                placeholder="Texto da opção"
                maxLength={60}
                value={o.rotulo}
                onChange={(e) => aoMudar({ ...passo, opcoes: passo.opcoes.map((x) => (x.id === o.id ? { ...x, rotulo: e.target.value } : x)) })}
              />
              <button
                type="button"
                aria-label={`Remover a opção ${i + 1}`}
                title="Remover opção"
                disabled={passo.opcoes.length <= 1}
                onClick={() => aoMudar({ ...passo, opcoes: passo.opcoes.filter((x) => x.id !== o.id) })}
                style={{ marginTop: 6, width: 28, height: 28, border: 'none', borderRadius: 6, background: 'none', color: cores.danger, cursor: 'pointer', opacity: passo.opcoes.length <= 1 ? 0.3 : 1 }}
              >
                ✕
              </button>
              <span style={{ fontSize: 13, color: cores.textMuted, paddingTop: 10, textAlign: 'center' }}>→</span>
              <div style={{ gridColumn: '2 / 4' }}>
                {seletorProximo(undefined, o.proximo, (proximo) => aoMudar({ ...passo, opcoes: passo.opcoes.map((x) => (x.id === o.id ? { ...x, proximo } : x)) }))}
              </div>
            </div>
          ))}
          {passo.opcoes.length < 9 && (
            <Botao variante="link" onClick={() => aoMudar({ ...passo, opcoes: [...passo.opcoes, novaOpcao(passo)] })}>+ opção</Botao>
          )}
          <div style={{ fontSize: 12, fontWeight: 600, color: cores.textMuted, margin: '12px 0 6px' }}>Como o instalador vê</div>
          <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, padding: 12, borderRadius: 10, backgroundColor: cores.bgChatBot, color: cores.textMain, border: `1px solid ${cores.border}` }}>
            {textoDoMenu(passo, (t) => t)}
          </div>
        </>
      )}

      {passo.tipo === 'pergunta' && (
        <>
          {campoTexto('Pergunta', passo.texto, (texto) => aoMudar({ ...passo, texto }))}
          <Campo
            rotulo="Guardar a resposta como"
            value={passo.variavel}
            onChange={(e) => aoMudar({ ...passo, variavel: limparVariavel(e.target.value) })}
          />
          <p style={{ fontSize: 11, color: cores.textMuted, margin: '-6px 0 12px' }}>
            A resposta aparece para o atendente na transferência e pode ser usada nos textos como {passo.variavel ? `{${passo.variavel}}` : '{variavel}'}.
            Foto ou áudio sem texto não vale como resposta.
          </p>
          {seletorProximo('Depois vai para', passo.proximo, (proximo) => aoMudar({ ...passo, proximo }))}
        </>
      )}

      {passo.tipo === 'consulta_produto' && (
        <>
          {campoTexto('Pergunta (pede o código ou o nome)', passo.texto, (texto) => aoMudar({ ...passo, texto }))}
          {seletorTabela(passo.tabela, (tabela) => aoMudar({ ...passo, tabela }))}
          {avisoErpDesligado}
          <p style={{ fontSize: 11, color: cores.textMuted, margin: '-6px 0 12px' }}>
            Vários produtos: o bot manda uma lista numerada. Um produto: código, nome, preço de referência desta tabela e disponível, com as opções <b>Nova consulta</b> e <b>Menu</b>. Não encontrou: pede outro texto (o instalador pode digitar <b>menu</b> para voltar). ERP fora do ar: avisa e passa para o departamento padrão. O texto procurado fica em {'{produto}'}.
          </p>
          <Selecao rotulo="Opção “Adicionar ao orçamento” leva para" value={passo.orcamento ?? ''} onChange={(e) => aoMudar({ ...passo, orcamento: e.target.value || null })}>
            <option value="">— sem essa opção —</option>
            {passosDeOrcamento.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome || p.id}
              </option>
            ))}
          </Selecao>
          {seletorProximo('Opção “Menu” vai para', passo.proximo, (proximo) => aoMudar({ ...passo, proximo }))}
        </>
      )}

      {passo.tipo === 'assistente' && (
        <>
          {campoTexto('Texto de abertura', passo.texto, (texto) => aoMudar({ ...passo, texto }))}
          {seletorTabela(passo.tabela, (tabela) => aoMudar({ ...passo, tabela }))}
          {avisoErpDesligado}
          <p style={{ fontSize: 11, color: cores.textMuted, margin: '-6px 0 12px' }}>
            O instalador escreve do jeito dele e a IA identifica o produto; preço e estoque vêm sempre do ERP. Se ele pedir uma pessoa, ou o bot não entender duas vezes seguidas, a conversa vai para o departamento padrão. Só vale para números com <b>Assistente de IA</b> ligado em Números autorizados.
          </p>
          {seletorProximo('Com o assistente desligado vai para', passo.desligado, (desligado) => aoMudar({ ...passo, desligado }))}
          <Selecao rotulo="Opção “Adicionar ao orçamento” leva para" value={passo.orcamento ?? ''} onChange={(e) => aoMudar({ ...passo, orcamento: e.target.value || null })}>
            <option value="">— sem essa opção —</option>
            {passosDeOrcamento.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome || p.id}
              </option>
            ))}
          </Selecao>
          {seletorProximo('Opção “Menu” vai para', passo.proximo, (proximo) => aoMudar({ ...passo, proximo }))}
        </>
      )}

      {passo.tipo === 'orcamento' && (
        <>
          {seletorTabela(passo.tabela, (tabela) => aoMudar({ ...passo, tabela }), 'Preço de referência mostrado nos produtos buscados')}
          {avisoErpDesligado}
          <p style={{ fontSize: 11, color: cores.textMuted, margin: '-6px 0 12px' }}>
            O instalador busca produtos, escolhe quantidades, informa o cliente e confirma. O orçamento é gravado no Sankhya na TOP configurada em Integração ERP, com o preço da tabela do parceiro, e o PDF vai pelo WhatsApp. Precisa do parceiro (codParc) no cadastro do número; em modo de teste, só números marcados como testador.
          </p>
          {seletorProximo('Depois de enviar o orçamento vai para', passo.proximo, (proximo) => aoMudar({ ...passo, proximo }))}
        </>
      )}

      {passo.tipo === 'meus_orcamentos' && (
        <>
          <p style={{ fontSize: 11, color: cores.textMuted, margin: '0 0 12px' }}>
            Mostra os 5 últimos orçamentos enviados do número, com <b>Reenviar PDF</b> e <b>Quero fechar pedido</b> (passa para o vendedor com o número do orçamento).
          </p>
          {seletorProximo('Depois vai para', passo.proximo, (proximo) => aoMudar({ ...passo, proximo }))}
        </>
      )}

      {passo.tipo === 'transferir' && (
        <>
          <Selecao rotulo="Transferir para" value={valorDestino(passo.destino)} onChange={(e) => aoMudar({ ...passo, destino: lerDestino(e.target.value) })}>
            <option value="vendedor">Vendedor do cadastro do instalador</option>
            <option value="padrao">Departamento padrão (Números autorizados)</option>
            {passo.destino.tipo === 'departamento' && !departamentos.some((d) => d.id === (passo.destino as { departamentoId: number }).departamentoId) && (
              <option value={valorDestino(passo.destino)}>(departamento que não existe mais)</option>
            )}
            {departamentos.map((d) => (
              <option key={d.id} value={`dep:${d.id}`}>
                Departamento: {d.nome}
              </option>
            ))}
          </Selecao>
          <p style={{ fontSize: 11, color: cores.textMuted, margin: '-6px 0 12px' }}>
            {passo.destino.tipo === 'vendedor'
              ? 'A conversa entra na fila já com o vendedor do cadastro. Sem vendedor no cadastro, vai para o departamento padrão.'
              : 'A conversa entra na fila do departamento, com uma nota das respostas para o atendente.'}
          </p>
          {campoTexto('Texto antes de transferir', passo.texto ?? '', (texto) => aoMudar({ ...passo, texto }), true)}
        </>
      )}

      {passo.tipo === 'horario' && (
        <>
          <div style={{ fontSize: 12, fontWeight: 600, color: cores.textMuted, marginBottom: 6 }}>Dias de atendimento</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
            {DIAS.map((dia, i) => {
              const marcado = passo.dias.includes(i);
              return (
                <button
                  key={dia}
                  type="button"
                  aria-pressed={marcado}
                  onClick={() => aoMudar({ ...passo, dias: marcado ? passo.dias.filter((d) => d !== i) : [...passo.dias, i].sort((a, b) => a - b) })}
                  style={{ padding: '6px 10px', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: `1px solid ${marcado ? cores.accent : cores.border}`, backgroundColor: marcado ? cores.accent : cores.bgHover, color: marcado ? '#FFF' : cores.textMain }}
                >
                  {dia}
                </button>
              );
            })}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Campo rotulo="Das" type="time" value={passo.inicio} onChange={(e) => aoMudar({ ...passo, inicio: e.target.value })} />
            <Campo rotulo="Até" type="time" value={passo.fim} onChange={(e) => aoMudar({ ...passo, fim: e.target.value })} />
          </div>
          <p style={{ fontSize: 11, color: cores.textMuted, margin: '-6px 0 12px' }}>Horário de Brasília. Às {passo.fim || '--:--'} em ponto já conta como fora.</p>
          {seletorProximo('Dentro do horário vai para', passo.dentro, (dentro) => aoMudar({ ...passo, dentro }))}
          {seletorProximo('Fora do horário vai para', passo.fora, (fora) => aoMudar({ ...passo, fora }))}
        </>
      )}

      {passo.tipo === 'encerrar' && (
        <>
          {campoTexto('Texto de despedida', passo.texto, (texto) => aoMudar({ ...passo, texto }))}
          <p style={{ fontSize: 11, color: cores.textMuted, margin: 0 }}>Depois deste texto a conversa é encerrada. Se o instalador escrever de novo, o fluxo recomeça.</p>
        </>
      )}
    </div>
  );
}
