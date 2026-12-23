'use client';
import { useCallback, useEffect, useState } from 'react';
import { fmtMin, longDay, shortDay } from '@/lib/util';
import { api, useAction, WeekNav } from '../ui';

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
  const overlaps = d.rows.flatMap((r: any) => r.overlaps.map((o: any) => ({ ...o, day: r.day })));

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row between">
        <div>
          <h1>Pilotage {d.label}</h1>
          <div className="soft" style={{ marginTop: 6 }}>Ce que coûte votre planning, comparé à votre chiffre d'affaires. Visible seulement par la direction.</div>
        </div>
        <WeekNav start={start} onChange={setStart} />
      </div>

      <Guide d={d} />

      {d.missing.length > 0 && (
        <div className="card line row between">
          <div className="soft small">Coût horaire pas encore renseigné pour : <b>{d.missing.join(', ')}</b>. Leurs heures ne sont pas comptées dans les coûts.</div>
          <button className="btn small" onClick={goTeam}>Renseigner dans Équipe</button>
        </div>
      )}

      <div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))' }}>
        <Kpi title="Prévu (planning)" min={planned.min} cost={planned.cost} ca={planned.ca} target={d.target} tone={tone} />
        <Kpi title={withCa.length ? `Réel (badgeuse) · ${withCa.length} jour${withCa.length > 1 ? 's' : ''} avec CA réel saisi` : 'Réel (badgeuse) · saisissez le CA réel de chaque jour'} min={real.min} cost={real.cost} ca={real.ca} target={d.target} tone={tone} />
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
      </div>

      <div className="card stack" style={{ gap: 10 }}>
        <h3>Encadrement en même temps</h3>
        <div className="soft small">Quand deux cadres travaillent sur les mêmes heures (par exemple le directeur et le chef de cuisine), ces heures coûtent cher. Souvent, un manager avec un chef adjoint ou un chef de partie suffit.</div>
        {overlaps.length === 0 ? <div className="mute small">Aucun chevauchement d'au moins 1 h cette semaine.</div> : overlaps.map((o: any, i: number) => (
          <div key={i} className="row between" style={{ borderTop: '1px solid #2b2519', paddingTop: 8 }}>
            <div><b>{longDay(o.day)}</b><div className="soft small">{o.a} et {o.b} ensemble de {o.from} à {o.to} ({fmtMin(o.minutes)})</div></div>
            <b style={{ color: 'var(--minus)', whiteSpace: 'nowrap' }}>{o.cost == null ? 'coût inconnu' : eur(o.cost)}</b>
          </div>
        ))}
        <div className="mute small">Comptés comme encadrement : les managers nommés et les postes Direction, Directeur, Gérant, Chef de cuisine, Manager, Responsable{d.encadrants.length ? ` (${d.encadrants.join(', ')})` : ''}. Pensez à ajouter une fiche pour le directeur s'il fait des services, pour compter son coût.</div>
      </div>

      <div className="mute small">
        Ratio de masse salariale = coût du personnel ÷ chiffre d'affaires HT × 100. CA par heure = chiffre d'affaires HT ÷ heures travaillées.
        {d.target != null ? ` Objectif : ${String(d.target).replace('.', ',')} % (en vert en dessous, en rouge au-dessus).` : " Fixez un objectif de ratio dans Réglages pour colorer les chiffres."}
        {' '}Le coût de chaque personne est le coût horaire renseigné dans sa fiche, charges comprises.
      </div>
    </div>
  );
}

