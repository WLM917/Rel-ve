'use client';
import { useCallback, useEffect, useState } from 'react';
import { dayMonth, fmtMin, longDay, shortDay, weekLabel } from '@/lib/util';
import { api, CopyButton, useAction, WeekNav } from '../ui';

const dec = (x: number) => (Math.round(x * 10) / 10).toString().replace('.', ',');

export function Effectif({ start, setStart, goTeam }: { start: string; setStart: (s: string) => void; goTeam: () => void }) {
  const [d, setD] = useState<any>(null);
  const [sel, setSel] = useState<string>('');
  const a = useAction();
  const load = useCallback(async () => setD(await api(`/api/manager?view=effectif&start=${start}`)), [start]);
  useEffect(() => { load().catch((e) => a.setErr(e.message)); }, [load]);
  if (!d) return <p className="mute">{a.err || 'Chargement…'}</p>;
  if (d.mode === 'covers') return <Covers d={d} start={start} setStart={setStart} goTeam={goTeam} load={load} />;

  const o = d.org;
  const poste = o.housekeeping_poste;
  const day = d.days.find((x: any) => x.day === sel) || d.days.find((x: any) => x.gap > 0) || d.days[0];
  const toFind = d.days.filter((x: any) => x.gap > 0).map((x: any) => `${shortDay(x.day)} : ${x.gap}`).join(', ');
  const message = `Bonjour,\n${o.name} cherche du renfort en ${poste.toLowerCase()} pour la semaine ${weekLabel(start)}.\nPersonnes à trouver par jour : ${toFind}.\nPouvez-vous nous dire qui est disponible ?\nMerci,\nLa direction`;

  const saveOcc = (x: any, field: string, v: string) => {
    const n = Math.max(0, Math.round(Number(v) || 0));
    if (n === x[field]) return;
    a.run(async () => { await api('/api/manager', { action: 'occupancy', day: x.day, departs: x.departs, recouches: x.recouches, [field]: n }); await load(); });
  };

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row between">
        <div>
          <h1>{!d.filled ? 'Effectif de la semaine' : d.gap ? `Il manque ${d.gap} ${d.gap > 1 ? 'journées' : 'journée'} de travail en ${poste.toLowerCase()}` : `${poste} : l'équipe est au complet`}</h1>
          <div className="soft" style={{ marginTop: 6 }}>{!d.filled ? 'Entrez les départs et les recouches prévus pour chaque jour.' : d.gap ? `Soit environ ${d.interimsNeeded} ${d.interimsNeeded > 1 ? 'intérimaires' : 'intérimaire'} à 5 jours.` : 'Personne ne manque cette semaine.'}</div>
        </div>
        <WeekNav start={start} onChange={setStart} />
      </div>

      <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
        <div className="card scroll" style={{ flex: '999 1 560px', padding: '8px 12px' }}>
          <table className="tbl">
            <thead><tr><th>Jour</th><th className="num">Départs</th><th className="num">Recouches</th><th className="num">Besoin</th><th className="num">Prévus</th><th className="num">Manque</th></tr></thead>
            <tbody>
              {d.days.map((x: any) => (
                <tr key={x.day} onClick={() => setSel(x.day)} style={{ cursor: 'pointer', background: x.day === day.day ? '#211c13' : undefined }}>
                  <td><b>{shortDay(x.day)}</b></td>
                  <td className="num"><input className="input mini" type="number" min={0} aria-label={`Départs ${longDay(x.day)}`} defaultValue={x.departs} key={'d' + x.day + x.departs} onBlur={(e) => saveOcc(x, 'departs', e.target.value)} /></td>
                  <td className="num"><input className="input mini" type="number" min={0} aria-label={`Recouches ${longDay(x.day)}`} defaultValue={x.recouches} key={'r' + x.day + x.recouches} onBlur={(e) => saveOcc(x, 'recouches', e.target.value)} /></td>
                  <td className="num">{x.need}</td>
                  <td className="num">{x.planned}</td>
                  <td className="num" style={{ fontWeight: 700, color: x.gap ? 'var(--warn)' : 'var(--ok)' }}>{x.gap ? `− ${x.gap}` : 'OK'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mute small" style={{ padding: '8px 4px' }}>Les « prévus » sont les personnes au poste « {poste} » qui ont un horaire ce jour-là dans le planning.</div>
        </div>

        <div className="stack" style={{ flex: '1 1 300px' }}>
          <div className="card goldcard stack" style={{ gap: 8 }}>
            <h2>{longDay(day.day)}</h2>
            <div className="row between"><span>{day.departs} départs × {o.min_depart} min</span><b>{day.departs * o.min_depart} min</b></div>
            <div className="row between"><span>{day.recouches} recouches × {o.min_recouche} min</span><b>{day.recouches * o.min_recouche} min</b></div>
            <div className="row between"><span>÷ {fmtMin(o.work_minutes)} de travail par personne</span><b>{dec(day.raw)}</b></div>
            <div className="card" style={{ background: 'var(--dark)', color: 'var(--gold2)', padding: '10px 14px', fontWeight: 600 }}>
              {day.need ? `Il faut ${day.need} ${day.need > 1 ? 'personnes' : 'personne'}, ${day.planned} ${day.planned > 1 ? 'sont prévues' : 'est prévue'}${day.gap ? ` : il en manque ${day.gap}.` : '.'}` : 'Aucune chambre à faire ce jour-là.'}
            </div>
            {day.names.length > 0 && <div className="small">Prévues : {day.names.join(', ')}</div>}
          </div>
          <Reglages org={o} reload={load} />
        </div>
      </div>

      {d.gap > 0 && (
        <div className="card line stack">
          <div className="row between">
            <h3>Demander un renfort à votre agence d'intérim</h3>
            <div className="row"><CopyButton text={message} label="Copier le message" className="btn gold small" /><button className="btn small" onClick={goTeam}>Ajouter un intérimaire</button></div>
          </div>
          <div className="soft" style={{ whiteSpace: 'pre-line', background: 'var(--bg)', borderRadius: 12, padding: 14 }}>{message}</div>
        </div>
      )}

      {d.interims.length > 0 && (
        <div className="card stack">
          <h3>Intérimaires en mission</h3>
          {d.interims.map((i: any) => (
            <div key={i.name + i.mission_start} className="row between" style={{ borderTop: '1px solid #2b2519', paddingTop: 10 }}>
              <span><b>{i.name}</b> <span className="mute">· {i.poste || 'poste non indiqué'}</span></span>
              <span className="soft">du {dayMonth(i.mission_start)} au {dayMonth(i.mission_end)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

function Reglages({ org, reload }: any) {
  const [f, setF] = useState({ minDepart: org.min_depart, minRecouche: org.min_recouche, hours: org.work_minutes / 60, poste: org.housekeeping_poste });
  const a = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="card stack" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); a.run(async () => {
      await api('/api/manager', { action: 'effectif-settings', minDepart: Number(f.minDepart), minRecouche: Number(f.minRecouche), workMinutes: Math.round(Number(f.hours) * 60), housekeepingPoste: f.poste });
      await reload();
    }); }}>
      <h3>Votre cadence</h3>
      <div className="grid2" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
        <label className="field" htmlFor="ef-d">Minutes par départ<input id="ef-d" className="input" type="number" min={5} max={180} value={f.minDepart} onChange={set('minDepart')} /></label>
        <label className="field" htmlFor="ef-r">Minutes par recouche<input id="ef-r" className="input" type="number" min={5} max={180} value={f.minRecouche} onChange={set('minRecouche')} /></label>
        <label className="field" htmlFor="ef-h">Heures de travail par jour<input id="ef-h" className="input" type="number" min={1} max={12} step={0.25} value={f.hours} onChange={set('hours')} /></label>
        <label className="field" htmlFor="ef-p">Poste suivi<input id="ef-p" className="input" value={f.poste} onChange={set('poste')} maxLength={40} /></label>
      </div>
      <div className="err" role="alert">{a.err}</div>
      <button className="btn gold" disabled={a.busy}>Enregistrer la cadence</button>
    </form>
  );
}

/** Restaurant, café, bar, commerce… : l'effectif se calcule à partir des couverts (ou clients) prévus. */
function Covers({ d, start, setStart, goTeam, load }: any) {
  const [sel, setSel] = useState('');
  const a = useAction();
  const o = d.org, act = d.activity, unit = act.unit;
  const day = d.days.find((x: any) => x.day === sel) || d.days.find((x: any) => x.gap > 0) || d.days[0];
  const toFind = d.days.filter((x: any) => x.gap > 0).map((x: any) => `${shortDay(x.day)} : ${x.gap}`).join(', ');
  const message = `Bonjour,\n${o.name} cherche du renfort pour la semaine ${weekLabel(start)}.\nPersonnes à trouver par jour : ${toFind}.\nPouvez-vous nous dire qui est disponible ?\nMerci,\nLa direction`;
  const save = (x: any, v: string) => {
    const n = Math.max(0, Math.round(Number(v) || 0));
    if (n === x.covers) return;
    a.run(async () => { await api('/api/manager', { action: 'occupancy', day: x.day, covers: n }); await load(); });
  };
  const gapText = (n: number) => (n ? `− ${n}` : 'OK');
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row between">
        <div>
          <h1>{!d.filled ? 'Effectif de la semaine' : d.gap ? `Il manque ${d.gap} ${d.gap > 1 ? 'journées' : 'journée'} de travail` : "L'équipe est au complet"}</h1>
          <div className="soft" style={{ marginTop: 6 }}>{!d.filled ? `Entrez le nombre de ${unit} prévus chaque jour : Relève calcule combien de ${act.floor}${o.kitchen.length ? ` et de ${act.kitchen}` : ''} il faut.` : d.gap ? `Soit environ ${d.interimsNeeded} ${d.interimsNeeded > 1 ? 'renforts' : 'renfort'} à 5 jours.` : 'Personne ne manque cette semaine.'}</div>
        </div>
        <WeekNav start={start} onChange={setStart} />
      </div>
      <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
        <div className="card scroll" style={{ flex: '999 1 560px', padding: '8px 12px' }}>
          <table className="tbl">
            <thead><tr><th>Jour</th><th className="num">{unit[0].toUpperCase() + unit.slice(1)} prévus</th><th className="num">{act.floor.split(' ')[0]}</th>{o.kitchen.length > 0 && <th className="num">{act.kitchen}</th>}<th className="num">Manque</th></tr></thead>
            <tbody>
              {d.days.map((x: any) => (
                <tr key={x.day} onClick={() => setSel(x.day)} style={{ cursor: 'pointer', background: x.day === day.day ? '#211c13' : undefined }}>
                  <td><b>{shortDay(x.day)}</b></td>
                  <td className="num"><input className="input mini" type="number" min={0} aria-label={`${unit} ${longDay(x.day)}`} defaultValue={x.covers} key={'c' + x.day + x.covers} onBlur={(e) => save(x, e.target.value)} /></td>
                  <td className="num">{x.floorNames.length} / {x.needFloor}</td>
                  {o.kitchen.length > 0 && <td className="num">{x.kitchenNames.length} / {x.needKitchen}</td>}
                  <td className="num" style={{ fontWeight: 700, color: x.gap ? 'var(--warn)' : 'var(--ok)' }}>{gapText(x.gap)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mute small" style={{ padding: '8px 4px' }}>« 3 / 4 » = 3 personnes prévues au planning pour 4 nécessaires. Postes comptés : {o.floor.join(', ')}{o.kitchen.length ? ` · ${o.kitchen.join(', ')}` : ''}.</div>
        </div>
        <div className="stack" style={{ flex: '1 1 300px' }}>
          <div className="card goldcard stack" style={{ gap: 8 }}>
            <h2>{longDay(day.day)}</h2>
            <div className="row between"><span>{day.covers} {unit} ÷ {o.covers_per_server} par personne</span><b>{day.needFloor} {sing(act.floor.split(' ')[0], day.needFloor)}</b></div>
            {o.kitchen.length > 0 && <div className="row between"><span>{day.covers} {unit} ÷ {o.covers_per_cook} par personne</span><b>{day.needKitchen} {sing(act.kitchen, day.needKitchen)}</b></div>}
            <div className="card" style={{ background: 'var(--dark)', color: 'var(--gold2)', padding: '10px 14px', fontWeight: 600 }}>
              {day.need ? `Il faut ${day.need} ${day.need > 1 ? 'personnes' : 'personne'}, ${day.planned} ${day.planned > 1 ? 'sont prévues' : 'est prévue'}${day.gap ? ` : il en manque ${day.gap}.` : '.'}` : `Aucun ${unit.slice(0, -1)} prévu ce jour-là.`}
            </div>
            {day.floorNames.length > 0 && <div className="small">{act.floor.split(' ')[0]} : {day.floorNames.join(', ')}</div>}
            {day.kitchenNames.length > 0 && <div className="small">{act.kitchen} : {day.kitchenNames.join(', ')}</div>}
          </div>
          <CoversSettings org={o} act={act} reload={load} />
        </div>
      </div>
      {d.gap > 0 && (
        <div className="card line stack">
          <div className="row between">
            <h3>Demander un renfort (agence d'intérim, extras)</h3>
            <div className="row"><CopyButton text={message} label="Copier le message" className="btn gold small" /><button className="btn small" onClick={goTeam}>Ajouter un renfort</button></div>
          </div>
          <div className="soft" style={{ whiteSpace: 'pre-line', background: 'var(--bg)', borderRadius: 12, padding: 14 }}>{message}</div>
        </div>
      )}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

function CoversSettings({ org, act, reload }: any) {
  const [f, setF] = useState({ cs: org.covers_per_server, ck: org.covers_per_cook, fp: org.floor.join(', '), kp: org.kitchen.join(', ') });
  const a = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="card stack" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); a.run(async () => {
      await api('/api/manager', { action: 'effectif-settings', mode: 'covers', coversPerServer: Number(f.cs), coversPerCook: Number(f.ck), floorPostes: f.fp, kitchenPostes: f.kp });
      await reload();
    }); }}>
      <h3>Votre cadence</h3>
      <div className="grid2" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
        <label className="field" htmlFor="cv-s">{act.unit[0].toUpperCase() + act.unit.slice(1)} pour 1 personne en {act.floor.split(' ')[0]}<input id="cv-s" className="input" type="number" min={1} max={500} value={f.cs} onChange={set('cs')} /></label>
        <label className="field" htmlFor="cv-k">{act.unit[0].toUpperCase() + act.unit.slice(1)} pour 1 personne en {act.kitchen || 'production'}<input id="cv-k" className="input" type="number" min={1} max={500} value={f.ck} onChange={set('ck')} /></label>
        <label className="field" htmlFor="cv-fp">Postes {act.floor.split(' ')[0]}<input id="cv-fp" className="input" value={f.fp} onChange={set('fp')} placeholder="Salle, Bar" /></label>
        <label className="field" htmlFor="cv-kp">Postes {act.kitchen || 'production'} (vide si aucun)<input id="cv-kp" className="input" value={f.kp} onChange={set('kp')} placeholder="Cuisine" /></label>
      </div>
      <div className="mute small">Mettez vos propres chiffres : combien de {act.unit} une personne peut servir dans la journée chez vous. Séparez les postes par des virgules.</div>
      <div className="err" role="alert">{a.err}</div>
      <button className="btn gold" disabled={a.busy}>Enregistrer la cadence</button>
    </form>
  );
}

// « 1 cuisinier », « 2 cuisiniers »
const sing = (word: string, n: number) => (n > 1 ? word : word.replace(/s$/, ''));
