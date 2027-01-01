'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, dayMonth, fmtDay, longDay, mondayOf, shortDay, today } from '@/lib/util';
import { nameKey, parseDate, parsePlanning, parseTable } from '@/lib/importPlanning';
import { RULES } from '@/lib/rules';
import { api, useAction, WeekNav } from '../ui';
import { focusOf, Shortages, type Focus } from './Effectif';
import { samePoste } from '@/lib/staffing';
export type { Focus };
import { ABS_LABEL, rangeText } from '@/lib/absence';

type Sel = { userId: string; day: string } | null;

export function Planning({ start, setStart, goTeam, goEffectif, focus, setFocus }: {
  start: string; setStart: (s: string) => void; goTeam: () => void; goEffectif?: () => void; focus?: Focus | null; setFocus?: (f: Focus | null) => void;
}) {
  const [d, setD] = useState<any>(null);
  // Seulement les personnes d'un ou plusieurs postes (choisi ici, ou en arrivant d'Effectif).
  const [only, setOnly] = useState<{ label: string; postes: string[] } | null>(focus ? { label: focus.label, postes: focus.postes } : null);
  const focusBox = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'week' | 'month'>('week');
  const [auto, setAuto] = useState(false);
  // Une mission d'extra préparée depuis un manque (jour et poste déjà remplis).
  const [missionDraft, setMissionDraft] = useState<{ day: string; poste: string } | null>(null);
  // Glisser-déposer un horaire : appui long (doigt) ou clic-glisser (souris), puis « Déplacer » ou « Copier ».
  const [drag, setDrag] = useState<{ label: string; x: number; y: number } | null>(null);
  const [drop, setDrop] = useState<{ id: string; label: string; from: string; fromDay: string; userId: string; day: string } | null>(null);
  const dragged = useRef(false);
  const grid = useRef<HTMLDivElement>(null);
  const cur = useRef<{ id: string; label: string; userId: string; day: string; x0: number; y0: number; on: boolean; timer?: any; x: number; y: number } | null>(null);
  const finishDrag = () => {
    const st = cur.current; cur.current = null;
    if (!st?.on) return;
    setDrag(null);
    dragged.current = true; setTimeout(() => { dragged.current = false; }, 400);
    const el = document.elementFromPoint(st.x, st.y)?.closest('[data-cell]') as HTMLElement | null;
    if (el && el.dataset.user && el.dataset.day && !(el.dataset.user === st.userId && el.dataset.day === st.day))
      setDrop({ id: st.id, label: st.label, from: st.userId, fromDay: st.day, userId: el.dataset.user, day: el.dataset.day });
  };
  const chipAt = (t: EventTarget | null) => {
    const chip = (t as HTMLElement | null)?.closest?.('[data-shift]') as HTMLElement | null;
    const cell = chip?.closest('[data-cell]') as HTMLElement | null;
    return chip && cell ? { id: chip.dataset.shift!, label: chip.dataset.label || '', userId: cell.dataset.user!, day: cell.dataset.day! } : null;
  };
  useEffect(() => {
    const g = grid.current;
    if (!g) return;
    const start = (e: TouchEvent) => {
      const c = chipAt(e.target); if (!c || e.touches.length !== 1) return;
      const t0 = e.touches[0];
      cur.current = { ...c, x0: t0.clientX, y0: t0.clientY, x: t0.clientX, y: t0.clientY, on: false };
      cur.current.timer = setTimeout(() => { if (cur.current) { cur.current.on = true; setDrag({ label: c.label, x: cur.current.x, y: cur.current.y }); navigator.vibrate?.(15); } }, 350);
    };
    const move = (e: TouchEvent) => {
      const st = cur.current; if (!st) return;
      const t0 = e.touches[0]; st.x = t0.clientX; st.y = t0.clientY;
      if (st.on) { e.preventDefault(); setDrag({ label: st.label, x: st.x, y: st.y }); }
      else if (Math.hypot(st.x - st.x0, st.y - st.y0) > 10) { clearTimeout(st.timer); cur.current = null; }
    };
    const end = () => { if (cur.current && !cur.current.on) { clearTimeout(cur.current.timer); cur.current = null; } else finishDrag(); };
    g.addEventListener('touchstart', start, { passive: true });
    g.addEventListener('touchmove', move, { passive: false });
    g.addEventListener('touchend', end); g.addEventListener('touchcancel', end);
    return () => { g.removeEventListener('touchstart', start); g.removeEventListener('touchmove', move); g.removeEventListener('touchend', end); g.removeEventListener('touchcancel', end); };
  });
  const mouseDown = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const c = chipAt(e.target); if (!c) return;
    cur.current = { ...c, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, on: false };
    const mv = (ev: PointerEvent) => {
      const st = cur.current; if (!st) return;
      st.x = ev.clientX; st.y = ev.clientY;
      if (!st.on && Math.hypot(st.x - st.x0, st.y - st.y0) > 6) st.on = true;
      if (st.on) setDrag({ label: st.label, x: st.x, y: st.y });
    };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); finishDrag(); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };
  useEffect(() => { if (focus) setOnly({ label: focus.label, postes: focus.postes }); }, [focus]);
  useEffect(() => { if (focus && d) focusBox.current?.scrollIntoView({ block: 'start' }); }, [focus, !!d]);
  const [sel, setSel] = useState<Sel>(null);
  const [replace, setReplace] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [importing, setImporting] = useState(false);
  const a = useAction();
  const load = useCallback(async () => { setD(await api(`/api/manager?view=week&start=${start}`)); }, [start]);
  // Un message à garder quand on change de semaine (après un import, on va à la première semaine importée).
  const keep = useRef('');
  useEffect(() => { setMsg(keep.current); keep.current = ''; load().catch((e) => a.setErr(e.message)); }, [load]);

  if (!d) return <p className="mute">{a.err || 'Chargement…'}</p>;
  const t = today();
  const emp = sel && d.employees.find((e: any) => e.id === sel.userId);
  const inMission = (e: any, day: string) => e.contract !== 'interim' || (day >= e.mission_start && day <= e.mission_end);
  // Avant sa date d'embauche, une recrue n'est pas planifiable : la case dit quand elle débute.
  const before = (e: any, day: string) => !!e.hire_date && day < e.hire_date;
  const shown = only ? d.employees.filter((e: any) => only.postes.some((p) => samePoste(p, e.poste || ''))) : d.employees;
  const posteList = [...new Set(d.employees.map((e: any) => (e.poste || '').trim()).filter(Boolean))].sort() as string[];
  const hot = focus && d.days.includes(focus.day) ? focus.day : null;
  const goFocus = (f: Focus) => { if (setFocus) setFocus(f); else setOnly({ label: f.label, postes: f.postes }); };
  // RH et comptabilité : le planning en lecture (la RH marque quand même les absences).
  const canPlan = d.can?.plan !== false;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row between">
        <h1>Planning {mode === 'week' ? d.label : 'du mois'}</h1>
        <div className="row" style={{ gap: 10 }}>
          <div className="chips" role="group" aria-label="Affichage">
            <button type="button" className="chip" aria-pressed={mode === 'week'} onClick={() => setMode('week')}>Semaine</button>
            <button type="button" className="chip" aria-pressed={mode === 'month'} onClick={() => setMode('month')}>Mois</button>
          </div>
          {mode === 'week' && <WeekNav start={start} onChange={setStart} />}
        </div>
      </div>
      {mode === 'month' && <MonthView start={start} only={only} onOpen={(userId: string, day: string) => { setStart(mondayOf(day)); setMode('week'); setSel({ userId, day }); }} />}
      {mode === 'week' && <>

      {!canPlan && <div className="card line soft small">Vous voyez le planning sans le modifier{d.can?.team ? ' ; vous pouvez marquer ou accepter les absences' : ''}. Les horaires sont faits par la direction et les managers.</div>}
      {d.closed?.length > 0 && <div className="card line small" style={{ borderColor: 'var(--gold2)' }}>Cette semaine touche un mois clôturé : ces jours-là ne changent plus. Pour corriger, rouvrez le mois dans Heures.</div>}
      {canPlan && <div className="row between">
        <div className="row">
          <button className={d.dirty ? 'btn gold' : 'btn'} disabled={a.busy || !d.dirty}
            onClick={() => a.run(async () => {
              const r = await api('/api/manager', { action: 'publish', start });
              setMsg(r.message || (r.notified ? `Planning publié : ${r.notified} ${r.notified > 1 ? 'personnes prévenues' : 'personne prévenue'}.` : 'Planning publié.'));
              await load();
            })}>
            {d.dirty ? `Publier ${d.dirty} ${d.dirty > 1 ? 'changements' : 'changement'}` : d.published ? 'Planning publié' : 'Rien à publier'}
          </button>
          <button className="btn" disabled={a.busy} onClick={() => a.run(async () => {
            const r = await api('/api/manager', { action: 'copy-week', start });
            setMsg(r.copied ? `${r.copied} horaires copiés sur la semaine suivante (à publier là-bas).` : 'Rien à copier : la semaine suivante est déjà remplie.');
          })}>Copier sur la semaine suivante</button>
          {d.canImport && <button className="btn" onClick={() => setImporting(true)}>Importer un planning</button>}
          <button className="btn" disabled={a.busy} onClick={() => setAuto(true)}>Compléter automatiquement</button>
        </div>
        {d.seen.total > 0 && (
          <div className="row" style={{ gap: 12 }}>
            <span><b className="gold">{d.seen.count} sur {d.seen.total}</b> ont vu le planning</span>
            {d.seen.unseen.length > 0 && (
              <button className="btn small" disabled={a.busy} onClick={() => a.run(async () => {
                const r = await api('/api/manager', { action: 'remind', start });
                setMsg(r.sent ? `Relance envoyée à ${r.users} ${r.users > 1 ? 'personnes' : 'personne'}.` : "Personne à relancer n'a activé les notifications sur son téléphone.");
              })}>Relancer</button>
            )}
          </div>
        )}
      </div>}
      {(msg || a.err) && <div role="status" className={a.err ? 'err' : 'note'}>{a.err || msg}</div>}
      {d.seen.unseen.length > 0 && <div className="mute small">Pas encore vu : {d.seen.unseen.join(', ')}</div>}
      {d.holidays?.some(Boolean) && <div className="mute small">Jour férié cette semaine : {d.days.map((day: string, i: number) => d.holidays[i] ? `${d.holidays[i]} (${longDay(day)})` : null).filter(Boolean).join(', ')}.</div>}
      {d.alerts?.length > 0 && <LawAlerts list={d.alerts} convention={d.convention} />}
      <AbsRequests list={d.absRequests || []} reload={load} />
      {canPlan && <SwapRequests list={d.swaps || []} reload={load} />}
      {canPlan && <MissionsCard onReplace={setReplace} list={d.missions || []} presets={d.presets} postes={[...new Set(d.employees.map((e: any) => (e.poste || '').trim()).filter(Boolean))].sort() as string[]} reload={load} draft={missionDraft} clearDraft={() => setMissionDraft(null)} />}
      {d.shortages?.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <Shortages list={d.shortages} onAdd={(day, x) => goFocus(focusOf(day, x))} onMission={(day, x) => { setMissionDraft({ day, poste: x.postes?.[0] || x.poste }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
          {goEffectif && <div className="mute small">Calculé d’après ce qui est réglé dans <button type="button" className="linkish" onClick={goEffectif}>Effectif</button>.</div>}
        </div>
      )}

      {hot && focus && (
        <div ref={focusBox} className="card goldcard stack" role="status" style={{ gap: 8, scrollMarginTop: 12 }}>
          <b>{focus.text || `${longDay(focus.day)} · ${focus.label}`}</b>
          <div className="small">Touchez une case du {longDay(focus.day).toLowerCase()} (colonne entourée) pour ajouter ou retirer un horaire.{only ? ` Seules les personnes « ${only.label} » sont affichées.` : ''}</div>
          <div className="row" style={{ gap: 8 }}>
            {only && <button type="button" className="btn small" style={{ borderColor: 'var(--dark)', color: 'var(--dark)' }} onClick={() => setOnly(null)}>Voir tout le monde</button>}
            {goEffectif && <button type="button" className="btn small" style={{ borderColor: 'var(--dark)', color: 'var(--dark)' }} onClick={goEffectif}>Retour à l’effectif</button>}
            <button type="button" className="btn dark small" onClick={() => { setFocus?.(null); setOnly(null); }}>Fermer</button>
          </div>
        </div>
      )}
      {posteList.length > 1 && (
        <label className="row" style={{ gap: 8 }}>
          <span className="soft small">Afficher</span>
          <select className="input" style={{ width: 'auto', minWidth: 220 }} value={only ? only.label : ''}
            onChange={(e) => { const v = e.target.value; setOnly(!v ? null : only && v === only.label ? only : { label: v, postes: [v] }); }}>
            <option value="">Tous les postes ({d.employees.length})</option>
            {only && !posteList.some((p) => p === only.label) && <option value={only.label}>{only.label} ({shown.length})</option>}
            {posteList.map((p) => <option key={p} value={p}>{p} ({d.employees.filter((e: any) => samePoste(p, e.poste || '')).length})</option>)}
          </select>
        </label>
      )}

      {d.employees.length === 0 ? (
        <div className="card stack">
          <h2>Ajoutez votre équipe</h2>
          <div className="soft">Commencez par ajouter vos employés et vos intérimaires. Ensuite, vous remplirez leurs horaires ici.</div>
          <div className="row"><button className="btn gold" onClick={goTeam}>Ajouter mon équipe</button>
            {d.canImport && <button className="btn" onClick={() => setImporting(true)}>Importer mon planning (Excel)</button>}</div>
        </div>
      ) : (
        <div className="scroll card" style={{ padding: 0 }} ref={canPlan ? grid : undefined} onPointerDown={canPlan ? mouseDown : undefined}>
          <table className="plan">
            <thead>
              <tr>
                <th style={{ textAlign: 'left', paddingLeft: 16 }}>Équipe</th>
                {d.days.map((day: string, i: number) => (
                  <th key={day} className={day === t ? 'today' : ''} style={day === hot ? { boxShadow: 'inset 0 0 0 2px var(--gold2)', borderRadius: 10, color: 'var(--gold2)' } : undefined}>{shortDay(day)}
                    {d.holidays?.[i] && <small style={{ display: 'block', color: 'var(--gold2)', fontWeight: 600 }} title={d.holidays[i]}>Férié</small>}
                    {(() => { const n = (d.shortages || []).find((x: any) => x.day === day)?.items.reduce((t: number, x: any) => t + x.gap, 0); return n ? <small style={{ display: 'block', color: 'var(--warn)', fontWeight: 600 }}>il manque {n}</small> : null; })()}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((e: any) => (
                <tr key={e.id}>
                  <th scope="row" className="who">{e.name}<small>{e.poste || '—'}{e.contract === 'interim' ? ' · intérim' : ''}{e.minor ? ' · moins de 18 ans' : ''}</small></th>
                  {d.days.map((day: string) => {
                    const list = d.shifts.filter((s: any) => s.user_id === e.id && s.day === day);
                    const abs = (d.absences || []).find((x: any) => x.user_id === e.id && x.day === day);
                    const asked = !abs && (d.absRequests || []).find((r: any) => r.userId === e.id && r.from <= day && r.to >= day);
                    const notYet = before(e, day) && list.length === 0;
                    const ok = inMission(e, day) && !notYet;
                    const pressed = !!sel && sel.userId === e.id && sel.day === day;
                    return (
                      <td key={day} data-cell="" data-user={e.id} data-day={day} style={day === hot ? { background: '#241e12' } : undefined}>
                        <button type="button" className={`cell${ok ? '' : notYet ? ' soon' : ' off'}`} disabled={!ok} aria-pressed={pressed}
                          aria-label={notYet ? `${e.name}, ${longDay(day)} : débute le ${dayMonth(e.hire_date)}` : `${e.name}, ${longDay(day)}`} onClick={() => { if (!dragged.current) setSel({ userId: e.id, day }); }}>
                          {notYet ? <span>Débute le<small>{fmtDay(e.hire_date, { day: 'numeric', month: 'short' })}</small></span> : !ok ? <span>Hors mission</span> : list.length === 0 ? (abs ? <span className="abs" title="Absence">{abs.code}</span> : asked ? null : <span>Repos</span>) : list.map((s: any) => (
                            s.d_on
                              ? <span key={s.id} data-shift={s.id} data-label={`${s.d_start}–${s.d_end}`} className={`s${s.dirty ? ' dirty' : ''}`}>{s.d_label || 'Service'}<small>{s.d_start} – {s.d_end}</small></span>
                              : <span key={s.id} className="s gone">Retiré<small>{s.p_start} – {s.p_end}</small></span>
                          ))}
                          {ok && asked && <span className="abs asked" title={`Demande de ${asked.label.toLowerCase()} en attente`}>{asked.code} ?</span>}
                          {ok && (() => { const un = (d.unavail || []).filter((x: any) => x.user_id === e.id && x.day === day); return un.length ? <small className="unav" title={`Indisponible ${un.map((x: any) => x.text).join(', ')}`}>{un.some((x: any) => x.whole) ? 'Indispo' : 'Indispo en partie'}</small> : null; })()}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mute small">Les cases entourées en orange ne sont pas encore publiées : vos employés voient l'ancienne version jusqu'à ce que vous cliquiez sur « Publier ». Pour déplacer ou copier un horaire, appuyez longuement dessus (ou cliquez-glissez) et déposez-le dans une autre case. « Indispo » : la personne a dit dans son appli qu’elle ne peut pas travailler ce jour-là. Les échanges d’horaires entre employés s’affichent au-dessus du tableau quand un collègue en a pris un.</div>
      </>}
      {auto && <AutoPlan start={start} close={() => setAuto(false)} done={async (n: number) => { setAuto(false); setMsg(`${n} horaire${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''} (entouré${n > 1 ? 's' : ''} en orange) : vérifiez-les, puis publiez.`); await load(); }} />}
      {drag && <div className="drag-ghost" style={{ left: drag.x + 10, top: drag.y + 10 }}>{drag.label}</div>}
      {drop && (() => {
        const to = d.employees.find((e: any) => e.id === drop.userId), from = d.employees.find((e: any) => e.id === drop.from);
        const go = (copy: boolean) => a.run(async () => {
          const r = await api('/api/manager', { action: 'shift-move', id: drop.id, userId: drop.userId, day: drop.day, copy });
          setDrop(null);
          setMsg(`Horaire ${copy ? 'copié' : 'déplacé'} (à publier).${r.warning ? ` ${r.warning}` : ''}`);
          await load();
        });
        return (
          <>
            <button className="shade" aria-label="Annuler" onClick={() => setDrop(null)} />
            <div className="sheet" role="dialog" aria-label="Déplacer ou copier l'horaire">
              <div className="in stack" style={{ gap: 12 }}>
                <h2>{drop.label}</h2>
                <div className="soft">De {from?.name} ({shortDay(drop.fromDay)}) vers <b>{to?.name}</b>, {longDay(drop.day).toLowerCase()}.</div>
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn gold" disabled={a.busy} onClick={() => go(false)}>Déplacer ici</button>
                  <button type="button" className="btn" disabled={a.busy} onClick={() => go(true)}>Copier ici</button>
                  <button type="button" className="btn" onClick={() => setDrop(null)}>Annuler</button>
                </div>
                <div className="err" role="alert">{a.err}</div>
              </div>
            </div>
          </>
        );
      })()}

      {importing && (
        <ImportPanel close={() => setImporting(false)} done={(r: any) => {
          setImporting(false);
          keep.current = `Planning importé : ${r.created} ${r.created > 1 ? 'personnes ajoutées' : 'personne ajoutée'} à l’équipe, ${r.matched} déjà là, ${r.shifts} horaires${r.absences ? ` et ${r.absences} absences` : ''}${r.published ? ', publiés' : ' à publier semaine par semaine'}.`;
          if (mondayOf(r.first) !== start) setStart(mondayOf(r.first)); else { setMsg(keep.current); keep.current = ''; load(); }
        }} />
      )}

      {sel && emp && (
        <Editor emp={emp} day={sel.day} presets={d.presets} notYet={before(emp, sel.day)} canPlan={canPlan} canAbs={canPlan || !!d.can?.team}
          locked={(d.closed || []).includes(sel.day.slice(0, 7))}
          gone={d.shifts.filter((s: any) => s.user_id === sel.userId && s.day === sel.day && !s.d_on && s.p_on)}
          onReplace={(id: string) => { setSel(null); setReplace(id); }}
          absence={(d.absences || []).find((x: any) => x.user_id === sel.userId && x.day === sel.day)?.code || ''}
          shifts={d.shifts.filter((s: any) => s.user_id === sel.userId && s.day === sel.day && s.d_on)}
          unavail={(d.unavail || []).filter((x: any) => x.user_id === sel.userId && x.day === sel.day).map((x: any) => x.text)}
          reload={load} close={() => setSel(null)} />
      )}
      {replace && <Replace shiftId={replace} close={() => setReplace(null)} done={async (m: string) => { setReplace(null); setMsg(m); await load(); }} />}
    </div>
  );
}

function Editor({ emp, day, presets, notYet, absence, shifts, gone = [], unavail = [], reload, close, canPlan = true, canAbs = true, locked = false, onReplace }: any) {
  const a = useAction();
  const [custom, setCustom] = useState(false);
  const [warning, setWarning] = useState('');
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [close]);
  const save = (s: any) => a.run(async () => {
    const r = await api('/api/manager', { action: 'shift-save', userId: emp.id, day, ...s });
    setWarning(r.warning || '');
    setCustom(false);
    await reload();
  });
  const del = (id: string) => a.run(async () => { await api('/api/manager', { action: 'shift-delete', id }); await reload(); });
  const [otherCode, setOtherCode] = useState('');
  const setAbs = (code: string) => a.run(async () => { await api('/api/manager', { action: 'absence-set', userId: emp.id, day, code }); setOtherCode(''); await reload(); });
  return (
    <>
      <button className="shade" aria-label="Fermer" onClick={close} />
      <div className="sheet" role="dialog" aria-label={`Horaires de ${emp.name}`}>
        <div className="in">
          <div className="row between">
            <div><h2>{emp.name}</h2><div className="soft">{longDay(day)}</div></div>
            <button className="btn small" onClick={close}>Fermer</button>
          </div>
          {unavail.length > 0 && <div className="card line small" style={{ padding: 12, borderColor: 'var(--warn)', color: 'var(--warn)' }}>{emp.name.split(' ')[0]} a indiqué ne pas être disponible : {unavail.join(', ')}.</div>}
          {warning && <div className="small" role="status" style={{ color: 'var(--warn)' }}>Horaire enregistré. {warning}</div>}
          {locked && <div className="card line small" style={{ padding: 12, borderColor: 'var(--gold2)' }}>Ce mois est clôturé : rien ne change ce jour-là. Pour corriger, rouvrez le mois dans Heures.</div>}
          {shifts.length === 0 && !absence && !gone.length && <div className="mute">Repos pour l'instant.</div>}
          {gone.map((s: any) => (
            <div key={s.id} className="card line row between" style={{ padding: 12, borderColor: 'var(--warn)' }}>
              <span>Horaire retiré : <b>{s.p_start}–{s.p_end}</b><div className="mute small">Encore visible par {emp.name.split(' ')[0]} jusqu’à la publication.</div></span>
              {canPlan && !locked && day >= today() && <button className="btn gold small" onClick={() => onReplace(s.id)}>Trouver un remplaçant</button>}
            </div>
          ))}
          {absence && (
            <div className="card line row between" style={{ padding: 12 }}>
              <span>Absence : <b>{absence}</b>{ABS_LABEL[absence] ? ` (${ABS_LABEL[absence]})` : ''}</span>
              {canAbs && !locked && <button className="btn small" disabled={a.busy} onClick={() => setAbs('')}>Enlever l’absence</button>}
            </div>
          )}
          {!canPlan && shifts.map((s: any) => <div key={s.id} className="card line row between" style={{ padding: 12 }}><b>{s.d_start}–{s.d_end}</b><span className="mute">{s.d_label}</span></div>)}
          {canPlan && shifts.map((s: any) => (
            <div key={s.id + s.d_start + s.d_end + s.d_label} className="stack" style={{ gap: 6 }}>
              <ShiftRow s={s} busy={a.busy || locked} onSave={save} onDelete={() => del(s.id)} />
              {!locked && day >= today() && <div><button type="button" className="btn small" onClick={() => onReplace(s.id)}>Absent ? Trouver un remplaçant</button></div>}
            </div>
          ))}
          {custom && <ShiftRow s={{ d_label: '', d_start: '09:00', d_end: '17:00' }} busy={a.busy} onSave={save} onDelete={() => setCustom(false)} />}
          {notYet && <div className="note" style={{ color: 'var(--warn)' }}>{emp.name} débute le {dayMonth(emp.hire_date)} : retirez cet horaire. Pour un début plus tôt, changez la date d’embauche dans sa fiche (Équipe).</div>}
          {!notYet && canPlan && !locked && <div className="stack" style={{ gap: 8 }}>
            <div className="soft small">Ajouter un horaire</div>
            <div className="chips">
              {presets.map((p: any) => (
                <button key={p.label} className="chip" disabled={a.busy}
                  onClick={() => save({ label: p.label, start: p.start, end: p.end })}>{p.label} {p.start}–{p.end}</button>
              ))}
              <button className="chip" onClick={() => setCustom(true)}>Autre horaire</button>
            </div>
          </div>}
          {!notYet && !absence && canAbs && !locked && (
            <div className="stack" style={{ gap: 8 }}>
              <div className="soft small">Ou marquer une absence{shifts.length ? ' (ses horaires de ce jour-là seront retirés)' : ''}</div>
              <div className="chips">
                {Object.entries(ABS_LABEL).map(([code, label]) => (
                  <button key={code} className="chip" disabled={a.busy} onClick={() => setAbs(code)}>{label}</button>
                ))}
              </div>
              <div className="row" style={{ gap: 8 }}>
                <input className="input" style={{ width: 160 }} aria-label="Autre code d’absence" placeholder="Autre code (ex. ABS)" value={otherCode} maxLength={12} onChange={(e) => setOtherCode(e.target.value.replace(/[^\p{L}]/gu, ''))} />
                <button className="btn small" disabled={a.busy || !otherCode} onClick={() => setAbs(otherCode)}>Marquer</button>
              </div>
            </div>
          )}
          {shifts.length > 0 && canPlan && !locked && (
            <button className="btn danger" disabled={a.busy} onClick={() => a.run(async () => {
              for (const s of shifts) await api('/api/manager', { action: 'shift-delete', id: s.id });
              await reload();
            })}>Mettre en repos ce jour-là</button>
          )}
          <div className="err" role="alert">{a.err}</div>
        </div>
      </div>
    </>
  );
}



/** Importer un planning tenu dans Excel ou Google Sheets : une ligne par personne, une colonne par jour. */
function ImportPanel({ close, done }: any) {
  const [text, setText] = useState('');
  const [file, setFile] = useState('');
  const [workbook, setWorkbook] = useState<any>(null);
  const [sheets, setSheets] = useState<string[]>([]);
  const [sheetName, setSheetName] = useState('');
  const [poste, setPoste] = useState('');
  const [publish, setPublish] = useState(true);
  // Pendant la lecture d'un fichier (un PDF scanné peut prendre une minute), et ce qu'il faut vérifier ensuite.
  const [reading, setReading] = useState('');
  const [warn, setWarn] = useState('');
  const [team, setTeam] = useState<Set<string> | null>(null);
  const [showNames, setShowNames] = useState(false);
  const a = useAction();
  useEffect(() => {
    api('/api/manager?view=team').then((r) => setTeam(new Set((r.team || []).map((p: any) => nameKey(p.name))))).catch(() => setTeam(new Set()));
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [close]);
  const res = useMemo(() => (text.trim() ? parsePlanning(parseTable(text), today()) : null), [text]);
  const fresh = res && team ? res.people.filter((p) => !team.has(nameKey(p.name))) : [];
  const noPoste = fresh.filter((p) => !p.poste).length;
  const readFile = async (f: File) => {
    const ext = f.name.toLowerCase().split('.').pop();
    const buf = await f.arrayBuffer();
    if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
      // Un CSV d'Excel peut être en Windows-1252.
      let t = new TextDecoder('utf-8').decode(buf);
      if (t.includes('\uFFFD')) t = new TextDecoder('windows-1252').decode(buf);
      setWorkbook(null); setSheets([]); setSheetName('');
      setFile(f.name); setText(t); return;
    }
    setWarn('');
    // Les lecteurs Excel et PDF sont servis par Relève (public/vendor) ; l'OCR, rarement utile, vient d'un CDN, version figée et vérifiée.
    const loadScript = (src: string, integrity?: string) => new Promise<void>((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`) as HTMLScriptElement | null;
      if (existing?.dataset.loaded === 'yes') return resolve();
      const script = existing || document.createElement('script');
      if (integrity) { script.integrity = integrity; script.crossOrigin = 'anonymous'; }
      script.src = src;
      script.onload = () => { script.dataset.loaded = 'yes'; resolve(); };
      script.onerror = () => reject(new Error('Impossible de charger le lecteur de fichier.'));
      if (!existing) document.head.appendChild(script);
    });
    if (ext === 'xlsx' || ext === 'xls' || ext === 'xlsm' || ext === 'xlsb' || ext === 'ods') {
      await loadScript('/vendor/xlsx.full.min.js');
      const XLSX = (window as any).XLSX;
      if (!XLSX) throw new Error('Lecteur Excel indisponible.');
      const book = XLSX.read(buf, { type: 'array', cellDates: false });
      const names: string[] = book.SheetNames || [];
      if (!names.length) throw new Error('Aucune feuille trouvée dans ce classeur.');
      const selected = names[0];
      const sheet = book.Sheets[selected];
      const t = XLSX.utils.sheet_to_csv(sheet, { FS: '\t', blankrows: false });
      setWorkbook(book); setSheets(names); setSheetName(selected);
      setFile(f.name); setText(t); return;
    }
    if (ext === 'pdf') {
      setWorkbook(null); setSheets([]); setSheetName('');
      await loadScript('/vendor/pdf.min.js');
      const pdfjs = (window as any).pdfjsLib;
      if (!pdfjs) throw new Error('Lecteur PDF indisponible.');
      pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.js';
      const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
      // Reconstituer le vrai tableau PDF à partir des coordonnées des dates.
      // L'extraction linéaire PDF.js mélangeait les cellules et pouvait perdre les
      // premiers jours ou fusionner des lignes. Les positions des 31 dates servent
      // de repères horizontaux pour affecter chaque texte à sa bonne colonne.
      // Lire toutes les pages : certains plannings répartissent les salariés sur plusieurs pages.
      // Chaque page possède son propre repère de dates ; on conserve une seule ligne d'en-tête
      // et on concatène les salariés. Le parseur fusionne ensuite les homonymes exacts.
      const tableRows: string[][] = [];
      let headerWritten = false;
      let pagesWithDateHeader = 0;
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        const rawItems = content.items
          .filter((x: any) => typeof x.str === 'string' && x.str.trim())
          .map((x: any) => ({ x: x.transform[4], y: x.transform[5], w: x.width || 0, text: x.str.trim() }));
        const dateItems = rawItems
          .map((x: any) => ({ ...x, date: parseDate(x.text, today()) }))
          .filter((x: any) => x.date)
          .sort((a: any, b: any) => a.x - b.x);
        // Une page sans ligne de dates (légende, page de suite sans en-tête) ne peut pas être alignée sûrement.
        if (dateItems.length < 5) continue;
        pagesWithDateHeader++;
        // Le milieu de chaque date sert de repère de colonne ; la ligne des dates, de repère du haut du tableau.
        const colX = dateItems.map((x: any) => x.x + x.w / 2);
        const left = dateItems[0].x;
        const headerY = dateItems.reduce((sum: number, x: any) => sum + x.y, 0) / dateItems.length;
        // Les étiquettes de gauche (noms, mais aussi « TO », la ligne des totaux) : une par ligne du tableau.
        const lines: { y: number; name: string }[] = [];
        for (const item of rawItems.filter((x: any) => x.x + x.w < left - 6 && x.y < headerY - 4 && /\p{L}/u.test(x.text)).sort((a: any, b: any) => b.y - a.y)) {
          let line = lines.find((v) => Math.abs(v.y - item.y) <= 3);
          if (!line) { line = { y: item.y, name: '' }; lines.push(line); }
          line.name += (line.name ? ' ' : '') + item.text;
        }
        lines.sort((a, b) => b.y - a.y);
        if (!headerWritten) {
          tableRows.push(['Nom', ...dateItems.map((x: any) => x.text)]);
          headerWritten = true;
        }
        const ignored = /^(TO|TOTAL|JANVIER|F[ÉE]VRIER|MARS|AVRIL|MAI|JUIN|JUILLET|AO[ÛU]T|SEPTEMBRE|OCTOBRE|NOVEMBRE|D[ÉE]CEMBRE|LUNDI|MARDI|MERCREDI|JEUDI|VENDREDI|SAMEDI|DIMANCHE)$/i;
        lines.forEach((line, k) => {
          // Une ligne du tableau va à mi-chemin de ses voisines : un horaire écrit sur deux lignes (« 6h30- » au-dessus de « 14h30 »)
          // reste entier, sans déborder sur la personne suivante.
          const up = k > 0 ? (lines[k - 1].y + line.y) / 2 : headerY - 4;
          const down = k + 1 < lines.length ? (line.y + lines[k + 1].y) / 2 : line.y - (k > 0 ? (lines[k - 1].y - line.y) / 2 : 14);
          if (ignored.test(line.name.trim())) return;
          const cells: { x: number; y: number; text: string }[][] = colX.map(() => []);
          for (const item of rawItems) {
            if (item.y > up || item.y <= down || item.x < left - 10) continue;
            const cx = item.x + item.w / 2;
            let col = 0, distance = Infinity;
            colX.forEach((x: number, i: number) => { const dd = Math.abs(cx - x); if (dd < distance) { distance = dd; col = i; } });
            if (distance <= 20) cells[col].push(item);
          }
          // Dans une case : de haut en bas, puis de gauche à droite ; « 6h30- 14h30 » devient « 6h30-14h30 ».
          const texts = cells.map((parts) => parts.sort((a, b) => b.y - a.y || a.x - b.x).map((v) => v.text).join(' ').replace(/\s*-\s*/g, '-').trim());
          tableRows.push([line.name.replace(/\s+/g, ' ').trim(), ...texts]);
        });
      }
      const t = tableRows.map((r) => r.join('\t')).join('\n');
      // Certains plannings sont des scans (image dans le PDF) : PDF.js ne trouve alors aucun texte.
      const textImport = parsePlanning(parseTable(t), today());
      // Le texte du PDF suffit : on ne passe pas à l'OCR. Une page sans ligne de dates est signalée, jamais ignorée en silence.
      if (!textImport.error && pagesWithDateHeader > 0) {
        if (pagesWithDateHeader < pdf.numPages) {
          const n = pdf.numPages - pagesWithDateHeader;
          setWarn(`${n} page${n > 1 ? 's' : ''} du PDF sans ligne de dates ${n > 1 ? 'n’ont' : 'n’a'} pas été lue${n > 1 ? 's' : ''} (légende ou page de suite). Vérifiez dans l’aperçu que tout le monde est là.`);
        }
        setFile(f.name); setText(t); return;
      }
      setReading('PDF scanné : lecture de l’image (OCR). Cela peut prendre une minute ou deux…');
      await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js', 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F');
      const Tesseract = (window as any).Tesseract;
      if (!Tesseract) throw new Error('Le lecteur OCR est indisponible.');
      const worker = await Tesseract.createWorker('fra+eng');
      try {
        const rows: string[][] = [];
        for (let p = 1; p <= pdf.numPages; p++) {
          const page = await pdf.getPage(p);
          const viewport = page.getViewport({ scale: 4 });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Impossible de préparer la page PDF.');
          await page.render({ canvasContext: ctx, viewport }).promise;
          const result = await worker.recognize(canvas);
          const words = (result.data.words || []).filter((w: any) => w.text && w.text.trim());
          const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const vertical: number[] = [], horizontal: number[] = [];
          for (let x = 0; x < canvas.width; x++) {
            let dark = 0;
            for (let y = Math.floor(canvas.height * .08); y < canvas.height * .94; y += 2) {
              const k = (y * canvas.width + x) * 4;
              if (image.data[k] < 105 && image.data[k + 1] < 105 && image.data[k + 2] < 105) dark++;
            }
            if (dark > canvas.height * .18) vertical.push(x);
          }
          for (let y = 0; y < canvas.height; y++) {
            let dark = 0;
            for (let x = 0; x < canvas.width; x += 2) {
              const k = (y * canvas.width + x) * 4;
              if (image.data[k] < 105 && image.data[k + 1] < 105 && image.data[k + 2] < 105) dark++;
            }
            if (dark > canvas.width * .18) horizontal.push(y);
          }
          const centers = (values: number[]) => {
            const out: number[] = [];
            for (const v of values) {
              if (!out.length || v - out[out.length - 1] > 4) out.push(v);
              else out[out.length - 1] = Math.round((out[out.length - 1] + v) / 2);
            }
            return out;
          };
          const xs = centers(vertical), ys = centers(horizontal);
          if (xs.length >= 5 && ys.length >= 5) {
            const grid: string[][] = Array.from({ length: ys.length - 1 }, () => Array(xs.length - 1).fill(''));
            for (const w of words) {
              const x = (w.bbox.x0 + w.bbox.x1) / 2, y = (w.bbox.y0 + w.bbox.y1) / 2;
              const col = xs.findIndex((v, i) => x >= v && x < (xs[i + 1] ?? Infinity));
              const row = ys.findIndex((v, i) => y >= v && y < (ys[i + 1] ?? Infinity));
              if (row >= 0 && col >= 0) grid[row][col] += (grid[row][col] ? ' ' : '') + w.text.trim();
            }
            rows.push(...grid.filter((r) => r.some((v) => v.trim())));
          } else {
            const lines: any[][] = [];
            for (const w of words.sort((a: any, b: any) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0)) {
              let line = lines.find((v) => Math.abs(v[0].bbox.y0 - w.bbox.y0) < 18);
              if (!line) { line = []; lines.push(line); }
              line.push(w);
            }
            for (const line of lines) {
              line.sort((a, b) => a.bbox.x0 - b.bbox.x0);
              const row: string[] = [];
              for (const w of line) {
                const col = Math.round(w.bbox.x0 / (canvas.width / 32));
                row[col] = (row[col] ? row[col] + ' ' : '') + w.text.trim();
              }
              rows.push(row);
            }
          }
        }
        const ocrText = rows.map((r) => r.map((v) => v || '').join('\t')).join('\n');
        if (parsePlanning(rows, today()).error) throw new Error('Le PDF est bien lu, mais les dates ou les colonnes du tableau restent illisibles. Essayez un PDF plus net ou un Excel.');
        setWarn('PDF scanné, lu par OCR : vérifiez bien les noms et les horaires dans l’aperçu.');
        setFile(f.name); setText(ocrText); return;
      } finally { await worker.terminate(); }
    }
    throw new Error('Format non pris en charge. Utilisez PDF, Excel (XLS, XLSX, XLSM, XLSB), ODS, CSV, TSV ou TXT.');
  };
  return (
    <>
      <button className="shade" aria-label="Fermer" onClick={close} />
      <div className="sheet" role="dialog" aria-label="Importer un planning">
        <div className="in">
          <div className="row between">
            <h2>Importer un planning</h2>
            <button className="btn small" onClick={close}>Fermer</button>
          </div>
          <div className="soft small">Depuis un PDF, Excel, ODS ou CSV : une ligne par personne, une colonne par jour. Pour les PDF, vérifiez soigneusement l’aperçu, car la disposition du tableau peut varier. Première colonne : le nom ; en-tête : les dates (1/12, 01/12/2026…). Dans les cases : les horaires (8h-16h, 6h30-14h30), R pour repos, ou un code d’absence (CP, AM…). Une colonne « Poste » est reprise si elle existe.</div>
          <label className="field">Fichier PDF, Excel, ODS, CSV, TSV ou TXT
            <input className="input" type="file" accept=".pdf,.xlsx,.xls,.xlsm,.xlsb,.ods,.csv,.tsv,.txt,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,text/plain"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                a.setErr(''); setReading('Lecture du fichier…');
                // Nos messages sont en français ; une erreur technique (en anglais) devient « Fichier illisible ».
                readFile(f).catch((err) => a.setErr(/[éèàêçô’]|^(Aucune|Impossible|Format|Lecteur|Le )/.test(err?.message || '') ? err.message : 'Fichier illisible.')).finally(() => setReading(''));
              }} />
          </label>
          {sheets.length > 1 && workbook && <label className="field">Feuille du classeur Excel
            <select className="input" value={sheetName} onChange={(e) => {
              const next = e.target.value;
              const XLSX = (window as any).XLSX;
              const sheet = workbook.Sheets[next];
              if (sheet && XLSX) { setSheetName(next); setText(XLSX.utils.sheet_to_csv(sheet, { FS: '\t', blankrows: false })); }
            }}>{sheets.map((name) => <option key={name} value={name}>{name}</option>)}</select>
          </label>}
          <label className="field">Ou collez ici les cases copiées depuis Excel (avec la ligne des dates)
            <textarea className="input" rows={4} value={file ? '' : text} placeholder={file ? `Fichier : ${file}` : 'Nom	1/12	2/12…'} onChange={(e) => { setFile(''); setWorkbook(null); setSheets([]); setSheetName(''); setText(e.target.value); }} />
          </label>
          {reading && <div className="note" role="status">{reading}</div>}
          {warn && !reading && <div className="small" role="status" style={{ color: 'var(--warn)' }}>{warn}</div>}
          {res?.error && <div className="err" role="alert">{res.error}</div>}
          {res && !res.error && (
            <div className="card line stack" style={{ gap: 6, padding: 12 }}>
              <b>Aperçu</b>
              <div>{res.people.length} personnes{team ? ` : ${fresh.length} ${fresh.length > 1 ? 'nouvelles' : 'nouvelle'}, ${res.people.length - fresh.length} déjà dans l’équipe` : ''}</div>
              <div>Du {dayMonth(res.dates[0])} au {dayMonth(res.dates[res.dates.length - 1])} : {res.shiftCount} horaires</div>
              {Object.keys(res.codes).length > 0 && <div>Absences reprises : {Object.entries(res.codes).map(([k, n]) => `${k} (${n})`).join(', ')}</div>}
              {res.unknown.length > 0 && <div className="small" style={{ color: "var(--warn)" }}>{res.unknown.length} {res.unknown.length > 1 ? 'cases non comprises seront ignorées' : 'case non comprise sera ignorée'} : {res.unknown.slice(0, 4).map((u) => `${u.name} le ${dayMonth(u.day)} « ${u.text} »`).join(', ')}{res.unknown.length > 4 ? '…' : ''}</div>}
              {res.skipped.length > 0 && <div className="small mute">{res.skipped.length} {res.skipped.length > 1 ? 'lignes' : 'ligne'} sans aucun horaire, repos ni absence, pas {res.skipped.length > 1 ? 'importées' : 'importée'} : {res.skipped.slice(0, 6).join(', ')}{res.skipped.length > 6 ? '…' : ''}. Si c’est une personne, ajoutez-la dans Équipe.</div>}
              <div className="small">Pour ces personnes, les jours du fichier remplacent ce qui est déjà au planning.</div>
              <button type="button" className="btn small" style={{ alignSelf: 'flex-start' }} onClick={() => setShowNames(!showNames)}>{showNames ? 'Cacher les noms' : 'Voir les noms'}</button>
              {showNames && <div className="small">{res.people.map((p) => p.name + (team && !team.has(nameKey(p.name)) ? ' (nouveau)' : '')).join(', ')}</div>}
            </div>
          )}
          {res && !res.error && noPoste > 0 && (
            <label className="field">Poste des {noPoste} nouvelles personnes sans poste (ex. Étages)
              <input className="input" value={poste} maxLength={40} onChange={(e) => setPoste(e.target.value)} />
            </label>
          )}
          {res && !res.error && (
            <label className="row" style={{ gap: 10, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
              <input type="checkbox" style={{ marginTop: 4, flex: 'none' }} checked={publish} onChange={(e) => setPublish(e.target.checked)} />
              <span>Publier tout de suite (sinon, à publier semaine par semaine). Personne n’est prévenu par l’import.</span>
            </label>
          )}
          <div className="err" role="alert">{a.err}</div>
          <button className="btn gold" disabled={a.busy || !res || !!res.error} onClick={() => a.run(async () => {
            const r = await api('/api/manager', { action: 'import-planning', people: res!.people, dates: res!.dates, poste, publish });
            done(r);
          })}>{a.busy ? 'Import en cours…' : res && !res.error ? `Importer ${res.people.length} personnes` : 'Importer'}</button>
        </div>
      </div>
    </>
  );
}

function ShiftRow({ s, busy, onSave, onDelete }: any) {
  const [label, setLabel] = useState(s.d_label || '');
  const [startT, setStartT] = useState(s.d_start);
  const [endT, setEndT] = useState(s.d_end);
  const changed = !s.id || label !== (s.d_label || '') || startT !== s.d_start || endT !== s.d_end;
  return (
    <div className="card line row" style={{ padding: 12 }}>
      <input className="input" style={{ flex: '1 1 120px' }} aria-label="Nom du service" placeholder="Service" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={30} />
      <input className="input" style={{ width: 140 }} type="time" aria-label="Début" value={startT} onChange={(e) => setStartT(e.target.value)} />
      <input className="input" style={{ width: 140 }} type="time" aria-label="Fin" value={endT} onChange={(e) => setEndT(e.target.value)} />
      <button className="btn gold small" disabled={busy || !changed} onClick={() => onSave({ id: s.id, label, start: startT, end: endT })}>Enregistrer</button>
      <button className="btn small" disabled={busy} onClick={onDelete}>{s.id ? 'Retirer' : 'Annuler'}</button>
    </div>
  );
}

/** Les alertes Code du travail / convention HCR sur le planning de la semaine (elles n'empêchent pas de publier). */
function LawAlerts({ list, convention }: { list: any[]; convention: string }) {
  const [open, setOpen] = useState(list.length <= 4);
  const danger = list.filter((x) => x.level === 'danger').length;
  return (
    <div className="card stack" style={{ gap: 8, border: `1px solid ${danger ? 'var(--minus)' : 'var(--gold)'}` }}>
      <button type="button" className="row between" onClick={() => setOpen(!open)} aria-expanded={open}
        style={{ background: 'none', border: 0, color: 'inherit', font: 'inherit', padding: 0, cursor: 'pointer', textAlign: 'left' }}>
        <b style={{ color: danger ? 'var(--minus)' : 'var(--gold2)' }}>
          {list.length} alerte{list.length > 1 ? 's' : ''} sur le temps de travail ({convention === 'hcr' ? 'convention HCR' : 'Code du travail'})
        </b>
        <span className="mute small">{open ? 'Masquer' : 'Voir'}</span>
      </button>
      {open && list.map((x, i) => <AlertLine key={i} x={x} />)}
      {open && <div className="mute small">Durées calculées sur le planning, pauses comprises. Vous pouvez quand même publier : ce sont des alertes pour vous aider, pas des blocages. <a href="/regles" target="_blank" rel="noopener">Toutes les règles expliquées</a></div>}
    </div>
  );
}

/** Une alerte, avec son « Pourquoi ? » qui explique la règle en une phrase et un exemple. */
export function AlertLine({ x }: { x: any }) {
  const [why, setWhy] = useState(false);
  const r = RULES[x.rule as keyof typeof RULES];
  return (
    <div className="small">
      <span style={{ color: x.level === 'danger' ? 'var(--minus)' : 'var(--soft)' }}><b>{x.name}</b>{x.day ? ` · ${longDay(x.day)}` : ' · semaine'} : {x.text}</span>
      {r && <button type="button" onClick={() => setWhy(!why)} aria-expanded={why} style={{ marginLeft: 8, background: 'none', border: 0, color: 'var(--gold2)', textDecoration: 'underline', cursor: 'pointer', font: 'inherit', padding: 0 }}>Pourquoi ?</button>}
      {why && r && (
        <div className="card line" style={{ margin: '6px 0 4px', padding: '8px 12px' }}>
          <b>{r.title}</b> — {r.short} {r.explain}<br /><span className="mute">Exemple : {r.example}</span> <a href={`/regles#${x.rule}`} target="_blank" rel="noopener">En savoir plus</a>
        </div>
      )}
    </div>
  );
}

/** Les demandes d'absence envoyées depuis l'appli des employés : accepter les marque au planning, refuser prévient la personne. */
function AbsRequests({ list, reload }: { list: any[]; reload: () => Promise<void> }) {
  const a = useAction();
  const [answer, setAnswer] = useState<Record<string, string>>({});
  const [done, setDone] = useState('');
  const decide = (r: any, approve: boolean) => a.run(async () => {
    const res = await api('/api/manager', { action: 'absence-decide', id: r.id, approve, answer: answer[r.id] || '' });
    const who = r.name.split(' ')[0];
    setDone(approve
      ? `Demande de ${who} acceptée : « ${r.label} » est marqué au planning sur ${res.days} jour${res.days > 1 ? 's' : ''}${res.removed ? `, ${res.removed} horaire${res.removed > 1 ? 's' : ''} retiré${res.removed > 1 ? 's' : ''} (à publier)` : ''}. La personne est prévenue.`
      : `Demande de ${who} refusée. La personne est prévenue.`);
    await reload();
    window.dispatchEvent(new Event('releve:requests'));
  });
  if (!list.length) return done ? <div role="status" className="note">{done}</div> : null;
  return (
    <div className="card line stack" style={{ gap: 12, borderColor: 'var(--gold2)' }}>
      <h3>Demandes d’absence ({list.length})</h3>
      {done && <div role="status" className="note small">{done}</div>}
      {list.map((r: any) => (
        <div key={r.id} className="stack" style={{ gap: 6, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
          <div><b>{r.name}</b> <span className="mute small">· {r.poste || '—'}</span></div>
          <div>
            <span className="abs-tag">{r.label}</span> {rangeText(r.from, r.to)} · {r.days} jour{r.days > 1 ? 's' : ''}
          </div>
          {r.note && <div className="soft small">« {r.note} »</div>}
          {r.leave && <div className="small" style={{ color: r.leave.balance - r.leave.planned < r.ouvrables ? 'var(--warn)' : 'var(--soft)' }}>Congés payés : {String(r.leave.balance).replace('.', ',')} j de solde{r.leave.planned ? `, dont ${r.leave.planned} déjà posé${r.leave.planned > 1 ? 's' : ''}` : ''} ; cette demande en compte {r.ouvrables} (jours ouvrables).{r.leave.balance - r.leave.planned < r.ouvrables ? ' C’est plus que ce qui reste.' : ''}</div>}
          {r.planned > 0 && <div className="small" style={{ color: 'var(--warn)' }}>{r.planned} horaire{r.planned > 1 ? 's' : ''} prévu{r.planned > 1 ? 's' : ''} ces jours-là : si vous acceptez, {r.planned > 1 ? 'ils seront retirés' : 'il sera retiré'} (à publier ensuite).</div>}
          <input className="input" aria-label={`Réponse à ${r.name}`} placeholder="Un mot pour la personne (facultatif)" maxLength={300}
            value={answer[r.id] || ''} onChange={(e) => setAnswer({ ...answer, [r.id]: e.target.value })} />
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn gold" disabled={a.busy} onClick={() => decide(r, true)}>Accepter</button>
            <button type="button" className="btn danger" disabled={a.busy} onClick={() => decide(r, false)}>Refuser</button>
          </div>
        </div>
      ))}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

/** Les échanges d'horaires entre salariés : valider fait passer l'horaire publié au collègue, tel quel. */
function SwapRequests({ list, reload }: { list: any[]; reload: () => Promise<void> }) {
  const a = useAction();
  const [done, setDone] = useState('');
  const decide = (w: any, approve: boolean) => a.run(async () => {
    await api('/api/manager', { action: 'swap-decide', id: w.id, approve });
    setDone(approve ? `Échange validé : ${w.to.split(' ')[0]} travaille ${rangeText(w.day, w.day)} à la place de ${w.from.split(' ')[0]}. Les deux sont prévenus.` : 'Échange refusé. Les deux sont prévenus.');
    await reload();
    window.dispatchEvent(new Event('releve:requests'));
  });
  if (!list.length) return done ? <div role="status" className="note">{done}</div> : null;
  return (
    <div className="card line stack" style={{ gap: 12, borderColor: 'var(--gold2)' }}>
      <h3>Échanges d’horaires à valider ({list.length})</h3>
      {done && <div role="status" className="note small">{done}</div>}
      {list.map((w: any) => (
        <div key={w.id} className="stack" style={{ gap: 6, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
          <div><b>{w.from}</b> propose son horaire {rangeText(w.day, w.day)}, <b>{w.start}–{w.end}</b> <span className="mute small">· {w.poste || '—'}</span></div>
          <div><b>{w.to}</b> le prend.</div>
          {w.note && <div className="soft small">« {w.note} »</div>}
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn gold" disabled={a.busy} onClick={() => decide(w, true)}>Valider l’échange</button>
            <button type="button" className="btn danger" disabled={a.busy} onClick={() => decide(w, false)}>Refuser</button>
          </div>
        </div>
      ))}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

/** Le planning du mois : une colonne par jour ; toucher une case ouvre la semaine sur ce jour, avec l'horaire de la personne. */
function MonthView({ start, only, onOpen }: { start: string; only: { label: string; postes: string[] } | null; onOpen: (userId: string, day: string) => void }) {
  // Le mois de la semaine affichée (celui d'aujourd'hui si la semaine le contient).
  const [month, setMonth] = useState(today() >= start && today() <= addDays(start, 6) ? today().slice(0, 7) : start.slice(0, 7));
  const [m, setM] = useState<any>(null);
  const a = useAction();
  useEffect(() => { setM(null); api(`/api/manager?view=month&month=${month}`).then(setM).catch((e) => a.setErr(e.message)); }, [month]);
  const go = (n: number) => setMonth(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7));
  const label = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(month + '-15T12:00:00Z'));
  const t = today();
  const h = (x: string) => x.replace(/^0/, '').replace(':00', 'h').replace(':', 'h');
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row" style={{ gap: 10 }}>
        <button type="button" className="btn small" aria-label="Mois précédent" onClick={() => go(-1)}>‹</button>
        <b style={{ minWidth: 150, textAlign: 'center', textTransform: 'capitalize' }}>{label}</b>
        <button type="button" className="btn small" aria-label="Mois suivant" onClick={() => go(1)}>›</button>
      </div>
      {!m ? <p className="mute">{a.err || 'Chargement…'}</p> : (() => {
        const people = only ? m.employees.filter((e: any) => only.postes.some((p) => samePoste(p, e.poste || ''))) : m.employees;
        const count = m.days.map((day: string) => people.filter((e: any) => m.shifts.some((s: any) => s.user_id === e.id && s.day === day)).length);
        return (
          <div className="scroll card" style={{ padding: 0 }}>
            <table className="plan month">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', paddingLeft: 12 }}>Équipe</th>
                  {m.days.map((day: string, i: number) => {
                    const wd = new Date(day + 'T12:00:00Z').getUTCDay();
                    return <th key={day} className={day === t ? 'today' : ''} style={{ color: m.holidays[i] ? 'var(--gold2)' : wd === 0 || wd === 6 ? 'var(--soft)' : undefined }} title={m.holidays[i] || longDay(day)}>
                      {'dlmmjvs'[wd].toUpperCase()}<small style={{ display: 'block' }}>{Number(day.slice(8))}</small></th>;
                  })}
                </tr>
              </thead>
              <tbody>
                {people.map((e: any) => (
                  <tr key={e.id}>
                    <th scope="row" className="who">{e.name}<small>{e.poste || '—'}</small></th>
                    {m.days.map((day: string) => {
                      const list = m.shifts.filter((s: any) => s.user_id === e.id && s.day === day);
                      const abs = m.absences.find((x: any) => x.user_id === e.id && x.day === day);
                      const off = (e.contract === 'interim' && (day < e.mission_start || day > e.mission_end)) || (e.hire_date && day < e.hire_date);
                      return (
                        <td key={day}>
                          <button type="button" className={`mc${list.some((s: any) => s.dirty) ? ' dirty' : ''}${list.length ? ' on' : ''}`} disabled={!!off}
                            title={`${e.name}, ${longDay(day)}${list.length ? ` : ${list.map((s: any) => `${s.d_start}–${s.d_end}`).join(', ')}` : abs ? ` : ${abs.code}` : ''}`}
                            onClick={() => onOpen(e.id, day)}>
                            {off ? '·' : list.length ? h(list[0].d_start) + (list.length > 1 ? '+' : '') : abs ? <span className="abs-mini">{abs.code}</span> : ''}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr><th scope="row" className="who">Au planning</th>{count.map((n: number, i: number) => <td key={i} className="num small"><b>{n || ''}</b></td>)}</tr>
              </tbody>
            </table>
          </div>
        );
      })()}
      <div className="mute small">L’heure de début de chaque horaire (« 7h », « 14h30 » ; « + » s’il y en a plusieurs). Touchez une case pour l’ouvrir dans la semaine.</div>
    </div>
  );
}

/** Remplacement d'urgence : qui peut prendre cet horaire (et pourquoi les autres ne peuvent pas) ; prévenir, ou mettre quelqu'un à sa place. */
function Replace({ shiftId, close, done }: { shiftId: string; close: () => void; done: (msg: string) => Promise<void> }) {
  const [r, setR] = useState<any>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [others, setOthers] = useState(false);
  const [sent, setSent] = useState('');
  const a = useAction();
  const load = useCallback(async () => setR(await api(`/api/manager?view=replace&shiftId=${shiftId}`)), [shiftId]);
  useEffect(() => { load().catch((e) => a.setErr(e.message)); }, [load]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [close]);
  const assign = (p: any) => a.run(async () => {
    const x = await api('/api/manager', { action: 'replace-assign', shiftId, userId: p.id });
    await done(`${x.name} remplace ${r.shift.name} ${x.when}. L’horaire est publié ; les deux sont prévenus.`);
  });
  const ask = () => a.run(async () => {
    const x = await api('/api/manager', { action: 'replace-ask', shiftId, userIds: picked, note });
    setSent(`${x.sent} personne${x.sent > 1 ? 's' : ''} prévenue${x.sent > 1 ? 's' : ''}. Vous voyez ici qui répond « Je peux venir » : choisissez, ou mettez quelqu’un directement.`);
    setPicked([]); await load();
  });
  const Row = ({ p }: { p: any }) => (
    <div className="row between" style={{ gap: 8, padding: '10px 0', borderTop: '1px solid var(--line)', flexWrap: 'nowrap', alignItems: 'flex-start' }}>
      <label className="row" style={{ gap: 10, flexWrap: 'nowrap', alignItems: 'flex-start', opacity: p.ok ? 1 : 0.6 }}>
        {p.ok && p.answer !== 'applied' ? <input type="checkbox" style={{ width: 20, height: 20, flexShrink: 0, marginTop: 2 }} checked={picked.includes(p.id)}
          onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} /> : <span style={{ width: 20, flexShrink: 0 }} />}
        <span>
          <b>{p.name}</b> <span className="mute small">· {p.poste || '—'}{p.extra ? ' · extra' : ''}{p.match === 'skill' ? ` · sait tenir « ${p.skill} »` : ''}</span>
          <div className="small" style={{ color: p.answer === 'applied' ? 'var(--ok)' : p.ok ? 'var(--soft)' : 'var(--mute)' }}>
            {p.answer === 'applied' ? 'A répondu : peut venir' : p.answer === 'withdrawn' ? 'Ne peut finalement pas' : p.ok ? (p.asked ? 'Prévenu, pas encore de réponse' : 'Libre ce jour-là, repos respecté') : p.why}
          </div>
          {p.warn && <div className="small" style={{ color: 'var(--warn)' }}>{p.warn}</div>}
        </span>
      </label>
      {p.ok && <button type="button" className={p.answer === 'applied' ? 'btn gold small' : 'btn small'} disabled={a.busy} style={{ flexShrink: 0 }} onClick={() => assign(p)}>{p.answer === 'applied' ? 'Choisir' : 'Mettre à sa place'}</button>}
    </div>
  );
  return (
    <>
      <button className="shade" aria-label="Fermer" onClick={close} />
      <div className="sheet" role="dialog" aria-label="Trouver un remplaçant">
        <div className="in stack" style={{ gap: 12 }}>
          <div className="row between"><h2>Trouver un remplaçant</h2><button className="btn small" onClick={close}>Fermer</button></div>
          {!r ? <p className="mute">{a.err || 'Recherche des personnes disponibles…'}</p> : (
            <>
              <div className="card line stack" style={{ gap: 4, padding: 12 }}>
                <b>{r.shift.name} · {longDay(r.shift.day)}, {r.shift.start}–{r.shift.end}</b>
                <span className="mute small">{r.shift.poste || 'Poste non indiqué'}{r.shift.removed ? ' · horaire retiré (absence)' : ''}. La personne choisie prend cet horaire, publié tout de suite ; {r.shift.name.split(' ')[0]} et elle sont prévenus.</span>
              </div>
              {sent && <div className="note" role="status">{sent}</div>}
              <div className="stack" style={{ gap: 0 }}>
                <div className="soft small">Même poste, puis celles qui savent le tenir (compétences), les plus disponibles d’abord :</div>
                {r.eligible.length === 0 && <div className="mute small" style={{ paddingTop: 8 }}>Personne d’autre n’a ce poste. Ajoutez des compétences dans Équipe, ou regardez les autres personnes libres.</div>}
                {r.eligible.map((p: any) => <Row key={p.id} p={p} />)}
              </div>
              {r.others.length > 0 && (
                <div className="stack" style={{ gap: 0 }}>
                  <button type="button" className="linkish small" style={{ alignSelf: 'flex-start' }} onClick={() => setOthers(!others)}>{others ? 'Masquer' : 'Voir'} les {r.others.length} autres personnes libres ce jour-là (autre poste)</button>
                  {others && r.others.map((p: any) => <Row key={p.id} p={p} />)}
                </div>
              )}
              {picked.length > 0 && (
                <div className="card stack" style={{ gap: 8 }}>
                  <input className="input" placeholder="Un mot (facultatif, ex. Nora est malade, merci !)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
                  <button type="button" className="btn gold" disabled={a.busy} onClick={ask}>Prévenir {picked.length > 1 ? `les ${picked.length} personnes cochées` : 'la personne cochée'}</button>
                  <div className="mute small">Elles reçoivent « Remplacement urgent » sur leur téléphone et répondent dans leur appli.</div>
                </div>
              )}
              <div className="err" role="alert">{a.err}</div>
            </>
          )}
        </div>
      </div>
    </>
  );
}

/** Missions d'extras : un horaire à pourvoir, envoyé aux personnes du poste libres ce jour-là ; on choisit parmi celles qui se proposent. */
function MissionsCard({ list, presets, postes, reload, draft, clearDraft, onReplace }: any) {
  const a = useAction();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ day: today(), start: presets?.[0]?.start || '07:00', end: presets?.[0]?.end || '14:30', poste: postes[0] || '', places: 1, note: '', to: 'poste' });
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [done, setDone] = useState('');
  useEffect(() => { if (draft) { setF((x) => ({ ...x, day: draft.day, poste: draft.poste })); setOpen(true); clearDraft(); } }, [draft]);
  const create = () => a.run(async () => {
    const r = await api('/api/manager', { action: 'mission-create', ...f });
    setOpen(false); setDone(`Mission publiée : ${r.sent} ${r.sent > 1 ? 'personnes prévenues' : 'personne prévenue'} (celles du poste, libres ce jour-là).`);
    await reload();
  });
  const choose = (m: any) => a.run(async () => {
    const r = await api('/api/manager', { action: 'mission-choose', id: m.id, userIds: picked[m.id] || [] });
    setDone(`${r.chosen > 1 ? 'Personnes choisies' : 'Personne choisie'} : l’horaire est ajouté et publié dans ${r.chosen > 1 ? 'leur' : 'son'} planning, ${r.chosen > 1 ? 'elles sont prévenues' : 'elle est prévenue'}.`);
    await reload();
  });
  return (
    <div className="stack" style={{ gap: 10 }}>
      {done && <div role="status" className="note">{done}</div>}
      {list.map((m: any) => {
        const waiting = m.applicants.filter((x: any) => x.status === 'applied');
        const chosen = m.applicants.filter((x: any) => x.status === 'chosen');
        return (
          <div key={m.id} className="card line stack" style={{ gap: 8, borderColor: m.urgent && m.status === 'open' ? 'var(--warn)' : m.status === 'open' ? 'var(--gold2)' : 'var(--line2)' }}>
            <div className="row between" style={{ gap: 8 }}>
              {m.urgent
                ? <div><b style={{ color: m.status === 'open' ? 'var(--warn)' : undefined }}>Remplacement{m.replaces ? ` de ${m.replaces}` : ''}</b> · {rangeText(m.day, m.day)}, {m.start}–{m.end} <span className="mute small">· {m.status === 'open' ? `${m.invited} personne${m.invited > 1 ? 's' : ''} prévenue${m.invited > 1 ? 's' : ''}` : 'pourvu'}</span></div>
                : <div><b>Mission {rangeText(m.day, m.day)}, {m.start}–{m.end}</b> <span className="mute small">· {m.poste === '*' ? 'toute l’équipe' : m.poste} · {chosen.length}/{m.places} pourvue{m.places > 1 ? 's' : ''}</span></div>}
              <div className="row" style={{ gap: 6 }}>
                {m.urgent && m.status === 'open' && m.shiftId && <button type="button" className="btn gold small" onClick={() => onReplace?.(m.shiftId)}>Voir qui peut venir</button>}
                {m.status === 'open' && <button type="button" className="btn small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/manager', { action: 'mission-cancel', id: m.id }); await reload(); })}>{m.urgent ? 'Annuler la demande' : 'Annuler la mission'}</button>}
              </div>
            </div>
            {m.note && <div className="soft small">« {m.note} »</div>}
            {chosen.length > 0 && <div className="small" style={{ color: 'var(--ok)' }}>Choisi : {chosen.map((x: any) => x.name).join(', ')}</div>}
            {m.urgent && m.status === 'open' && <div className="small" style={{ color: waiting.length ? 'var(--ok)' : 'var(--mute)' }}>{waiting.length ? `Peut venir : ${waiting.map((x: any) => x.name).join(', ')}. Touchez « Voir qui peut venir » pour choisir.` : 'Personne n’a encore répondu.'}</div>}
            {!m.urgent && m.status === 'open' && (waiting.length ? (
              <>
                <div className="small soft">Disponibles :</div>
                {waiting.map((x: any) => (
                  <label key={x.userId} className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
                    <input type="checkbox" style={{ width: 20, height: 20, flexShrink: 0 }} checked={(picked[m.id] || []).includes(x.userId)}
                      onChange={(e) => setPicked({ ...picked, [m.id]: e.target.checked ? [...(picked[m.id] || []), x.userId] : (picked[m.id] || []).filter((id) => id !== x.userId) })} />
                    <span>{x.name} <span className="mute small">· {x.poste || '—'}{x.extra ? ' · extra' : ''}</span></span>
                  </label>
                ))}
                <div><button type="button" className="btn gold small" disabled={a.busy || !(picked[m.id] || []).length} onClick={() => choose(m)}>Choisir</button></div>
              </>
            ) : <div className="mute small">Personne ne s’est encore proposé.</div>)}
          </div>
        );
      })}
      {!open ? <div><button type="button" className="btn" onClick={() => { setOpen(true); setDone(''); }}>Publier une mission d’extra</button></div> : (
        <div className="card stack" style={{ gap: 10 }}>
          <h3>Publier une mission</h3>
          <div className="soft small">Un horaire à pourvoir. Les personnes du poste qui ne travaillent pas ce jour-là sont prévenues ; vous choisissez parmi celles qui se proposent. Pour un extra, ajoutez-le d’abord dans Équipe (0 h par semaine) ; son contrat d’extra se fait dans son dossier.</div>
          <div className="row" style={{ gap: 8 }}>
            <label className="field" style={{ flex: '1 1 150px' }}>Jour<input className="input" type="date" min={today()} value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></label>
            <label className="field" style={{ width: 120 }}>De<input className="input" type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
            <label className="field" style={{ width: 120 }}>À<input className="input" type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
          </div>
          {presets?.length > 0 && <div className="chips">{presets.slice(0, 6).map((p: any) => <button key={p.label + p.start} type="button" className="chip" aria-pressed={f.start === p.start && f.end === p.end} onClick={() => setF({ ...f, start: p.start, end: p.end })}>{p.label} {p.start}–{p.end}</button>)}</div>}
          <div className="chips">
            <button type="button" className="chip" aria-pressed={f.to === 'poste'} onClick={() => setF({ ...f, to: 'poste' })}>Un poste</button>
            <button type="button" className="chip" aria-pressed={f.to === 'all'} onClick={() => setF({ ...f, to: 'all' })}>Toute l’équipe</button>
          </div>
          <div className="row" style={{ gap: 8 }}>
            {f.to === 'poste' && <label className="field" style={{ flex: '1 1 180px' }}>Poste<input className="input" list="mission-postes" value={f.poste} maxLength={40} onChange={(e) => setF({ ...f, poste: e.target.value })} /></label>}
            <label className="field" style={{ width: 110 }}>Places<input className="input" type="number" min={1} max={20} value={f.places} onChange={(e) => setF({ ...f, places: Number(e.target.value) })} /></label>
          </div>
          <datalist id="mission-postes">{postes.map((p: string) => <option key={p} value={p} />)}</datalist>
          <input className="input" placeholder="Un mot (facultatif, ex. banquet de 120 couverts)" maxLength={200} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn gold" disabled={a.busy} onClick={create}>Publier et prévenir</button>
            <button type="button" className="btn" onClick={() => setOpen(false)}>Annuler</button>
          </div>
        </div>
      )}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

/** Compléter automatiquement : Relève propose des horaires pour les manques de la semaine ; on vérifie, puis on les ajoute (à publier). */
function AutoPlan({ start, close, done }: { start: string; close: () => void; done: (n: number) => void }) {
  const [r, setR] = useState<any>(null);
  const a = useAction();
  useEffect(() => { api('/api/manager', { action: 'autoplan', start }).then(setR).catch((e) => a.setErr(e.message)); }, [start]);
  const byDay = (list: any[]) => [...new Set(list.map((x) => x.day))].sort().map((day) => ({ day, items: list.filter((x) => x.day === day) }));
  return (
    <>
      <button className="shade" aria-label="Fermer" onClick={close} />
      <div className="sheet" role="dialog" aria-label="Compléter automatiquement">
        <div className="in stack" style={{ gap: 12 }}>
          <div className="row between"><h2>Compléter automatiquement</h2><button className="btn small" onClick={close}>Fermer</button></div>
          <div className="soft small">D’après les manques calculés dans Effectif (chambres, couverts, minimums). Relève choisit les personnes du poste (puis celles qui savent le tenir) libres, reposées (11 h entre deux services), disponibles, avec au moins un jour de repos dans la semaine, sans dépasser leurs heures de contrat ; celles qui ont le moins d’heures d’abord. Chaque choix dit pourquoi. Rien n’est publié.</div>
          {!r ? <p className="mute">{a.err || 'Calcul en cours…'}</p> : (
            <>
              {!r.proposals.length && !r.missing.length && <div className="note">Rien à compléter : aucun manque cette semaine d’après Effectif. Réglez d’abord vos minimums, chambres ou couverts dans Effectif.</div>}
              {r.proposals.length > 0 && (
                <div className="stack" style={{ gap: 8 }}>
                  <b>{r.proposals.length} horaire{r.proposals.length > 1 ? 's' : ''} proposé{r.proposals.length > 1 ? 's' : ''}</b>
                  {byDay(r.proposals).map((g) => (
                    <div key={g.day} className="stack small" style={{ gap: 4 }}>
                      <b>{longDay(g.day)}</b>
                      {g.items.map((x: any, i: number) => (
                        <div key={i} style={{ paddingLeft: 10, borderLeft: '2px solid var(--line2)' }}>
                          <b>{x.name}</b> · {x.start}–{x.end} ({x.service.toLowerCase()}, {x.poste})
                          {x.why && <div className="mute">Pourquoi : {x.why}.</div>}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
              {r.missing.length > 0 && (
                <div className="stack" style={{ gap: 6 }}>
                  <b style={{ color: 'var(--warn)' }}>Sans solution</b>
                  {r.missing.map((x: any, i: number) => (
                    <div key={i} className="small" style={{ paddingLeft: 10, borderLeft: '2px solid var(--warn)' }}>
                      <b>{shortDay(x.day)} · {x.service} · {x.poste} : il en manque encore {x.gap}</b>{x.need ? <span className="mute"> (besoin : {x.need})</span> : null}
                      {x.why && <div className="mute">Pourquoi : {x.why}</div>}
                    </div>
                  ))}
                  <div className="mute small">Publiez une mission d’extra, ajoutez des compétences dans Équipe, ou ajoutez quelqu’un à la main (en heures sup).</div>
                </div>
              )}
              <div className="row" style={{ gap: 8 }}>
                {r.proposals.length > 0 && <button type="button" className="btn gold" disabled={a.busy} onClick={() => a.run(async () => { const x = await api('/api/manager', { action: 'autoplan', start, apply: true }); done(x.added); })}>Ajouter ces {r.proposals.length} horaires</button>}
                <button type="button" className="btn" onClick={close}>Annuler</button>
              </div>
              <div className="err" role="alert">{a.err}</div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