function Kpi({ title, min, cost, ca, target, tone }: any) {
  const ratio = pct(cost, ca), ph = perHour(ca, min);
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <div className="mute small">{title}</div>
      <div className="row between"><span className="soft">Heures</span><b>{fmtMin(min)}</b></div>
      <div className="row between"><span className="soft">Masse salariale</span><b>{eur(cost)}</b></div>
      <div className="row between"><span className="soft">Chiffre d'affaires HT</span><b>{eur(ca)}</b></div>
      <div className="row between"><span className="soft">Ratio masse salariale / CA</span><b style={{ color: tone(ratio), fontSize: 20 }}>{ratio == null ? '—' : `${ratio.toFixed(1).replace('.', ',')} %`}</b></div>
      <div className="row between"><span className="soft">CA par heure travaillée</span><b>{eur(ph)}</b></div>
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

/** Le mode d'emploi de la page, avec un exemple pris dans les vrais chiffres de la semaine. */
function Guide({ d }: { d: any }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('releve:guide-pilotage') !== 'closed'; } catch { return true; } });
  const toggle = () => { const v = !open; setOpen(v); try { localStorage.setItem('releve:guide-pilotage', v ? 'open' : 'closed'); } catch { /* rien */ } };
  const ex = d.rows.find((r: any) => r.forecast && r.plannedCost) || null;
  const ratio = ex ? (ex.plannedCost / ex.forecast) * 100 : null;
  const step = (n: number, title: string, body: React.ReactNode) => (
    <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
      <span className="pill gold" style={{ minWidth: 30, justifyContent: 'center' }}>{n}</span>
      <div style={{ flex: 1 }}><b>{title}</b><div className="soft small" style={{ marginTop: 2 }}>{body}</div></div>
    </div>
  );
  return (
    <div className="card stack" style={{ gap: 12, border: '1px solid var(--gold)' }}>
      <button type="button" onClick={toggle} aria-expanded={open} className="row between"
        style={{ background: 'none', border: 0, color: 'inherit', font: 'inherit', padding: 0, cursor: 'pointer', textAlign: 'left' }}>
        <b style={{ color: 'var(--gold2)' }}>Comment lire cette page (2 minutes)</b>
        <span className="mute small">{open ? 'Masquer' : 'Afficher'}</span>
      </button>
      {open && (
        <>
          {step(1, 'Le coût horaire de chaque personne', <>Dans <b>Équipe → Modifier</b>, la case « coût horaire chargé » : ce que vous coûte 1 heure de la personne, charges patronales comprises. Votre comptable vous le donne. C'est la base de tous les calculs.</>)}
          {step(2, 'Les heures prévues et le coût prévu', <>Relève prend le planning de chaque jour et multiplie les heures de chacun par son coût horaire. Exemple : 8 h × 15 € + 8 h × 30 € = <b>360 €</b> de salaires pour la journée.</>)}
          {step(3, "Le chiffre d'affaires (CA)", <>Tapez dans les cases le <b>CA prévu</b> (ce que vous pensez encaisser, hors taxes) et, une fois la journée passée, le <b>CA réel</b> (le vrai chiffre de la caisse, hors taxes).</>)}
          {step(4, 'Le ratio masse salariale / CA', <>
            C'est la part de chaque euro encaissé qui part en salaires : coût du personnel ÷ CA × 100.
            {ex ? <> Exemple de votre semaine : <b>{Math.round(ex.plannedCost)} €</b> de salaires pour <b>{Math.round(ex.forecast)} €</b> de CA → <b>{ratio!.toFixed(1).replace('.', ',')} %</b>. Sur 100 € encaissés, {ratio!.toFixed(0)} € paient l'équipe.</> : <> Exemple : 900 € de salaires pour 3 000 € de CA → 30 % : sur 100 € encaissés, 30 € paient l'équipe.</>}
            {' '}Plus il est bas, plus l'établissement garde de marge. En vert sous votre objectif (Réglages), en rouge au-dessus.
          </>)}
          {step(5, 'Le CA par heure travaillée (productivité)', <>CA ÷ nombre d'heures travaillées. Exemple : 3 000 € avec 60 h de travail → <b>50 € par heure</b>. S'il baisse, il y a trop de monde pour l'activité du jour.</>)}
          {step(6, 'Prévu ou réel', <>À gauche, le <b>prévu</b> (le planning et le CA prévu) pour préparer la semaine. À droite, le <b>réel</b> (les heures badgées et le CA de la caisse) pour vérifier après coup. Le réel ne compte que les jours où vous avez tapé le CA réel.</>)}
          {step(7, 'Encadrement en même temps', <>Quand deux cadres (directeur, chef de cuisine, managers…) travaillent sur les mêmes heures, Relève l'affiche avec ce que ça coûte. C'est souvent là qu'on peut gagner de l'argent : décaler un des deux, ou le remplacer par un chef de partie ou un adjoint.</>)}
        </>
      )}
    </div>
  );
}
