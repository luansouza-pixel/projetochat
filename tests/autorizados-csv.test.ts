import { describe, expect, test } from 'vitest';
import { lerCsvAutorizados, situacaoDo } from '../lib/autorizados';

describe('lerCsvAutorizados', () => {
  test('CSV com ponto e vírgula', () => {
    const { linhas, erros } = lerCsvAutorizados(
      'telefone;nome;tipo;codparc;email_vendedor;codigo_filial\n(11) 98888-7777;João Instalador;instalador;123;ana@x.com;01',
    );
    expect(erros).toEqual([]);
    expect(linhas).toEqual([
      { linha: 2, telefone: '5511988887777', nome: 'João Instalador', tipo: 'INSTALADOR', codParc: 123, emailVendedor: 'ana@x.com', codigoFilial: '01' },
    ]);
  });

  test('CSV com vírgula, cabeçalho em maiúsculas e só as colunas obrigatórias', () => {
    const { linhas, erros } = lerCsvAutorizados('TELEFONE,NOME\r\n11977776666,Maria\r\n');
    expect(erros).toEqual([]);
    expect(linhas).toEqual([
      { linha: 2, telefone: '5511977776666', nome: 'Maria', tipo: 'INSTALADOR', codParc: null, emailVendedor: null, codigoFilial: null },
    ]);
  });

  test('valores entre aspas e BOM do Excel', () => {
    const { linhas } = lerCsvAutorizados('﻿telefone;nome\n"11977776666";"Maria Souza"');
    expect(linhas[0]).toMatchObject({ telefone: '5511977776666', nome: 'Maria Souza' });
  });

  test('linha sem telefone vira erro com o número da linha (cabeçalho = 1)', () => {
    const { linhas, erros } = lerCsvAutorizados('telefone;nome\n11977776666;Maria\n;Sem telefone');
    expect(linhas).toHaveLength(1);
    expect(erros).toEqual([{ linha: 3, motivo: 'Telefone inválido.' }]);
  });

  test('tipo cliente e tipo inválido', () => {
    const { linhas, erros } = lerCsvAutorizados('telefone;nome;tipo\n11977776666;A;Cliente\n11966665555;B;xyz');
    expect(linhas[0].tipo).toBe('CLIENTE');
    expect(erros).toEqual([{ linha: 3, motivo: 'Tipo inválido.' }]);
  });

  test('nome vazio e código de parceiro inválido', () => {
    const { erros } = lerCsvAutorizados('telefone;nome;codparc\n11977776666;;1\n11966665555;B;abc');
    expect(erros).toEqual([
      { linha: 2, motivo: 'Nome é obrigatório.' },
      { linha: 3, motivo: 'Código do parceiro inválido.' },
    ]);
  });

  test('linhas em branco são puladas sem erro', () => {
    const { linhas, erros } = lerCsvAutorizados('telefone;nome\n\n11977776666;Maria\n   \n');
    expect(erros).toEqual([]);
    expect(linhas).toEqual([expect.objectContaining({ linha: 3 })]);
  });

  test('cabeçalho sem as colunas obrigatórias', () => {
    const { linhas, erros } = lerCsvAutorizados('fone;cliente\n11977776666;Maria');
    expect(linhas).toEqual([]);
    expect(erros).toEqual([{ linha: 1, motivo: 'O cabeçalho precisa ter as colunas telefone e nome.' }]);
  });

  test('o mesmo número duas vezes no arquivo', () => {
    const { linhas, erros } = lerCsvAutorizados('telefone;nome\n11977776666;Maria\n(11) 7777-6666;Maria de novo');
    expect(linhas).toHaveLength(1);
    expect(erros).toEqual([{ linha: 3, motivo: 'Telefone repetido no arquivo (linha 2).' }]);
  });
});

describe('situacaoDo', () => {
  const agora = new Date('2026-12-12T12:00:00Z');
  const base = {
    ativo: true,
    ativadoEm: null as Date | null,
    codigoHash: 'h' as string | null,
    codigoExpiraEm: new Date('2026-12-15T12:00:00Z') as Date | null,
    tentativasCodigo: 0,
  };

  test('ativado', () => {
    expect(situacaoDo({ ...base, ativadoEm: agora }, agora, true)).toBe('ATIVO');
  });

  test('sem exigência de código conta como ativo', () => {
    expect(situacaoDo(base, agora, false)).toBe('ATIVO');
  });

  test('código válido aguardando', () => {
    expect(situacaoDo(base, agora, true)).toBe('AGUARDANDO_CODIGO');
  });

  test('código vencido', () => {
    expect(situacaoDo({ ...base, codigoExpiraEm: new Date('2026-12-01T00:00:00Z') }, agora, true)).toBe('CODIGO_EXPIRADO');
  });

  test('bloqueado por tentativas', () => {
    expect(situacaoDo({ ...base, tentativasCodigo: 5 }, agora, true)).toBe('BLOQUEADO');
  });

  test('inativo vence todas as outras', () => {
    expect(situacaoDo({ ...base, ativo: false, ativadoEm: agora }, agora, true)).toBe('INATIVO');
  });
});
