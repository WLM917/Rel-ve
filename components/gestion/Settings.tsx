'use client';
import { useCallback, useEffect, useState } from 'react';
import { ACTIVITIES } from '@/lib/activity';
import { AddressField, type Place } from '../AddressField';
import { FREE_PHASE, INCLUDED, planById, planFor, PLANS, rangeLabel, TRIAL_DAYS } from '@/lib/plans';
import { api, CopyButton, logout, useAction } from '../ui';

export function Settings() {
  const [org, setOrg] = useState<any>(null);
  const [origin, setOrigin] = useState('');
  const a = useAction();
  const [people, setPeople] = useState(0);
  const [me, setMe] = useState<any>({});
  const load = useCallback(async () => { const r = await api('/api/manager?view=settings'); setOrg(r.org); setPeople(r.people); setMe(r.me || {}); }, []);
  useEffect(() => { setOrigin(window.location.origin); load().catch((e) => a.setErr(e.message)); }, [load]);
  if (!org) return <p className="mute">{a.err || 'Chargement…'}</p>;
  return (
    <div className="stack" style={{ gap: 18 }}>
      <SettingsForm key={org.kiosk_token + org.name} org={org} origin={origin} reload={load} />
      <Establishments admin={me.admin !== false} />
      <Security me={me} reload={load} />
      <LegalForm org={org} />
      <Subscription org={org} people={people} />
      <div><button className="btn" onClick={logout}>Se déconnecter</button></div>
    </div>
  );
}

