import React, { useState } from 'react';
import { api } from '../../lib/cliente';
import { PERMISSOES } from '../../lib/permissoes';
import { useSessao } from '../Sessao';
import { Botao, Campo, Painel, useUi } from '../ui';

export function MinhaConta() {
  const { cores, avisar } = useUi();
  const { sessao, sair } = useSessao();
  const [senhas, setSenhas] = useState({ senhaAtual: '', novaSenha: '', confirmar: '' });

  const trocarSenha = async () => {
    if (senhas.novaSenha !== senhas.confirmar) return avisar('A confirmação não confere com a nova senha.');
    try {
      await api('/api/auth/senha', { corpo: { senhaAtual: senhas.senhaAtual, novaSenha: senhas.novaSenha } });
      avisar('Senha alterada. Outras sessões foram encerradas.', 'ok');
      setSenhas({ senhaAtual: '', novaSenha: '', confirmar: '' });
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const linha = (rotulo: string, valor: React.ReactNode) => (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 11, color: cores.textMuted }}>{rotulo}</div>
      <div style={{ color: cores.textMain, fontWeight: 500 }}>{valor}</div>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <Painel titulo="Perfil da Conta" acao={<Botao variante="perigo" onClick={sair}>Sair</Botao>}>
        {linha('Nome', sessao.usuario.nome)}
        {linha('E-mail', sessao.usuario.email)}
        {linha('Perfil', sessao.perfil || '-')}
        {linha('Empresa em uso', sessao.empresa?.nome || 'Nenhuma selecionada')}
        {linha('Filiais acessíveis', sessao.filiais.map((f) => f.nome).join(', ') || '-')}
        <div style={{ fontSize: 11, color: cores.textMuted, marginBottom: 4 }}>Permissões</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {sessao.permissoes.map((p) => (
            <span key={p} title={p} style={{ padding: '3px 9px', borderRadius: 99, backgroundColor: cores.bgSubtle, color: cores.textMain, fontSize: 11 }}>
              {PERMISSOES[p]?.nome || p}
            </span>
          ))}
        </div>
      </Painel>

      <Painel titulo="Trocar senha">
        <div style={{ maxWidth: 360 }}>
          <Campo rotulo="Senha atual" type="password" autoComplete="current-password" value={senhas.senhaAtual} onChange={(e) => setSenhas({ ...senhas, senhaAtual: e.target.value })} />
          <Campo rotulo="Nova senha (mín. 8, letras e números)" type="password" autoComplete="new-password" value={senhas.novaSenha} onChange={(e) => setSenhas({ ...senhas, novaSenha: e.target.value })} />
          <Campo rotulo="Confirmar nova senha" type="password" autoComplete="new-password" value={senhas.confirmar} onChange={(e) => setSenhas({ ...senhas, confirmar: e.target.value })} />
          <Botao onClick={trocarSenha} disabled={!senhas.senhaAtual || !senhas.novaSenha}>Alterar senha</Botao>
        </div>
      </Painel>
    </div>
  );
}
