'use client';
import { useCallback, useEffect, useState } from 'react';
import { dayMonth, today } from '@/lib/util';
import { api, CopyButton, useAction } from '../ui';

const POSTES = ['Réception', 'Étages', 'Restaurant', 'Cuisine', 'Bar', 'Plonge', 'Maintenance'];
const blank = { name: '', poste: '', contract: 'salarie', missionStart: today(), missionEnd: '', weeklyHours: 35 };

export function Team() {
  const [list, setList] = useState<any[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState('');
  const [origin, setOrigin] = useState('');
  const a = useAction();
  const load = useCallback(async () => setList((await api('/api/manager?view=team')).team), []);
  useEffect(() => { setOrigin(window.location.origin); load().catch((e) => a.setErr(e.message)); }, [load]);

  if (!list) return <p className="mute">{a.err || 'Chargement…'}</p>;
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row between">
        <h1>Mon équipe</h1>
        {!adding && <button className="btn gold" onClick={() => setAdding(true)}>Ajouter une personne</button>}
      </div>
      <div className="soft">Chaque personne reçoit un lien pour créer son accès, et un code à 4 chiffres pour la badgeuse. Envoyez-lui le lien par SMS ou WhatsApp.</div>
      {adding && (
        <PersonForm initial={blank} title="Nouvelle personne" onCancel={() => setAdding(false)}
          onSave={async (f: any) => { const r = await api('/api/manager', { action: 'employee-add', ...f }); setAdding(false); setFresh(r.id); await load(); }} />
      )}
      {list.length === 0 && !adding && <div className="card mute">Personne pour l'instant.</div>}
      <div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {list.map((p) => <Person key={p.id} p={p} origin={origin} fresh={p.id === fresh} reload={load} />)}
      </div>
    </div>
  );
}

function Person({ p, origin, fresh, reload }: any) {
  const [edit, setEdit] = useState(false);
  const [confirm, setConfirm] = useState<'' | 'reset' | 'remove'>('');
  const a = useAction();
  const link = p.invite_token ? `${origin}/invitation/${p.invite_token}` : '';
  if (edit) {
    return (
      <PersonForm title={`Modifier ${p.name}`} onCancel={() => setEdit(false)}
        initial={{ name: p.name, poste: p.poste, contract: p.contract, missionStart: p.mission_start || today(), missionEnd: p.mission_end || '', weeklyHours: Number(p.weekly_hours) }}
        onSave={async (f: any) => { await api('/api/manager', { action: 'employee-update', id: p.id, ...f }); setEdit(false); await reload(); }} />
    );
  }
  const act = (action: string) => a.run(async () => { await api('/api/manager', { action, id: p.id }); setConfirm(''); await reload(); });
  return (
    <div className={`card stack${fresh ? ' line' : ''}`} style={{ gap: 10, borderColor: fresh ? 'var(--gold)' : undefined }}>
      <div className="row between" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <div><h3>{p.name}</h3><div className="mute small">{p.poste || 'Poste non indiqué'} · {Number(p.weekly_hours)} h par semaine</div></div>
        {p.contract === 'interim' ? <span className="pill gold">Intérim</span> : <span className="pill">Salarié</span>}
      </div>
      {p.contract === 'interim' && <div className="soft small">Mission du {dayMonth(p.mission_start)} au {dayMonth(p.mission_end)}</div>}
      <div className="row between">
        <span className="soft">Code badgeuse</span>
        <b style={{ font: '400 24px var(--title)', letterSpacing: 4, color: 'var(--gold2)' }}>{p.badge_pin}</b>
      </div>
      {p.activated ? <div className="small" style={{ color: 'var(--ok)' }}>Accès créé</div> : (
        <div className="stack" style={{ gap: 8 }}>
          <div className="small warn">Pas encore connecté : envoyez-lui son lien.</div>
          <div className="row">
            <CopyButton text={link} label="Copier le lien" className="btn gold small" />
            <button className="btn small" onClick={async () => {
              const text = `Bonjour ${p.name.split(' ')[0]}, voici ton lien pour voir ton planning : ${link}`;
              if (navigator.share) { try { await navigator.share({ text }); } catch { /* annulé */ } }
              else { try { await navigator.clipboard.writeText(text); } catch { window.prompt('Copiez ce message :', text); } }
            }}>Partager</button>
          </div>
        </div>
      )}
      <div className="row">
        <button className="btn small" onClick={() => setEdit(true)}>Modifier</button>
        <button className="btn small" onClick={() => setConfirm('reset')}>Nouveau lien</button>
        <button className="btn small danger" onClick={() => setConfirm('remove')}>Retirer</button>
      </div>
      {confirm && (
        <div className="card line stack" style={{ gap: 8 }}>
          <div className="soft small">{confirm === 'reset'
            ? "Son ancien mot de passe ne marchera plus. Il devra recréer son accès avec le nouveau lien."
            : 'Cette personne disparaît du planning à partir d’aujourd’hui et ne peut plus se connecter.'}</div>
          <div className="row">
            <button className="btn small danger" disabled={a.busy} onClick={() => act(confirm === 'reset' ? 'employee-reset' : 'employee-remove')}>Confirmer</button>
            <button className="btn small" onClick={() => setConfirm('')}>Annuler</button>
          </div>
        </div>
      )}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

function PersonForm({ initial, title, onSave, onCancel }: any) {
  const [f, setF] = useState(initial);
  const a = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const id = (k: string) => `pf-${k}-${title.length}`;
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); a.run(() => onSave({ ...f, weeklyHours: Number(f.weeklyHours) })); }}>
      <h3>{title}</h3>
      <div className="grid2">
        <label className="field" htmlFor={id('n')}>Prénom et nom<input id={id('n')} className="input" value={f.name} onChange={set('name')} required maxLength={80} /></label>
        <label className="field" htmlFor={id('p')}>Poste
          <input id={id('p')} className="input" list="postes" value={f.poste} onChange={set('poste')} maxLength={40} placeholder="Réception, Étages…" />
        </label>
        <datalist id="postes">{POSTES.map((p) => <option key={p} value={p} />)}</datalist>
        <label className="field" htmlFor={id('h')}>Heures par semaine<input id={id('h')} className="input" type="number" min={0} max={60} step={0.5} value={f.weeklyHours} onChange={set('weeklyHours')} /></label>
      </div>
      <div className="chips">
        <button type="button" className="chip" aria-pressed={f.contract === 'salarie'} onClick={() => setF({ ...f, contract: 'salarie' })}>Salarié</button>
        <button type="button" className="chip" aria-pressed={f.contract === 'interim'} onClick={() => setF({ ...f, contract: 'interim' })}>Intérimaire</button>
      </div>
      {f.contract === 'interim' && (
        <div className="grid2">
          <label className="field" htmlFor={id('s')}>Début de mission<input id={id('s')} className="input" type="date" value={f.missionStart} onChange={set('missionStart')} required /></label>
          <label className="field" htmlFor={id('e')}>Fin de mission<input id={id('e')} className="input" type="date" value={f.missionEnd} onChange={set('missionEnd')} required /></label>
        </div>
      )}
      {f.contract === 'interim' && <div className="mute small">Son planning s'affiche jusqu'au dernier jour de mission, puis son accès se ferme tout seul.</div>}
      <div className="err" role="alert">{a.err}</div>
      <div className="row">
        <button className="btn gold" disabled={a.busy}>Enregistrer</button>
        <button type="button" className="btn" onClick={onCancel}>Annuler</button>
      </div>
    </form>
  );
}
