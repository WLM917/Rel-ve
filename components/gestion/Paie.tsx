'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, useAction } from '../ui';

const label = (m: string) => new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-15T12:00:00Z`));

/** Export vers Silae : le fichier des variables du mois (format standard Silae), les codes du dossier Silae et les matricules. */
export function PaySilae() {
  const prev = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 15)).toISOString().slice(0, 7);
  const [month, setMonth] = useState(prev);
  const [d, setD] = useState<any>(null);
  const [open, setOpen] = useState<'' | 'codes' | 'ids'>('');
  const a = useAction();
  const load = useCallback(async () => setD(await api(`/api/manager?view=payroll&month=${month}`)), [month]);
  useEffect(() => { load().catch((e) => a.setErr(e.message)); }, [load]);
  if (!d) return <div className="card"><p className="mute small">{a.err || 'Chargement de l’export vers la paie…'}</p></div>;
  const mapped = Object.keys(d.codes.hs).length + Object.keys(d.codes.abs).length + Object.keys(d.codes.ev).length;
  const noId = d.people.filter((p: any) => !p.payroll_id).length;
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div>
          <h2 style={{ font: '400 26px var(--title)', color: 'var(--gold2)', margin: 0 }}>Export vers Silae</h2>
          <div className="mute small">Les heures sup, heures de nuit, jours fériés et absences du mois, dans le fichier que Silae sait lire. Plus de ressaisie pour le gestionnaire de paie.</div>
        </div>
        <label className="field" style={{ maxWidth: 200 }}>Mois<input className="input" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
      </div>
      {mapped === 0 ? (
        <div className="card line small" style={{ borderColor: 'var(--gold2)' }}>À faire une fois : renseignez les codes de votre dossier Silae et les matricules de l’équipe (ci-dessous). Votre gestionnaire de paie vous les donne.</div>
      ) : (
        <div className="stack small" style={{ gap: 4 }}>
          <div>{label(month)[0].toUpperCase() + label(month).slice(1)} : <b>{d.preview.lines}</b> ligne{d.preview.lines > 1 ? 's' : ''} dans le fichier.</div>
          {d.preview.missing.length > 0 && <div style={{ color: 'var(--warn)' }}>Sans matricule, donc pas dans le fichier : {d.preview.missing.join(', ')}.</div>}
          {d.preview.unmapped.length > 0 && <div style={{ color: 'var(--warn)' }}>Pas de code Silae pour : {d.preview.unmapped.join(', ')} (ces éléments ne sont pas envoyés).</div>}
          {!d.preview.missing.length && !d.preview.unmapped.length && d.preview.lines > 0 && <div style={{ color: 'var(--ok)' }}>Tout est prêt.</div>}
        </div>
      )}
      <div className="row" style={{ gap: 8 }}>
        <a className={mapped ? 'btn gold' : 'btn'} href={`/api/manager/export?month=${month}&format=silae`} download>Télécharger le fichier Silae</a>
        <button type="button" className="btn small" onClick={() => setOpen(open === 'codes' ? '' : 'codes')}>{open === 'codes' ? 'Fermer les codes' : `Codes Silae (${mapped})`}</button>
        <button type="button" className="btn small" onClick={() => setOpen(open === 'ids' ? '' : 'ids')}>{open === 'ids' ? 'Fermer les matricules' : `Matricules${noId ? ` (${noId} à remplir)` : ''}`}</button>
      </div>
      <div className="mute small">Dans Silae : Traitement du mois → Import de données variables → type d’import « Import SILAE ». Une semaine à cheval sur deux mois compte dans le mois où elle se termine.</div>
      {open === 'codes' && <Codes d={d} reload={load} />}
      {open === 'ids' && <Ids d={d} reload={load} />}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

function Codes({ d, reload }: { d: any; reload: () => Promise<void> }) {
  const [c, setC] = useState<any>(() => ({ hs: { ...d.codes.hs }, ev: { ...d.codes.ev }, abs: { ...d.codes.abs }, decimal: d.codes.decimal }));
  const [saved, setSaved] = useState(false);
  const a = useAction();
  const set = (group: 'hs' | 'ev' | 'abs', k: string, v: string) => { setSaved(false); setC({ ...c, [group]: { ...c[group], [k]: v.replace(/^(HS|EV|AB)-/i, '').replace(/[;\s"]/g, '') } }); };
  // Seulement des exemples vus dans des dossiers Silae courants : chaque dossier a les siens.
  const EX: Record<string, string> = { over25: 'HS25', CP: '300', RTT: '310' };
  const row = (group: 'hs' | 'ev' | 'abs', k: string, text: string, prefix: string, extra?: string) => (
    <label key={group + k} className="row between" style={{ gap: 8, padding: '6px 0', borderTop: '1px solid var(--line)', flexWrap: 'nowrap' }}>
      <span className="small">{text}{extra && <span className="mute"> · {extra}</span>}</span>
      <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}><span className="mute small">{prefix}-</span>
        <input className="input" style={{ width: 130, minHeight: 38 }} disabled={!d.canCodes} value={c[group][k] || ''} placeholder={EX[k] ? `ex. ${EX[k]}` : 'code'} maxLength={40} onChange={(e) => set(group, k, e.target.value)} /></span>
    </label>
  );
  return (
    <div className="card line stack" style={{ gap: 8 }}>
      <div className="soft small">Les codes sont propres à votre dossier Silae : demandez-les à votre gestionnaire de paie (Silae → « Saisie des heures » pour les heures, « Saisie des éléments variables » pour les variables, référentiel des absences pour les absences). Les exemples en gris ne sont que des exemples. Un élément sans code n’est pas envoyé.</div>
      <b className="small">Heures (HS-)</b>
      <div>{d.hours.map((h: any) => row('hs', h.key, h.label, 'HS', h.key === 'worked' ? 'facultatif' : undefined))}</div>
      <b className="small">Éléments variables (EV-)</b>
      <div>{d.vars.map((h: any) => row('ev', h.key, h.label, 'EV', 'facultatif'))}</div>
      <b className="small">Absences (AB-)</b>
      <div>{d.absences.map((x: any) => row('abs', x.code, `${x.label}${x.label !== x.code ? ` (${x.code})` : ''}`, 'AB', x.used ? 'déjà utilisée' : undefined))}</div>
      <div className="row" style={{ gap: 8 }}>
        <span className="small soft">Nombres avec</span>
        <div className="chips">
          <button type="button" className="chip" disabled={!d.canCodes} aria-pressed={c.decimal === '.'} onClick={() => { setC({ ...c, decimal: '.' }); setSaved(false); }}>un point (7.50)</button>
          <button type="button" className="chip" disabled={!d.canCodes} aria-pressed={c.decimal === ','} onClick={() => { setC({ ...c, decimal: ',' }); setSaved(false); }}>une virgule (7,50)</button>
        </div>
      </div>
      {d.canCodes ? (
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn gold small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/manager', { action: 'payroll-codes-save', silae: c }); setSaved(true); await reload(); })}>Enregistrer les codes</button>
          {saved && <span className="note small">Enregistré.</span>}
        </div>
      ) : <div className="mute small">La direction ou la comptabilité règle les codes.</div>}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

function Ids({ d, reload }: { d: any; reload: () => Promise<void> }) {
  const [ids, setIds] = useState<Record<string, string>>(() => Object.fromEntries(d.people.map((p: any) => [p.id, p.payroll_id || ''])));
  const [saved, setSaved] = useState('');
  const a = useAction();
  return (
    <div className="card line stack" style={{ gap: 8 }}>
      <div className="soft small">Le matricule de chaque personne, tel qu’il est dans Silae (sur le bulletin de paie, à côté du nom). Sans matricule, la personne n’est pas dans le fichier.</div>
      <div className="stack" style={{ gap: 0 }}>
        {d.people.map((p: any) => (
          <label key={p.id} className="row between" style={{ gap: 8, padding: '6px 0', borderTop: '1px solid var(--line)', flexWrap: 'nowrap' }}>
            <span className="small"><b>{p.name}</b> <span className="mute">· {p.poste || '—'}</span></span>
            <input className="input" style={{ width: 140, minHeight: 38 }} value={ids[p.id] || ''} maxLength={30} placeholder="Matricule" onChange={(e) => { setSaved(''); setIds({ ...ids, [p.id]: e.target.value.replace(/[;"\s]/g, '') }); }} />
          </label>
        ))}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn gold small" disabled={a.busy} onClick={() => a.run(async () => { const r = await api('/api/manager', { action: 'payroll-ids-save', ids }); setSaved(`${r.saved} matricule${r.saved > 1 ? 's' : ''} enregistré${r.saved > 1 ? 's' : ''}.`); await reload(); })}>Enregistrer les matricules</button>
        {saved && <span className="note small">{saved}</span>}
      </div>
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}
