import { TIPOS_PASSO, VARIAVEIS_RESERVADAS, type Definicao, type Passo } from './tipos';

// Validação feita ao publicar um fluxo: tudo o que impediria o bot de levar o instalador até o fim.
// Usada também na tela, para mostrar os problemas antes de publicar.

export const MAX_PASSOS = 200;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const VARIAVEL = /^[a-z_][a-z0-9_]{0,29}$/;

const vazio = (v: unknown) => typeof v !== 'string' || !v.trim();

/** Próximos passos que andam sozinhos (sem esperar resposta) */
function proximosAutomaticos(p: Passo): (string | null)[] {
  if (p.tipo === 'mensagem') return [p.proximo];
  if (p.tipo === 'horario') return [p.dentro, p.fora];
  // Número com o assistente desligado passa direto
  if (p.tipo === 'assistente') return [p.desligado];
  return [];
}

/**
 * tabelas = códigos das tabelas de preço da integração com o ERP; sem a lista (undefined), o código
 * escolhido no passo de consulta não é conferido (ex.: integração ainda não configurada).
 */
export function validarDefinicao(valor: unknown, departamentos: number[], tabelas?: string[]): { definicao: Definicao | null; problemas: string[] } {
  const d = valor as Definicao;
  if (!d || typeof d !== 'object' || typeof d.inicio !== 'string' || !Array.isArray(d.passos) || d.passos.some((p) => !p || typeof p !== 'object')) {
    return { definicao: null, problemas: ['Definição inválida.'] };
  }
  const problemas: string[] = [];
  if (d.passos.length > MAX_PASSOS) problemas.push(`O fluxo pode ter no máximo ${MAX_PASSOS} passos.`);

  const ids = new Map<string, Passo>();
  for (const p of d.passos) {
    if (vazio(p.id)) problemas.push(`"${p.nome || '?'}": passo sem identificador.`);
    else if (ids.has(p.id)) problemas.push(`Há dois passos com o identificador "${p.id}".`);
    else ids.set(p.id, p);
  }
  if (!ids.has(d.inicio)) problemas.push('O passo inicial não existe.');

  const destino = (rotulo: string, alvo: string | null | undefined, prefixo = '') => {
    if (vazio(alvo)) problemas.push(`${rotulo}: ${prefixo}escolha o próximo passo.`);
    else if (!ids.has(alvo!)) problemas.push(`${rotulo}: ${prefixo ? prefixo.replace(/ — $/, ' ') : 'o próximo passo '}${prefixo ? 'aponta para um passo que não existe.' : 'não existe.'}`);
  };

  for (const p of d.passos) {
    const rotulo = `"${p.nome || p.id}"`;
    if (!TIPOS_PASSO.includes(p.tipo)) {
      problemas.push(`${rotulo}: tipo de passo desconhecido.`);
      continue;
    }
    switch (p.tipo) {
      case 'mensagem':
        if (vazio(p.texto)) problemas.push(`${rotulo}: o texto está vazio.`);
        destino(rotulo, p.proximo);
        break;
      case 'menu': {
        if (vazio(p.texto)) problemas.push(`${rotulo}: o texto está vazio.`);
        const opcoes = Array.isArray(p.opcoes) ? p.opcoes : [];
        if (opcoes.length < 1 || opcoes.length > 9) problemas.push(`${rotulo}: o menu precisa ter de 1 a 9 opções.`);
        opcoes.forEach((o, i) => {
          if (vazio(o?.rotulo)) problemas.push(`${rotulo}: a opção ${i + 1} está sem texto.`);
          destino(rotulo, o?.proximo, `a opção ${i + 1} — `);
        });
        break;
      }
      case 'pergunta':
        if (vazio(p.texto)) problemas.push(`${rotulo}: o texto está vazio.`);
        if (VARIAVEIS_RESERVADAS.includes(p.variavel)) problemas.push(`${rotulo}: "nome", "vendedor" e "produto" são reservados; escolha outro nome de variável.`);
        else if (typeof p.variavel !== 'string' || !VARIAVEL.test(p.variavel)) {
          problemas.push(`${rotulo}: nome de variável inválido (use letras minúsculas, números e _).`);
        }
        destino(rotulo, p.proximo);
        break;
      case 'transferir': {
        const t = p.destino;
        const ok =
          t?.tipo === 'vendedor' || t?.tipo === 'padrao' || (t?.tipo === 'departamento' && departamentos.includes(Number(t.departamentoId)));
        if (!ok) problemas.push(`${rotulo}: o departamento escolhido não existe.`);
        break;
      }
      case 'horario': {
        const dias = Array.isArray(p.dias) ? p.dias : [];
        if (!dias.length || dias.some((x) => !Number.isInteger(x) || x < 0 || x > 6)) problemas.push(`${rotulo}: escolha pelo menos um dia.`);
        if (!HORA.test(p.inicio ?? '') || !HORA.test(p.fim ?? '')) problemas.push(`${rotulo}: horário inválido.`);
        else if (p.inicio >= p.fim) problemas.push(`${rotulo}: o horário de início deve ser antes do fim.`);
        destino(rotulo, p.dentro, 'dentro do horário — ');
        destino(rotulo, p.fora, 'fora do horário — ');
        break;
      }
      case 'encerrar':
        if (vazio(p.texto)) problemas.push(`${rotulo}: o texto está vazio.`);
        break;
      case 'consulta_produto':
      case 'assistente':
        if (vazio(p.texto)) problemas.push(`${rotulo}: o texto está vazio.`);
        if (vazio(p.tabela)) problemas.push(`${rotulo}: escolha a tabela de preço.`);
        else if (tabelas && !tabelas.includes(p.tabela)) problemas.push(`${rotulo}: a tabela de preço "${p.tabela}" não existe na integração com o ERP.`);
        destino(rotulo, p.proximo);
        if (p.tipo === 'assistente') destino(rotulo, p.desligado, 'com o assistente desligado — ');
        if (!vazio(p.orcamento) && ids.get(p.orcamento!)?.tipo !== 'orcamento') {
          problemas.push(`${rotulo}: "Adicionar ao orçamento" precisa levar a um passo de orçamento.`);
        }
        break;
      case 'orcamento':
        if (vazio(p.tabela)) problemas.push(`${rotulo}: escolha a tabela de preço.`);
        else if (tabelas && !tabelas.includes(p.tabela)) problemas.push(`${rotulo}: a tabela de preço "${p.tabela}" não existe na integração com o ERP.`);
        destino(rotulo, p.proximo);
        break;
      case 'meus_orcamentos':
        destino(rotulo, p.proximo);
        break;
    }
  }

  const ciclo = acharCiclo(ids);
  if (ciclo) problemas.push(`Há um caminho que se repete sem esperar resposta: ${ciclo.map((id) => ids.get(id)!.nome || id).join(' → ')}.`);

  // Com a estrutura certa, todo passo que o instalador alcança precisa ter saída (spec: sem laço que prenda)
  if (!problemas.length) {
    for (const id of passosSemSaida(d.inicio, ids)) {
      problemas.push(`"${ids.get(id)!.nome || id}": daqui o instalador não chega a um passo Transferir ou Encerrar (ficaria preso no bot).`);
    }
  }

  return { definicao: problemas.length ? null : d, problemas };
}