/** Sécurité : double authentification, export de toutes les données, journal des consultations des dossiers. */
function Security({ me, reload }: { me: any; reload: () => Promise<void> }) {
  const [setup, setSetup] = useState<any>(null);
  const [off, setOff] = useState(false);
  const [code, setCode] = useState('');
  const [log, setLog] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const a = useAction();
  const from = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), to = new Date().toISOString().slice(0, 10);
  useEffect(() => { api(`/api/manager?view=report&kind=access&from=${from}&to=${to}`).then(setLog).catch(() => setLog({ rows: [] })); }, []);
  return (
    <div className="card stack" style={{ gap: 14 }}>
      <h3>Sécurité</h3>
      <div className="stack" style={{ gap: 8 }}>
        <b>Double authentification {me.totp ? <span className="pill gold" style={{ marginLeft: 6 }}>Active</span> : null}</b>
        <div className="soft small">En plus du mot de passe, un code à 6 chiffres donné par une application sur votre téléphone (Google Authenticator, Microsoft Authenticator, 1Password…). Même si quelqu’un trouve votre mot de passe, il ne peut pas entrer.</div>
        {msg && <div className="note small" role="status">{msg}</div>}
        {!me.totp && !setup && <div><button type="button" className="btn gold small" disabled={a.busy} onClick={() => a.run(async () => { setSetup(await api('/api/auth', { action: 'totp-start' })); setMsg(''); })}>Activer la double authentification</button></div>}
        {setup && (
          <div className="card line stack" style={{ gap: 10 }}>
            <div className="small">1. Dans l’application, ajoutez un compte et scannez ce code :</div>
            <div style={{ width: 200, height: 200, background: '#fff', borderRadius: 12, padding: 6 }} dangerouslySetInnerHTML={{ __html: setup.svg }} />
            <div className="small soft">Sur ce téléphone, ou si le scan ne marche pas : <a href={setup.url}>ouvrir dans l’application</a>, ou tapez la clé <b style={{ letterSpacing: 1 }}>{setup.secret}</b>.</div>
            <label className="field small">2. Tapez le code à 6 chiffres affiché
              <input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} style={{ maxWidth: 180, letterSpacing: 4, fontSize: 20 }} />
            </label>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn gold small" disabled={a.busy || code.replace(/\D/g, '').length !== 6} onClick={() => a.run(async () => { await api('/api/auth', { action: 'totp-enable', code }); setSetup(null); setCode(''); setMsg('Double authentification activée : le code sera demandé à chaque connexion.'); await reload(); })}>Activer</button>
              <button type="button" className="btn small" onClick={() => { setSetup(null); setCode(''); }}>Annuler</button>
            </div>
          </div>
        )}
        {me.totp && !off && <div><button type="button" className="btn small" onClick={() => setOff(true)}>Désactiver</button></div>}
        {me.totp && off && (
          <div className="row" style={{ gap: 8 }}>
            <input className="input" inputMode="numeric" placeholder="Code à 6 chiffres" maxLength={7} value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} style={{ maxWidth: 180 }} />
            <button type="button" className="btn small danger" disabled={a.busy || code.replace(/\D/g, '').length !== 6} onClick={() => a.run(async () => { await api('/api/auth', { action: 'totp-disable', code }); setOff(false); setCode(''); setMsg('Double authentification désactivée.'); await reload(); })}>Désactiver</button>
            <button type="button" className="btn small" onClick={() => { setOff(false); setCode(''); }}>Annuler</button>
          </div>
        )}
      </div>
      <div className="stack" style={{ gap: 8, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
        <b>Toutes vos données</b>
        <div className="soft small">Un fichier .zip avec l’équipe, le planning, les pointages, les absences, les contrats, les documents, les messages et l’historique, en fichiers lisibles dans Excel. Pour garder une copie, ou si vous quittez Relève.</div>
        <div><a className="btn small" href="/api/manager/archive" download>Télécharger toutes nos données</a></div>
      </div>
      <div className="stack" style={{ gap: 8, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
        <b>Consultations des dossiers salariés (30 derniers jours)</b>
        <div className="soft small">Chaque ouverture d’un dossier, d’un document ou d’un contrat est notée, avec qui et quand. Rapport complet et export : Heures → Rapports.</div>
        {!log ? <div className="mute small">Chargement…</div> : !log.rows?.length ? <div className="mute small">Aucune consultation ces 30 derniers jours.</div> : (
          <div className="stack small" style={{ gap: 3 }}>
            {log.rows.slice(0, 12).map((r: any, i: number) => <div key={i} className="soft">{r[0]} · <b>{r[1]}</b> · {r[3].toLowerCase()} de {r[2] || '—'}{r[4] ? ` (${r[4]})` : ''}</div>)}
            {log.rows.length > 12 && <div className="mute">… et {log.rows.length - 12} autres</div>}
          </div>
        )}
      </div>
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

// Ce qu'il faut pour remplir les contrats et préparer la DPAE.
function LegalForm({ org }: any) {
  const L = org.legal || {};
  const [f, setF] = useState<any>({ company: L.company || '', siret: L.siret || '', address: L.address || '', naf: L.naf || '', signer: L.signer || '', retraite: L.retraite || '', prevoyance: L.prevoyance || '' });
  const [saved, setSaved] = useState(false);
  const a = useAction();
  const field = (k: string, label: string, ph = '', extra: any = {}) => (
    <label className="field" htmlFor={`lg-${k}`}>{label}<input id={`lg-${k}`} className="input" value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} /></label>
  );
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api('/api/manager', { action: 'legal', legal: f }); setSaved(true); setTimeout(() => setSaved(false), 2500); }); }}>
      <h3>Informations légales (contrats et DPAE)</h3>
      <div className="soft small">Elles se remplissent toutes seules dans les contrats préparés par Relève et dans la liste de ce qu'il faut pour la DPAE. Vous les trouvez sur votre extrait Kbis ou votre avis de situation Insee.</div>
      <div className="grid2">
        {field('company', 'Raison sociale', 'Ex. SAS Le Comptoir', { maxLength: 120 })}
        {field('siret', 'SIRET (14 chiffres)', '', { inputMode: 'numeric', maxLength: 20 })}
        {field('address', 'Adresse du siège', '', { maxLength: 200 })}
        {field('naf', 'Code NAF (APE)', 'Ex. 5610A', { maxLength: 10 })}
        {field('signer', 'Qui signe les contrats', 'Ex. Karim Benali, directeur', { maxLength: 80 })}
        {field('retraite', 'Caisse de retraite complémentaire', 'Ex. Klésia', { maxLength: 120 })}
        {field('prevoyance', 'Organisme de prévoyance', '', { maxLength: 120 })}
      </div>
      <div className="err" role="alert">{a.err}</div>
      <div className="row"><button className="btn gold" disabled={a.busy}>Enregistrer</button>{saved && <span className="note">Enregistré.</span>}</div>
    </form>
  );
}

