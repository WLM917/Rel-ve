'use client';
import { useCallback, useEffect, useState } from 'react';
import { addDays, fmtMin, mondayOf, today } from '@/lib/util';
import { api, useAction } from '../ui';
import { exportTable, type Table } from '../exporting';

const fr = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const monthEnd = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).toISOString().slice(0, 10);
const prevMonth = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 2, 15)).toISOString().slice(0, 10);

/** Les périodes proposées : cette semaine, la semaine dernière, ce mois-ci, le mois dernier, ou au choix. */
export function PeriodPicker({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  const t = today(), w = mondayOf(t);
  const presets: [string, string, string][] = [
    ['Cette semaine', w, addDays(w, 6)],
    ['Semaine dernière', addDays(w, -7), addDays(w, -1)],
    ['Ce mois-ci', monthStart(t), monthEnd(t)],
    ['Mois dernier', monthStart(prevMonth(t)), monthEnd(prevMonth(t))],
  ];
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="chips">
        {presets.map(([l, a, b]) => <button key={l} type="button" className="chip" aria-pressed={from === a && to === b} onClick={() => onChange(a, b)}>{l}</button>)}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <label className="field" style={{ flex: '1 1 140px' }}>Du<input className="input" type="date" value={from} onChange={(e) => onChange(e.target.value, to < e.target.value ? e.target.value : to)} /></label>
        <label className="field" style={{ flex: '1 1 140px' }}>Au<input className="input" type="date" value={to} min={from} onChange={(e) => onChange(from, e.target.value)} /></label>
      </div>
    </div>
  );
}

function ExportButtons({ table, disabled }: { table: Table | null; disabled?: boolean }) {
  const a = useAction();
  return (
    <div className="row" style={{ gap: 8 }}>
      {(['xlsx', 'csv', 'print'] as const).map((f) => (
        <button key={f} type="button" className="btn small" disabled={disabled || !table || a.busy} onClick={() => table && a.run(() => exportTable(table, f))}>
          {f === 'xlsx' ? 'Excel' : f === 'csv' ? 'CSV' : 'Imprimer (PDF)'}</button>
      ))}
      {a.err && <span className="err small">{a.err}</span>}
    </div>
  );
}

