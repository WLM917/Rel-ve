'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { addDays, dayMonth, fmtMin, longDay, shortDay, weekLabel } from '@/lib/util';
import { WEEKDAYS } from '@/lib/staffing';
import { EXAMPLE_RULES, type CoverRule } from '@/lib/activity';
import { readFileForUpload } from '../files';
import { api, CopyButton, useAction, WeekNav } from '../ui';

const dec = (x: number) => (Math.round(x * 10) / 10).toString().replace('.', ',');

export function Effectif({ start, setStart, goTeam, goPlanning }: { start: string; setStart: (s: string) => void; goTeam: () => void; goPlanning: (h: PlanHint) => void }) {
  const [d, setD] = useState<any>(null);
  const a = useAction();
  const load = useCallback(async () => setD(await api(`/api/manager?view=effectif&start=${start}`)), [start]);
  useEffect(() => { load().catch((e) => a.setErr(e.message)); }, [load]);
  if (!d) return <p className="mute">{a.err || 'Chargement…'}</p>;
  return (
    <div className="stack" style={{ gap: 28 }}>
      <Staffing s={d.staffing} start={start} setStart={setStart} reload={load} goPlanning={goPlanning} />
      {d.rooms && <Rooms d={d.rooms} start={start} goTeam={goTeam} load={load} />}
      {d.covers && <Covers c={d.covers} s={d.staffing} load={load} />}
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
          <div className="soft" style={{ marginTop: 6 }}>Une aide pour décider : tapez les départs et les recouches, ou importez-les depuis le logiciel de l’hôtel. Relève calcule combien il faudrait de personnes. Le chiffre retenu reste celui de vos besoins.</div>
        </div>
      </div>
      <ReadCounts mode="rooms" defaultDay={day.day} load={load} />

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

/** Met des chiffres proposés dans les besoins d'un service ; si un total est choisi pour ce service et qu'il devient trop petit, il suit. */
function withSuggest(src: any, svc: string, put: Record<string, number>) {
  const needs = clone(src || {});
  const g = { ...(needs[svc] || {}), ...put };
  const sum = Object.entries(g).reduce((t, [k, n]: any) => (k === '*' ? t : t + (n || 0)), 0);
  if (g['*'] > 0 && sum > g['*']) g['*'] = sum;
  needs[svc] = g;
  return needs;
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
  const apply = (v: any) => a.run(async () => {
    const put = Object.fromEntries(v.rows.filter(ruled).map((r: any) => [r.poste, r.suggest]));
    await api('/api/manager', { action: 'needs-save', scope: day.day, needs: withSuggest(day.needs, v.id, put) });
    await load();
  });
  const noRules = !c.rules.length;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div>
        <h2>{c.title}</h2>
        <div className="soft" style={{ marginTop: 6 }}>Une aide pour décider : tapez les {c.label} de chaque service, ou importez-les depuis votre appli de réservations. Avec vos paliers (plus bas), Relève calcule combien il faudrait de personnes à chaque poste. Le chiffre retenu reste celui de vos besoins.</div>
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
            const differs = rows.some((r: any) => r.suggest !== r.need);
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
                    <div>Vos besoins : {r.need} · prévu{r.planned > 1 ? 's' : ''} : {r.planned}{r.names.length ? ` (${r.names.join(', ')})` : ''}</div>
                    {r.suggest > r.planned && <div style={{ color: '#7c2d12' }}>{r.free?.length ? `Libre et reposé ce jour-là : ${r.free.join(', ')}.` : 'Personne de libre à ce poste : prévoir un extra.'}</div>}
                  </div>
                ))}
                {differs && (
                  <div className="row" style={{ marginTop: 4 }}>
                    <button className="btn small" disabled={a.busy} style={{ borderColor: 'var(--dark)', color: 'var(--dark)' }} onClick={() => apply(v)}>Prendre ces chiffres pour ce service</button>
                  </div>
                )}
              </div>
            );
          })}
          <div className="small" style={{ opacity: 0.8 }}>Vous décidez : seuls « Vos besoins » comptent pour l’effectif. Le bouton les change pour ce jour-là seulement.</div>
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
      <div className="soft small">Pour chaque poste, combien il vous faut de monde selon le nombre de {c.unit}. Exemple pour les runners : 1 à partir de 0, 2 à partir de 80, 3 à partir de 180. Un poste sans palier se règle à la main dans « Vos besoins ».</div>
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
const missing = (v: any) => [...v.rows.filter((r: any) => r.gap > 0).map((r: any) => `${r.poste} (${r.gap})`), ...(v.open ? [`sans poste précis (${v.open})`] : [])].join(', ');

