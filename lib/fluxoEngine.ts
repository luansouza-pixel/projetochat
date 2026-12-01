export interface ResultadoFluxo {
  proximaEtapa: number;
  resposta?: string;
  usarIA?: boolean;
  setorDestino?: string;
}

export const etapasPadrao = [
  { id: 1, titulo: '1. Saudação', descricao: 'Envia boas-vindas e menu de opções' },
  { id: 2, titulo: '2. Triagem', descricao: 'Direciona para Vendas, Suporte ou IA' },
  { id: 3, titulo: '3. Coleta de Dados', descricao: 'Solicita Nome/CNPJ do cliente' },
  { id: 4, titulo: '4. Transferência', descricao: 'Encaminha para a fila do departamento' },
];

export function processarFluxo(etapaAtual: number, mensagem: string): ResultadoFluxo {
  const texto = mensagem.trim().toLowerCase();

  // Comando para reiniciar o fluxo a qualquer momento
  if (texto === 'menu' || texto === 'sair' || texto === '0') {
    return {
      proximaEtapa: 2,
      resposta:
        'Olá! Bem-vindo à FutureChat. Como posso ajudar hoje?\n\n1️⃣ Vendas e Planos\n2️⃣ Suporte Técnico\n3️⃣ Falar com Agente de IA\n\n(Digite o número da opção)',
    };
  }

  // ETAPA 1: Primeira mensagem do cliente
  if (etapaAtual === 1) {
    return {
      proximaEtapa: 2,
      resposta:
        'Olá! Bem-vindo à FutureChat. Como posso ajudar hoje?\n\n1️⃣ Vendas e Planos\n2️⃣ Suporte Técnico\n3️⃣ Falar com Agente de IA\n\n(Digite o número da opção)',
    };
  }

  // ETAPA 2: Leitura da opção escolhida
  if (etapaAtual === 2) {
    if (texto === '1' || texto.includes('vendas')) {
      return {
        proximaEtapa: 3,
        setorDestino: 'Vendas',
        resposta: 'Ótimo! Para agilizar seu atendimento em **Vendas**, por favor digite seu **Nome e Empresa**:',
      };
    }
    if (texto === '2' || texto.includes('suporte')) {
      return {
        proximaEtapa: 3,
        setorDestino: 'Suporte',
        resposta: 'Entendido! Para o **Suporte Técnico**, informe seu **Nome e qual o problema**:',
      };
    }
    if (texto === '3' || texto.includes('ia')) {
      return {
        proximaEtapa: 99, // Modo IA contínuo
        resposta: '🤖 Agente de IA ativado! Pode fazer sua pergunta. (Digite "menu" para voltar às opções)',
      };
    }
    return {
      proximaEtapa: 2,
      resposta: 'Não entendi. Digite **1** para Vendas, **2** para Suporte ou **3** para falar com a IA.',
    };
  }

  // ETAPA 3: Coleta de dados -> vai para Etapa 4 (Transferência)
  if (etapaAtual === 3) {
    return {
      proximaEtapa: 4,
      resposta: `Obrigado pelas informações ("${mensagem}"). ✅\n\nSeu atendimento foi transferido para a fila e um operador já vai assumir. (Digite "menu" para reiniciar o teste)`,
    };
  }

  // ETAPA 4: Já transferido
  if (etapaAtual === 4) {
    return {
      proximaEtapa: 4,
      resposta: 'Você já está na fila de atendimento. Aguarde um momento ou digite "menu" para reiniciar.',
    };
  }

  // ETAPA 99: Modo Agente de IA
  return {
    proximaEtapa: 99,
    usarIA: true,
  };
}