/** Todos os próximos possíveis de um passo (respostas incluídas) */
export function proximosDe(p: Passo): (string | null)[] {
  switch (p.tipo) {
    case 'mensagem':
    case 'pergunta':
    case 'orcamento':
    case 'meus_orcamentos':
      return [p.proximo];
    case 'consulta_produto':
      return p.orcamento ? [p.proximo, p.orcamento] : [p.proximo];
    case 'assistente':
      return p.orcamento ? [p.proximo, p.desligado, p.orcamento] : [p.proximo, p.desligado];
    case 'menu':
      return (Array.isArray(p.opcoes) ? p.opcoes : []).map((o) => o?.proximo ?? null);
    case 'horario':
      return [p.dentro, p.fora];
    default:
      return [];
  }
}

/**
 * Passos alcançáveis a partir do início de onde não há caminho até Transferir ou Encerrar
 * (ex.: pergunta → mensagem → mesma pergunta): o instalador conversaria com o bot para sempre.
 * Na ordem da lista de passos.
 */
function passosSemSaida(inicio: string, ids: Map<string, Passo>): string[] {
  const temSaida = new Set([...ids].filter(([, p]) => p.tipo === 'transferir' || p.tipo === 'encerrar').map(([id]) => id));
  for (let mudou = true; mudou; ) {
    mudou = false;
    for (const [id, p] of ids) {
      if (!temSaida.has(id) && proximosDe(p).some((prox) => prox !== null && temSaida.has(prox))) {
        temSaida.add(id);
        mudou = true;
      }
    }
  }
  const alcancados = new Set<string>();
  const pendentes = [inicio];
  while (pendentes.length) {
    const id = pendentes.pop()!;
    const p = ids.get(id);
    if (!p || alcancados.has(id)) continue;
    alcancados.add(id);
    for (const prox of proximosDe(p)) if (prox) pendentes.push(prox);
  }
  return [...ids.keys()].filter((id) => alcancados.has(id) && !temSaida.has(id));
}

/** Ciclo formado só por passos automáticos (mensagem/horário): o bot ficaria mandando mensagens sem parar */
function acharCiclo(ids: Map<string, Passo>): string[] | null {
  const estado = new Map<string, 'visitando' | 'feito'>();
  const caminho: string[] = [];
  const visitar = (id: string): string[] | null => {
    const p = ids.get(id);
    if (!p) return null;
    if (estado.get(id) === 'feito') return null;
    if (estado.get(id) === 'visitando') return [...caminho.slice(caminho.indexOf(id)), id];
    estado.set(id, 'visitando');
    caminho.push(id);
    for (const prox of proximosAutomaticos(p)) {
      if (!prox) continue;
      const achado = visitar(prox);
      if (achado) return achado;
    }
    caminho.pop();
    estado.set(id, 'feito');
    return null;
  };
  for (const id of ids.keys()) {
    const achado = visitar(id);
    if (achado) return achado;
  }
  return null;
}