/** Combien il faut de personnes par poste à chaque service, et qui est prévu au planning. */
const weekdayOf = (day: string) => (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7;
const clone = (x: any) => JSON.parse(JSON.stringify(x));

// Recalcule tout de suite le tableau quand on touche − ou + (avant même la réponse du serveur).
function applyNeeds(src: any, scope: string, needs: Record<string, Record<string, number>>) {
  const s = clone(src);
  for (const d of s.days) {
    if (scope !== d.day) continue;
    d.custom = true;
    d.needs = clone(needs);
    for (const v of d.services) {
      const want = needs[v.id] || {};
      for (const [poste, n] of Object.entries(want)) {
        if (poste !== '*' && n > 0 && !v.rows.some((r: any) => r.poste === poste)) v.rows.push({ poste, need: 0, planned: 0, names: [], free: [], suggest: null, extra: 0, svcId: v.id });
      }
      for (const r of v.rows) {
        r.need = want[r.poste] ?? 0;
        r.gap = Math.max(0, r.need - r.planned);
        r.extra = Math.max(0, r.planned - r.need);
      }
      v.rows = v.rows.filter((r: any) => r.need > 0 || r.planned > 0 || (r.suggest ?? 0) > 0);
      // Même calcul que le serveur : le total du service, s'il dépasse la somme des postes, laisse des places sans poste précis.
      const total = null; // la roulette montre le planning : plus de total à part
      const sumNeed = v.rows.reduce((t: number, r: any) => t + r.need, 0);
      const extraStaff = v.rows.reduce((t: number, r: any) => t + Math.max(0, r.planned - r.need), 0);
      v.total = total;
      v.free = total != null ? Math.max(0, total - sumNeed) : 0;
      v.open = Math.max(0, v.free - extraStaff);
      v.need = Math.max(total ?? 0, sumNeed);
      v.gap = v.rows.reduce((t: number, r: any) => t + r.gap, 0) + v.open;
      v.planned = v.need - v.gap;
      v.staff = v.rows.reduce((t: number, r: any) => t + r.planned, 0);
      if (!v.openFree) v.openFree = [];
    }
    d.gap = d.services.reduce((t: number, v: any) => t + v.gap, 0);
  }
  s.gap = s.days.reduce((t: number, d: any) => t + d.gap, 0);
  s.hasNeeds = s.hasNeeds || Object.values(needs).some((x: any) => Object.values(x).some((n: any) => n > 0));
  return s;
}

function Staffing({ s: fromServer, start, setStart, reload, goPlanning }: any) {
  const [s, setS] = useState<any>(fromServer);
  const [sel, setSel] = useState('');
  const [saving, setSaving] = useState<'' | 'saving' | 'saved' | 'error'>('');
  const pending = useRef(0);
  const timers = useRef<Record<string, any>>({});
  const a = useAction();
  useEffect(() => { if (!pending.current) setS(fromServer); }, [fromServer]);

  const day = s.days.find((x: any) => x.day === sel) || s.days.find((x: any) => x.gap > 0) || s.days[0];
  const pick = (date: string) => setSel(date);

  // Chaque − ou + : le tableau change tout de suite, l'enregistrement suit une demi-seconde après.
  const change = (scope: string, needs: any) => {
    setS((cur: any) => applyNeeds(cur, scope, needs));
    setSaving('saving');
    if (timers.current[scope]) clearTimeout(timers.current[scope]); else pending.current++;
    timers.current[scope] = setTimeout(async () => {
      delete timers.current[scope];
      let ok = true;
      try { await api('/api/manager', { action: 'needs-save', scope, needs }); }
      catch (e: any) { ok = false; a.setErr(e.message); }
      pending.current = Math.max(0, pending.current - 1);
      if (!ok) setSaving('error');
      else if (!pending.current) { setSaving('saved'); await reload(); }
    }, 500);
  };

  const worst = s.days.flatMap((d: any) => d.services.filter((v: any) => v.gap > 0).map((v: any) => `${longDay(d.day).split(' ')[0]} ${v.label.toLowerCase()} : ${missing(v)}`));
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

      <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
        <div className="card scroll" style={{ flex: '999 1 520px', padding: '8px 12px' }}>
          <table className="tbl">
            <thead><tr><th>Jour</th>{s.services.map((v: any) => <th key={v.id} className="num">{v.label}<div className="mute small" style={{ fontWeight: 400 }}>{svcHours(v)}</div></th>)}</tr></thead>
            <tbody>
              {s.days.map((x: any) => (
                <tr key={x.day} onClick={() => pick(x.day)} style={{ cursor: 'pointer', background: x.day === day.day ? '#211c13' : undefined }}>
                  <td><b>{shortDay(x.day)}</b></td>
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
          <div className="mute small" style={{ padding: '8px 4px' }}>« 2 sur 3 » : 2 personnes au planning pour les 3 que vous demandez. Touchez un jour pour voir le détail et régler ses besoins (plus bas).</div>
        </div>

        <div className="card goldcard stack" style={{ flex: '1 1 340px', gap: 12 }}>
          <h2>{longDay(day.day)}</h2>
          {day.services.map((v: any) => (
            <div key={v.id} className="stack" style={{ gap: 4 }}>
              <div className="row between"><b>{v.label} · {svcHours(v)}</b><b style={{ color: v.gap ? '#9a3412' : '#166534' }}>{v.gap ? `il manque ${v.gap}` : v.need ? 'complet' : ''}</b></div>
              {v.rows.filter((r: any) => r.need > 0 || r.suggest).length === 0 && !v.total && <div className="small">Aucun besoin indiqué pour ce service.</div>}
              {v.total ? <div className="small">Vous voulez {v.total} {v.total > 1 ? 'personnes' : 'personne'} en tout à ce service.</div> : null}
              {v.rows.filter((r: any) => r.need > 0 || r.suggest).map((r: any) => (
                <div key={r.poste} className="small" style={{ borderTop: '1px solid #c9a75a66', paddingTop: 4 }}>
                  <div className="row between" style={{ flexWrap: 'nowrap', gap: 8 }}>
                    <b>{r.poste}</b>
                    <b style={{ whiteSpace: 'nowrap', color: r.gap ? '#9a3412' : undefined }}>{r.planned} sur {r.need}</b>
                  </div>
                  <div>{r.names.length ? r.names.join(', ') : 'Personne de prévu'}{r.gap ? <b style={{ color: '#9a3412' }}> · il en manque {r.gap}</b> : r.extra ? <span> · {r.extra} en plus de votre besoin</span> : null}</div>
                  {r.suggest != null && r.suggest !== r.need && (
                    <div className="row" style={{ gap: 8, marginTop: 2 }}>
                      <span>{r.why || 'D’après le calcul'}, il en faudrait {r.suggest}.</span>
                      <button className="btn small" style={{ minHeight: 30, padding: '2px 12px', borderColor: 'var(--dark)', color: 'var(--dark)' }}
                        onClick={() => change(day.day, withSuggest(day.needs, r.svcId, { [r.poste]: r.suggest }))}>Mettre {r.suggest} ce jour-là</button>
                    </div>
                  )}
                  {r.gap > 0 && r.free && <div style={{ color: '#7c2d12' }}>{r.free.length ? `Libre et reposé ce jour-là : ${r.free.join(', ')}.` : 'Personne de libre à ce poste : prévoir un extra ou un intérimaire.'}</div>}
                </div>
              ))}
              {v.free > 0 && (
                <div className="small" style={{ borderTop: '1px solid #c9a75a66', paddingTop: 4 }}>
                  <div className="row between" style={{ flexWrap: 'nowrap', gap: 8 }}>
                    <b>Sans poste précis</b>
                    <b style={{ whiteSpace: 'nowrap', color: v.open ? '#9a3412' : undefined }}>{v.free - v.open} sur {v.free}</b>
                  </div>
                  <div>{v.free > 1 ? `${v.free} places de votre total ne sont attribuées à aucun poste` : 'Une place de votre total n’est attribuée à aucun poste'} : n’importe qui de plus au planning les remplit.{v.open ? <b style={{ color: '#9a3412' }}> Il en manque {v.open}.</b> : null}</div>
                  {v.open > 0 && <div style={{ color: '#7c2d12' }}>{v.openFree?.length ? `Libre et reposé ce jour-là : ${v.openFree.join(', ')}.` : 'Personne de libre ce jour-là : prévoir un extra ou un intérimaire.'}</div>}
                </div>
              )}
              {v.rows.some((r: any) => r.need === 0 && r.planned > 0 && !r.suggest) && (
                <div className="small" style={{ opacity: 0.8 }}>{v.free > 0
                  ? <>En plus des postes demandés, compté{v.rows.filter((r: any) => r.need === 0 && r.planned > 0 && !r.suggest).reduce((t: number, r: any) => t + r.planned, 0) > 1 ? 's' : ''} dans votre total : {v.rows.filter((r: any) => r.need === 0 && r.planned > 0 && !r.suggest).map((r: any) => `${r.names.join(', ')} (${r.poste.toLowerCase()})`).join(' · ')}.</>
                  : <>Au planning mais pas demandé dans vos besoins : {v.rows.filter((r: any) => r.need === 0 && r.planned > 0 && !r.suggest).map((r: any) => `${r.names.join(', ')} (${r.poste.toLowerCase()})`).join(' · ')}. Si ce poste est nécessaire à ce service, mettez-le dans vos besoins plus bas.</>}</div>
              )}
            </div>
          ))}
          <div className="err" role="alert">{a.err}</div>
        </div>
      </div>

      <div className="card stack">
        <h3>Besoins du {longDay(day.day).toLowerCase()}</h3>
        <div className="soft small">{s.allPostes ? `La roulette à côté de ${s.services.map((v: any) => v.label).join(', ').replace(/, ([^,]*)$/, ' ou $1')} montre combien de personnes sont au planning ce jour-là. Pour en avoir plus ou moins, tournez-la : le planning s’ouvre sur ce jour pour ajouter ou retirer quelqu’un. ` : ''}Avec − et +, dites combien il vous faut de personnes à chaque poste ce jour-là. Au départ, ce sont les chiffres du planning. Chaque changement met tout de suite à jour le tableau du haut, et s’enregistre tout seul.{!s.allPostes ? ' Vous voyez seulement les postes que vous gérez.' : ''}</div>
        <NeedsGrid key={'d' + day.day} services={s.services} postes={s.postes} needs={day.needs} day={day} plannedDay={day} goPlanning={goPlanning} canTotal={s.allPostes} onChange={(needs: any) => change(day.day, needs)} />
        <div className="row" style={{ gap: 8 }}>
          <SaveState state={saving} />
          <CopyDay day={day.day} needs={day.needs} reload={reload} />
          {day.custom && <button className="btn small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/manager', { action: 'needs-reset-day', day: day.day }); await reload(); })}>Repartir du planning ce jour-là</button>}
          {s.days.filter((x: any) => x.custom).length > 1 && <button className="btn small" disabled={a.busy} onClick={() => a.run(async () => {
            for (const x of s.days.filter((d: any) => d.custom)) await api('/api/manager', { action: 'needs-reset-day', day: x.day });
            await reload();
          })}>Repartir du planning toute la semaine</button>}
        </div>
      </div>
      <Services s={s} reload={reload} start={start} />
    </div>
  );
}

function SaveState({ state }: { state: string }) {
  return <span className="small" style={{ color: state === 'error' ? 'var(--warn)' : 'var(--mute)' }}>{state === 'saving' ? 'Enregistrement…' : state === 'saved' ? '✓ Enregistré' : state === 'error' ? 'Pas enregistré : réessayez.' : ''}</span>;
}

/** Copier les besoins d'un jour sur les autres jours de la semaine, ou sur le même jour des semaines suivantes. */
function CopyDay({ day, needs, reload }: any) {
  const [done, setDone] = useState('');
  const a = useAction();
  const wd = WEEKDAYS[weekdayOf(day)].toLowerCase();
  const monday = addDays(day, -weekdayOf(day));
  const copy = (to: string[], what: string) => a.run(async () => { await api('/api/manager', { action: 'needs-save', scope: day, copyTo: to, needs }); setDone(what); await reload(); });
  return (
    <div className="row small" style={{ gap: 6 }}>
      <span className="mute">Copier ces besoins sur :</span>
      <button type="button" className="btn small" disabled={a.busy} onClick={() => copy(Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((x) => x !== day), 'toute la semaine')}>Toute la semaine</button>
      <button type="button" className="btn small" disabled={a.busy} onClick={() => copy([7, 14, 21, 28].map((n) => addDays(day, n)), `les 4 ${wd}s suivants`)}>Les 4 {wd}s suivants</button>
      {done && <span className="note">Copié sur {done}.</span>}
      <span className="err">{a.err}</span>
    </div>
  );
}

/** Une roulette de chiffres, comme sur un cadenas à code : on la fait défiler du doigt, ou on touche le chiffre du dessus ou du dessous. */
const WH = 26, WMAX = 200;
function Wheel({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<any>(null);
  const touching = useRef(false);
  // Seul un geste de la personne change le chiffre : un défilement venu de la page (mise en page, chargement) remet la roulette en place.
  const user = useRef(false);
  const cur = useRef(value);
  cur.current = value;
  const at = (n: number, smooth = false) => { const el = ref.current; if (el && Math.abs(el.scrollTop - n * WH) > 1) el.scrollTo({ top: n * WH, behavior: smooth ? 'smooth' : 'auto' }); };
  useEffect(() => {
    if (touching.current || user.current) return;
    at(value);
    let r2 = 0;
    const r1 = requestAnimationFrame(() => { at(cur.current); r2 = requestAnimationFrame(() => at(cur.current)); });
    return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); };
  }, [value]);
  const settle = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      const el = ref.current; if (!el || touching.current) return;
      if (!user.current) { at(cur.current, true); return; }
      user.current = false;
      const n = Math.max(0, Math.min(WMAX, Math.round(el.scrollTop / WH)));
      at(n, true);
      if (n !== cur.current) onChange(n);
    }, 140);
  };
  const go = (n: number) => { n = Math.max(0, Math.min(WMAX, n)); at(n, true); if (n !== cur.current) onChange(n); };
  const grab = () => { user.current = true; };
  return (
    <div className="wheel" role="spinbutton" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={WMAX} aria-valuenow={value}
      onKeyDown={(e) => { if (e.key === 'ArrowUp') { e.preventDefault(); go(value + 1); } if (e.key === 'ArrowDown') { e.preventDefault(); go(value - 1); } }}>
      <div ref={ref} className="wheel-track" onScroll={settle} onWheel={grab} onPointerDown={grab}
        onTouchStart={() => { touching.current = true; grab(); }} onTouchEnd={() => { touching.current = false; settle(); }} onTouchCancel={() => { touching.current = false; settle(); }}>
        <div style={{ height: WH }} />
        {Array.from({ length: WMAX + 1 }, (_, n) => (
          <div key={n} className="wheel-item" aria-hidden="true" onClick={() => go(n)} style={{ color: n === value ? 'var(--gold2)' : undefined, fontWeight: n === value ? 700 : 500 }}>{n}</div>
        ))}
        <div style={{ height: WH }} />
      </div>
    </div>
  );
}

