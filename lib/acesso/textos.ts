// Mensagens do controle de acesso enviadas pelo WhatsApp (fixas: valem antes de o fluxo do bot começar).
export const TEXTOS_ACESSO = {
  negado: 'Este canal é exclusivo para parceiros cadastrados. Fale com seu vendedor para solicitar acesso.',
  pedirCodigo: 'Olá! Para ativar seu acesso, envie o código de 6 dígitos que seu vendedor passou.',
  codigoErrado: 'Código incorreto. Você ainda tem {restantes} tentativa(s).',
  codigoBloqueado: 'Muitas tentativas incorretas. Peça um novo código ao seu vendedor.',
  codigoExpirado: 'Seu código de ativação expirou. Peça um novo código ao seu vendedor.',
  ativado: 'Acesso ativado! ✅ Um vendedor vai te atender em instantes.',
  /** Quando o canal tem fluxo: as boas-vindas do fluxo vêm logo depois */
  ativadoComFluxo: 'Acesso ativado! ✅',
} as const;
