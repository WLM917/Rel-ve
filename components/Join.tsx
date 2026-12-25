'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, useAction } from './ui';

type Org = { id: string; name: string; city: string; kind: string; address?: string | null };

export function JoinFlow() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Org[] | null>(null);
  const [org, setOrg] = useState<Org | null>(null);
  const [sent, setSent] = useState('');
  const seq = useRef(0);

  useEffect(() => {
    if (org) return;
    const text = query.trim();
    if (text.replace(/\s/g, '').length < 3) { setResults(null); return; }
    const n = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const r = await api(`/api/join?q=${encodeURIComponent(text)}`);
        if (n === seq.current) setResults(r.results);
      } catch { if (n === seq.current) setResults([]); }
    }, 250);
    return () => clearTimeout(t);
  }, [query, org]);

  if (sent) {
    return (
      <div className="card stack" style={{ gap: 10 }}>
        <h3>Demande envoyée</h3>
        <div className="soft">La direction de <b>{sent}</b> va recevoir ta demande. Dès qu'il l'accepte, connecte-toi avec ton téléphone (ou ton e-mail) et ton mot de passe : ton planning sera là.</div>
        <Link className="btn gold block" href="/connexion">Aller à la connexion</Link>
      </div>
    );
  }

  if (org) return <JoinForm org={org} back={() => setOrg(null)} done={setSent} />;

  return (
    <div className="stack">
      <label className="field" htmlFor="jn-q">Le nom de ton établissement
        <input id="jn-q" className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ex. : Hôtel Sérénade, Paris" autoComplete="off" autoFocus />
      </label>
      <div className="mute small" style={{ marginTop: -6 }}>Tape au moins 3 lettres. Tu peux ajouter la ville.</div>
      {results && results.length === 0 && (
        <div className="card line soft">Aucun établissement trouvé. Vérifie l'orthographe, ou demande à ton responsable s'il a bien inscrit l'établissement sur Relève.</div>
      )}
      {results && results.length > 0 && (
        <div className="stack" style={{ gap: 8 }} role="list" aria-label="Établissements trouvés">
          {results.map((o) => (
            <button key={o.id} type="button" role="listitem" className="card row between" onClick={() => setOrg(o)}
              style={{ textAlign: 'left', border: '1px solid var(--line2)', cursor: 'pointer', color: 'inherit', font: 'inherit' }}>
              <div><b>{o.name}</b><div className="mute small">{[o.kind, o.address || o.city].filter(Boolean).join(' · ')}</div></div>
              <span className="gold" aria-hidden="true">Choisir</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function JoinForm({ org, back, done }: { org: Org; back: () => void; done: (name: string) => void }) {
  const [f, setF] = useState({ name: '', identifier: '', password: '' });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const a = useAction();
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); a.run(async () => done((await api('/api/join', { action: 'request', orgId: org.id, ...f })).org)); }}>
      <div className="card row between" style={{ border: '1px solid var(--gold)' }}>
        <div><b>{org.name}</b><div className="mute small">{[org.kind, org.address || org.city].filter(Boolean).join(' · ')}</div></div>
        <button type="button" className="btn small" onClick={back}>Changer</button>
      </div>
      <label className="field" htmlFor="jn-n">Ton prénom et ton nom
        <input id="jn-n" className="input" autoComplete="name" value={f.name} onChange={set('name')} required maxLength={80} />
      </label>
      <label className="field" htmlFor="jn-id">Ton téléphone ou ton e-mail (pour te connecter)
        <input id="jn-id" className="input" autoComplete="username" value={f.identifier} onChange={set('identifier')} required />
      </label>
      <label className="field" htmlFor="jn-pw">Choisis un mot de passe (8 caractères minimum)
        <input id="jn-pw" className="input" type="password" autoComplete="new-password" minLength={8} value={f.password} onChange={set('password')} required />
      </label>
      <div className="err" role="alert">{a.err}</div>
      <button className="btn gold block" disabled={a.busy}>{a.busy ? 'Envoi…' : 'Envoyer ma demande'}</button>
      <div className="mute small">La direction (ou ton manager) doit accepter ta demande : personne n'entre dans une équipe sans son accord.</div>
    </form>
  );
}
