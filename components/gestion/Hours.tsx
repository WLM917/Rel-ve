'use client';
import { useCallback, useEffect, useState } from 'react';
import { splitText } from '@/lib/rules';
import { AlertLine } from './Planning';
import { balance, counterBadge, dayMonth, fmtMin, shortDay, today, TONE } from '@/lib/util';
import { api, useAction, WeekNav } from '../ui';
import { can, type Access } from '@/lib/access';
import { MonthClose, Reports } from './Reports';
import { PaySilae } from './Paie';

export function Hours({ start, setStart, access = null, direction = false }: { start: string; setStart: (s: string) => void; owner?: boolean; access?: Access | null; direction?: boolean }) {
  const [d, setD] = useState<any>(null);
  const a = useAction();
  const load = useCallback(async () => setD(await api(`/api/manager?view=hours&start=${start}`)), [start]);
  useEffect(() => { load().catch((e) => a.setErr(e.message)); }, [load]);
  if (!d) return <p className="mute">{a.err || 'Chargement…'}</p>;
  const worked = d.rows.reduce((s: number, r: any) => s + r.workedMin, 0);
  const plus = d.rows.reduce((s: number, r: any) => s + Math.max(0, r.workedMin - r.contractMin), 0);
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row between">
        <div>
          <h1>Heures badgées</h1>
          <div className="soft" style={{ marginTop: 6 }}>
            {fmtMin(worked)} travaillées par l'équipe {d.label}
            {plus > 0 && <> · <b style={{ color: 'var(--plus)' }}>{fmtMin(plus)} d'heures sup</b></>}
          </div>
        </div>
        <WeekNav start={start} onChange={setStart} />
      </div>
      <Issues list={d.issues || []} />
      <Counters rows={d.counters || []} reload={load} />
      <RealChecks list={d.realAlerts || []} />
      <div className="row between" style={{ margin: '6px 0 -6px' }}>
        <h2 style={{ font: '400 26px var(--title)', color: 'var(--gold2)', margin: 0 }}>Semaine {d.label}</h2>
        {d.canValidate && d.rows.some((r: any) => !r.validated || r.validated.changed) && (
          <button className="btn gold small" disabled={a.busy} onClick={() => a.run(async () => {
            await api('/api/manager', { action: 'hours-validate', start, ids: d.rows.filter((r: any) => !r.validated || r.validated.changed).map((r: any) => r.id) });
            await load();
          })}>Valider les heures de tout le monde</button>
        )}
      </div>
      <div className="card scroll" style={{ padding: '8px 12px' }}>
        <table className="tbl" style={{ minWidth: 520 }}>
          <thead><tr><th>Personne</th><th className="num">Contrat</th><th className="num">Badgé</th><th className="num">Heures sup / dues</th>{d.canValidate && <th className="num">Validé</th>}</tr></thead>
          <tbody>
            {d.rows.length === 0 && <tr><td colSpan={4} className="mute">Personne dans l'équipe cette semaine.</td></tr>}
            {d.rows.map((r: any) => {
              const b = balance(r.workedMin, r.contractMin, d.state);
              const strong = b.tone === 'plus' || b.tone === 'minus';
              return (
                <tr key={r.id}>
                  <td><b>{r.name}</b><div className="mute small">{r.poste || '—'}{r.contract === 'interim' ? ' · intérim' : ''}{r.ongoing ? ' · en service' : ''}</div>
                    {r.missing > 0 && <div className="small warn">{r.missing} fin de service non badgée</div>}</td>
                  <td className="num">{fmtMin(r.contractMin)}</td>
                  <td className="num"><b>{fmtMin(r.workedMin)}</b></td>
                  <td className="num" style={{ color: TONE[b.tone], fontWeight: strong ? 700 : 500, fontSize: strong ? 18 : 16 }}>{b.text}
                    {b.tone === 'plus' && r.split && splitText(r.split) && <div className="small soft" style={{ fontWeight: 400 }}>{splitText(r.split)}</div>}</td>
                  {d.canValidate && (
                    <td className="num">
                      {r.validated && !r.validated.changed
                        ? <span className="small" title={`Validé le ${new Date(r.validated.at).toLocaleString('fr-FR')}`} style={{ color: 'var(--ok)' }}>✓ {r.validated.by ? r.validated.by.split(' ')[0] : 'Validé'}<br />
                            <button type="button" className="linkish small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/manager', { action: 'hours-validate', start, ids: [r.id], undo: true }); await load(); })}>Annuler</button></span>
                        : <button type="button" className="btn small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/manager', { action: 'hours-validate', start, ids: [r.id] }); await load(); })}>
                            {r.validated?.changed ? 'Revalider (modifié)' : 'Valider'}</button>}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {direction && <MonthClose />}
      {can.pay(access) && <PayExport convention={d.convention} />}
      {can.pay(access) && <PaySilae />}
      <Reports />
      <div className="small soft">
        <b style={{ color: 'var(--plus)' }}>En vert</b> : heures faites en plus du contrat. <b style={{ color: 'var(--minus)' }}>En rouge</b> : heures en moins.
        {d.state === 'current' ? ' Semaine en cours : « encore 21 h » = ce qu’il reste à faire.' : ''}
      </div>
    </div>
  );
}

/** À vérifier dans les pointages de la semaine : retards, oublis de badge, pointages sans horaire prévu. */
function Issues({ list }: { list: any[] }) {
  if (!list.length) return <div className="card line small" style={{ color: 'var(--ok)' }}>Pointages de la semaine : aucun retard, aucun oubli de badge, aucun horaire sans pointage.</div>;
  const icon: Record<string, string> = { absent: 'Aucun pointage', late: 'Retard', noend: 'Départ non badgé', extra: 'Sans horaire' };
  return (
    <div className="card line stack" style={{ gap: 8, borderColor: 'var(--warn)' }}>
      <h3>À vérifier dans les pointages ({list.length})</h3>
      {list.map((x, i) => (
        <div key={i} className="small"><b>{shortDay(x.day)}</b> · <span style={{ color: 'var(--warn)', fontWeight: 600 }}>{icon[x.kind]}</span> · {x.text}</div>
      ))}
      <div className="mute small">D’après le planning publié. Un oubli se corrige avec la personne ; une absence prévue ne compte pas.</div>
    </div>
  );
}

/** Le compteur cumulé de chacun : heures sup en vert, heures dues en rouge. */
function Counters({ rows, reload }: { rows: any[]; reload: () => Promise<void> }) {
  const [reset, setReset] = useState<string | null>(null);
  const a = useAction();
  const sup = rows.reduce((s, r) => s + Math.max(0, r.total), 0);
  const dues = rows.reduce((s, r) => s + Math.max(0, -r.total), 0);
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="row between" style={{ alignItems: 'flex-end' }}>
        <div>
          <h2 style={{ font: '400 26px var(--title)', color: 'var(--gold2)', margin: 0 }}>Compteur d'heures</h2>
          <div className="mute small">Les heures sup et les heures dues de chacun, additionnées semaine après semaine. Chacun voit aussi le sien dans son appli.</div>
        </div>
        <div className="small" style={{ textAlign: 'right' }}>
          <div><b style={{ color: 'var(--plus)' }}>{fmtMin(sup)}</b> <span className="soft">d'heures sup dans l'équipe</span></div>
          <div><b style={{ color: 'var(--minus)' }}>{fmtMin(dues)}</b> <span className="soft">d'heures dues</span></div>
        </div>
      </div>
      <div className="scroll">
        <table className="tbl" style={{ minWidth: 520 }}>
          <thead><tr><th>Personne</th><th className="num">Compteur</th><th>Depuis</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={4} className="mute">Personne dans l'équipe.</td></tr>}
            {rows.map((r) => {
              const b = counterBadge(r.total);
              return (
                <tr key={r.id}>
                  <td><b>{r.name}</b><div className="mute small">{r.poste || '—'}{r.contract === 'interim' ? ' · intérim' : ''}</div></td>
                  <td className="num" style={{ color: TONE[b.tone] }}>
                    <div style={{ fontWeight: 700, fontSize: 19 }}>{b.text}</div>
                    <div className="small" style={{ fontWeight: 600 }}>{b.label}</div>
                  </td>
                  <td className="small"><span className="soft">{dayMonth(r.from)}</span><div className="mute">{r.counted} semaine{r.counted > 1 ? 's' : ''} comptée{r.counted > 1 ? 's' : ''}{r.skipped ? ` · ${r.skipped} sans pointage` : ''}</div></td>
                  <td style={{ textAlign: 'right' }}>
                    {reset === r.id ? (
                      <div className="stack" style={{ gap: 6, alignItems: 'flex-end' }}>
                        <span className="small soft" style={{ maxWidth: 260 }}>Repartir de 0 à partir de cette semaine (par exemple après avoir payé ou récupéré les heures) ?</span>
                        <div className="row" style={{ gap: 6 }}>
                          <button className="btn small gold" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/manager', { action: 'counter-reset', id: r.id }); setReset(null); await reload(); })}>Remettre à 0</button>
                          <button className="btn small" onClick={() => setReset(null)}>Annuler</button>
                        </div>
                      </div>
                    ) : r.counted > 0 && <button className="btn small" onClick={() => setReset(r.id)}>Remettre à 0</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="err" role="alert">{a.err}</div>
      <div className="mute small">Chaque semaine terminée : heures badgées moins heures du contrat. Une semaine sans aucun pointage (congés, absence) n’est pas comptée.</div>
    </div>
  );
}

/** Export paie du mois pour le comptable (CSV qui s'ouvre dans Excel). */
function PayExport({ convention }: { convention: string }) {
  const [month, setMonth] = useState(today().slice(0, 7));
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h3>Export paie du mois</h3>
      <div className="soft small">Le fichier à envoyer à votre comptable pour faire les fiches de paie : les heures de chacun, avec les heures sup ({convention === 'code' ? '+25 %, +50 %' : '+10 %, +20 %, +50 %'}), de nuit et des jours fériés déjà calculées.</div>
      <div className="row">
        <label className="field" htmlFor="exp-m" style={{ maxWidth: 220 }}>Mois
          <input id="exp-m" className="input" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        <a className="btn gold" href={`/api/manager/export?month=${month}`} download>Télécharger le fichier</a>
      </div>
      <div className="mute small">Une semaine à cheval sur deux mois compte dans le mois où elle se termine.</div>
    </div>
  );
}

/** Ce que la badgeuse montre vraiment : pauses, repos entre deux journées, durée du jour. */
function RealChecks({ list }: { list: any[] }) {
  return (
    <div className="card stack" style={{ gap: 8, border: `1px solid ${list.length ? 'var(--minus)' : 'var(--line2)'}` }}>
      <h3>Pauses et repos vérifiés avec la badgeuse</h3>
      {list.length === 0
        ? <div className="soft small" style={{ color: 'var(--plus)' }}>Rien à signaler cette semaine : pauses de 20 min prises à temps, 11 h de repos entre deux journées, durées maximales respectées.</div>
        : list.map((x, i) => <AlertLine key={i} x={x} />)}
      <div className="mute small">Pour que la pause soit vue, l'employé appuie sur « Début de pause » puis « Fin de pause » sur la badgeuse.</div>
    </div>
  );
}
