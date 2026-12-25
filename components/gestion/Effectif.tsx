'use client';
import { useCallback, useEffect, useState } from 'react';
import { dayMonth, fmtMin, longDay, shortDay, weekLabel } from '@/lib/util';
import { WEEKDAYS } from '@/lib/staffing';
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
          <div className="soft" style={{ marginTop: 6 }}>Une aide pour décider : tapez les départs et les recouches, Relève calcule combien il faudrait de personnes. Le chiffre retenu reste celui de vos besoins.</div>
        </div>
      </div>

      <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
        <div className="card scroll" style={{ flex: '999 1 560px', padding: '8px 12px' }}>
          <table className="tbl">
            <thead><tr><th>Jour</th><th className="num">Départs</th><th className="num">Recouches</th><th className="num">Il faudrait</th><th className="num">Vos besoins</th><th className="num">Prévues</th></tr></thead>
            <tbody>
              {d.days.map((x: any) => (
                <tr key={x.day} onClick={() => setSel(x.day)} style={{ cursor: 'pointer', background: x.day === day.day ? '#211c13' : undefined }}>
                  <td><b>{shortDay(x.day)}</b></td>
                  <td className="num"><input className="input mini" type="number" min={0} aria-label={`Départs ${longDay(x.day)}`} defaultValue={x.departs} key={'d' + x.day + x.departs} onBlur={(e) => saveOcc(x, 'departs', e.target.value)} /></td>
                  <td className="num"><input className="input mini" type="number" min={0} aria-label={`Recouches ${longDay(x.day)}`} defaultValue={x.recouches} key={'r' + x.day + x.recouches} onBlur={(e) => saveOcc(x, 'recouches', e.target.value)} /></td>
                  <td className="num" style={{ fontWeight: 700, color: x.need > x.planned ? 'var(--warn)' : undefined }}>{x.minutes ? x.need : '—'}</td>
                  <td className="num">{x.asked}</td>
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
            {day.gap > 0 && <div className="small">{day.free.length ? `Libre et reposé ce jour-là : ${day.free.join(', ')}.` : 'Personne de libre aux étages ce jour-là : prévoir un extra ou un intérimaire.'} Vous décidez : le chiffre retenu est celui de vos besoins ({day.asked}).</div>}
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

/** Combien il faut de personnes par poste à chaque service, et qui est prévu au planning. */
function Staffing({ s, start, setStart, reload }: any) {
  const [sel, setSel] = useState('');
  const [editDay, setEditDay] = useState(false);
  const a = useAction();
  const day = s.days.find((x: any) => x.day === sel) || s.days.find((x: any) => x.gap > 0) || s.days[0];
  const worst = s.days.flatMap((d: any) => d.services.filter((v: any) => v.gap > 0).map((v: any) => `${longDay(d.day).split(' ')[0]} ${v.label.toLowerCase()} : ${missing(v.rows)}`));
  const title = !s.hasNeeds ? 'Effectif par service' : s.gap ? `Il manque ${s.gap} ${s.gap > 1 ? 'personnes' : 'personne'} sur les services de la semaine` : 'Tous les services de la semaine sont couverts';

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row between">
        <div>
          <h1>{title}</h1>
          <div className="soft" style={{ marginTop: 6 }}>{!s.hasNeeds ? 'Qui manque, service par service et poste par poste.' : s.gap ? worst.slice(0, 4).join(' · ') + (worst.length > 4 ? ' …' : '') : 'Chaque poste a son monde à chaque service.'}</div>
        </div>
        <WeekNav start={start} onChange={setStart} />
      </div>

      {!s.hasNeeds && (
        <div className="card line soft small">Vous indiquez combien il vous faut de personnes par poste à chaque service (plus bas). Relève regarde le planning et vous montre ce qui manque.</div>
      )}

      <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
        <div className="card scroll" style={{ flex: '999 1 520px', padding: '8px 12px' }}>
          <table className="tbl">
            <thead><tr><th>Jour</th>{s.services.map((v: any) => <th key={v.id} className="num">{v.label}<div className="mute small" style={{ fontWeight: 400 }}>{svcHours(v)}</div></th>)}</tr></thead>
            <tbody>
              {s.days.map((x: any) => (
                <tr key={x.day} onClick={() => { setSel(x.day); setEditDay(false); }} style={{ cursor: 'pointer', background: x.day === day.day ? '#211c13' : undefined }}>
                  <td><b>{shortDay(x.day)}</b>{x.custom && <div className="small" style={{ color: 'var(--gold2)' }}>jour spécial</div>}</td>
                  {x.services.map((v: any) => (
                    <td key={v.id} className="num">
                      <b style={{ color: v.gap ? 'var(--warn)' : v.need ? 'var(--ok)' : 'var(--mute)' }}>{v.gap ? `− ${v.gap}` : v.need ? 'OK' : '—'}</b>
                      <div className="mute small">{v.need ? `${v.planned} sur ${v.need}` : 'aucun besoin'}</div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mute small" style={{ padding: '8px 4px' }}>« 2 sur 3 » = 2 personnes prévues au bon poste sur les 3 demandées. Touchez un jour pour voir qui manque.</div>
        </div>

        <div className="card goldcard stack" style={{ flex: '1 1 340px', gap: 12 }}>
          <div className="row between">
            <h2>{longDay(day.day)}</h2>
            {day.custom && <span className="pill">Besoins spéciaux</span>}
          </div>
          {day.services.map((v: any) => (
            <div key={v.id} className="stack" style={{ gap: 4 }}>
              <div className="row between"><b>{v.label} · {svcHours(v)}</b><b style={{ color: v.gap ? '#9a3412' : '#166534' }}>{v.gap ? `il manque ${v.gap}` : v.need ? 'complet' : ''}</b></div>
              {v.rows.filter((r: any) => r.need > 0 || r.suggest).length === 0 && <div className="small">Aucun besoin indiqué pour ce service.</div>}
              {v.rows.filter((r: any) => r.need > 0 || r.suggest).map((r: any) => (
                <div key={r.poste} className="small" style={{ borderTop: '1px solid #c9a75a66', paddingTop: 4 }}>
                  <div className="row between" style={{ flexWrap: 'nowrap', gap: 8 }}>
                    <b>{r.poste}</b>
                    <b style={{ whiteSpace: 'nowrap', color: r.gap ? '#9a3412' : undefined }}>{r.planned} sur {r.need}</b>
                  </div>
                  <div>{r.names.length ? r.names.join(', ') : 'Personne de prévu'}{r.gap ? <b style={{ color: '#9a3412' }}> · il en manque {r.gap}</b> : r.extra ? <span> · {r.extra} en plus de votre besoin</span> : null}</div>
                  {r.suggest != null && r.suggest !== r.need && (
                    <div className="row" style={{ gap: 8, marginTop: 2 }}>
                      <span>D’après les chambres à faire, il en faudrait {r.suggest}.</span>
                      <button className="btn small" disabled={a.busy} style={{ minHeight: 30, padding: '2px 12px', borderColor: 'var(--dark)', color: 'var(--dark)' }}
                        onClick={() => a.run(async () => { const needs = JSON.parse(JSON.stringify(day.needs)); needs[r.svcId] = { ...(needs[r.svcId] || {}), [r.poste]: r.suggest }; await api('/api/manager', { action: 'needs-save', scope: day.day, needs }); await reload(); })}>Mettre {r.suggest} ce jour-là</button>
                    </div>
                  )}
                  {r.gap > 0 && <div style={{ color: '#7c2d12' }}>{r.free.length ? `Libre et reposé ce jour-là : ${r.free.join(', ')}.` : 'Personne de libre à ce poste : prévoir un extra ou un intérimaire.'}</div>}
                </div>
              ))}
              {v.rows.some((r: any) => r.need === 0 && r.planned > 0 && !r.suggest) && (
                <div className="small" style={{ opacity: 0.8 }}>Au planning mais pas demandé dans vos besoins : {v.rows.filter((r: any) => r.need === 0 && r.planned > 0 && !r.suggest).map((r: any) => `${r.names.join(', ')} (${r.poste.toLowerCase()})`).join(' · ')}. Si ce poste est nécessaire à ce service, mettez-le dans vos besoins plus bas.</div>
              )}
            </div>
          ))}
          <div className="row">
            <button className="btn small" style={{ background: 'var(--dark)', color: 'var(--gold2)' }} onClick={() => setEditDay(!editDay)}>{editDay ? 'Fermer' : 'Changer les besoins de ce jour seulement'}</button>
            {day.custom && <button className="btn small" disabled={a.busy} style={{ borderColor: 'var(--dark)', color: 'var(--dark)' }} onClick={() => a.run(async () => { await api('/api/manager', { action: 'needs-reset-day', day: day.day }); await reload(); })}>Revenir à la semaine type</button>}
          </div>
          <div className="err" role="alert">{a.err}</div>
        </div>
      </div>

      {editDay && (
        <div className="card line stack">
          <h3>Besoins du {longDay(day.day).toLowerCase()} seulement</h3>
          <div className="soft small">Pour un jour qui sort de l’ordinaire (un groupe, un jour férié, une fermeture). Les autres semaines ne changent pas.</div>
          <NeedsGrid key={day.day + JSON.stringify(day.needs)} services={s.services} postes={s.postes} initial={day.needs}
            onSave={async (needs: any) => { await api('/api/manager', { action: 'needs-save', scope: day.day, needs }); setEditDay(false); await reload(); }} saveLabel="Enregistrer pour ce jour" />
        </div>
      )}

      <WeekNeeds s={s} reload={reload} start={start} />
      <Services s={s} reload={reload} />
    </div>
  );
}

function WeekNeeds({ s, reload, start }: any) {
  const [wd, setWd] = useState(0);
  const [copy, setCopy] = useState('');
  const [saved, setSaved] = useState('');
  const scope = `w${wd}`;
  const copyTo = copy === 'semaine' ? ['w0', 'w1', 'w2', 'w3', 'w4'] : copy === 'tous' ? ['w0', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6'] : copy === 'weekend' ? ['w5', 'w6'] : [];
  return (
    <div className="card stack">
      <h3>Vos besoins, service par service (semaine type)</h3>
      <div className="soft small">Combien il vous faut de personnes de chaque poste, à chaque service. Ces chiffres valent pour toutes les semaines.{s.housekeeping ? ` Pour « ${s.housekeeping.poste} », le calcul des chambres vous propose aussi un chiffre chaque jour.` : ''}{!s.allPostes ? ' Vous voyez seulement les postes que vous gérez.' : ''}</div>
      <div className="chips">
        {WEEKDAYS.map((w, i) => <button key={w} type="button" className="chip" aria-pressed={wd === i} onClick={() => { setWd(i); setSaved(''); }}>{w}</button>)}
      </div>
      <NeedsGrid key={scope + JSON.stringify(s.week[scope])} services={s.services} postes={s.postes} initial={s.week[scope]}
        extra={
          <label className="field" htmlFor="nd-copy" style={{ maxWidth: 340 }}>Appliquer à
            <select id="nd-copy" className="input" value={copy} onChange={(e) => setCopy(e.target.value)}>
              <option value="">{WEEKDAYS[wd]} seulement</option>
              <option value="semaine">Du lundi au vendredi</option>
              <option value="weekend">Samedi et dimanche</option>
              <option value="tous">Tous les jours</option>
            </select>
          </label>
        }
        onSave={async (needs: any) => { await api('/api/manager', { action: 'needs-save', scope, copyTo, needs }); setSaved(copy ? 'Enregistré sur les jours choisis.' : `Enregistré pour le ${WEEKDAYS[wd].toLowerCase()}.`); setCopy(''); await reload(); }}
        saveLabel="Enregistrer" />
      {saved && <span className="note">{saved}</span>}
    </div>
  );
}

function NeedsGrid({ services, postes, initial, onSave, saveLabel, extra }: any) {
  const [g, setG] = useState<Record<string, Record<string, number>>>(() => JSON.parse(JSON.stringify(initial || {})));
  const [rows, setRows] = useState<string[]>(postes);
  const [add, setAdd] = useState('');
  const a = useAction();
  const val = (svc: string, p: string) => g[svc]?.[p] ?? 0;
  const set = (svc: string, p: string, n: number) => setG({ ...g, [svc]: { ...(g[svc] || {}), [p]: Math.max(0, Math.min(50, n)) } });
  const addRow = () => { const p = add.trim(); if (p && !rows.some((r) => r.toLowerCase() === p.toLowerCase())) setRows([...rows, p]); setAdd(''); };
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="scroll">
        <table className="tbl">
          <thead><tr><th>Poste</th>{services.map((v: any) => <th key={v.id} style={{ textAlign: 'center' }}>{v.label}</th>)}</tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p}>
                <td><b>{p}</b></td>
                {services.map((v: any) => (
                  <td key={v.id} style={{ textAlign: 'center' }}>
                    <div className="row" style={{ gap: 6, justifyContent: 'center', flexWrap: 'nowrap' }}>
                      <button type="button" className="btn small" aria-label={`Un ${p} de moins au service ${v.label}`} onClick={() => set(v.id, p, val(v.id, p) - 1)} style={{ minWidth: 40, padding: 0 }}>−</button>
                      <b style={{ minWidth: 24, fontSize: 18, color: val(v.id, p) ? 'var(--gold2)' : 'var(--mute)' }} aria-live="polite">{val(v.id, p)}</b>
                      <button type="button" className="btn small" aria-label={`Un ${p} de plus au service ${v.label}`} onClick={() => set(v.id, p, val(v.id, p) + 1)} style={{ minWidth: 40, padding: 0 }}>+</button>
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <div className="mute small">Aucun poste pour l’instant : indiquez le poste de chacun dans Équipe, ou ajoutez-en un ici.</div>}
      <div className="row">
        <input className="input" aria-label="Ajouter un poste" placeholder="Ajouter un poste (ex. Runner)" value={add} onChange={(e) => setAdd(e.target.value)} maxLength={40}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addRow(); } }} style={{ maxWidth: 260 }} />
        <button type="button" className="btn small" onClick={addRow} disabled={!add.trim()}>Ajouter</button>
      </div>
      {extra}
      <div className="err" role="alert">{a.err}</div>
      <div className="row"><button type="button" className="btn gold" disabled={a.busy} onClick={() => a.run(() => onSave(g))}>{a.busy ? 'Enregistrement…' : saveLabel}</button></div>
    </div>
  );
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