export type PlanHint = { day: string; service: string; hours: string; planned: number; wanted: number };

function NeedsGrid({ services, postes, needs, day, plannedDay, goPlanning, canTotal, onChange }: any) {
  const [rows, setRows] = useState<string[]>(postes);
  const [add, setAdd] = useState('');
  useEffect(() => { setRows((cur) => [...postes, ...cur.filter((p) => !postes.includes(p))]); }, [postes]);
  const g = needs || {};
  const val = (svc: string, p: string) => g[svc]?.[p] ?? 0;
  const set = (svc: string, p: string, n: number) => onChange({ ...g, [svc]: { ...(g[svc] || {}), [p]: Math.max(0, Math.min(200, n)) } });
  // Combien sont prévus au planning ce jour-là, pour ce poste et ce service.
  const planned = (svc: string, p: string) => day ? (day.services.find((v: any) => v.id === svc)?.rows.find((r: any) => r.poste === p)?.planned ?? 0) : null;
  const addRow = () => { const p = add.trim(); if (p && !rows.some((r) => r.toLowerCase() === p.toLowerCase())) setRows([...rows, p]); setAdd(''); };
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="scroll">
        <table className="tbl">
          <thead><tr><th>Poste</th>{services.map((v: any) => {
            // La roulette = le nombre de personnes au planning ce jour-là pour ce service. La tourner ouvre le planning de ce jour.
            const total = plannedDay?.services.find((x: any) => x.id === v.id)?.staff ?? 0;
            const placed = rows.reduce((t, p) => t + val(v.id, p), 0);
            return (
              <th key={v.id} style={{ textAlign: 'center', verticalAlign: 'top' }}>
                <div className="row" style={{ gap: 8, justifyContent: 'center', flexWrap: 'nowrap', alignItems: 'center' }}>
                  <span>{v.label}</span>
                  {canTotal && plannedDay && <Wheel value={Math.min(total, WMAX)} label={`Personnes au planning le ${longDay(plannedDay.day).toLowerCase()}, service ${v.label} : changer au planning`}
                    onChange={(n) => goPlanning?.({ day: plannedDay.day, service: v.label, hours: svcHours(v), planned: total, wanted: n })} />}
                </div>
                {canTotal && (total > 0 || placed > 0) && (
                  <div className="small" style={{ fontWeight: 400, marginTop: 4, color: placed === total ? 'var(--ok)' : 'var(--gold2)' }}>
                    {placed < total ? `${total - placed} à répartir` : placed === total ? 'tout est réparti' : `${placed - total} de plus que le planning`}
                  </div>
                )}
              </th>
            );
          })}</tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p}>
                <td><b>{p}</b></td>
                {services.map((v: any) => {
                  const n = val(v.id, p), pl = planned(v.id, p);
                  return (
                    <td key={v.id} style={{ textAlign: 'center' }}>
                      <div className="row" style={{ gap: 6, justifyContent: 'center', flexWrap: 'nowrap' }}>
                        <button type="button" className="btn small" aria-label={`Un ${p} de moins au service ${v.label}`} onClick={() => set(v.id, p, n - 1)} style={{ minWidth: 40, padding: 0 }}>−</button>
                        <b style={{ minWidth: 24, fontSize: 18, color: n ? 'var(--gold2)' : 'var(--mute)' }} aria-live="polite">{n}</b>
                        <button type="button" className="btn small" aria-label={`Un ${p} de plus au service ${v.label}`} onClick={() => set(v.id, p, n + 1)} style={{ minWidth: 40, padding: 0 }}>+</button>
                      </div>
                      {pl != null && (n > 0 || pl > 0) && (
                        <div className="small" style={{ marginTop: 4, color: pl === n ? 'var(--mute)' : 'var(--gold2)' }}>{pl} prévu{pl > 1 ? 's' : ''}{n > pl ? ` · ${n - pl} en plus` : n < pl ? ` · ${pl - n} en moins` : ''}</div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {day && <div className="mute small">Sous chaque chiffre : combien sont prévus au planning le {longDay(day.day).toLowerCase()}, et combien vous en mettez en plus ou en moins.</div>}
      {!rows.length && <div className="mute small">Aucun poste pour l’instant : indiquez le poste de chacun dans Équipe, ou ajoutez-en un ici.</div>}
      <div className="row">
        <input className="input" aria-label="Ajouter un poste" placeholder="Ajouter un poste (ex. Runner)" value={add} onChange={(e) => setAdd(e.target.value)} maxLength={40}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addRow(); } }} style={{ maxWidth: 260 }} />
        <button type="button" className="btn small" onClick={addRow} disabled={!add.trim()}>Ajouter</button>
      </div>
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
