'use client';
import { useCallback, useEffect, useState } from 'react';
import { dayMonth, today } from '@/lib/util';
import { readFileForUpload, sizeText } from '../files';
import { SignaturePad } from '../Signature';
import { api, useAction } from '../ui';

const DPAE_URL = 'https://www.net-entreprises.fr/declaration/dpae/';
const fdate = (d?: string | null) => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');

/** Le dossier d'un salarié, côté direction : embauche, DPAE, contrat, documents. */
export function Dossier({ userId, onClose, onChange }: { userId: string; onClose: () => void; onChange?: () => void }) {
  const [d, setD] = useState<any>(null);
  const a = useAction();
  const load = useCallback(async () => { setD(await api(`/api/dossier?userId=${userId}`)); onChange?.(); }, [userId]);
  useEffect(() => { load().catch((e) => a.setErr(e.message)); }, [load]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Dossier du salarié" onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 50, overflowY: 'auto', padding: '24px 12px' }}>
      <div onClick={(e) => e.stopPropagation()} className="stack" style={{ maxWidth: 920, margin: '0 auto', background: 'var(--bg)', borderRadius: 20, padding: 20, gap: 18, border: '1px solid var(--line2)' }}>
        <div className="row between">
          <div>
            <h1 style={{ fontSize: 34 }}>{d ? `Dossier de ${d.person.name}` : 'Dossier'}</h1>
            {d && <div className="soft">{d.person.poste || 'Poste non indiqué'} · {d.person.contract === 'interim' ? 'intérim' : `${d.person.weekly_hours} h / semaine`}{d.person.hire_date ? ` · embauche le ${fdate(d.person.hire_date)}` : ''}</div>}
          </div>
          <button className="btn" onClick={onClose}>Fermer</button>
        </div>
        {!d ? <p className="mute">{a.err || 'Chargement…'}</p> : (
          <>
            <Checklist d={d} reload={load} />
            <Dpae d={d} reload={load} />
            <Contracts d={d} reload={load} />
            <Documents d={d} reload={load} />
            {d.views?.length > 0 && (
              <div className="card stack small" style={{ gap: 4 }}>
                <b>Dernières consultations de ce dossier</b>
                {d.views.map((v: any, i: number) => <div key={i} className="soft">{new Date(v.at).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} · {v.by || '—'} · {v.kind === 'document' ? `document « ${v.detail} »` : v.kind === 'contrat' ? `contrat « ${v.detail} »` : 'dossier ouvert'}</div>)}
                <div className="mute">Chaque ouverture est notée : le salarié peut demander qui a consulté son dossier.</div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Checklist({ d, reload }: any) {
  const a = useAction();
  const done = d.checklist.filter((x: any) => x.done).length;
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="row between"><h3>Embauche : {done} étape{done > 1 ? 's' : ''} sur {d.checklist.length}</h3>{done === d.checklist.length && <span className="pill gold">Dossier complet</span>}</div>
      {d.checklist.map((x: any) => (
        <div key={x.key} className="row between" style={{ borderTop: '1px solid #2b2519', paddingTop: 8 }}>
          <div className="row" style={{ gap: 10 }}>
            {x.manual
              ? <input type="checkbox" aria-label={x.label} checked={x.done} disabled={a.busy} style={{ width: 22, height: 22 }}
                  onChange={(e) => a.run(async () => { await api('/api/dossier', { action: 'check', userId: d.person.id, key: x.key, done: e.target.checked }); await reload(); })} />
              : <span aria-hidden="true" style={{ width: 22, textAlign: 'center', color: x.done ? 'var(--plus)' : 'var(--mute)', fontWeight: 700 }}>{x.done ? '✓' : '○'}</span>}
            <div>
              <div style={{ color: x.done ? 'inherit' : 'var(--soft)' }}>{x.label}</div>
              {x.detail && <div className="small" style={{ color: /retard/.test(x.detail) ? 'var(--minus)' : 'var(--mute)' }}>{x.detail}</div>}
            </div>
          </div>
          {x.doc && !x.done && <span className="mute small">à déposer dans Documents</span>}
        </div>
      ))}
      <div className="err" role="alert">{a.err}</div>
      <div className="mute small">Les documents cochés automatiquement sont ceux déposés plus bas, par vous ou par le salarié depuis son appli.</div>
    </div>
  );
}

function Dpae({ d, reload }: any) {
  const p = d.person, L = d.org.legal || {};
  const [date, setDate] = useState(today());
  const [ref, setRef] = useState('');
  const a = useAction();
  const item = d.checklist.find((x: any) => x.key === 'dpae');
  const row = (label: string, value: string | undefined | null, hint?: string) => (
    <div className="row between small" style={{ borderTop: '1px solid #2b2519', padding: '6px 0' }}>
      <span className="soft">{label}</span><span style={{ textAlign: 'right' }}>{value || <span className="mute">{hint || 'à avoir sous la main'}</span>}</span>
    </div>
  );
  return (
    <div className="card stack" style={{ gap: 10, border: `1px solid ${item.done ? 'var(--line2)' : /retard/.test(item.detail) ? 'var(--minus)' : 'var(--gold)'}` }}>
      <h3>DPAE (déclaration préalable à l'embauche)</h3>
      {item.done ? (
        <div className="row between">
          <span style={{ color: 'var(--plus)' }}>✓ {item.detail}</span>
          <button className="btn small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/dossier', { action: 'dpae', userId: p.id, clear: true }); await reload(); })}>Corriger</button>
        </div>
      ) : (
        <>
          <div className="soft small">Obligatoire pour toute embauche, même un extra d'un jour : elle s'envoie à l'URSSAF <b>avant que la personne commence à travailler</b>, et au plus tôt 8 jours avant. C'est gratuit, en ligne. {item.detail}</div>
          <div>
            <div className="mute small" style={{ marginBottom: 4 }}>Ce qu'on vous demandera :</div>
            {row('Raison sociale', L.company, 'à remplir dans Réglages')}
            {row('SIRET', L.siret, 'à remplir dans Réglages')}
            {row('Code NAF', L.naf, 'à remplir dans Réglages')}
            {row('Nom et prénom du salarié', p.name)}
            {row('Date et heure d’embauche', p.hire_date ? fdate(p.hire_date) : null, 'à indiquer dans la fiche')}
            {row('Type de contrat', p.contract === 'interim' ? 'Intérim : la DPAE est faite par l’agence' : null, 'CDI, CDD (avec date de fin)…')}
            {row('Date et lieu de naissance, sexe', null)}
            {row('Numéro de sécurité sociale', null, 'à demander au salarié')}
          </div>
          <div className="row"><a className="btn gold" href={DPAE_URL} target="_blank" rel="noopener noreferrer">Faire la DPAE sur net-entreprises.fr</a></div>
          <form className="row" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api('/api/dossier', { action: 'dpae', userId: p.id, date, ref }); await reload(); }); }}>
            <label className="field" htmlFor="dp-d" style={{ maxWidth: 180 }}>Envoyée le<input id="dp-d" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label className="field" htmlFor="dp-r" style={{ flex: '1 1 200px' }}>N° de récépissé (facultatif)<input id="dp-r" className="input" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={60} /></label>
            <button className="btn" disabled={a.busy} style={{ alignSelf: 'end' }}>C'est fait</button>
          </form>
          <div className="mute small">Relève ne transmet pas la DPAE à votre place : il vous rappelle le délai, vous dit quoi préparer et garde la trace de l'envoi. Le numéro de sécurité sociale n'est pas stocké dans Relève.</div>
        </>
      )}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

function Contracts({ d, reload }: any) {
  const [creating, setCreating] = useState(false);
  const list = d.contracts;
  const current = list.find((c: any) => c.status === 'draft');
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <div className="row between">
        <h3>Contrat de travail</h3>
        {!current && !creating && <button className="btn gold small" onClick={() => setCreating(true)}>Préparer un contrat</button>}
      </div>
      {creating && <NewContract d={d} done={async () => { setCreating(false); await reload(); }} cancel={() => setCreating(false)} />}
      {current && <Draft c={current} d={d} reload={reload} />}
      {list.filter((c: any) => c.status !== 'draft').map((c: any) => (
        <div key={c.id} className="row between" style={{ borderTop: '1px solid #2b2519', paddingTop: 8 }}>
          <div>
            <b>{c.title}</b>
            <div className="small" style={{ color: c.status === 'signed' ? 'var(--plus)' : 'var(--gold2)' }}>
              {c.status === 'signed' ? `Signé par ${c.employee_name} le ${fdate(c.employee_signed_at)}` : `Envoyé le ${fdate(c.sent_at)} : en attente de la signature du salarié`}
            </div>
          </div>
          <div className="row">
            <a className="btn small" href={`/contrat/${c.id}`} target="_blank" rel="noopener">Voir / imprimer</a>
            {c.status === 'sent' && <CancelBtn id={c.id} reload={reload} />}
          </div>
        </div>
      ))}
      {!list.length && !creating && <div className="mute small">Aucun contrat préparé dans Relève. Vous pouvez aussi déposer un contrat déjà signé dans Documents.</div>}
    </div>
  );
}

function CancelBtn({ id, reload, label = 'Annuler l’envoi' }: any) {
  const a = useAction();
  return <button className="btn small danger" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/dossier', { action: 'contract-cancel', id }); await reload(); })}>{label}</button>;
}

function NewContract({ d, done, cancel }: any) {
  const p = d.person;
  const [f, setF] = useState<any>({ kind: p.contract === 'interim' ? 'cdd' : 'cdi', poste: p.poste || '', start: p.hire_date || today(), end: '', weeklyHours: String(p.weekly_hours).replace('.', ','), hourly: '', trial: '', motif: '', place: '', schedule: '' });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const a = useAction();
  const needsEnd = f.kind !== 'cdi';
  return (
    <form className="card line stack" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api('/api/dossier', { action: 'contract-create', userId: p.id, kind: f.kind, fields: f }); await done(); }); }}>
      <label className="field" htmlFor="ct-k">Type de contrat
        <select id="ct-k" className="input" value={f.kind} onChange={set('kind')}>
          {Object.entries(d.contractKinds).map(([k, l]) => <option key={k} value={k}>{l as string}</option>)}
        </select>
      </label>
      <div className="grid2">
        <label className="field" htmlFor="ct-p">Poste<input id="ct-p" className="input" value={f.poste} onChange={set('poste')} maxLength={60} required /></label>
        <label className="field" htmlFor="ct-h">Heures par semaine<input id="ct-h" className="input" inputMode="decimal" value={f.weeklyHours} onChange={set('weeklyHours')} required /></label>
        <label className="field" htmlFor="ct-s">Date de début<input id="ct-s" className="input" type="date" value={f.start} onChange={set('start')} required /></label>
        <label className="field" htmlFor="ct-e">Date de fin{needsEnd ? '' : ' (aucune pour un CDI)'}<input id="ct-e" className="input" type="date" value={f.end} onChange={set('end')} disabled={!needsEnd} required={f.kind === 'cdd' || f.kind === 'saisonnier'} /></label>
        <label className="field" htmlFor="ct-w">Salaire brut horaire (€)<input id="ct-w" className="input" inputMode="decimal" value={f.hourly} onChange={set('hourly')} placeholder="Ex. 12,50" /></label>
        <label className="field" htmlFor="ct-t">Période d'essai (facultatif)<input id="ct-t" className="input" value={f.trial} onChange={set('trial')} placeholder="Ex. 2 mois" maxLength={60} /></label>
      </div>
      {f.kind === 'cdd' && <label className="field" htmlFor="ct-m">Motif du CDD (obligatoire dans le contrat)<input id="ct-m" className="input" value={f.motif} onChange={set('motif')} placeholder="Ex. remplacement de Mme X, en congé maternité" maxLength={300} /></label>}
      {f.kind === 'saisonnier' && <label className="field" htmlFor="ct-m">Saison<input id="ct-m" className="input" value={f.motif} onChange={set('motif')} placeholder="Ex. été 2027" maxLength={300} /></label>}
      {f.kind === 'extra' && <label className="field" htmlFor="ct-x">Dates et horaires de l'extra<input id="ct-x" className="input" value={f.schedule} onChange={set('schedule')} placeholder="Ex. samedi 3 avril, 18 h – 1 h (mariage)" maxLength={300} /></label>}
      <div className="mute small">Relève prépare le texte à partir de ces informations et des informations légales saisies dans Réglages. Vous pourrez le relire et le modifier avant de l'envoyer.</div>
      <div className="err" role="alert">{a.err}</div>
      <div className="row"><button className="btn gold" disabled={a.busy}>Préparer le texte</button><button type="button" className="btn" onClick={cancel}>Annuler</button></div>
    </form>
  );
}

