'use client';
import { useCallback, useEffect, useState } from 'react';
import { dayMonth, fmtMin, longDay, shortDay, weekLabel } from '@/lib/util';
import { EXAMPLE_RULES, type CoverRule } from '@/lib/activity';
import { readFileForUpload } from '../files';
import { api, CopyButton, useAction, WeekNav } from '../ui';

const dec = (x: number) => (Math.round(x * 10) / 10).toString().replace('.', ',');

export function Effectif({ start, setStart, goTeam, goPlanning }: { start: string; setStart: (s: string) => void; goTeam: () => void; goPlanning: (f: Focus) => void }) {
  const [d, setD] = useState<any>(null);
  const a = useAction();
  const load = useCallback(async () => setD(await api(`/api/manager?view=effectif&start=${start}`)), [start]);
  useEffect(() => { load().catch((e) => a.setErr(e.message)); }, [load]);
  if (!d) return <p className="mute">{a.err || 'Chargement…'}</p>;
  const s = d.staffing;
  // Ce que Relève compare au planning : les chambres (hôtel), les couverts et les paliers (restaurant, commerce), les minimums.
  const roomsIn = !!d.rooms?.filled;
  const coversIn = !!d.covers && d.covers.rules.some((r: any) => r.steps.length) && Object.values(d.covers.byDay).some((m: any) => Object.keys(m).length);
  const by = d.rooms ? 'les chambres' : d.covers ? `les ${d.covers.unit} et vos paliers` : '';
  const sources = by ? `${by}, et avec vos minimums par poste` : 'vos minimums par poste';
  const checked = roomsIn || coversIn || s.mins.length > 0;
  return (
    <div className="stack" style={{ gap: 28 }}>
      <div className="stack" style={{ gap: 10 }}>
        <div className="row between">
          <h1>Effectif {d.label}</h1>
          <WeekNav start={start} onChange={setStart} />
        </div>
        <div className="soft">Relève compare le planning avec {sources}. S’il manque quelqu’un, c’est écrit ici et sous le jour concerné dans le Planning.</div>
        {d.shortages.length > 0 ? <Shortages list={d.shortages} onAdd={(day, x) => goPlanning(focusOf(day, x))} />
          : checked ? <div className="card line" style={{ color: 'var(--ok)' }}>Rien ne manque au planning cette semaine.</div>
          : <div className="card line soft small">Rien à comparer pour l’instant : {d.rooms ? 'tapez ou importez les départs et les recouches' : d.covers ? `tapez ou importez les ${d.covers.unit}, avec vos paliers` : 'ajoutez un minimum'} (plus bas).</div>}
      </div>
      <Recap s={s} shortages={d.shortages} rooms={d.rooms} goPlanning={goPlanning} />
      {d.rooms && <Rooms d={d.rooms} hk={s.housekeeping} start={start} goTeam={goTeam} goPlanning={goPlanning} load={load} />}
      {d.covers && <Covers c={d.covers} s={s} load={load} />}
      <Minimums s={s} load={load} />
      <Services s={s} reload={load} start={start} />
    </div>
  );
}