// Phase de test : on choisit sa formule, toutes sont gratuites, aucune zone de paiement.
function FreePlan({ org, people }: { org: any; people: number }) {
  const [chosen, setChosen] = useState<string>(org.plan || '');
  const [saved, setSaved] = useState(false);
  const a = useAction();
  const fit = planFor(people), cur = planById(chosen);
  const pick = (id: string) => a.run(async () => { setChosen(id); await api('/api/manager', { action: 'plan', plan: id }); setSaved(true); setTimeout(() => setSaved(false), 2000); });
  return (
    <div className="card stack" style={{ border: '1px solid var(--gold)' }}>
      <div className="row between">
        <h3>Ma formule</h3>
        <span className="pill gold">{org.is_demo ? 'Démo' : 'Gratuit · phase de test'}</span>
      </div>
      <div className="soft">Pendant la phase de test, toutes les formules sont gratuites : aucun paiement, aucune carte bancaire. Choisissez simplement celle qui correspond à la taille de votre équipe.</div>
      <div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
        {PLANS.map((p) => (
          <button key={p.id} type="button" className="card line" disabled={a.busy} aria-pressed={chosen === p.id} onClick={() => pick(p.id)}
            style={{ padding: '10px 12px', textAlign: 'left', cursor: 'pointer', borderColor: chosen === p.id ? 'var(--gold)' : undefined, background: chosen === p.id ? '#2a2210' : undefined }}>
            <b>{chosen === p.id ? '✓ ' : ''}{p.name}</b>
            <div className="mute small">{rangeLabel(p)}</div>
            <div style={{ color: 'var(--plus)' }}>Gratuit</div>
          </button>
        ))}
      </div>
      <div className="soft small">Votre équipe compte {people} personne{people > 1 ? 's' : ''} (intérimaires en mission compris).{cur && cur.max !== null && people > cur.max ? ` La formule ${fit.name} correspond mieux à votre équipe.` : !cur ? ` La formule ${fit.name} correspond à votre équipe.` : ''}</div>
      <div className="err" role="alert">{a.err}</div>
      {saved && <span className="note">Formule enregistrée.</span>}
      <div className="mute small">Tout est compris : {INCLUDED.join(', ').toLowerCase()}.</div>
    </div>
  );
}

