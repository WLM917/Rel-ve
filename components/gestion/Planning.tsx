'use client';
import { useCallback, useEffect, useState } from 'react';
import { dayMonth, fmtDay, longDay, shortDay, today } from '@/lib/util';
import { RULES } from '@/lib/rules';
import { api, useAction, WeekNav } from '../ui';

type Sel = { userId: string; day: string } | null;

export function Planning({ start, setStart, goTeam }: { start: string; setStart: (s: string) => void; goTeam: () => void }) {
  const [d, setD] = useState<any>(null);
  const [sel, setSel] = useState<Sel>(null);
  const [msg, setMsg] = useState('');
  const a = useAction();
  const load = useCallback(async () => { setD(await api(`/api/manager?view=week&start=${start}`)); }, [start]);
  useEffect(() => { setMsg(''); load().catch((e) => a.setErr(e.message)); }, [load]);

  if (!d) return <p className="mute">{a.err || 'Chargement…'}</p>;
  const t = today();
  const emp = sel && d.employees.find((e: any) => e.id === sel.userId);
  const inMission = (e: any, day: string) => e.contract !== 'interim' || (day >= e.mission_start && day <= e.mission_end);
  // Avant sa date d'embauche, une recrue n'est pas planifiable : la case dit quand elle débute.
  const before = (e: any, day: string) => !!e.hire_date && day < e.hire_date;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row between">
        <h1>Planning {d.label}</h1>
        <WeekNav start={start} onChange={setStart} />
      </div>

      <div className="row between">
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
      </div>
      {(msg || a.err) && <div role="status" className={a.err ? 'err' : 'note'}>{a.err || msg}</div>}
      {d.seen.unseen.length > 0 && <div className="mute small">Pas encore vu : {d.seen.unseen.join(', ')}</div>}
      {d.holidays?.some(Boolean) && <div className="mute small">Jour férié cette semaine : {d.days.map((day: string, i: number) => d.holidays[i] ? `${d.holidays[i]} (${longDay(day)})` : null).filter(Boolean).join(', ')}.</div>}
      {d.alerts?.length > 0 && <LawAlerts list={d.alerts} convention={d.convention} />}

      {d.employees.length === 0 ? (
        <div className="card stack">
          <h2>Ajoutez votre équipe</h2>
          <div className="soft">Commencez par ajouter vos employés et vos intérimaires. Ensuite, vous remplirez leurs horaires ici.</div>
          <div><button className="btn gold" onClick={goTeam}>Ajouter mon équipe</button></div>
        </div>
      ) : (
        <div className="scroll card" style={{ padding: 0 }}>
          <table className="plan">
            <thead>
              <tr>
                <th style={{ textAlign: 'left', paddingLeft: 16 }}>Équipe</th>
                {d.days.map((day: string, i: number) => (
                  <th key={day} className={day === t ? 'today' : ''}>{shortDay(day)}
                    {d.holidays?.[i] && <small style={{ display: 'block', color: 'var(--gold2)', fontWeight: 600 }} title={d.holidays[i]}>Férié</small>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.employees.map((e: any) => (
                <tr key={e.id}>
                  <th scope="row" className="who">{e.name}<small>{e.poste || '—'}{e.contract === 'interim' ? ' · intérim' : ''}{e.minor ? ' · moins de 18 ans' : ''}</small></th>
                  {d.days.map((day: string) => {
                    const list = d.shifts.filter((s: any) => s.user_id === e.id && s.day === day);
                    const notYet = before(e, day) && list.length === 0;
                    const ok = inMission(e, day) && !notYet;
                    const pressed = !!sel && sel.userId === e.id && sel.day === day;
                    return (
                      <td key={day}>
                        <button type="button" className={`cell${ok ? '' : notYet ? ' soon' : ' off'}`} disabled={!ok} aria-pressed={pressed}
                          aria-label={notYet ? `${e.name}, ${longDay(day)} : débute le ${dayMonth(e.hire_date)}` : `${e.name}, ${longDay(day)}`} onClick={() => setSel({ userId: e.id, day })}>
                          {notYet ? <span>Débute le<small>{fmtDay(e.hire_date, { day: 'numeric', month: 'short' })}</small></span> : !ok ? <span>Hors mission</span> : list.length === 0 ? <span>Repos</span> : list.map((s: any) => (
                            s.d_on
                              ? <span key={s.id} className={`s${s.dirty ? ' dirty' : ''}`}>{s.d_label || 'Service'}<small>{s.d_start} – {s.d_end}</small></span>
                              : <span key={s.id} className="s gone">Retiré<small>{s.p_start} – {s.p_end}</small></span>
                          ))}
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
      <div className="mute small">Les cases entourées en orange ne sont pas encore publiées : vos employés voient l'ancienne version jusqu'à ce que vous cliquiez sur « Publier ».</div>

      {sel && emp && (
        <Editor emp={emp} day={sel.day} presets={d.presets} notYet={before(emp, sel.day)}
          shifts={d.shifts.filter((s: any) => s.user_id === sel.userId && s.day === sel.day && s.d_on)}
          reload={load} close={() => setSel(null)} />
      )}
    </div>
  );
}

function Editor({ emp, day, presets, notYet, shifts, reload, close }: any) {
  const a = useAction();
  const [custom, setCustom] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [close]);
  const save = (s: any) => a.run(async () => {
    await api('/api/manager', { action: 'shift-save', userId: emp.id, day, ...s });
    setCustom(false);
    await reload();
  });
  const del = (id: string) => a.run(async () => { await api('/api/manager', { action: 'shift-delete', id }); await reload(); });
  return (
    <>
      <button className="shade" aria-label="Fermer" onClick={close} />
      <div className="sheet" role="dialog" aria-label={`Horaires de ${emp.name}`}>
        <div className="in">
          <div className="row between">
            <div><h2>{emp.name}</h2><div className="soft">{longDay(day)}</div></div>
            <button className="btn small" onClick={close}>Fermer</button>
          </div>
          {shifts.length === 0 && <div className="mute">Repos pour l'instant.</div>}
          {shifts.map((s: any) => <ShiftRow key={s.id + s.d_start + s.d_end + s.d_label} s={s} busy={a.busy} onSave={save} onDelete={() => del(s.id)} />)}
          {custom && <ShiftRow s={{ d_label: '', d_start: '09:00', d_end: '17:00' }} busy={a.busy} onSave={save} onDelete={() => setCustom(false)} />}
          {notYet && <div className="note" style={{ color: 'var(--warn)' }}>{emp.name} débute le {dayMonth(emp.hire_date)} : retirez cet horaire. Pour un début plus tôt, changez la date d’embauche dans sa fiche (Équipe).</div>}
          {!notYet && <div className="stack" style={{ gap: 8 }}>
            <div className="soft small">Ajouter un horaire</div>
            <div className="chips">
              {presets.map((p: any) => (
                <button key={p.label} className="chip" disabled={a.busy}
                  onClick={() => save({ label: p.label, start: p.start, end: p.end })}>{p.label} {p.start}–{p.end}</button>
              ))}
              <button className="chip" onClick={() => setCustom(true)}>Autre horaire</button>
            </div>
          </div>}
          {shifts.length > 0 && (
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
