import React, { useState } from 'react';
import { Icones } from './Icones';
import { useUi } from './ui';

export const urlFotoProduto = (codigo: string | number) => `/api/erp/imagem?codigo=${encodeURIComponent(String(codigo))}`;

/** Foto do cadastro do produto no ERP; sem foto (ou ERP fora do ar), um ícone neutro no mesmo espaço */
export function FotoProduto({ codigo, nome, lado = 44 }: { codigo: string | number; nome: string; lado?: number }) {
  const { cores } = useUi();
  // Guarda o código que falhou: ao trocar de produto a foto nova é tentada
  const [semFoto, setSemFoto] = useState<string | number | null>(null);
  return (
    <span style={{ width: lado, height: lado, flexShrink: 0, borderRadius: 8, border: `1px solid ${cores.border}`, backgroundColor: semFoto === codigo ? cores.bgSubtle : '#FFF', color: cores.textMuted, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {semFoto === codigo ? (
        Icones.estoque
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={codigo} src={urlFotoProduto(codigo)} alt={nome} loading="lazy" onError={() => setSemFoto(codigo)} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
      )}
    </span>
  );
}

/** Foto como arquivo, para ir junto do produto na conversa. null = sem foto, ou demorou demais. */
export async function baixarFotoProduto(codigo: string): Promise<File | null> {
  try {
    const r = await fetch(urlFotoProduto(codigo), { credentials: 'same-origin', signal: AbortSignal.timeout(4000) });
    const tipo = r.headers.get('Content-Type') ?? '';
    // O WhatsApp só aceita JPG e PNG como imagem
    if (r.status !== 200 || !/^image\/(jpeg|png)$/.test(tipo)) return null;
    return new File([await r.blob()], `produto-${codigo}.${tipo === 'image/png' ? 'png' : 'jpg'}`, { type: tipo });
  } catch {
    return null;
  }
}