/** Combien de personnes de chaque poste sont au planning chaque jour ; un chiffre ouvre le planning de ce jour, pour ce poste. */
function Recap({ s, shortages, rooms, goPlanning }: { s: any; shortages: any[]; rooms: any; goPlanning: (f: Focus) => void }) {
  if (!s.daily?.length) return null;
  const days: string[] = s.days.map((x: any) => x.day);
  const gapOf = (day: string, poste: string) => (shortages.find((x) => x.day === day)?.items || []).filter((x: any) => x.poste === poste).reduce((t: number, x: any) => t + x.gap, 0);
  const isHk = (poste: string) => !!s.housekeeping && poste === s.housekeeping.poste;
  const total = days.map((_, i) => s.daily.reduce((t: number, r: any) => t + r.days[i], 0));
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div>
        <h2>Au planning, jour par jour</h2>
        <div className="soft" style={{ marginTop: 6 }}>Combien de personnes de chaque poste travaillent chaque jour. Touchez un chiffre : le planning s’ouvre sur ce jour, avec seulement ce poste, pour ajouter ou retirer quelqu’un.</div>
      </div>
      <div className="card scroll" style={{ padding: '8px 12px' }}>
        <table className="tbl">
          <thead><tr><th>Poste</th>{days.map((day) => <th key={day} className="num">{shortDay(day)}</th>)}</tr></thead>
          <tbody>
            {s.daily.map((r: any) => (
              <tr key={r.poste}>
                <th scope="row" style={{ textAlign: 'left' }}>{r.poste}</th>
                {r.days.map((n: number, i: number) => {
                  const day = days[i], gap = gapOf(day, r.poste);
                  const need = isHk(r.poste) && rooms?.filled ? rooms.days.find((x: any) => x.day === day)?.need : null;
                  return (
                    <td key={day} className="num">
                      <button type="button" className="count" style={gap ? { color: 'var(--warn)', borderColor: 'var(--warn)' } : undefined}
                        aria-label={`${r.poste}, ${longDay(day)} : ${n} au planning${gap ? `, il en manque ${gap}` : ''}. Ouvrir le planning.`}
                        onClick={() => goPlanning({ day, postes: r.postes, label: r.poste,
                          text: gap ? `${longDay(day)} · ${r.poste} : il en manque ${gap}, ${n} au planning.` : `${longDay(day)} · ${r.poste} : ${n} au planning.` })}>{n}</button>
                      {need != null && need > 0 && <small style={{ display: 'block' }} className="mute">il en faut {need}</small>}
                      {gap > 0 && <small style={{ display: 'block', color: 'var(--warn)', fontWeight: 600 }}>il en manque {gap}</small>}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr><th scope="row" style={{ textAlign: 'left' }}>Total</th>{total.map((n, i) => <td key={i} className="num"><b>{n}</b></td>)}</tr>
          </tbody>
        </table>
        {s.housekeeping && rooms?.filled && <div className="mute small" style={{ padding: '8px 4px' }}>« Il en faut » : d’après les départs et les recouches (plus bas).</div>}
      </div>
    </div>
  );
}

const freeText = (free: string[]) => free.length
  ? `Libre et reposé ce jour-là : ${free.slice(0, 6).join(', ')}${free.length > 6 ? ` et ${free.length - 6} autres` : ''}.`
  : 'Personne de libre à ce poste : prévoir un extra ou un intérimaire.';

/** Ce que le planning doit montrer en arrivant d'Effectif : le jour, et seulement les personnes du poste qui manque. */
export type Focus = { day: string; postes: string[]; label: string; text?: string };
const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);
export const focusOf = (day: string, x: any): Focus => ({
  day, postes: x.postes || [x.poste], label: x.poste,
  text: `${longDay(day)}, ${x.service.toLowerCase()} · ${x.poste} : il en manque ${x.gap} (${x.reason}, ${x.planned} ${plural(x.planned, 'prévu', 'prévus')}).`,
});

/** Les manques de la semaine, jour par jour : qui il faudrait de plus au planning, et pourquoi. Aussi affiché dans le Planning. */
export function Shortages({ list, onAdd, onMission }: { list: any[]; onAdd?: (day: string, x: any) => void; onMission?: (day: string, x: any) => void }) {
  if (!list?.length) return null;
  return (
    <div className="card line stack" role="status" style={{ gap: 12, borderColor: 'var(--warn)' }}>
      <h3>À prévoir au planning</h3>
      {list.map((d: any) => (
        <div key={d.day} className="stack" style={{ gap: 6 }}>
          <b>{longDay(d.day)}</b>
          {d.items.map((x: any, i: number) => (
            <div key={i} className="small">
              <span style={{ color: 'var(--warn)', fontWeight: 600 }}>{x.service} · {x.poste} : il en manque {x.gap}</span>
              <span className="soft"> ({x.reason}, {x.planned} prévu{x.planned > 1 ? 's' : ''})</span>
              <div className="mute">{freeText(x.free)}</div>
              {(onAdd || onMission) && (
                <div className="row" style={{ gap: 8, marginTop: 6 }}>
                  {onAdd && <button type="button" className="btn small" onClick={() => onAdd(d.day, x)}>Ajouter quelqu’un au planning</button>}
                  {onMission && <button type="button" className="btn small" onClick={() => onMission(d.day, x)}>Publier une mission d’extra</button>}
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Hôtel : combien de femmes de chambre, d'après les départs et les recouches. */
function Rooms({ d, hk, start, goTeam, goPlanning, load }: any) {
  const [sel, setSel] = useState<string>('');
  const a = useAction();
  const o = d.org;
  const poste = String(o.housekeeping_poste || '').split(',').map((x: string) => x.trim()).filter(Boolean).join(' / ');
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
          <div className="soft" style={{ marginTop: 6 }}>Tapez les départs et les recouches, ou importez-les depuis le logiciel de l’hôtel. Relève calcule combien il faudrait de personnes et le compare au planning.</div>
        </div>
      </div>
      <ReadCounts mode="rooms" defaultDay={day.day} load={load} />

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
          <div className="mute small" style={{ padding: '8px 4px' }}>« Il faudrait » en orange : il manque du monde au planning ce jour-là.</div>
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
            {day.gap > 0 && <div className="small">{day.free.length ? `Libre et reposé ce jour-là : ${day.free.join(', ')}.` : 'Personne de libre à ce poste ce jour-là : prévoir un extra ou un intérimaire.'}</div>}
            {hk && day.minutes > 0 && (
              <button type="button" className="btn dark small" onClick={() => goPlanning({ day: day.day, postes: hk.postes, label: hk.poste,
                text: day.gap > 0 ? `${longDay(day.day)} · ${hk.poste} : les chambres en demandent ${day.need}, ${day.planned} au planning. Il en manque ${day.gap}.` : `${longDay(day.day)} · ${hk.poste} : ${day.planned} au planning pour ${day.need} demandés par les chambres.` })}>
                {day.gap > 0 ? `Ajouter ${day.gap > 1 ? `${day.gap} personnes` : 'une personne'} au planning` : 'Voir le planning de ce jour'}
              </button>
            )}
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
        <label className="field" htmlFor="ef-p">Postes suivis<input id="ef-p" className="input" value={f.poste} onChange={set('poste')} maxLength={120} placeholder="Femme de chambre, Valet de chambre" /></label>
      </div>
      <div className="mute small">Postes suivis : ceux qui font les chambres, séparés par une virgule. Ils comptent ensemble.</div>
      <div className="err" role="alert">{a.err}</div>
      <button className="btn gold" disabled={a.busy}>Enregistrer la cadence</button>
    </form>
  );
}

/** « 1 jusqu'à 79, 2 de 80 à 179, 3 à partir de 180 » */
function rangeText(steps: { from: number; n: number }[], unit: string) {
  const st = [...steps].sort((a, b) => a.from - b.from);
  if (st.length === 1 && st[0].from === 0) return `toujours ${st[0].n}`;
  const parts: string[] = [];
  if (st.length && st[0].from > 0) parts.push(`0 en dessous de ${st[0].from}`);
  st.forEach((x, i) => {
    const next = st[i + 1];
    parts.push(next ? (x.from === 0 ? `${x.n} jusqu’à ${next.from - 1}` : x.from === next.from - 1 ? `${x.n} à ${x.from}` : `${x.n} de ${x.from} à ${next.from - 1}`) : `${x.n} à partir de ${x.from}`);
  });
  return parts.join(', ') + ` ${unit}`;
}

/** Reprendre les chiffres d'une autre appli (logiciel de l'hôtel, appli de réservations) : photo, capture d'écran ou PDF,
 * lus par Relève puis montrés pour vérification avant d'enregistrer. */
function ReadCounts({ mode, defaultDay, services, unit, load }: { mode: 'rooms' | 'covers'; defaultDay: string; services?: any[]; unit?: string; load: () => Promise<any> }) {
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<any[] | null>(null);
  const [msg, setMsg] = useState('');
  const a = useAction();
  const label = (id: string) => services?.find((v) => v.id === id)?.label || id;
  const read = (f: File) => a.run(async () => {
    setFound(null); setMsg('');
    const { data } = await readFileForUpload(f);
    const r = await api('/api/lecture', { file: data, defaultDay });
    setFound(r.days);
  });
  const edit = (i: number, k: string, v: string) => setFound((cur) => cur!.map((x, j) => (j === i ? { ...x, [k]: Math.max(0, Math.round(Number(v) || 0)) } : x)));
  const save = () => a.run(async () => {
    const r = mode === 'rooms'
      ? await api('/api/manager', { action: 'occupancy-bulk', days: found })
      : await api('/api/manager', { action: 'covers-bulk', items: found });
    const ds = found!.map((x) => x.day).sort(), span = ds[0] === ds[ds.length - 1] ? `le ${dayMonth(ds[0])}` : `du ${dayMonth(ds[0])} au ${dayMonth(ds[ds.length - 1])}`;
    setMsg(mode === 'rooms' ? `${r.saved} ${r.saved > 1 ? 'jours enregistrés' : 'jour enregistré'}, ${span}.` : `${r.saved} ${r.saved > 1 ? 'services enregistrés' : 'service enregistré'}, ${span}.`);
    setFound(null); setOpen(false);
    await load();
  });
  if (!open) return (
    <div className="row" style={{ gap: 10 }}>
      <button className="btn" onClick={() => { setOpen(true); setMsg(''); }}>Importer depuis une autre appli (photo, capture, PDF)</button>
      {msg && <span className="note">{msg}</span>}
    </div>
  );
  return (
    <div className="card line stack" style={{ gap: 10 }}>
      <div className="row between">
        <h3>Importer {mode === 'rooms' ? 'les départs et les recouches' : `les ${unit || 'couverts'} réservés`}</h3>
        <button className="btn small" onClick={() => { setOpen(false); setFound(null); }}>Fermer</button>
      </div>
      <div className="soft small">{mode === 'rooms'
        ? 'Prenez en photo l’écran ou le rapport du logiciel de l’hôtel, faites une capture, ou choisissez le PDF du rapport (départs, recouches ou chambres occupées, jour par jour).'
        : 'Prenez en photo l’écran de votre appli de réservations, faites une capture, ou choisissez un PDF. Sans date visible, les chiffres vont sur le jour sélectionné.'} Relève lit les chiffres ; vous les vérifiez avant d’enregistrer.</div>
      <label className="field">Photo, capture d’écran ou PDF
        <input className="input" type="file" accept="image/*,application/pdf" disabled={a.busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) read(f); e.target.value = ''; }} />
      </label>
      {a.busy && !found && <div className="mute small">Lecture en cours… (quelques secondes)</div>}
      <div className="err" role="alert">{a.err}</div>
      {found && (
        <>
          <div className="small"><b>Vérifiez ce qui a été lu</b>, corrigez si besoin, puis enregistrez. Ce qui était déjà tapé pour ces jours sera remplacé.</div>
          <div className="scroll">
            <table className="tbl">
              <thead><tr><th>Jour</th>{mode === 'rooms' ? <><th className="num">Départs</th><th className="num">Recouches</th></> : <><th>Service</th><th className="num">{unit || 'Couverts'}</th></>}</tr></thead>
              <tbody>
                {found.map((x, i) => (
                  <tr key={x.day + (x.service || '')}>
                    <td><b>{longDay(x.day)}</b></td>
                    {mode === 'rooms' ? (
                      <>
                        <td className="num"><input className="input mini" type="number" min={0} inputMode="numeric" aria-label={`Départs ${longDay(x.day)}`} value={x.departs} onChange={(e) => edit(i, 'departs', e.target.value)} /></td>
                        <td className="num"><input className="input mini" type="number" min={0} inputMode="numeric" aria-label={`Recouches ${longDay(x.day)}`} value={x.recouches} onChange={(e) => edit(i, 'recouches', e.target.value)} /></td>
                      </>
                    ) : (
                      <>
                        <td>{label(x.service)}</td>
                        <td className="num"><input className="input mini" type="number" min={0} inputMode="numeric" aria-label={`${label(x.service)} ${longDay(x.day)}`} value={x.n} onChange={(e) => edit(i, 'n', e.target.value)} /></td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row"><button className="btn gold" disabled={a.busy} onClick={save}>Enregistrer ces chiffres</button></div>
        </>
      )}
    </div>
  );
}

/** Restaurant, café, commerce : les couverts de chaque service donnent, avec vos paliers, combien il faudrait de monde par poste. */
function Covers({ c, s, load }: any) {
  const [sel, setSel] = useState('');
  const a = useAction();
  const services = s.services;
  const ruled = (r: any) => r.suggest != null;
  const short = (v: any) => v.rows.filter((r: any) => ruled(r) && r.suggest > r.planned);
  const day = s.days.find((x: any) => x.day === sel) || s.days.find((x: any) => x.services.some((v: any) => short(v).length)) || s.days[0];
  const save = (date: string, svc: string, raw: string) => {
    const v = raw.trim();
    const n = v === '' ? null : Math.max(0, Math.round(Number(v) || 0));
    if ((c.byDay[date]?.[svc] ?? null) === n) return;
    a.run(async () => { await api('/api/manager', { action: 'covers-save', day: date, service: svc, n }); await load(); });
  };
  const noRules = !c.rules.length;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div>
        <h2>{c.title}</h2>
        <div className="soft" style={{ marginTop: 6 }}>Tapez les {c.label} de chaque service, ou importez-les depuis votre appli de réservations. Avec vos paliers (plus bas), Relève calcule combien il faudrait de personnes à chaque poste et le compare au planning.</div>
      </div>
      <ReadCounts mode="covers" defaultDay={day.day} services={services} unit={c.unit} load={load} />

      {noRules && (
        <div className="card line soft small">Pas encore de paliers : indiquez plus bas, poste par poste, combien il vous faut de monde selon le nombre de {c.unit}.</div>
      )}

      <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
        <div className="card scroll" style={{ flex: '999 1 460px', padding: '8px 12px' }}>
          <table className="tbl">
            <thead><tr><th>Jour</th>{services.map((v: any) => <th key={v.id} className="num">{v.label}<div className="mute small" style={{ fontWeight: 400 }}>{c.unit}</div></th>)}</tr></thead>
            <tbody>
              {s.days.map((x: any) => (
                <tr key={x.day} onClick={() => setSel(x.day)} style={{ cursor: 'pointer', background: x.day === day.day ? '#211c13' : undefined }}>
                  <td><b>{shortDay(x.day)}</b></td>
                  {x.services.map((v: any) => {
                    const n = c.byDay[x.day]?.[v.id];
                    const miss = short(v);
                    return (
                      <td key={v.id} className="num">
                        <input className="input mini" type="number" min={0} inputMode="numeric" placeholder="—" aria-label={`${c.label} ${v.label} ${longDay(x.day)}`}
                          defaultValue={n ?? ''} key={x.day + v.id + (n ?? '')} onBlur={(e) => save(x.day, v.id, e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                        {n != null && !noRules && (
                          <div className="small" style={{ marginTop: 4, color: miss.length ? 'var(--warn)' : 'var(--ok)' }}>
                            {miss.length ? `il manque ${miss.map((r: any) => `${r.suggest - r.planned} ${r.poste.toLowerCase()}`).join(', ')}` : 'assez de monde'}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mute small" style={{ padding: '8px 4px' }}>Comparé avec qui est prévu au planning. Touchez un jour pour le détail.</div>
        </div>

        <div className="card goldcard stack" style={{ flex: '1 1 320px', gap: 10 }}>
          <h2>{longDay(day.day)}</h2>
          {day.services.map((v: any) => {
            const n = c.byDay[day.day]?.[v.id];
            const rows = v.rows.filter(ruled);
            return (
              <div key={v.id} className="stack" style={{ gap: 4 }}>
                <div className="row between"><b>{v.label}</b><b>{n == null ? `${c.unit} pas indiqués` : `${n} ${c.unit}`}</b></div>
                {n != null && !rows.length && <div className="small">Aucun poste n’a de paliers pour l’instant.</div>}
                {rows.map((r: any) => (
                  <div key={r.poste} className="small" style={{ borderTop: '1px solid #c9a75a66', paddingTop: 4 }}>
                    <div className="row between" style={{ flexWrap: 'nowrap', gap: 8 }}>
                      <b>{r.poste}</b>
                      <b style={{ whiteSpace: 'nowrap', color: r.suggest > r.planned ? '#9a3412' : undefined }}>il faudrait {r.suggest}</b>
                    </div>
                    <div>Prévu{r.planned > 1 ? 's' : ''} : {r.planned}{r.names.length ? ` (${r.names.join(', ')})` : ''}</div>
                    {r.suggest > r.planned && <div style={{ color: '#7c2d12' }}>{freeText(r.free || [])}</div>}
                  </div>
                ))}
              </div>
            );
          })}
          <div className="err" role="alert">{a.err}</div>
        </div>
      </div>

      <Paliers c={c} postes={s.postes} load={load} />
    </div>
  );
}

/** Les paliers de chaque poste : « à partir de N couverts, il faut X personnes ». Réglés par la direction. */
function Paliers({ c, postes, load }: any) {
  const init = () => {
    const list: CoverRule[] = (c.rules || []).map((r: CoverRule) => ({ poste: r.poste, steps: r.steps.map((x) => ({ ...x })) }));
    for (const p of postes) if (!list.some((r) => r.poste.toLowerCase() === p.toLowerCase())) list.push({ poste: p, steps: [] });
    return list;
  };
  const [rules, setRules] = useState<CoverRule[]>(init);
  const [dirty, setDirty] = useState(false);
  const [done, setDone] = useState(false);
  const a = useAction();
  useEffect(() => { if (!dirty) setRules(init()); }, [c.rules, postes]);
  const edit = (f: (r: CoverRule[]) => void) => { const next = clone(rules); f(next); setRules(next); setDirty(true); setDone(false); };
  const canEdit = c.canEditRules;
  const example = () => edit((list) => {
    const known = list.filter((r) => EXAMPLE_RULES.some((x) => x.poste.toLowerCase() === r.poste.toLowerCase()));
    for (const x of EXAMPLE_RULES) {
      const r = list.find((y) => y.poste.toLowerCase() === x.poste.toLowerCase());
      if (r) r.steps = x.steps.map((st) => ({ ...st }));
      else if (!known.length) list.push({ poste: x.poste, steps: x.steps.map((st) => ({ ...st })) });
    }
  });
  const save = () => a.run(async () => {
    await api('/api/manager', { action: 'cover-rules-save', rules: rules.map((r) => ({ poste: r.poste, steps: r.steps.filter((x) => String(x.from) !== '' && String(x.n) !== '') })) });
    setDirty(false); setDone(true); await load();
  });
  const empty = !rules.some((r) => r.steps.length);

  return (
    <div className="card stack">
      <h3>Vos paliers, poste par poste</h3>
      <div className="soft small">Pour chaque poste, combien il vous faut de monde selon le nombre de {c.unit}. Exemple pour les runners : 1 à partir de 0, 2 à partir de 80, 3 à partir de 180. Un poste sans palier n’est pas calculé : s’il doit toujours être tenu, donnez-lui un minimum (plus bas).</div>
      {rules.map((r, i) => (
        <div key={r.poste} className="card line stack" style={{ gap: 8, padding: 12 }}>
          <div className="row between">
            <b>{r.poste}</b>
            <span className="mute small">{r.steps.length ? rangeText(r.steps, c.unit) : 'réglé à la main'}</span>
          </div>
          {r.steps.map((st, j) => (
            <div key={j} className="row" style={{ gap: 8 }}>
              <span className="small">À partir de</span>
              <input className="input mini" type="number" min={0} max={5000} inputMode="numeric" disabled={!canEdit} aria-label={`${r.poste} : à partir de combien de ${c.unit}`}
                value={st.from} onChange={(e) => edit((l) => { l[i].steps[j].from = e.target.value === '' ? ('' as any) : Number(e.target.value); })} />
              <span className="small">{c.unit} :</span>
              <input className="input mini" type="number" min={0} max={50} inputMode="numeric" disabled={!canEdit} aria-label={`${r.poste} : combien de personnes`}
                value={st.n} onChange={(e) => edit((l) => { l[i].steps[j].n = e.target.value === '' ? ('' as any) : Number(e.target.value); })} />
              <span className="small">{Number(st.n) > 1 ? 'personnes' : 'personne'}</span>
              {canEdit && <button type="button" className="btn small" onClick={() => edit((l) => { l[i].steps.splice(j, 1); })}>Retirer</button>}
            </div>
          ))}
          {canEdit && (
            <div className="row">
              <button type="button" className="btn small" onClick={() => edit((l) => {
                const last = l[i].steps[l[i].steps.length - 1];
                l[i].steps.push(last ? { from: Number(last.from) + 50, n: Number(last.n) + 1 } : { from: 0, n: 1 });
              })}>{r.steps.length ? 'Ajouter un palier' : 'Mettre des paliers'}</button>
            </div>
          )}
        </div>
      ))}
      {!rules.length && <div className="mute small">Aucun poste pour l’instant : indiquez le poste de chacun dans Équipe.</div>}
      {canEdit ? (
        <div className="row" style={{ gap: 8 }}>
          <button className="btn gold" disabled={a.busy || !dirty} onClick={save}>Enregistrer les paliers</button>
          {empty && <button type="button" className="btn small" onClick={example}>Remplir avec un exemple</button>}
          {done && <span className="note">Paliers enregistrés.</span>}
        </div>
      ) : <div className="mute small">Seule la direction règle les paliers.</div>}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

const svcHours = (x: any) => `${x.start.replace(':', ' h ')} – ${x.end.replace(':', ' h ')}`.replace(/ h 00/g, ' h');
const clone = (x: any) => JSON.parse(JSON.stringify(x));

/** Minimum par poste et par service, tous les jours (facultatif) : « Réception · Nuit · au moins 1 ». Réglé par la direction. */
function Minimums({ s, load }: any) {
  const init = () => (s.mins || []).map((m: any) => ({ ...m }));
  const [list, setList] = useState<any[]>(init);
  const [dirty, setDirty] = useState(false);
  const [done, setDone] = useState(false);
  const a = useAction();
  const key = JSON.stringify(s.mins);
  useEffect(() => { if (!dirty) setList(init()); }, [key]);
  const edit = (f: (l: any[]) => void) => { const n = clone(list); f(n); setList(n); setDirty(true); setDone(false); };
  const svcLabel = (id: string) => s.services.find((v: any) => v.id === id)?.label || id;
  const save = () => a.run(async () => {
    await api('/api/manager', { action: 'mins-save', mins: list.map((m) => ({ poste: String(m.poste).trim(), service: m.service, n: Number(m.n) })) });
    setDirty(false); setDone(true); await load();
  });
  if (!s.canEditMins) return s.mins.length ? (
    <div className="card stack" style={{ gap: 6 }}>
      <h3>Minimums par poste</h3>
      <div className="soft">{s.mins.map((m: any) => `${m.poste} · ${svcLabel(m.service)} : au moins ${m.n}`).join(' · ')}</div>
      <div className="mute small">C’est la direction qui les règle.</div>
    </div>
  ) : null;
  return (
    <div className="card stack">
      <h3>Minimums par poste (facultatif)</h3>
      <div className="soft small">Pour un poste qui doit toujours être tenu, tous les jours. Exemple : « Réception · Nuit · au moins 1 ». Si le planning passe en dessous (une absence, un horaire retiré), Relève le signale.</div>
      {list.map((m, i) => (
        <div key={i} className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
          <label className="field" style={{ flex: '1 1 160px' }}>Poste
            <input className="input" list="min-postes" value={m.poste} maxLength={40} onChange={(e) => edit((l) => { l[i].poste = e.target.value; })} />
          </label>
          <label className="field" style={{ width: 150 }}>Service
            <select className="input" value={m.service} onChange={(e) => edit((l) => { l[i].service = e.target.value; })}>
              {s.services.map((v: any) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </label>
          <label className="field" style={{ width: 110 }}>Au moins
            <input className="input" type="number" min={1} max={50} inputMode="numeric" value={m.n} onChange={(e) => edit((l) => { l[i].n = e.target.value === '' ? '' : Number(e.target.value); })} />
          </label>
          <button type="button" className="btn small danger" onClick={() => edit((l) => { l.splice(i, 1); })}>Retirer</button>
        </div>
      ))}
      <datalist id="min-postes">{s.postes.map((p: string) => <option key={p} value={p} />)}</datalist>
      {!list.length && <div className="mute small">Aucun minimum pour l’instant.</div>}
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn small" onClick={() => edit((l) => { l.push({ poste: s.postes[0] || '', service: s.services[0]?.id || '', n: 1 }); })}>Ajouter un minimum</button>
        <button type="button" className="btn gold" disabled={a.busy || !dirty} onClick={save}>Enregistrer les minimums</button>
        {done && <span className="note">Minimums enregistrés.</span>}
      </div>
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

function Services({ s, reload, start }: any) {
  const [list, setList] = useState<any[]>(s.services.map((x: any) => ({ ...x })));
  const svcKey = JSON.stringify(s.services);
  useEffect(() => { setList(s.services.map((x: any) => ({ ...x }))); }, [svcKey]);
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
      <div className="soft small">Vos créneaux, avec vos horaires. Chaque horaire du planning compte dans le service où il tombe le plus (et dans un autre s’il en couvre la moitié).{!s.servicesCustom ? ' Ceux-ci sont proposés par défaut : adaptez-les, ou reprenez ceux de votre planning.' : ''}</div>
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
        <button type="button" className="btn" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/manager', { action: 'learn-from-planning', start, what: 'services' }); setSaved(true); await reload(); })}>Reprendre les horaires du planning</button>
        {saved && <span className="note">Enregistré.</span>}
      </div>
    </div>
  );
}
