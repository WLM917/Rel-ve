'use client';
import { useEffect, useRef, useState } from 'react';

/** Un cadre où l'on signe avec le doigt ou la souris. Renvoie une image PNG (ou null si vide). */
export function SignaturePad({ onChange }: { onChange: (png: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth, h = c.clientHeight;
    c.width = w * ratio; c.height = h * ratio;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#17130a';
  }, []);

  const pos = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    ref.current!.setPointerCapture(e.pointerId);
    drawing.current = true;
    const ctx = ref.current!.getContext('2d')!, p = pos(e);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 0.1, p.y + 0.1); ctx.stroke();
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const ctx = ref.current!.getContext('2d')!, p = pos(e);
    ctx.lineTo(p.x, p.y); ctx.stroke();
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    setEmpty(false);
    onChange(exportSmall(ref.current!));
  };
  const clear = () => {
    const c = ref.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    setEmpty(true); onChange(null);
  };

  return (
    <div className="stack" style={{ gap: 6 }}>
      <canvas ref={ref} aria-label="Cadre de signature : signez avec le doigt ou la souris"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        style={{ width: '100%', height: 160, background: '#f6efe0', borderRadius: 12, touchAction: 'none', cursor: 'crosshair', border: '1px solid var(--gold)' }} />
      <div className="row between">
        <span className="mute small">{empty ? 'Signez dans le cadre avec le doigt.' : 'Signature enregistrée.'}</span>
        <button type="button" className="btn small" onClick={clear}>Effacer</button>
      </div>
    </div>
  );
}

// Réduit la signature (fond transparent) pour qu'elle reste légère.
function exportSmall(c: HTMLCanvasElement) {
  const w = 600, h = Math.round((c.height / c.width) * 600);
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  out.getContext('2d')!.drawImage(c, 0, 0, w, h);
  return out.toDataURL('image/png');
}
