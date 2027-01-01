'use client';
import { useState } from 'react';
import { weekLabel } from '@/lib/util';

export class ApiError extends Error {
  status: number;
  constructor(m: string, s: number) { super(m); this.status = s; }
}

export async function api(path: string, data?: any) {
  const r = await fetch(path, data === undefined
    ? { cache: 'no-store' }
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  const j = await r.json().catch(() => ({ error: 'Connexion impossible, vérifiez le réseau.' }));
  // Session finie (déconnecté ailleurs, compte retiré…) : on efface aussi ce que le téléphone garde pour le mode hors connexion.
  if (r.status === 401 && typeof window !== 'undefined') { await clearOffline(); window.location.href = '/connexion'; }
  if (!r.ok) throw new ApiError(j.error || 'Erreur', r.status);
  return j;
}

export function Bell({ size = 34, dark = false }: { size?: number; dark?: boolean }) {
  const a = dark ? '#17130a' : '#f3dc9b', b = dark ? '#17130a' : '#b98a35', c = dark ? '#17130a' : '#d8b25c';
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect x="27" y="9" width="10" height="7" rx="3" fill={a} />
      <rect x="30" y="15" width="4" height="7" fill={b} />
      <path d="M10 44A22 22 0 0 1 54 44Z" fill={c} />
      <rect x="6" y="48" width="52" height="7" rx="3.5" fill={b} />
    </svg>
  );
}

export function WeekNav({ start, onChange, min, max }: { start: string; onChange: (s: string) => void; min?: string; max?: string }) {
  const shift = (n: number) => {
    const d = new Date(start + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + 7 * n);
    onChange(d.toISOString().slice(0, 10));
  };
  return (
    <div className="weeknav">
      <button type="button" aria-label="Semaine précédente" disabled={!!min && start <= min} onClick={() => shift(-1)}>‹</button>
      <span style={{ fontWeight: 600, minWidth: 170, textAlign: 'center' }}>{weekLabel(start)}</span>
      <button type="button" aria-label="Semaine suivante" disabled={!!max && start >= max} onClick={() => shift(1)}>›</button>
    </div>
  );
}

export function CopyButton({ text, label = 'Copier', className = 'btn small' }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={className} onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); }
      catch { window.prompt('Copiez ce texte :', text); }
    }}>{done ? 'Copié' : label}</button>
  );
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = async (fn: () => Promise<any>) => {
    setBusy(true); setErr('');
    try { return await fn(); } catch (e: any) { setErr(e.message || 'Erreur'); } finally { setBusy(false); }
  };
  return { busy, err, setErr, run };
}

/** Effacer ce que le téléphone garde pour le mode hors connexion (à la déconnexion). */
export async function clearOffline() {
  try {
    navigator.serviceWorker?.controller?.postMessage('clear');
    if ('caches' in window) for (const k of await caches.keys()) if (k.startsWith('releve-')) await caches.delete(k);
    localStorage.removeItem('releve-sync');
    localStorage.removeItem('releve-user');
  } catch { /* rien à effacer */ }
}

export async function logout() {
  await api('/api/auth', { action: 'logout' }).catch(() => {});
  await clearOffline();
  window.location.href = '/';
}

/** Un mot avec un petit « ? » : on touche, une explication d'une ou deux phrases s'affiche juste en dessous. */
export function Term({ label, help, className = 'soft' }: { label: React.ReactNode; help: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', minWidth: 0 }}>
      <span className={className} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        {label}
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? 'Masquer l’explication' : 'Explication'}
          style={{ width: 20, height: 20, borderRadius: 10, border: '1px solid var(--gold)', background: open ? 'var(--gold)' : 'transparent', color: open ? 'var(--dark)' : 'var(--gold2)', font: '700 12px/18px var(--body)', padding: 0, cursor: 'pointer', flex: 'none' }}>?</button>
      </span>
      {open && <span className="small" style={{ color: 'var(--gold2)', marginTop: 4, maxWidth: 420, fontWeight: 400 }}>{help}</span>}
    </span>
  );
}
