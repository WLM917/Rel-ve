'use client';
import { useEffect, useRef, useState } from 'react';
import { KIND_LABEL, longDay, parisParts } from '@/lib/util';
import { api } from './ui';

const ICONS: Record<string, string> = {
  start: 'M4 17a8 8 0 0 1 16 0M3 20h18M12 9V6M10 5h4',
  pause_start: 'M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h2a2 2 0 0 1 0 5h-2M8 3v3M12 3v3',
  pause_end: 'M4 12a8 8 0 1 0 3-6.2M4 4v4h4M12 8v4l3 2',
  end: 'M14 4h5v16h-5M4 12h11M8 8l-4 4l4 4',
};
const THANKS: Record<string, string> = {
  start: 'Bon service', pause_start: 'Bonne pause', pause_end: 'Bon retour', end: 'Bonne fin de journée',
};

export function Kiosk({ token, orgName }: { token: string; orgName: string }) {
  const [now, setNow] = useState(parisParts());
  const [pin, setPin] = useState('');
  const [step, setStep] = useState<'code' | 'acts' | 'done'>('code');
  const [info, setInfo] = useState<any>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const timer = useRef<any>(null);

  useEffect(() => { const t = setInterval(() => setNow(parisParts()), 5000); return () => clearInterval(t); }, []);
  const reset = () => { clearTimeout(timer.current); setStep('code'); setPin(''); setInfo(null); setErr(''); };
  const later = (ms: number) => { clearTimeout(timer.current); timer.current = setTimeout(reset, ms); };

  const send = async (kind?: string) => {
    setBusy(true); setErr('');
    try {
      const r = await api('/api/kiosk', { token, pin, kind });
      setInfo(r);
      if (kind) { setStep('done'); later(7000); } else { setStep('acts'); later(25000); }
    } catch (e: any) {
      setErr(e.message); setPin('');
    } finally { setBusy(false); }
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (step !== 'code') return;
      if (/^\d$/.test(e.key)) setPin((p) => (p.length < 4 ? p + e.key : p));
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1));
      else if (e.key === 'Enter' && pin.length === 4) send();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const digit = (n: string) => { setErr(''); setPin((p) => (p.length < 4 ? p + n : p)); };

  return (
    <div className="kiosk">
      <div className="left">
        <div style={{ font: '400 34px/1 var(--title)' }}>Relève</div>
        <div style={{ fontWeight: 600, marginTop: 8 }}>{orgName}</div>
        <div className="clock">{now.time}</div>
        <div style={{ fontSize: 22, fontWeight: 500, marginTop: 12 }}>{longDay(now.date)}</div>
        <svg viewBox="0 0 460 300" aria-hidden="true" style={{ width: '100%', maxWidth: 420, marginTop: 'auto' }}>
          <defs><linearGradient id="kd" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f3dc9b" /><stop offset="1" stopColor="#a87a2b" /></linearGradient></defs>
          <rect x="184" y="30" width="92" height="38" rx="17" fill="#17130a" /><rect x="216" y="64" width="28" height="42" fill="#17130a" />
          <path d="M30 290A200 200 0 0 1 430 290Z" fill="url(#kd)" />
          <path d="M70 254A164 164 0 0 1 168 138" fill="none" stroke="#fff6d8" strokeWidth="12" strokeLinecap="round" />
          <rect x="10" y="284" width="440" height="16" rx="8" fill="#17130a" />
        </svg>
      </div>
      <div className="right">
        {step === 'code' && (
          <>
            <h1>Tapez votre code</h1>
            <div className="dots" role="img" aria-label={`${pin.length} chiffres sur 4`}>{[0, 1, 2, 3].map((i) => <span key={i} className={i < pin.length ? 'on' : ''} />)}</div>
            <div role="status" style={{ minHeight: 24, color: err ? 'var(--warn)' : 'var(--mute)' }}>{err || 'Votre code est dans votre appli, onglet Profil.'}</div>
            <div className="pad">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => <button key={n} type="button" onClick={() => digit(n)}>{n}</button>)}
              <button type="button" className="txt" onClick={() => setPin(pin.slice(0, -1))}>Effacer</button>
              <button type="button" onClick={() => digit('0')}>0</button>
              <button type="button" className="go" disabled={pin.length !== 4 || busy} onClick={() => send()}>Valider</button>
            </div>
          </>
        )}
        {step === 'acts' && info && (
          <>
            <h1 style={{ alignSelf: 'stretch' }}>Bonjour {info.name}</h1>
            <div className="acts">
              {['start', 'pause_start', 'pause_end', 'end'].map((k) => (
                <button key={k} type="button" disabled={busy || !info.allowed.includes(k)} onClick={() => send(k)}>
                  <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[k]} /></svg>
                  {KIND_LABEL[k]}
                </button>
              ))}
            </div>
            <div role="status" className="err">{err}</div>
            <button type="button" className="btn" onClick={reset}>Ce n'est pas moi</button>
          </>
        )}
        {step === 'done' && info && (
          <>
            <div role="status" style={{ alignSelf: 'stretch' }}>
              <h1 style={{ color: 'var(--gold2)' }}>{THANKS[info.kind]}, {info.name}</h1>
              <div className="soft" style={{ fontSize: 20, marginTop: 8 }}>{KIND_LABEL[info.kind]} à {info.time}</div>
            </div>
            <button type="button" className="btn gold" style={{ minHeight: 64, fontSize: 20, width: 'min(440px, 100%)' }} onClick={reset}>Terminé, au suivant</button>
          </>
        )}
      </div>
    </div>
  );
}
