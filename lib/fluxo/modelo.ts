import type { Definicao } from './tipos';

// Ponto de partida de "+ Novo fluxo": atendimento ao instalador (spec §6.4).
// Os destinos 'vendedor' e 'padrao' são resolvidos na hora da conversa, então mudar o
// departamento padrão depois não exige editar o fluxo.

const HORARIO = 'segunda a sexta, das 8h às 18h, e sábado, das 8h às 12h';

export function modeloInstalador(): Definicao {
  return {
    inicio: 'boas_vindas',
    passos: [
      {
        id: 'boas_vindas',
        nome: 'Boas-vindas',
        tipo: 'mensagem',
        texto: 'Olá, {nome}! Este é o atendimento aos instaladores.',
        proximo: 'horario_semana',
      },
      {
        id: 'horario_semana',
        nome: 'Horário (segunda a sexta)',
        tipo: 'horario',
        dias: [1, 2, 3, 4, 5],
        inicio: '08:00',
        fim: '18:00',
        dentro: 'menu',
        fora: 'horario_sabado',
      },
      {
        id: 'horario_sabado',
        nome: 'Horário (sábado)',
        tipo: 'horario',
        dias: [6],
        inicio: '08:00',
        fim: '12:00',
        dentro: 'menu',
        fora: 'fora_horario',
      },
      {
        id: 'menu',
        nome: 'Menu principal',
        tipo: 'menu',
        texto: 'Como posso ajudar?',
        opcoes: [
          { id: 'consulta', rotulo: 'Consultar produto', proximo: 'consulta' },
          { id: 'orcamento', rotulo: 'Fazer orçamento', proximo: 'orcamento' },
          { id: 'meus', rotulo: 'Meus orçamentos', proximo: 'meus_orcamentos' },
          { id: 'vendedor', rotulo: 'Falar com vendedor', proximo: 'falar_vendedor' },
          { id: 'lojas', rotulo: 'Lojas e horário', proximo: 'lojas' },
        ],
      },
      {
        id: 'consulta',
        nome: 'Consultar produto',
        tipo: 'consulta_produto',
        texto: 'Digite o código ou o nome do produto:',
        tabela: 'PSD',
        proximo: 'menu',
        orcamento: 'orcamento',
      },
      // Orçamento gravado no Sankhya (Integração ERP); sem Sankhya ligado, o bot chama o vendedor
      { id: 'orcamento', nome: 'Fazer orçamento', tipo: 'orcamento', tabela: 'PSD', proximo: 'menu' },
      { id: 'meus_orcamentos', nome: 'Meus orçamentos', tipo: 'meus_orcamentos', proximo: 'menu' },
      {
        id: 'falar_vendedor',
        nome: 'Falar com vendedor',
        tipo: 'transferir',
        texto: 'Certo! Vou chamar o seu vendedor. Ele responde por aqui.',
        destino: { tipo: 'vendedor' },
      },
      {
        id: 'lojas',
        nome: 'Lojas e horário',
        tipo: 'mensagem',
        texto: `Atendemos de ${HORARIO}.\nEndereços das lojas: [edite este texto no painel].`,
        proximo: 'menu',
      },
      {
        id: 'fora_horario',
        nome: 'Fora do horário',
        tipo: 'mensagem',
        texto: `Estamos fora do horário de atendimento (${HORARIO}). Deixe sua mensagem que respondemos no próximo expediente.`,
        proximo: 'fila_expediente',
      },
      {
        id: 'fila_expediente',
        nome: 'Fila do próximo expediente',
        tipo: 'transferir',
        destino: { tipo: 'padrao' },
      },
    ],
  };
}
