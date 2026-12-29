import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { instalarPwa, rodandoComoApp, usePodeInstalarPwa } from '../lib/instalacao';
import { Icones } from './Icones';
import { Botao, Modal, useUi } from './ui';

export const URL_INSTALADOR_WINDOWS = '/downloads/FutureChat-Windows.zip';

const nuncaMuda = () => () => {};

/** Item do menu lateral + modal com as duas formas de instalar */
export function BotaoInstalarApp({ compacto }: { compacto: boolean }) {
  const { cores } = useUi();
  const jaEhApp = useSyncExternalStore(nuncaMuda, rodandoComoApp, () => true);
  const [aberto, setAberto] = useState(false);
  if (jaEhApp) return null;

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setAberto(true)}
        onKeyDown={(e) => e.key === 'Enter' && setAberto(true)}
        title="Instalar aplicativo"
        style={{ display: 'flex', alignItems: 'center', justifyContent: compacto ? 'center' : 'flex-start', gap: 10, cursor: 'pointer', marginBottom: 8, padding: 8, borderRadius: 8, backgroundColor: cores.accent + '14', color: cores.accentTexto }}
      >
        <span style={{ display: 'flex' }}>{Icones.baixar}</span>
        {!compacto && <span style={{ fontSize: 13, fontWeight: 600 }}>Instalar aplicativo</span>}
      </div>
      {aberto && <ModalInstalar aoFechar={() => setAberto(false)} />}
    </>
  );
}

function ModalInstalar({ aoFechar }: { aoFechar: () => void }) {
  const { cores, avisar } = useUi();
  const podeInstalarPwa = usePodeInstalarPwa();
  const [instaladorDisponivel, setInstaladorDisponivel] = useState<boolean | null>(null);

  useEffect(() => {
    fetch(URL_INSTALADOR_WINDOWS, { method: 'HEAD' })
      .then((r) => setInstaladorDisponivel(r.ok))
      .catch(() => setInstaladorDisponivel(false));
  }, []);

  const instalarNavegador = async () => {
    if (await instalarPwa()) {
      avisar('Aplicativo instalado! Procure por FutureChat no menu Iniciar.', 'ok');
      aoFechar();
    }
  };

  const cartao: React.CSSProperties = { padding: 18, borderRadius: 12, border: `1px solid ${cores.border}`, backgroundColor: cores.bgHover, marginBottom: 14 };
  const titulo: React.CSSProperties = { margin: '0 0 6px', fontSize: 15, color: cores.textMain };
  const texto: React.CSSProperties = { margin: '0 0 12px', fontSize: 13, color: cores.textMuted, lineHeight: 1.5 };

  return (
    <Modal titulo="Instalar o FutureChat" subtitulo="Abra o painel em janela própria, com ícone na área de trabalho" aoFechar={aoFechar} largura={500}>
      <div style={cartao}>
        <h3 style={titulo}>Aplicativo para Windows</h3>
        <p style={texto}>
          Aplicativo completo: abre com o Windows, fica na bandeja do sistema perto do relógio e mostra notificações. Recomendado para os atendentes.
        </p>
        <p style={texto}>
          Baixe, extraia a pasta (ex: em Documentos) e abra <strong>FutureChat.exe</strong>. Na primeira vez ele cria os atalhos na Área de Trabalho e no Menu Iniciar.
        </p>
        {instaladorDisponivel === false ? (
          <p style={{ ...texto, margin: 0, color: cores.warning }}>O instalador ainda não foi publicado neste servidor.</p>
        ) : (
          <a
            href={URL_INSTALADOR_WINDOWS}
            download
            style={{ display: 'inline-block', padding: '9px 16px', borderRadius: 8, fontWeight: 600, fontSize: 13, textDecoration: 'none', backgroundColor: cores.accent, color: '#FFF', opacity: instaladorDisponivel ? 1 : 0.6, pointerEvents: instaladorDisponivel ? 'auto' : 'none' }}
          >
            Baixar para Windows (.zip)
          </a>
        )}
      </div>

      <div style={{ ...cartao, marginBottom: 0 }}>
        <h3 style={titulo}>Atalho pelo navegador</h3>
        <p style={texto}>Instala o painel como app pelo Chrome ou Edge, sem baixar nada. Também funciona no celular.</p>
        {podeInstalarPwa ? (
          <Botao variante="secundario" onClick={instalarNavegador}>Instalar pelo navegador</Botao>
        ) : (
          <div style={{ fontSize: 12, color: cores.textMuted, lineHeight: 1.6 }}>
            <div><strong style={{ color: cores.textMain }}>Chrome / Edge:</strong> ícone de instalar na barra de endereço, ou menu ⋮ → Transmitir, salvar e compartilhar → Instalar página como app.</div>
            <div><strong style={{ color: cores.textMain }}>iPhone (Safari):</strong> Compartilhar → Adicionar à Tela de Início.</div>
            <div><strong style={{ color: cores.textMain }}>Android:</strong> menu ⋮ → Instalar app / Adicionar à tela inicial.</div>
          </div>
        )}
      </div>
    </Modal>
  );
}
