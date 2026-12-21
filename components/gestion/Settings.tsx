'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, CopyButton, logout, useAction } from '../ui';

export function Settings() {
  const [org, setOrg] = useState<any>(null);
  const [origin, setOrigin] = useState('');
  const a = useAction();
  const load = useCallback(async () => setOrg((await api('/api/manager?view=settings')).org), []);
  useEffect(() => { setOrigin(window.location.origin); load().catch((e) => a.setErr(e.message)); }, [load]);
  if (!org) return <p className="mute">{a.err || 'Chargement…'}</p>;
  return <SettingsForm key={org.kiosk_token + org.name} org={org} origin={origin} reload={load} />;
}

function SettingsForm({ org, origin, reload }: any) {
  const [name, setName] = useState(org.name);
  const [kind, setKind] = useState(org.kind);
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
        await api('/api/manager', { action: 'settings', name, kind, presets, minDepart: org.min_depart, minRecouche: org.min_recouche, workMinutes: org.work_minutes, housekeepingPoste: org.housekeeping_poste });
        setSaved(true); setTimeout(() => setSaved(false), 2500);
      }); }}>
        <h3>L'établissement</h3>
        <div className="grid2">
          <label className="field" htmlFor="st-n">Nom<input id="st-n" className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} /></label>
          <label className="field" htmlFor="st-k">Activité<input id="st-k" className="input" value={kind} onChange={(e) => setKind(e.target.value)} maxLength={30} /></label>
        </div>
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

      <div><button className="btn" onClick={logout}>Se déconnecter</button></div>
    </div>
  );
}