function Subscription({ org, people }: { org: any; people: number }) {
  if (FREE_PHASE) return <FreePlan org={org} people={people} />;
  const plan = planFor(people);
  const end = new Date(new Date(org.created_at).getTime() + TRIAL_DAYS * 864e5);
  const inTest = org.is_demo || end.getTime() > Date.now();
  const fmt = (d: Date) => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const left = Math.max(0, Math.ceil((end.getTime() - Date.now()) / 864e5));

  // Pendant le test, on ne pousse aucune formule : l'établissement essaie tout, sans carte bancaire.
  if (inTest) {
    return (
      <div className="card stack" style={{ border: '1px solid var(--gold)' }}>
        <div className="row between">
          <h3>Période de test</h3>
          <span className="pill gold">{org.is_demo ? 'Démo' : `${left} jour${left > 1 ? 's' : ''} restant${left > 1 ? 's' : ''}`}</span>
        </div>
        <div className="soft">{org.is_demo
          ? "Ceci est la démo : rien n'est facturé."
          : `Tout est gratuit et sans limite jusqu'au ${fmt(end)}. Ajoutez toute votre équipe et utilisez l'appli comme en vrai : aucune carte bancaire n'est demandée.`}</div>
        <div className="mute small">À la fin du test, si l'appli vous convient, vous choisirez votre formule. Sinon, rien ne vous sera facturé. <a href="/#tarifs" target="_blank" rel="noopener">Voir les tarifs</a></div>
      </div>
    );
  }

  return (
    <div className="card stack">
      <h3>Mon abonnement</h3>
      <div className="row between" style={{ alignItems: 'flex-end' }}>
        <div>
          <div className="soft small">Votre équipe compte {people} personne{people > 1 ? 's' : ''} (intérimaires en mission compris)</div>
          <div style={{ font: '400 26px var(--title)', color: 'var(--gold2)' }}>Formule {plan.name}</div>
        </div>
        <b style={{ fontSize: 22 }}>{plan.price === null ? 'Sur devis' : `${plan.price} € / mois`}</b>
      </div>
      <div className="soft small">Votre période de test est terminée. Le paiement en ligne arrive bientôt : nous vous contacterons, et rien ne sera prélevé sans votre accord.</div>
      <div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
        {PLANS.map((p) => (
          <div key={p.id} className="card line" style={{ padding: '10px 12px', borderColor: p.id === plan.id ? 'var(--gold)' : undefined }}>
            <b>{p.name}</b>
            <div className="mute small">{rangeLabel(p)}</div>
            <div>{p.price === null ? 'Sur devis' : `${p.price} € / mois`}</div>
          </div>
        ))}
      </div>
      <div className="mute small">Tout est compris dans chaque formule : {INCLUDED.join(', ').toLowerCase()}.</div>
    </div>
  );
}

