import { ErroHttp } from './api';
import { localizacaoValida } from './localizacao';
import type { Localizacao } from './whatsapp/tipos';

/** Localização vinda do corpo de uma requisição; 400 "Localização inválida." se não servir */
export function validarLocalizacao(v: unknown): Localizacao {
  const l = localizacaoValida(v);
  if (!l) throw new ErroHttp(400, 'Localização inválida.');
  return l;
}