function Draft({ c, d, reload }: any) {
  const [body, setBody] = useState(c.body);
  const [name, setName] = useState(d.org.legal?.signer || '');
  const [sig, setSig] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const a = useAction();
  const dirty = body !== c.body;
  return (
    <div className="card line stack" style={{ gap: 10 }}>
      <div className="row between"><b>{c.title} · brouillon</b><CancelBtn id={c.id} reload={reload} label="Supprimer le brouillon" /></div>
      <div className="small" style={{ color: 'var(--gold2)' }}>Modèle indicatif : relisez-le, complétez les passages entre crochets [ ] et faites-le valider par votre comptable ou un avocat avant la première utilisation.</div>
      <textarea className="input" aria-label="Texte du contrat" value={body} onChange={(e) => { setBody(e.target.value); setSaved(false); }}
        style={{ minHeight: 380, fontFamily: 'var(--body)', lineHeight: 1.5, whiteSpace: 'pre-wrap', padding: 14 }} />
      <div className="row">
        <button className="btn small" disabled={a.busy || !dirty} onClick={() => a.run(async () => { await api('/api/dossier', { action: 'contract-update', id: c.id, body }); setSaved(true); await reload(); })}>Enregistrer le texte</button>
        {saved && <span className="note">Enregistré.</span>}
      </div>
      <div className="stack" style={{ gap: 8, borderTop: '1px solid #2b2519', paddingTop: 10 }}>
        <b>Signer pour l'employeur et envoyer à {d.person.name.split(' ')[0]}</b>
        <label className="field" htmlFor="ct-n">Votre nom et votre fonction<input id="ct-n" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. Karim Benali, directeur" maxLength={80} /></label>
        <SignaturePad onChange={setSig} />
        <div className="err" role="alert">{a.err}</div>
        <button className="btn gold" disabled={a.busy || dirty || !sig} onClick={() => a.run(async () => { await api('/api/dossier', { action: 'contract-send', id: c.id, name, signature: sig }); await reload(); })}>
          {dirty ? 'Enregistrez le texte avant de signer' : 'Signer et envoyer au salarié'}
        </button>
        <div className="mute small">Le salarié reçoit une notification, lit le contrat dans son appli et le signe avec le doigt. Signature électronique simple : Relève garde la date, l'heure, l'adresse IP et une empreinte du texte, qui prouve qu'il n'a pas été modifié après l'envoi.</div>
      </div>
    </div>
  );
}