function SettingsForm({ org, origin, reload }: any) {
  const [name, setName] = useState(org.name);
  const [kind, setKind] = useState(org.kind);
  const [address, setAddress] = useState<string>(org.address || org.city || '');
  const [place, setPlace] = useState<Place | null>(null);
  const [addrChanged, setAddrChanged] = useState(false);
  const [convention, setConvention] = useState(org.convention || 'hcr');
  const [ratio, setRatio] = useState(org.ratio_target == null ? '' : String(org.ratio_target).replace('.', ','));
  const [presets, setPresets] = useState<any[]>(org.presets || []);
  const [confirm, setConfirm] = useState(false);
  const [saved, setSaved] = useState(false);
  const a = useAction();
  const kiosk = `${origin}/badgeuse/${org.kiosk_token}`;
  const upd = (i: number, k: string, v: string) => setPresets(presets.map((p, j) => (j === i ? { ...p, [k]: v } : p)));

  return (
    <div className="stack" style={{ gap: 18 }}>
      <h1>Réglages</h1>

      <div className="card stack">
        <h3>La badgeuse</h3>
        <div className="soft">Ouvrez ce lien sur une tablette ou un téléphone posé à l'entrée. Chaque employé y tape son code à 4 chiffres (il est dans l'onglet Équipe).</div>
        <div style={{ background: 'var(--bg)', borderRadius: 12, padding: 12, overflowWrap: 'anywhere' }}>{kiosk}</div>
        <div className="row">
          <a className="btn gold small" href={kiosk} target="_blank" rel="noreferrer">Ouvrir la badgeuse</a>
          <CopyButton text={kiosk} label="Copier le lien" />
          <button className="btn small" onClick={() => setConfirm(true)}>Changer le lien</button>
        </div>
        {confirm && (
          <div className="card line stack" style={{ gap: 8 }}>
            <div className="soft small">L'ancien lien ne marchera plus : il faudra rouvrir le nouveau sur la tablette.</div>
            <div className="row">
              <button className="btn small danger" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/manager', { action: 'kiosk-reset' }); setConfirm(false); await reload(); })}>Confirmer</button>
              <button className="btn small" onClick={() => setConfirm(false)}>Annuler</button>
            </div>
          </div>
        )}
      </div>

      <form className="card stack" onSubmit={(e) => { e.preventDefault(); a.run(async () => {
        await api('/api/manager', { action: 'settings', name, kind, ...(addrChanged ? { address, place } : {}), presets, convention, ratioTarget: ratio, minDepart: org.min_depart, minRecouche: org.min_recouche, workMinutes: org.work_minutes, housekeepingPoste: org.housekeeping_poste });
        setSaved(true); setTimeout(() => setSaved(false), 2500);
      }); }}>
        <h3>L'établissement</h3>
        <div className="grid2">
          <label className="field" htmlFor="st-n">Nom<input id="st-n" className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} /></label>
          <label className="field" htmlFor="st-k">Activité<input id="st-k" className="input" list="st-kinds" value={kind} onChange={(e) => setKind(e.target.value)} maxLength={30} />
            <datalist id="st-kinds">{ACTIVITIES.map((x) => <option key={x} value={x} />)}</datalist></label>
        </div>
        <AddressField id="st-addr" label="Adresse" text={address} place={place} onChange={(t, p) => { setAddress(t); setPlace(p); setAddrChanged(true); }}
          hint={addrChanged ? '' : org.city ? `Ville : ${org.city}` : ''} />
        <h3 style={{ marginTop: 6 }}>Règles du temps de travail</h3>
        <div className="grid2">
          <label className="field" htmlFor="st-conv">Règles appliquées
            <select id="st-conv" className="input" value={convention} onChange={(e) => setConvention(e.target.value)}>
              <option value="hcr">Convention HCR (hôtels, cafés, restaurants)</option>
              <option value="code">Code du travail (règles générales)</option>
            </select>
          </label>
          <label className="field" htmlFor="st-ratio">Objectif de ratio masse salariale / CA (%)
            <input id="st-ratio" className="input" inputMode="decimal" value={ratio} onChange={(e) => setRatio(e.target.value)} placeholder="Ex. 30" />
          </label>
        </div>
        <div className="mute small">Les règles servent aux alertes du planning (durées maximales, repos) et aux taux des heures sup. L'objectif colore le Pilotage en vert ou en rouge : demandez à votre comptable le bon chiffre pour votre établissement.</div>
        <h3 style={{ marginTop: 6 }}>Horaires types</h3>
        <div className="mute small">Ils apparaissent comme boutons quand vous remplissez le planning.</div>
        {presets.map((p, i) => (
          <div key={i} className="row">
            <input className="input" style={{ flex: '1 1 140px' }} aria-label="Nom" value={p.label} onChange={(e) => upd(i, 'label', e.target.value)} maxLength={20} />
            <input className="input" style={{ width: 140 }} type="time" aria-label="Début" value={p.start} onChange={(e) => upd(i, 'start', e.target.value)} />
            <input className="input" style={{ width: 140 }} type="time" aria-label="Fin" value={p.end} onChange={(e) => upd(i, 'end', e.target.value)} />
            <button type="button" className="btn small" onClick={() => setPresets(presets.filter((_, j) => j !== i))}>Retirer</button>
          </div>
        ))}
        {presets.length < 8 && <div><button type="button" className="btn small" onClick={() => setPresets([...presets, { label: 'Coupure', start: '11:00', end: '15:00' }])}>Ajouter un horaire type</button></div>}
        <div className="err" role="alert">{a.err}</div>
        <div className="row"><button className="btn gold" disabled={a.busy}>Enregistrer</button>{saved && <span className="note">Enregistré.</span>}</div>
      </form>

    </div>
  );
}

