'use client';
import { FREE_PHASE, PLANS, rangeLabel } from '@/lib/plans';
import { AddressField, type Place } from './AddressField';
import { ACTIVITIES } from '@/lib/activity';
import { useState } from 'react';
import { api, useAction } from './ui';

const go = (role: string) => { window.location.href = role === 'manager' ? '/gestion' : '/espace'; };

export function LoginForm() {
  const [identifier, setId] = useState('');
  const [password, setPw] = useState('');
  const a = useAction();
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); a.run(async () => go((await api('/api/auth', { action: 'login', identifier, password })).role)); }}>
      <label className="field" htmlFor="li-id">Téléphone ou e-mail
        <input id="li-id" className="input" autoComplete="username" value={identifier} onChange={(e) => setId(e.target.value)} required />
      </label>
      <label className="field" htmlFor="li-pw">Mot de passe
        <input id="li-pw" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPw(e.target.value)} required />
      </label>
      <div className="err" role="alert">{a.err}</div>
      <button className="btn gold block" disabled={a.busy}>{a.busy ? 'Connexion…' : 'Se connecter'}</button>
      <p className="mute small" style={{ margin: 0 }}>Employé et mot de passe oublié ? Demandez à votre responsable un nouveau lien d'accès.</p>
    </form>
  );
}

export function SignupForm() {
  const [f, setF] = useState({ orgName: '', kind: 'Hôtel', name: '', identifier: '', password: '', plan: '' });
  const [address, setAddress] = useState('');
  const [place, setPlace] = useState<Place | null>(null);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const a = useAction();
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); a.run(async () => go((await api('/api/auth', { action: 'signup', ...f, address, place })).role)); }}>
      <label className="field" htmlFor="su-org">Nom de l'établissement
        <input id="su-org" className="input" value={f.orgName} onChange={set('orgName')} required maxLength={80} />
      </label>
      <AddressField id="su-addr" label="Adresse de l'établissement" text={address} place={place} required
        onChange={(t, p) => { setAddress(t); setPlace(p); }} hint="Vos employés trouveront votre établissement par son nom et sa ville." />
      <div className="field">Votre activité
        <div className="chips">
          {ACTIVITIES.map((k) => (
            <button type="button" key={k} className="chip" aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k })}>{k}</button>
          ))}
        </div>
      </div>
      <div className="field">Taille de votre équipe : choisissez votre formule
        <div className="chips">
          {PLANS.map((p) => (
            <button type="button" key={p.id} className="chip" aria-pressed={f.plan === p.id} onClick={() => setF({ ...f, plan: p.id })}>{p.name} · {rangeLabel(p).replace('personnes', 'pers.')}</button>
          ))}
        </div>
        <span className="mute small" style={{ fontWeight: 400 }}>{FREE_PHASE ? 'Toutes les formules sont gratuites pendant la phase de test : aucun paiement, aucune carte bancaire.' : 'Vous pourrez changer de formule à tout moment.'}</span>
      </div>
      <label className="field" htmlFor="su-name">Votre nom
        <input id="su-name" className="input" autoComplete="name" value={f.name} onChange={set('name')} required maxLength={80} />
      </label>
      <label className="field" htmlFor="su-mail">Votre e-mail
        <input id="su-mail" className="input" type="email" autoComplete="email" value={f.identifier} onChange={set('identifier')} required />
      </label>
      <label className="field" htmlFor="su-pw">Mot de passe (8 caractères minimum)
        <input id="su-pw" className="input" type="password" autoComplete="new-password" minLength={8} value={f.password} onChange={set('password')} required />
      </label>
      <div className="err" role="alert">{a.err}</div>
      <button className="btn gold block" disabled={a.busy}>{a.busy ? 'Création…' : 'Créer mon espace'}</button>
    </form>
  );
}

export function InviteForm({ token }: { token: string }) {
  const [identifier, setId] = useState('');
  const [password, setPw] = useState('');
  const a = useAction();
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); a.run(async () => go((await api('/api/auth', { action: 'accept-invite', token, identifier, password })).role)); }}>
      <label className="field" htmlFor="iv-id">Votre téléphone ou votre e-mail (pour vous reconnecter)
        <input id="iv-id" className="input" autoComplete="username" value={identifier} onChange={(e) => setId(e.target.value)} required />
      </label>
      <label className="field" htmlFor="iv-pw">Choisissez un mot de passe (8 caractères minimum)
        <input id="iv-pw" className="input" type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPw(e.target.value)} required />
      </label>
      <div className="err" role="alert">{a.err}</div>
      <button className="btn gold block" disabled={a.busy}>{a.busy ? 'Un instant…' : 'Voir mon planning'}</button>
    </form>
  );
}
