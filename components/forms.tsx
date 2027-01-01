'use client';
import { FREE_PHASE, PLANS, rangeLabel } from '@/lib/plans';
import { AddressField, type Place } from './AddressField';
import { ACTIVITIES } from '@/lib/activity';
import { useState } from 'react';
import { api, clearOffline, useAction } from './ui';

// À chaque connexion, on efface ce qu'un autre compte aurait laissé sur cet appareil pour le mode hors connexion.
const go = async (role: string) => { await clearOffline(); window.location.href = role === 'manager' ? '/gestion' : '/espace'; };

export function LoginForm() {
  const [identifier, setId] = useState('');
  const [password, setPw] = useState('');
  // Double authentification : le code à 6 chiffres est demandé après le mot de passe.
  const [code, setCode] = useState<string | null>(null);
  const a = useAction();
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); a.run(async () => {
      const r = await api('/api/auth', { action: 'login', identifier, password, code: code || '' });
      if (r.code) { setCode(''); return; }
      await go(r.role);
    }); }}>
      <label className="field" htmlFor="li-id">Téléphone ou e-mail
        <input id="li-id" className="input" autoComplete="username" value={identifier} onChange={(e) => setId(e.target.value)} required />
      </label>
      <label className="field" htmlFor="li-pw">Mot de passe
        <input id="li-pw" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPw(e.target.value)} required />
      </label>
      {code !== null && (
        <label className="field" htmlFor="li-code">Code de votre application d’authentification (6 chiffres)
          <input id="li-code" className="input" autoComplete="one-time-code" autoFocus maxLength={10} value={code}
            onChange={(e) => setCode(e.target.value.replace(/[^\dA-Za-z -]/g, ''))} required style={{ letterSpacing: 4, fontSize: 22 }} />
          <span className="mute small" style={{ fontWeight: 400 }}>Ouvrez l’application (Google Authenticator, Microsoft Authenticator…) et tapez le code « Relève ». Téléphone perdu : tapez un de vos codes de secours (ex. K7QF-2M9X). Plus de codes : demandez à la direction de désactiver la double authentification de votre compte.</span>
        </label>
      )}
      <div className="err" role="alert">{a.err}</div>
      <button className="btn gold block" disabled={a.busy}>{a.busy ? 'Connexion…' : code !== null ? 'Valider le code' : 'Se connecter'}</button>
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

export function InviteForm({ token, manager }: { token: string; manager?: boolean }) {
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
      <button className="btn gold block" disabled={a.busy}>{a.busy ? 'Un instant…' : manager ? 'Ouvrir mon espace' : 'Voir mon planning'}</button>
    </form>
  );
}

/** Lien d'inscription de l'équipe : la personne remplit sa fiche, puis crée son accès. */
export function SelfSignupForm({ token, postes }: { token: string; postes: string[] }) {
  const [f, setF] = useState({ name: '', poste: '', weeklyHours: '35', contract: 'salarie', missionStart: '', missionEnd: '', hireDate: '', minor: false });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const a = useAction();
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); a.run(async () => { window.location.href = (await api('/api/equipe', { token, ...f })).to; }); }}>
      <label className="field" htmlFor="ss-name">Prénom et nom
        <input id="ss-name" className="input" value={f.name} onChange={set('name')} required maxLength={80} autoComplete="name" />
      </label>
      <div className="grid2">
        <label className="field" htmlFor="ss-poste">Poste
          <input id="ss-poste" className="input" list="ss-postes" value={f.poste} onChange={set('poste')} required maxLength={40} placeholder="Serveur, Runner, Cuisinier…" />
          <datalist id="ss-postes">{postes.map((p) => <option key={p} value={p} />)}</datalist>
        </label>
        <label className="field" htmlFor="ss-h">Heures par semaine (contrat)
          <input id="ss-h" className="input" inputMode="decimal" value={f.weeklyHours} onChange={set('weeklyHours')} required maxLength={5} />
        </label>
      </div>
      <div className="chips">
        <button type="button" className="chip" aria-pressed={f.contract === 'salarie'} onClick={() => setF({ ...f, contract: 'salarie' })}>Salarié</button>
        <button type="button" className="chip" aria-pressed={f.contract === 'interim'} onClick={() => setF({ ...f, contract: 'interim' })}>Intérimaire</button>
      </div>
      {f.contract === 'interim' ? (
        <div className="grid2">
          <label className="field" htmlFor="ss-ms">Début de mission<input id="ss-ms" className="input" type="date" value={f.missionStart} onChange={set('missionStart')} required /></label>
          <label className="field" htmlFor="ss-me">Fin de mission<input id="ss-me" className="input" type="date" value={f.missionEnd} onChange={set('missionEnd')} required /></label>
        </div>
      ) : (
        <label className="field" htmlFor="ss-hd">Date d’embauche (premier jour), si vous la connaissez
          <input id="ss-hd" className="input" type="date" value={f.hireDate} onChange={set('hireDate')} />
        </label>
      )}
      <label style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <input type="checkbox" checked={f.minor} onChange={(e) => setF({ ...f, minor: e.target.checked })} style={{ width: 22, height: 22, flex: 'none' }} />
        <span>J’ai moins de 18 ans</span>
      </label>
      <div className="err" role="alert">{a.err}</div>
      <button className="btn gold block" disabled={a.busy}>{a.busy ? 'Envoi…' : 'Continuer'}</button>
      <div className="mute small">Votre fiche apparaît tout de suite chez votre responsable. Ensuite, vous créez votre accès (e-mail ou téléphone et mot de passe).</div>
    </form>
  );
}