function DataTable({ t, max = 150 }: { t: Table; max?: number }) {
  if (!t.rows.length) return <div className="mute small">Rien sur cette période.</div>;
  return (
    <div className="scroll">
      <table className="tbl" style={{ minWidth: Math.min(1100, 120 * t.columns.length) }}>
        <thead><tr>{t.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {t.rows.slice(0, max).map((r, i) => (
            <tr key={i}>{r.map((v, j) => <td key={j} className={typeof v === 'number' ? 'num' : ''}>{v == null || v === '' ? '—' : typeof v === 'number' ? String(v).replace('.', ',') : v}</td>)}</tr>
          ))}
        </tbody>
      </table>
      {t.rows.length > max && <div className="mute small" style={{ marginTop: 6 }}>Les {max} premières lignes sur {t.rows.length} : l’export les contient toutes.</div>}
    </div>
  );
}

/** Rapports RH exportables : heures, postes, heures sup, absences, effectifs, étages, historique. */
export function Reports() {
  const t = today();
  const [meta, setMeta] = useState<any>(null);
  const [kind, setKind] = useState('hours');
  const [from, setFrom] = useState(monthStart(t));
  const [to, setTo] = useState(t);
  const [scope, setScope] = useState<'org' | 'group'>('org');
  const [r, setR] = useState<any>(null);
  const a = useAction();
  useEffect(() => { api('/api/manager?view=reports').then(setMeta).catch((e) => a.setErr(e.message)); }, []);
  const run = () => a.run(async () => setR(await api(`/api/manager?view=report&kind=${kind}&from=${from}&to=${to}&scope=${scope}`)));
  const table: Table | null = r ? { title: r.title, columns: r.columns, rows: r.rows, note: r.note, period: `Du ${fr(r.from)} au ${fr(r.to)}` } : null;
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <div>
        <h2 style={{ font: '400 26px var(--title)', color: 'var(--gold2)', margin: 0 }}>Rapports</h2>
        <div className="mute small">Choisissez un rapport et une période, puis exportez-le en Excel, en CSV ou en PDF.</div>
      </div>
      {!meta ? <p className="mute small">{a.err || 'Chargement…'}</p> : (
        <>
          <label className="field">Rapport
            <select className="input" value={kind} onChange={(e) => { setKind(e.target.value); setR(null); }}>
              {meta.kinds.map((k: any) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
          </label>
          <PeriodPicker from={from} to={to} onChange={(a2, b2) => { setFrom(a2); setTo(b2); setR(null); }} />
          {meta.group && (
            <div className="chips">
              <button type="button" className="chip" aria-pressed={scope === 'org'} onClick={() => { setScope('org'); setR(null); }}>Cet établissement</button>
              <button type="button" className="chip" aria-pressed={scope === 'group'} onClick={() => { setScope('group'); setR(null); }}>Tous mes établissements</button>
            </div>
          )}
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn gold" disabled={a.busy} onClick={run}>{a.busy ? 'Calcul…' : 'Afficher le rapport'}</button>
            {r && <ExportButtons table={table} />}
          </div>
          <div className="err" role="alert">{a.err}</div>
          {r && (
            <div className="stack" style={{ gap: 8 }}>
              <b>{r.title} · du {fr(r.from)} au {fr(r.to)}</b>
              <DataTable t={table!} />
              {r.note && <div className="mute small">{r.note}</div>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

const pct = (n: number | null) => (n == null ? '—' : `${String(n).replace('.', ',')} %`);
const eur = (n: number | null) => (n == null ? '—' : `${Math.round(n).toLocaleString('fr-FR')} €`);

/** Vos établissements côte à côte, sur la même période. */
export function GroupCompare({ onAdd }: { onAdd?: () => void }) {
  const t = today(), w = mondayOf(t);
  const [from, setFrom] = useState(w);
  const [to, setTo] = useState(addDays(w, 6));
  const [d, setD] = useState<any>(null);
  const a = useAction();
  const load = useCallback(async () => setD(await api(`/api/manager?view=group&from=${from}&to=${to}`)), [from, to]);
  useEffect(() => { load().catch((e) => a.setErr(e.message)); }, [load]);
  const rows = d?.rows || [];
  const sum = (k: string) => rows.reduce((s: number, r: any) => s + (r[k] || 0), 0);
  const lines: [string, (r: any) => string, string?][] = [
    ['Effectif', (r) => String(r.people)],
    ['Heures prévues', (r) => fmtMin(r.plannedMin)],
    ['Heures badgées', (r) => fmtMin(r.badgedMin)],
    ['Masse salariale', (r) => (r.badgedMin ? eur(r.badgedCost) : eur(r.plannedCost)) + (!r.costKnown ? ' *' : ''), 'Badgée si la badgeuse sert, sinon prévue. * : des coûts horaires manquent dans Équipe.'],
    ['Heures sup', (r) => fmtMin(r.overMin), 'Semaines entières de la période.'],
    ['Absences', (r) => `${r.absenceDays} j · ${pct(r.absenceRate)}`],
    ['Coût par chambre faite', (r) => (r.costPerRoom == null ? '—' : eur(r.costPerRoom)), 'Masse salariale divisée par les départs et recouches saisis.'],
    ['Masse salariale / CA', (r) => pct(r.ratio), 'D’après le chiffre d’affaires saisi dans Pilotage.'],
  ];
  const table: Table | null = d ? {
    title: 'Comparaison des établissements', period: `Du ${fr(d.from)} au ${fr(d.to)}`,
    columns: ['Indicateur', ...rows.map((r: any) => r.name)], rows: lines.map(([l, f]) => [l, ...rows.map(f)]),
  } : null;
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div>
          <h2 style={{ font: '400 26px var(--title)', color: 'var(--gold2)', margin: 0 }}>{rows.length > 1 ? `Vos ${rows.length} établissements` : 'Vos établissements'}</h2>
          <div className="mute small">Les mêmes chiffres, sur la même période, pour comparer.</div>
        </div>
        {d && rows.length > 0 && <ExportButtons table={table} />}
      </div>
      <PeriodPicker from={from} to={to} onChange={(x, y) => { setFrom(x); setTo(y); }} />
      {!d ? <p className="mute small">{a.err || 'Calcul…'}</p> : (
        <div className="scroll">
          <table className="tbl" style={{ minWidth: 200 + 160 * rows.length }}>
            <thead><tr><th></th>{rows.map((r: any) => <th key={r.id} className="num">{r.name}{r.id === d.current ? <div className="mute small" style={{ fontWeight: 400 }}>ouvert</div> : <div className="mute small" style={{ fontWeight: 400 }}>{r.city}</div>}</th>)}{rows.length > 1 && <th className="num">Total</th>}</tr></thead>
            <tbody>
              {lines.map(([l, f, help]) => (
                <tr key={l}>
                  <td><b>{l}</b>{help && <div className="mute small">{help}</div>}</td>
                  {rows.map((r: any) => <td key={r.id} className="num">{f(r)}</td>)}
                  {rows.length > 1 && <td className="num"><b>{
                    l === 'Effectif' ? sum('people') : l === 'Heures prévues' ? fmtMin(sum('plannedMin')) : l === 'Heures badgées' ? fmtMin(sum('badgedMin'))
                      : l === 'Heures sup' ? fmtMin(sum('overMin')) : l === 'Absences' ? `${sum('absenceDays')} j`
                      : l === 'Masse salariale' ? eur(rows.reduce((s: number, r: any) => s + (r.badgedMin ? r.badgedCost : r.plannedCost), 0)) : ''}</b></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {d && rows.length < 2 && <div className="note small">Un seul établissement pour l’instant. {onAdd ? <button type="button" className="linkish" onClick={onAdd}>Ajoutez-en un dans Réglages</button> : 'Ajoutez-en un dans Réglages'} pour les comparer ici.</div>}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

/** Clôture du mois : vérifier, puis verrouiller ; rouvrir exceptionnellement avec un motif. */
export function MonthClose() {
  const t = today();
  const [month, setMonth] = useState(prevMonth(t).slice(0, 7));
  const [d, setD] = useState<any>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [reopen, setReopen] = useState(false);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const a = useAction();
  const load = useCallback(async () => setD(await api(`/api/manager?view=closure&month=${month}`)), [month]);
  useEffect(() => { setD(null); setConfirm(false); setReopen(false); setMsg(''); load().catch((e) => a.setErr(e.message)); }, [load]);
  const close = (force: boolean) => a.run(async () => {
    const r = await api('/api/manager', { action: 'month-close', month, force });
    if (!r.closed) { setConfirm(true); return; }
    setConfirm(false); setMsg(`${d.label[0].toUpperCase() + d.label.slice(1)} est clôturé : plus rien n’y change.`); await load();
  });
  const when = (x: string) => new Date(x).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div>
          <h2 style={{ font: '400 26px var(--title)', color: 'var(--gold2)', margin: 0 }}>Clôture du mois</h2>
          <div className="mute small">On vérifie les pointages, les absences et les heures, puis on verrouille le mois avant la paie.</div>
        </div>
        <label className="field" style={{ maxWidth: 200 }}>Mois<input className="input" type="month" max={t.slice(0, 7)} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
      </div>
      {!d ? <p className="mute small">{a.err || 'Vérification…'}</p> : (
        <>
          <div className="row" style={{ gap: 10 }}>
            {d.closed ? <span className="pill gold">Clôturé</span> : <span className="pill">{d.ended ? 'Ouvert' : 'En cours'}</span>}
            <span className="small soft">{d.closed ? `Le ${when(d.closedAt)}${d.closedBy ? ` par ${d.closedBy}` : ''}. Horaires, absences et validations sont verrouillés.`
              : d.reopenedAt ? `Rouvert le ${when(d.reopenedAt)}${d.reopenedBy ? ` par ${d.reopenedBy}` : ''} : « ${d.reason} »` : d.ended ? 'Pas encore clôturé.' : 'Un mois se clôture quand il est terminé.'}</span>
          </div>
          {msg && <div className="note" role="status">{msg}</div>}
          <div className="stack" style={{ gap: 0 }}>
            {d.checks.map((x: any) => (
              <div key={x.key} style={{ padding: '10px 0', borderTop: '1px solid var(--line)' }}>
                <div className="row between" style={{ gap: 8, flexWrap: 'nowrap' }}>
                  <span><span style={{ color: x.count ? 'var(--warn)' : 'var(--ok)', fontWeight: 700, marginRight: 8 }}>{x.count ? x.count : '✓'}</span>{x.label}</span>
                  {x.count > 0 && <button type="button" className="linkish small" onClick={() => setOpen(open === x.key ? null : x.key)}>{open === x.key ? 'Masquer' : 'Voir'}</button>}
                </div>
                {open === x.key && (
                  <div className="stack small" style={{ gap: 2, marginTop: 6 }}>
                    {x.items.map((it: string, i: number) => <div key={i} className="soft">{it}</div>)}
                    {x.count > x.items.length && <div className="mute">… et {x.count - x.items.length} autre{x.count - x.items.length > 1 ? 's' : ''}</div>}
                    <div className="mute">{x.help}</div>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="small soft">Heures sup du mois : <b>{d.over}</b>{d.absences.length ? ` · Absences : ${d.absences.join(', ')}` : ''}</div>
          <div className="row" style={{ gap: 8 }}>
            {!d.closed && d.canClose && !confirm && <button type="button" className="btn gold" disabled={a.busy} onClick={() => close(false)}>Clôturer {d.label}</button>}
            {!d.closed && confirm && (
              <>
                <span className="small" style={{ color: 'var(--warn)' }}>Il reste {d.issues} point{d.issues > 1 ? 's' : ''} à vérifier. Clôturer quand même ?</span>
                <button type="button" className="btn danger" disabled={a.busy} onClick={() => close(true)}>Clôturer quand même</button>
                <button type="button" className="btn" onClick={() => setConfirm(false)}>Vérifier d’abord</button>
              </>
            )}
            <a className="btn" href={`/api/manager/export?month=${month}`} download>Export paie de {d.label}</a>
            <a className="btn" href={`/api/manager/export?month=${month}&format=silae`} download>Fichier Silae</a>
            {d.closed && d.canReopen && !reopen && <button type="button" className="btn" onClick={() => setReopen(true)}>Rouvrir le mois</button>}
          </div>
          {reopen && (
            <div className="card line stack" style={{ gap: 8 }}>
              <div className="soft small">Rouvrir permet de corriger (un pointage, une absence). Le motif reste dans l’historique, avec votre nom. Pensez à le reclôturer ensuite.</div>
              <input className="input" placeholder="Motif (ex. oubli de badge de Nora le 12, corrigé avec elle)" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="row" style={{ gap: 8 }}>
                <button type="button" className="btn gold" disabled={a.busy || reason.trim().length < 5} onClick={() => a.run(async () => { await api('/api/manager', { action: 'month-reopen', month, reason }); setReopen(false); setReason(''); setMsg('Mois rouvert : vous pouvez corriger.'); await load(); })}>Rouvrir</button>
                <button type="button" className="btn" onClick={() => setReopen(false)}>Annuler</button>
              </div>
            </div>
          )}
          {d.history.length > 0 && (
            <div className="stack small" style={{ gap: 4 }}>
              <b>Historique</b>
              {d.history.map((h: any, i: number) => <div key={i} className="soft">{when(h.at)} · {h.type === 'month-closed' ? 'Clôturé' : 'Rouvert'}{h.by ? ` par ${h.by}` : ''}{h.text ? ` — ${h.text}` : ''}</div>)}
            </div>
          )}
          <div className="err" role="alert">{a.err}</div>
        </>
      )}
    </div>
  );
}
