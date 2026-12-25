'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { dayMonth, fmtMin, longDay, shortDay, weekLabel } from '@/lib/util';
import { api, CopyButton, useAction, WeekNav } from '../ui';

const dec = (x: number) => (Math.round(x * 10) / 10).toString().replace('.', ',');

export function Effectif({ start, setStart, goTeam }: { start: string; setStart: (s: string) => void; goTeam: () => void }) {
  const [d, setD] = useState<any>(null);
  const a = useAction();
  const load = useCallback(async () => setD(await api(`/api/manager?view=effectif&start=${start}`)), [start]);
  useEffect(() => { load().catch((e) => a.setErr(e.message)); }, [load]);
  if (!d) return <p className="mute">{a.err || 'Chargement…'}</p>;
  return (
    <div className="stack" style={{ gap: 28 }}>
      <Staffing s={d.staffing} start={start} setStart={setStart} reload={load} />
      {d.rooms && <Rooms d={d.rooms} start={start} goTeam={goTeam} load={load} />}
    </div>
  );
}

/** Hôtel : combien de femmes de chambre, d'après les départs et les recouches. */
function Rooms({ d, start, goTeam, load }: any) {
  const [sel, setSel] = useState<string>('');
  const a = useAction();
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
          <h2>{poste} : ce que demandent les chambres</h2>
          <div className="soft" style={{ marginTop: 6 }}>Une aide pour décider : tapez les départs et les recouches, Relève calcule combien il faudrait de personnes aux étages. C’est vous qui choisissez le nombre de personnes, en haut de la page.</div>
        </div>
      </div>

      <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
        <div className="card scroll" style={{ flex: '999 1 560px', padding: '8px 12px' }}>
          <table className="tbl">
            <thead><tr><th>Jour</th><th className="num">Départs</th><th className="num">Recouches</th><th className="num">Il faudrait</th><th className="num">Prévues</th></tr></thead>
            <tbody>
              {d.days.map((x: any) => (
                <tr key={x.day} onClick={() => setSel(x.day)} style={{ cursor: 'pointer', background: x.day === day.day ? '#211c13' : undefined }}>
                  <td><b>{shortDay(x.day)}</b></td>
                  <td className="num"><input className="input mini" type="number" min={0} aria-label={`Départs ${longDay(x.day)}`} defaultValue={x.departs} key={'d' + x.day + x.departs} onBlur={(e) => saveOcc(x, 'departs', e.target.value)} /></td>
                  <td className="num"><input className="input mini" type="number" min={0} aria-label={`Recouches ${longDay(x.day)}`} defaultValue={x.recouches} key={'r' + x.day + x.recouches} onBlur={(e) => saveOcc(x, 'recouches', e.target.value)} /></td>
                  <td className="num" style={{ fontWeight: 700, color: x.need > x.planned ? 'var(--warn)' : undefined }}>{x.minutes ? x.need : '—'}</td>
                  <td className="num">{x.planned}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mute small" style={{ padding: '8px 4px' }}>« Il faudrait » en orange : les chambres demandent plus de monde que prévu ce jour-là.</div>
        </div>

        <div className="stack" style={{ flex: '1 1 300px' }}>
          <div className="card goldcard stack" style={{ gap: 8 }}>
            <h2>{longDay(day.day)}</h2>
            <div className="row between"><span>{day.departs} départs × {o.min_depart} min</span><b>{day.departs * o.min_depart} min</b></div>
            <div className="row between"><span>{day.recouches} recouches × {o.min_recouche} min</span><b>{day.recouches * o.min_recouche} min</b></div>
            <div className="row between"><span>÷ {fmtMin(o.work_minutes)} de travail par personne</span><b>{dec(day.raw)}</b></div>
            <div className="card" style={{ background: 'var(--dark)', color: 'var(--gold2)', padding: '10px 14px', fontWeight: 600 }}>
              {day.need ? `D’après les chambres, il faudrait ${day.need} ${day.need > 1 ? 'personnes' : 'personne'} ; ${day.planned} ${day.planned > 1 ? 'sont prévues' : day.planned ? 'est prévue' : 'de prévue'}.` : 'Aucune chambre à faire ce jour-là.'}
            </div>
            {day.names.length > 0 && <div className="small">Prévues{day.service ? ` au service ${day.service.toLowerCase()}` : ''} : {day.names.join(', ')}</div>}
            {day.gap > 0 && <div className="small">{day.free.length ? `Libre et reposé ce jour-là : ${day.free.join(', ')}.` : 'Personne de libre aux étages ce jour-là : prévoir un extra ou un intérimaire.'} C’est vous qui décidez du nombre de personnes, en haut de la page.</div>}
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

const svcHours = (x: any) => `${x.start.replace(':', ' h ')} – ${x.end.replace(':', ' h ')}`.replace(/ h 00/g, ' h');
const missing = (rows: any[]) => rows.filter((r) => r.gap > 0).map((r) => `${r.poste} (${r.gap})`).join(', ');

/** Pour chaque service : combien il vous faut de personnes, et combien sont prévues au planning. */
const weekdayOf = (day: string) => (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7;
const clone = (x: any) => JSON.parse(JSON.stringify(x));
const DAYS_PLURAL = ['lundis', 'mardis', 'mercredis', 'jeudis', 'vendredis', 'samedis', 'dimanches'];

// Recalcule le tableau tout de suite quand on change un nombre (avant la réponse du serveur).
function applyNeed(src: any, scopes: string[], svc: string, n: number) {
  const s = clone(src);
  for (const d of s.days) {
    const hit = scopes.includes(d.day) || (!d.custom && scopes.includes(`w${weekdayOf(d.day)}`));
    if (scopes.includes(d.day)) d.custom = true;
    if (!hit) continue;
    for (const v of d.services) if (v.id === svc) {
      v.need = n; v.gap = Math.max(0, n - v.staff); v.planned = Math.min(v.staff, n); v.extra = Math.max(0, v.staff - n);
    }
    d.gap = d.services.reduce((t: number, v: any) => t + v.gap, 0);
  }
  if (scopes.length === 7 && scopes.every((x) => x.startsWith('w'))) s.weekTotals[svc] = n;
  else if (scopes.some((x) => x.startsWith('w'))) s.weekTotals[svc] = null;
  s.gap = s.days.reduce((t: number, d: any) => t + d.gap, 0);
  s.hasNeeds = s.days.some((d: any) => d.services.some((v: any) => v.need > 0));
  return s;
}

function Stepper({ value, onChange, label, dark }: { value: number | null; onChange: (n: number) => void; label: string; dark?: boolean }) {
  const v = value ?? 0;
  const st = { minWidth: 34, minHeight: 34, padding: 0, ...(dark ? { borderColor: 'var(--dark)', color: 'var(--dark)' } : {}) };
  return (
    <span className="row" style={{ gap: 4, flexWrap: 'nowrap', justifyContent: 'flex-end', display: 'inline-flex' }}>
      <button type="button" className="btn small" style={st} aria-label={`Une personne de moins : ${label}`} onClick={(e) => { e.stopPropagation(); onChange(Math.max(0, v - 1)); }}>−</button>
      <b style={{ minWidth: 26, textAlign: 'center', fontSize: 18, color: dark ? 'var(--dark)' : value == null ? 'var(--mute)' : 'var(--gold2)' }} aria-live="polite">{value == null ? '—' : v}</b>
      <button type="button" className="btn small" style={st} aria-label={`Une personne de plus : ${label}`} onClick={(e) => { e.stopPropagation(); onChange(Math.min(200, v + 1)); }}>+</button>
    </span>
  );
}

function Staffing({ s: fromServer, start, setStart, reload }: any) {
  const [s, setS] = useState<any>(fromServer);
  const [sel, setSel] = useState('');
  const [onlyDay, setOnlyDay] = useState(false);
  const [saving, setSaving] = useState<'' | 'saving' | 'saved' | 'error'>('');
  const pending = useRef(0);
  const timers = useRef<Record<string, any>>({});
  const a = useAction();
  useEffect(() => { if (!pending.current) setS(fromServer); }, [fromServer]);

  const day = s.days.find((x: any) => x.day === sel) || s.days.find((x: any) => x.gap > 0) || s.days[0];
  const wd = weekdayOf(day.day);

  // Chaque − ou + : le tableau change tout de suite, l'enregistrement suit une demi-seconde après.
  const change = (scopes: string[], svc: string, n: number) => {
    setS((cur: any) => applyNeed(cur, scopes, svc, n));
    setSaving('saving');
    const key = scopes.join(',') + '|' + svc;
    if (timers.current[key]) clearTimeout(timers.current[key]); else pending.current++;
    timers.current[key] = setTimeout(async () => {
      delete timers.current[key];
      let ok = true;
      try { await api('/api/manager', { action: 'need-set', scopes, service: svc, n }); }
      catch (e: any) { ok = false; a.setErr(e.message); }
      pending.current = Math.max(0, pending.current - 1);
      if (!ok) setSaving('error');
      else if (!pending.current) { setSaving('saved'); await reload(); }
    }, 500);
  };
  const ALL = ['w0', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6'];

  const worst = s.days.flatMap((d: any) => d.services.filter((v: any) => v.gap > 0).map((v: any) => `${longDay(d.day).split(' ')[0]} ${v.label.toLowerCase()} : ${v.gap}`));
  const title = !s.hasNeeds ? 'Combien de personnes à chaque service ?' : s.gap ? `Il manque ${s.gap} ${s.gap > 1 ? 'personnes' : 'personne'} sur les services de la semaine` : 'Tous les services de la semaine sont couverts';

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row between">
        <div>
          <h1>{title}</h1>
          <div className="soft" style={{ marginTop: 6 }}>{!s.hasNeeds ? 'Réglez avec − et + le nombre de personnes qu’il vous faut, à côté de chaque service.' : s.gap ? worst.slice(0, 4).join(' · ') + (worst.length > 4 ? ' …' : '') : 'Chaque service a le monde qu’il vous faut.'}</div>
        </div>
        <WeekNav start={start} onChange={setStart} />
      </div>

      <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
        <div className="card scroll" style={{ flex: '999 1 560px', padding: '8px 12px' }}>
          <table className="tbl">
            <thead>
              <tr>
                <th>Jour</th>
                {s.services.map((v: any) => (
                  <th key={v.id} className="num" style={{ verticalAlign: 'top' }}>
                    <div>{v.label}</div>
                    <div className="mute small" style={{ fontWeight: 400 }}>{svcHours(v)}</div>
                    {s.canEditNeeds && (
                      <div style={{ marginTop: 6 }}>
                        <div className="small" style={{ fontWeight: 400 }}>Il faut</div>
                        <Stepper value={s.weekTotals[v.id]} label={`${v.label}, tous les jours`} onChange={(n) => change(ALL, v.id, n)} />
                        {s.weekTotals[v.id] == null && <div className="mute small" style={{ fontWeight: 400 }}>varie selon le jour</div>}
                      </div>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.days.map((x: any) => (
                <tr key={x.day} onClick={() => { setSel(x.day); setOnlyDay(false); }} style={{ cursor: 'pointer', background: x.day === day.day ? '#211c13' : undefined }}>
                  <td><b>{shortDay(x.day)}</b>{x.custom && <div className="small" style={{ color: 'var(--gold2)' }}>jour spécial</div>}</td>
                  {x.services.map((v: any) => (
                    <td key={v.id} className="num">
                      <b style={{ color: v.gap ? 'var(--warn)' : v.need ? 'var(--ok)' : 'var(--mute)' }}>{v.gap ? `− ${v.gap}` : v.need ? 'OK' : '—'}</b>
                      <div className="mute small">{v.need ? `${v.staff} sur ${v.need}${v.extra ? ` (+${v.extra})` : ''}` : v.staff ? `${v.staff} prévu${v.staff > 1 ? 's' : ''}` : 'aucun besoin'}</div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mute small" style={{ padding: '8px 4px' }}>
            « 4 sur 3 » : 4 personnes au planning pour les 3 qu’il vous faut. Le nombre sous chaque service vaut pour tous les jours ; touchez un jour pour le changer ce jour-là. <SaveState state={saving} />
          </div>
          {!s.canEditNeeds && <div className="mute small" style={{ padding: '0 4px 8px' }}>Vous voyez les personnes des postes que vous gérez ; c’est la direction qui règle le nombre de personnes par service.</div>}
        </div>

        <div className="card goldcard stack" style={{ flex: '1 1 340px', gap: 12 }}>
          <div className="row between">
            <h2>{longDay(day.day)}</h2>
            {day.custom && <span className="pill" style={{ borderColor: 'var(--dark)', color: 'var(--dark)' }}>Jour spécial</span>}
          </div>
          {s.canEditNeeds && (
            <div className="chips" role="group" aria-label="Où appliquer les changements">
              {[false, true].map((only) => (
                <button key={String(only)} type="button" className="chip" aria-pressed={onlyDay === only} onClick={() => setOnlyDay(only)}
                  style={{ borderColor: 'var(--dark)', background: onlyDay === only ? 'var(--dark)' : 'transparent', color: onlyDay === only ? 'var(--gold2)' : 'var(--dark)' }}>
                  {only ? `Ce ${longDay(day.day).split(' ')[0].toLowerCase()} seulement` : `Tous les ${DAYS_PLURAL[wd]}`}
                </button>
              ))}
            </div>
          )}
          {day.services.map((v: any) => (
            <div key={v.id} className="stack" style={{ gap: 4, borderTop: '1px solid #c9a75a66', paddingTop: 8 }}>
              <div className="row between" style={{ gap: 8 }}>
                <b>{v.label} · {svcHours(v)}</b>
                {s.canEditNeeds
                  ? <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><span className="small">Il faut</span><Stepper dark value={v.need} label={`${v.label}, ${onlyDay ? 'ce jour seulement' : `tous les ${DAYS_PLURAL[wd]}`}`} onChange={(n) => change(onlyDay ? [day.day] : [`w${wd}`], v.id, n)} /></span>
                  : <b>Il faut {v.need}</b>}
              </div>
              <div className="small"><b style={{ color: v.gap ? '#9a3412' : v.need ? '#166534' : undefined }}>{v.need ? (v.gap ? `${v.staff} prévu${v.staff > 1 ? 's' : ''} : il en manque ${v.gap}` : `${v.staff} prévu${v.staff > 1 ? 's' : ''} : complet${v.extra ? `, ${v.extra} en plus` : ''}`) : `${v.staff} prévu${v.staff > 1 ? 's' : ''}`}</b></div>
              {v.groups.length > 0 && <div className="small">{v.groups.map((g: any) => `${g.poste} : ${g.names.join(', ')}`).join(' · ')}</div>}
              {v.gap > 0 && <div className="small" style={{ color: '#7c2d12' }}>{v.free.length ? `Libres et reposés ce jour-là : ${v.free.map((f: any) => `${f.name}${f.poste ? ` (${f.poste.toLowerCase()})` : ''}`).join(', ')}.` : 'Personne de libre et reposé : prévoir un extra ou un intérimaire.'}</div>}
              {v.rooms && v.rooms.need > v.rooms.planned && <div className="small" style={{ opacity: 0.85 }}>Chambres : il faudrait {v.rooms.need} personnes aux {v.rooms.poste.toLowerCase()}, {v.rooms.planned} prévue{v.rooms.planned > 1 ? 's' : ''}.</div>}
            </div>
          ))}
          {day.custom && s.canEditNeeds && <div className="row"><button className="btn small" disabled={a.busy} style={{ borderColor: 'var(--dark)', color: 'var(--dark)' }} onClick={() => a.run(async () => { await api('/api/manager', { action: 'needs-reset-day', day: day.day }); await reload(); })}>Revenir aux nombres habituels</button></div>}
          <div className="err" role="alert">{a.err}</div>
        </div>
      </div>

      <Services s={s} reload={reload} />
    </div>
  );
}

function SaveState({ state }: { state: string }) {
  return <span className="small" style={{ color: state === 'error' ? 'var(--warn)' : 'var(--mute)' }}>{state === 'saving' ? 'Enregistrement…' : state === 'saved' ? '✓ Enregistré' : state === 'error' ? 'Pas enregistré : réessayez.' : ''}</span>;
}

function Services({ s, reload }: any) {
  const [list, setList] = useState<any[]>(s.services.map((x: any) => ({ ...x })));
  const [saved, setSaved] = useState(false);
  const a = useAction();
  const upd = (i: number, k: string, v: string) => { const n = [...list]; n[i] = { ...n[i], [k]: v }; setList(n); setSaved(false); };
  if (!s.canEditServices) return (
    <div className="card stack" style={{ gap: 6 }}>
      <h3>Les services de l’établissement</h3>
      <div className="soft">{s.services.map((v: any) => `${v.label} (${svcHours(v)})`).join(' · ')}</div>
      <div className="mute small">C’est la direction qui les règle.</div>
    </div>
  );
  return (
    <div className="card stack">
      <h3>Vos services</h3>
      <div className="soft small">Vos créneaux, avec vos horaires. Une personne compte dans un service si son horaire au planning en couvre au moins 1 h.{!s.servicesCustom ? ' Ceux-ci sont proposés par défaut : adaptez-les.' : ''}</div>
      {list.map((v, i) => (
        <div key={v.id || i} className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
          <label className="field" style={{ flex: '1 1 140px' }}>Nom<input className="input" value={v.label} maxLength={20} onChange={(e) => upd(i, 'label', e.target.value)} /></label>
          <label className="field" style={{ width: 130 }}>Début<input className="input" type="time" value={v.start} onChange={(e) => upd(i, 'start', e.target.value)} /></label>
          <label className="field" style={{ width: 130 }}>Fin<input className="input" type="time" value={v.end} onChange={(e) => upd(i, 'end', e.target.value)} /></label>
          {list.length > 1 && <button type="button" className="btn small danger" onClick={() => { setList(list.filter((_, j) => j !== i)); setSaved(false); }}>Retirer</button>}
        </div>
      ))}
      <div className="row">
        {list.length < 6 && <button type="button" className="btn small" onClick={() => setList([...list, { id: '', label: '', start: '12:00', end: '15:00' }])}>Ajouter un service</button>}
      </div>
      <div className="err" role="alert">{a.err}</div>
      <div className="row">
        <button type="button" className="btn gold" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/manager', { action: 'services-save', services: list }); setSaved(true); await reload(); })}>Enregistrer les services</button>
        {saved && <span className="note">Enregistré.</span>}
      </div>
    </div>
  );
}