/** Plusieurs établissements sous un même compte : la vue d'ensemble du groupe, en ouvrir un, en ajouter un. */
export function Establishments({ admin = true }: { admin?: boolean }) {
  const [d, setD] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', kind: 'Hôtel', city: '' });
  const a = useAction();
  const load = useCallback(async () => setD(await api('/api/manager?view=orgs')), []);
  useEffect(() => { load().catch(() => {}); }, [load]);
  if (!d) return null;
  const open = (id: string) => a.run(async () => { await api('/api/manager', { action: 'org-switch', orgId: id }); window.location.href = '/gestion'; });
  const h = (m: number) => `${Math.floor(m / 60)} h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <div className="row between">
        <h3>{d.orgs.length > 1 ? `Mes établissements (${d.orgs.length})` : 'Mes établissements'}</h3>
        {!adding && admin && <button type="button" className="btn small" onClick={() => setAdding(true)}>Ajouter un établissement</button>}
      </div>
      {d.orgs.length === 1 && !adding && !admin && <div className="soft small">Vous avez accès à cet établissement. L’administrateur du groupe ajoute les autres.</div>}
      {d.orgs.length === 1 && !adding && admin && <div className="soft small">Vous gérez plusieurs hôtels ou restaurants ? Ajoutez-les ici : un seul compte, une équipe et un planning par établissement, et une vue d’ensemble du groupe.</div>}
      {d.orgs.length > 1 && <div className="soft small">Semaine {d.label}. Chaque établissement a son équipe et son planning ; vous passez de l’un à l’autre ici ou en haut de la page.</div>}
      {d.orgs.length > 1 && d.orgs.map((o: any) => (
        <div key={o.id} className="card line row between" style={{ gap: 10, padding: 12, borderColor: o.id === d.current ? 'var(--gold2)' : undefined }}>
          <div>
            <b>{o.name}</b> <span className="mute small">· {o.kind}{o.city ? `, ${o.city}` : ''}</span>
            <div className="small soft">{o.people} {o.people > 1 ? 'personnes' : 'personne'} · {h(o.planned_min)} au planning cette semaine{o.dirty ? ` · ${o.dirty} changement${o.dirty > 1 ? 's' : ''} à publier` : ''}</div>
            {(o.absences + o.swaps + o.missions) > 0 && <div className="small" style={{ color: 'var(--gold2)' }}>{[o.absences && `${o.absences} demande${o.absences > 1 ? 's' : ''} d’absence`, o.swaps && `${o.swaps} échange${o.swaps > 1 ? 's' : ''} à valider`, o.missions && `${o.missions} mission${o.missions > 1 ? 's' : ''} ouverte${o.missions > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}</div>}
          </div>
          {o.id === d.current ? <span className="pill gold">Ouvert</span> : <button type="button" className="btn small" disabled={a.busy} onClick={() => open(o.id)}>Ouvrir</button>}
        </div>
      ))}
      {adding && (
        <div className="stack" style={{ gap: 10 }}>
          <label className="field">Nom de l’établissement<input className="input" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <div className="field">Activité<div className="chips">{ACTIVITIES.map((k) => <button type="button" key={k} className="chip" aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k })}>{k}</button>)}</div></div>
          <label className="field">Ville<input className="input" maxLength={60} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></label>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn gold" disabled={a.busy || !f.name.trim() || f.city.trim().length < 2} onClick={() => a.run(async () => {
              const r = await api('/api/manager', { action: 'org-add', ...f });
              setAdding(false); setF({ name: '', kind: 'Hôtel', city: '' }); await load();
              if (confirm(`${f.name} est ajouté. L’ouvrir maintenant pour y ajouter son équipe ?`)) open(r.id);
            })}>Ajouter</button>
            <button type="button" className="btn" onClick={() => setAdding(false)}>Annuler</button>
          </div>
          <div className="mute small">L’adresse exacte, les réglages et l’équipe se remplissent ensuite dans cet établissement.</div>
        </div>
      )}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}
