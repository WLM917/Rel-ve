'use client';
import { useEffect, useId, useRef, useState } from 'react';

export type Place = { label: string; street: string; postcode: string; city: string; citycode: string; lat: number | null; lon: number | null };

/** Une seule barre : on tape l'adresse, on choisit dans la liste proposée (Base Adresse Nationale). */
export function AddressField({ id, label, text, place, onChange, hint, required }: {
  id: string; label: string; text: string; place: Place | null; onChange: (text: string, place: Place | null) => void; hint?: string; required?: boolean;
}) {
  const [results, setResults] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [down, setDown] = useState(false);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const list = useId();

  useEffect(() => {
    if (place || text.trim().length < 3) { setResults([]); setLoading(false); return; }
    const n = ++seq.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/adresse?q=${encodeURIComponent(text.trim())}`);
        const j = await r.json();
        if (n !== seq.current) return;
        if (!r.ok) { setDown(r.status === 503); setResults([]); }
        else { setDown(false); setResults(j.results || []); setActive(-1); setOpen(true); }
      } catch {
        if (n === seq.current) { setDown(true); setResults([]); }
      } finally {
        if (n === seq.current) setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [text, place]);

  const pick = (p: Place) => { onChange(p.label, p); setOpen(false); setResults([]); };
  const key = (e: React.KeyboardEvent) => {
    if (!open || !results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(results[active]); }
    else if (e.key === 'Escape') setOpen(false);
  };
  const showList = open && !place && results.length > 0;

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div style={{ position: 'relative' }}>
      <input id={id} className="input" value={text} required={required} maxLength={200} autoComplete="off" spellCheck={false}
        placeholder="Numéro, rue et ville, puis choisissez dans la liste"
        role="combobox" aria-expanded={showList} aria-controls={list} aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${list}-${active}` : undefined}
        onChange={(e) => onChange(e.target.value, null)} onKeyDown={key}
        onFocus={() => results.length && setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
      {showList && (
        <div id={list} role="listbox" aria-label="Adresses trouvées"
          style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 20, marginTop: 4, width: '100%', background: '#17140d', border: '1px solid var(--gold)', borderRadius: 14, overflow: 'hidden', boxShadow: '0 12px 30px #000a' }}>
          {results.map((p, i) => (
            <div key={p.label + i} id={`${list}-${i}`} role="option" aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); pick(p); }} onMouseEnter={() => setActive(i)}
              style={{ padding: '10px 14px', cursor: 'pointer', background: i === active ? '#2a2210' : undefined, borderTop: i ? '1px solid #2b2519' : undefined, fontWeight: 400 }}>
              <div style={{ color: 'var(--ink, #f3ead7)' }}>{p.street || p.label}</div>
              <div className="mute small">{[p.postcode, p.city].filter(Boolean).join(' ')}</div>
            </div>
          ))}
        </div>
      )}
      </div>
      <span className="small" style={{ fontWeight: 400, color: place ? 'var(--ok)' : down ? 'var(--gold2)' : 'var(--mute)' }}>
        {place ? `✓ ${[place.postcode, place.city].filter(Boolean).join(' ')}`
          : down ? 'La recherche d’adresse ne répond pas : tapez l’adresse complète avec le code postal et la ville.'
          : loading ? 'Recherche…'
          : text.trim().length >= 3 && open && !results.length ? 'Aucune adresse trouvée : vérifiez l’orthographe, ou ajoutez le code postal.'
          : hint || ''}
      </span>
    </div>
  );
}
