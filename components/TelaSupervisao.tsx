import React from 'react';
import { formatarHora, useDados } from '../lib/cliente';
import { Celula, Painel, Tabela, useUi } from './ui';

type Supervisao = {
  bot: number;
  fila: number;
  ativos: number;
  finalizadasHoje: number;
  mensagensHoje: number;
  esperaMediaMin: number;
  operadores: { id: number; nome: string; perfil: string; ultimoAcesso: string | null; ativos: number; finalizadasHoje: number }[];
  filaPorDepartamento: { departamento: string; quantidade: number }[];
};

export function TelaSupervisao() {
  const { cores, isMobile } = useUi();
  const { dados, erro } = useDados<Supervisao>('/api/supervisao', 10000);

  if (erro) return <p style={{ color: cores.danger }}>{erro}</p>;
  if (!dados) return <p style={{ color: cores.textMuted }}>Carregando indicadores...</p>;

  const kpis = [
    { rotulo: 'Na fila', valor: dados.fila, cor: cores.warning },
    { rotulo: 'Em atendimento', valor: dados.ativos, cor: cores.accent },
    { rotulo: 'No bot', valor: dados.bot, cor: cores.interno },
    { rotulo: 'Finalizados hoje', valor: dados.finalizadasHoje, cor: cores.success },
    { rotulo: 'Mensagens hoje', valor: dados.mensagensHoje, cor: cores.textMain },
    { rotulo: 'Espera média hoje', valor: `${dados.esperaMediaMin} min`, cor: cores.textMain },
  ];

  return (
    <div style={{ height: '100%', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(6, 1fr)', gap: 12 }}>
        {kpis.map((k) => (
          <div key={k.rotulo} style={{ backgroundColor: cores.bgPanel, border: `1px solid ${cores.border}`, borderRadius: 12, padding: 16 }}>
            <div style={{ fontSize: 12, color: cores.textMuted, marginBottom: 6 }}>{k.rotulo}</div>
            <div style={{ fontSize: 26, fontWeight: 700, color: k.cor }}>{k.valor}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '2fr 1fr', gap: 20 }}>
        <Painel titulo="Equipe" subtitulo="Atualiza a cada 10 segundos">
          <Tabela colunas={[{ titulo: 'OPERADOR' }, { titulo: 'EM ATENDIMENTO' }, { titulo: 'FINALIZADOS HOJE' }, { titulo: 'ÚLTIMO ACESSO' }]}>
            {dados.operadores.map((o) => (
              <tr key={o.id}>
                <Celula>
                  <div style={{ fontWeight: 600 }}>{o.nome}</div>
                  <div style={{ fontSize: 12, color: cores.textMuted }}>{o.perfil}</div>
                </Celula>
                <Celula>{o.ativos}</Celula>
                <Celula>{o.finalizadasHoje}</Celula>
                <Celula>{o.ultimoAcesso ? formatarHora(o.ultimoAcesso) : '-'}</Celula>
              </tr>
            ))}
          </Tabela>
        </Painel>
        <Painel titulo="Fila por departamento">
          {dados.filaPorDepartamento.length === 0 && <p style={{ color: cores.textMuted, fontSize: 13 }}>Fila vazia.</p>}
          {dados.filaPorDepartamento.map((f) => (
            <div key={f.departamento} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: `1px solid ${cores.border}`, color: cores.textMain, fontSize: 14 }}>
              <span>{f.departamento}</span>
              <strong style={{ color: cores.warning }}>{f.quantidade}</strong>
            </div>
          ))}
        </Painel>
      </div>
    </div>
  );
}
