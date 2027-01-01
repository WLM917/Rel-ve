'use client';
import { useCallback, useEffect, useState } from 'react';
import { fmtMin, longDay, shortDay } from '@/lib/util';
import { api, Term, useAction, WeekNav } from '../ui';
import { GroupCompare } from './Reports';

const eur = (n: number | null | undefined, digits = 0) =>
  n == null ? '—' : n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: digits, minimumFractionDigits: digits });
const pct = (cost: number, ca: number | null) => (ca && ca > 0 ? (cost / ca) * 100 : null);
const perHour = (ca: number | null, min: number) => (ca != null && min > 0 ? ca / (min / 60) : null);

export function Pilotage({ start, setStart, goTeam }: { start: string; setStart: (s: string) => void; goTeam: () => void }) {
  const [d, setD] = useState<any>(null);
  const a = useAction();
  const load = useCallback(async () => setD(await api(`/api/manager?view=pilotage&start=${start}`)), [start]);
  useEffect(() => { setD(null); load().catch((e) => a.setErr(e.message)); }, [load]);
  if (!d) return <p className="mute">{a.err || 'Chargement…'}</p>;

  const sum = (k: string) => d.rows.reduce((t: number, r: any) => t + (r[k] || 0), 0);
  const sumOrNull = (k: string) => (d.rows.some((r: any) => r[k] != null) ? sum(k) : null);
  const planned = { min: sum('plannedMin'), cost: sum('plannedCost'), ca: sumOrNull('forecast') };
  // Le réel ne se compare que sur les jours où le CA réel est saisi (sinon le ratio serait faussé).
  const withCa = d.rows.filter((r: any) => r.actual != null);
  const real = {
    min: withCa.reduce((t: number, r: any) => t + r.badgedMin, 0), cost: withCa.reduce((t: number, r: any) => t + r.badgedCost, 0),
    ca: withCa.length ? withCa.reduce((t: number, r: any) => t + r.actual, 0) : null,
  };
  const tone = (p: number | null) => (p == null || d.target == null ? 'inherit' : p <= d.target ? 'var(--plus)' : 'var(--minus)');
  const all = d.rows.flatMap((r: any) => r.overlaps.map((o: any) => ({ ...o, day: r.day })));
  const overlaps = all.filter((o: any) => !o.wanted), wanted = all.filter((o: any) => o.wanted);
  const names = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).map((n) => n.split(' ')[0]).join(', ')} et ${l[l.length - 1].split(' ')[0]}`);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row between">
        <div>
          <h1>Pilotage {d.label}</h1>
          <div className="soft" style={{ marginTop: 6, maxWidth: 640 }}>Ce que coûte votre équipe, comparé à ce que vous encaissez. Tapez votre chiffre d’affaires dans les cases du tableau, le reste se calcule tout seul. Touchez un <b style={{ color: 'var(--gold2)' }}>?</b> pour comprendre un chiffre.</div>
        </div>
        <WeekNav start={start} onChange={setStart} />
      </div>

      {d.missing.length > 0 && (
        <div className="card line row between">
          <div className="soft small">Coût horaire pas encore renseigné pour : <b>{d.missing.join(', ')}</b>. Leurs heures ne sont pas comptées dans les coûts.</div>
          <button className="btn small" onClick={goTeam}>Renseigner dans Équipe</button>
        </div>
      )}

      <div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))' }}>
        <Kpi title="Prévu (planning)" help="Calculé avec votre planning et le chiffre d’affaires que vous prévoyez." min={planned.min} cost={planned.cost} ca={planned.ca} target={d.target} tone={tone} />
        <Kpi help="Calculé avec les heures vraiment badgées et le vrai chiffre de la caisse, seulement les jours où vous l’avez tapé." title={withCa.length ? `Réel (badgeuse) · ${withCa.length} jour${withCa.length > 1 ? 's' : ''} avec CA réel saisi` : 'Réel (badgeuse) · saisissez le CA réel de chaque jour'} min={real.min} cost={real.cost} ca={real.ca} target={d.target} tone={tone} />
      </div>

      <div className="card scroll" style={{ padding: '8px 12px' }}>
        <table className="tbl" style={{ minWidth: 860 }}>
          <thead>
            <tr>
              <th>Jour</th>
              <th className="num">Heures prévues</th><th className="num">Coût prévu</th><th className="num">CA prévu (HT)</th><th className="num">Ratio</th>
              <th className="num">Heures badgées</th><th className="num">Coût réel</th><th className="num">CA réel (HT)</th><th className="num">Ratio</th><th className="num">CA / heure</th>
            </tr>
          </thead>
          <tbody>
            {d.rows.map((r: any) => {
              const rp = pct(r.plannedCost, r.forecast), rr = pct(r.badgedCost, r.actual);
              return (
                <tr key={r.day}>
                  <td><b>{shortDay(r.day)}</b></td>
                  <td className="num">{r.plannedMin ? fmtMin(r.plannedMin) : '—'}</td>
                  <td className="num">{r.plannedMin ? eur(r.plannedCost) : '—'}</td>
                  <td className="num"><Money day={r.day} field="forecast" value={r.forecast} other={r.actual} reload={load} /></td>
                  <td className="num" style={{ color: tone(rp), fontWeight: 700 }}>{rp == null ? '—' : `${rp.toFixed(1).replace('.', ',')} %`}</td>
                  <td className="num">{r.badgedMin ? fmtMin(r.badgedMin) : '—'}</td>
                  <td className="num">{r.badgedMin ? eur(r.badgedCost) : '—'}</td>
                  <td className="num"><Money day={r.day} field="actual" value={r.actual} other={r.forecast} reload={load} /></td>
                  <td className="num" style={{ color: tone(rr), fontWeight: 700 }}>{rr == null ? '—' : `${rr.toFixed(1).replace('.', ',')} %`}</td>
                  <td className="num">{eur(r.actual != null && r.badgedMin ? perHour(r.actual, r.badgedMin) : perHour(r.forecast, r.plannedMin))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="mute small" style={{ padding: '8px 4px' }}>Chaque soir, tapez le chiffre de la caisse dans « CA réel » pour voir le vrai ratio du jour.</div>
      </div>

      <GroupCompare onAdd={() => { window.location.hash = 'reglages'; }} />

      <div className="card stack" style={{ gap: 10 }}>
        <h3>Encadrement en même temps</h3>
        <div className="soft small">Quand vous mettez au planning plusieurs cadres sur les mêmes heures sans que vos minimums le demandent (onglet Effectif), Relève le signale ici avec le prix de ces heures. À vous de voir si l’un d’eux peut être décalé ou remplacé par un adjoint.</div>
        {overlaps.length === 0 ? <div className="mute small">Rien à signaler cette semaine.</div> : overlaps.map((o: any, i: number) => (
          <div key={i} className="row between" style={{ borderTop: '1px solid #2b2519', paddingTop: 8 }}>
            <div><b>{longDay(o.day)}{o.service ? ` · ${o.service.toLowerCase()}` : ''}</b><div className="soft small">{names(o.names)} ensemble de {o.from} à {o.to} ({fmtMin(o.minutes)})</div></div>
            <b style={{ color: 'var(--minus)', whiteSpace: 'nowrap' }}>{o.cost == null ? 'coût inconnu' : eur(o.cost)}</b>
          </div>
        ))}
        {wanted.length > 0 && <div className="mute small">Demandés par vos minimums, donc pas signalés : {[...new Set(wanted.map((o: any) => `${longDay(o.day).split(' ')[0].toLowerCase()}${o.service ? ` ${o.service.toLowerCase()}` : ''}`))].join(', ')}.</div>}
        <div className="mute small">Cadres : les managers, le chef de cuisine et la direction{d.encadrants.length ? ` (${d.encadrants.join(', ')})` : ''}. Les autres salariés ne sont pas comptés ici.</div>
      </div>

      <PlanningHistory />
    </div>
  );
}

function Kpi({ title, help, min, cost, ca, target, tone }: any) {
  const ratio = pct(cost, ca), ph = perHour(ca, min);
  const line = (label: string, h: string, value: React.ReactNode) => (
    <div className="row between" style={{ alignItems: 'flex-start', flexWrap: 'nowrap', gap: 10 }}><Term label={label} help={h} />{value}</div>
  );
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <Term label={title} help={help} className="mute small" />
      {line('Heures', 'Le total des heures de l’équipe sur la semaine.', <b>{fmtMin(min)}</b>)}
      {line('Masse salariale', 'Ce que coûtent ces heures, charges comprises. Elle se compte au moment où on travaille, même si la paie part en fin de mois.', <b>{eur(cost)}</b>)}
      {line('Chiffre d’affaires HT', 'Ce que vous encaissez, hors taxes.', <b>{eur(ca)}</b>)}
      {line('Ratio salaires / CA', `La part de ce que vous encaissez qui part en salaires : 25 % = 25 € sur 100 €.${target != null ? ` En vert sous votre objectif de ${String(target).replace('.', ',')} %, en rouge au-dessus.` : ''}`,
        <b style={{ color: tone(ratio), fontSize: 20 }}>{ratio == null ? '—' : `${ratio.toFixed(1).replace('.', ',')} %`}</b>)}
      {line('CA par heure', 'Ce que rapporte chaque heure de travail. S’il baisse, il y avait trop de monde pour l’activité.', <b>{eur(ph)}</b>)}
      {target != null && ratio != null && <div className="small" style={{ color: tone(ratio) }}>{ratio <= target ? `Sous l'objectif de ${target} %` : `Au-dessus de l'objectif de ${target} %`}</div>}
    </div>
  );
}

function Money({ day, field, value, other, reload }: any) {
  const [v, setV] = useState(value == null ? '' : String(value).replace('.', ','));
  const [state, setState] = useState('');
  useEffect(() => { setV(value == null ? '' : String(value).replace('.', ',')); }, [value]);
  const save = async () => {
    const before = value == null ? '' : String(value).replace('.', ',');
    if (v.trim() === before) return;
    setState('…');
    try {
      await api('/api/manager', { action: 'revenue', day, [field]: v.trim(), [field === 'forecast' ? 'actual' : 'forecast']: other ?? '' });
      setState(''); await reload();
    } catch (e: any) { setState(e.message); }
  };
  return (
    <span>
      <input className="input mini" inputMode="decimal" aria-label={`${field === 'forecast' ? 'CA prévu' : 'CA réel'} du ${day}`}
        value={v} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        placeholder="€" style={{ width: 96 }} />
      {state && <div className="small err">{state}</div>}
    </span>
  );
}


function PlanningHistory() {
  const [events, setEvents] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api('/api/manager?view=activity')
      .then((r) => { if (active) setEvents(r.events || []); })
      .catch((e) => { if (active) setError(e.message || 'Historique indisponible.'); });
    return () => { active = false; };
  }, []);
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div>
        <h3>Historique des changements</h3>
        <div className="soft small">Ajouts, modifications, retraits et publications des 30 derniers jours. Chaque action indique qui l'a faite et pour quel salarié.</div>
      </div>
      {events === null ? <div className="mute small">{error || 'Chargement de l’historique…'}</div>
        : events.length === 0 ? <div className="mute small">Aucun changement de planning enregistré sur les 30 derniers jours.</div>
        : events.map((e) => (
          <div key={e.id} className="stack" style={{ gap: 4, borderTop: '1px solid var(--line2)', paddingTop: 9 }}>
            <div className="row between" style={{ alignItems: 'flex-start', gap: 10 }}>
              <b>{e.summary}</b>
              <span className="mute small" style={{ whiteSpace: 'nowrap' }}>{new Date(e.created_at).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            <div className="soft small">{e.target_name ? `Salarié : ${e.target_name}${e.target_poste ? ` · ${e.target_poste}` : ''} · ` : ''}Par ${e.actor_name || 'Compte indisponible'}</div>
            {(e.before_value || e.after_value) && (
              <div className="small" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {e.before_value && <div className="mute">Avant : {e.before_value}</div>}
                {e.after_value && <div className="soft">{e.event_type === 'planning-published' ? e.after_value : `Après : ${e.after_value}`}</div>}
              </div>
            )}
          </div>
        ))}
      {error && <div className="err" role="alert">{error}</div>}
    </div>
  );
}