function Documents({ d, reload }: any) {
  const [kind, setKind] = useState('contrat');
  const a = useAction();
  const [confirm, setConfirm] = useState<string | null>(null);
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    a.run(async () => { const r = await readFileForUpload(file); await api('/api/dossier', { action: 'upload', userId: d.person.id, kind, ...r }); await reload(); });
  };
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h3>Documents</h3>
      <div className="row">
        <select className="input" aria-label="Type de document" value={kind} onChange={(e) => setKind(e.target.value)} style={{ maxWidth: 300 }}>
          {Object.entries(d.docKinds).map(([k, l]) => <option key={k} value={k}>{l as string}</option>)}
        </select>
        <label className="btn gold" style={{ cursor: 'pointer' }}>{a.busy ? 'Envoi…' : 'Ajouter un fichier'}<input type="file" accept="application/pdf,image/*" onChange={pick} hidden /></label>
      </div>
      <div className="err" role="alert">{a.err}</div>
      {d.docs.length === 0 && <div className="mute small">Aucun document pour l'instant. Le salarié peut aussi déposer sa pièce d'identité, son RIB et son attestation de sécurité sociale depuis son appli.</div>}
      {d.docs.map((x: any) => (
        <div key={x.id} className="row between" style={{ borderTop: '1px solid #2b2519', paddingTop: 8 }}>
          <div><b>{x.name}</b><div className="mute small">{d.docKinds[x.kind] || x.kind} · {sizeText(x.size)} · ajouté le {dayMonth(String(x.created_at).slice(0, 10))}{x.uploaded_by === d.person.id ? ' par le salarié' : ''}</div></div>
          <div className="row">
            <a className="btn small" href={`/api/dossier?view=file&id=${x.id}`} target="_blank" rel="noopener">Ouvrir</a>
            {confirm === x.id
              ? <><button className="btn small danger" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/dossier', { action: 'delete-doc', id: x.id }); setConfirm(null); await reload(); })}>Supprimer</button><button className="btn small" onClick={() => setConfirm(null)}>Annuler</button></>
              : <button className="btn small" onClick={() => setConfirm(x.id)}>Supprimer</button>}
          </div>
        </div>
      ))}
      <div className="mute small">Ces documents sont visibles par la direction et par le salarié concerné, jamais par les autres employés ni par les managers.</div>
    </div>
  );
}
