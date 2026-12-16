import React, { useState } from 'react';
import { lerCoordenadas, localizacaoValida } from '../../lib/localizacao';
import type { Localizacao } from '../../lib/whatsapp/tipos';
import { Botao, Campo, Modal, useUi } from '../ui';

// Enviar localização: a posição atual do navegador (exige HTTPS) ou coordenadas digitadas/coladas.

export function ModalLocalizacao({ aoFechar, aoEnviar }: { aoFechar: () => void; aoEnviar: (l: Localizacao) => Promise<void> }) {
  const { cores, avisar } = useUi();
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [nome, setNome] = useState('');
  const [endereco, setEndereco] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const seguro = typeof window !== 'undefined' && window.isSecureContext && !!navigator.geolocation;

  // Colar "lat, long" em qualquer dos dois campos preenche os dois (digitar não divide: "-23,5" é vírgula decimal)
  const aoColar = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const par = lerCoordenadas(e.clipboardData.getData('text'));
    if (!par) return;
    e.preventDefault();
    setLatitude(String(par.latitude));
    setLongitude(String(par.longitude));
  };

  const usarAtual = () => {
    setOcupado(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLatitude(p.coords.latitude.toFixed(6));
        setLongitude(p.coords.longitude.toFixed(6));
        setOcupado(false);
      },
      (erro) => {
        avisar(erro.code === erro.PERMISSION_DENIED ? 'Permita o acesso à localização no navegador.' : 'Não foi possível obter a localização atual.');
        setOcupado(false);
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const numero = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.')));
  const local = localizacaoValida({ latitude: numero(latitude), longitude: numero(longitude), nome, endereco });

  const enviar = async () => {
    if (!local) return avisar('Informe latitude (-90 a 90) e longitude (-180 a 180).');
    setOcupado(true);
    try {
      await aoEnviar(local);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Modal
      titulo="Enviar localização"
      aoFechar={aoFechar}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
          <Botao onClick={enviar} disabled={!local || ocupado}>Enviar</Botao>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Botao variante="secundario" onClick={usarAtual} disabled={!seguro || ocupado} title={seguro ? undefined : 'Usar a localização atual exige HTTPS'}>
          Usar minha localização atual
        </Botao>
        {!seguro && <span style={{ fontSize: 12, color: cores.textMuted }}>Usar a localização atual exige HTTPS. Digite ou cole as coordenadas.</span>}
        <div style={{ display: 'flex', gap: 10 }}>
          <Campo rotulo="Latitude" value={latitude} onChange={(e) => setLatitude(e.target.value)} onPaste={aoColar} placeholder="-23.5505" inputMode="decimal" />
          <Campo rotulo="Longitude" value={longitude} onChange={(e) => setLongitude(e.target.value)} onPaste={aoColar} placeholder="-46.6333" inputMode="decimal" />
        </div>
        <span style={{ fontSize: 12, color: cores.textMuted }}>Dica: cole “-23.5505, -46.6333” (copiado do Google Maps) em qualquer um dos campos.</span>
        <Campo rotulo="Nome (opcional)" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Obra Residencial Silva" maxLength={200} />
        <Campo rotulo="Endereço (opcional)" value={endereco} onChange={(e) => setEndereco(e.target.value)} placeholder="Rua, número, bairro" maxLength={200} />
      </div>
    </Modal>
  );
}
