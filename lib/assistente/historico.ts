import type { MensagemAssistente } from './assistente';

/** Quantas mensagens o navegador manda a cada pergunta (o servidor usa as mesmas 10) */
export const MENSAGENS_ENVIADAS = 10;

/** Balões da tela → histórico enviado: sem os avisos de erro (são da tela, não da conversa), só os últimos */
export function historicoParaEnvio(baloes: { papel: 'usuario' | 'assistente'; texto: string; aviso?: boolean }[]): MensagemAssistente[] {
  return baloes
    .filter((b) => !b.aviso)
    .map(({ papel, texto }) => ({ papel, texto }))
    .slice(-MENSAGENS_ENVIADAS);
}
