'use client';
import { useCallback, useEffect, useState } from 'react';
import { balance, fmtMin, TONE } from '@/lib/util';
import { api, useAction, WeekNav } from '../ui';

export function Hours({ start, setStart }: { start: string; setStart: (s: string) => void }) {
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
      <div className="card scroll" style={{ padding: '8px 12px' }}>
        <table className="tbl" style={{ minWidth: 520 }}>
          <thead><tr><th>Personne</th><th className="num">Contrat</th><th className="num">Badgé</th><th className="num">Heures sup / dues</th></tr></thead>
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
                  <td className="num" style={{ color: TONE[b.tone], fontWeight: strong ? 700 : 500, fontSize: strong ? 18 : 16 }}>{b.text}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="stack small" style={{ gap: 4 }}>
        <div><b style={{ color: 'var(--plus)' }}>En vert</b> <span className="soft">: heures faites en plus du contrat (heures sup).</span></div>
        <div><b style={{ color: 'var(--minus)' }}>En rouge</b> <span className="soft">: heures en moins par rapport au contrat.</span></div>
        <div className="mute">{d.state === 'current'
          ? "Semaine en cours : on affiche ce qu'il reste à faire, le bilan tombe à la fin de la semaine."
          : 'Calcul : heures badgées (pauses retirées) moins les heures du contrat. Pour un intérimaire, le contrat compte seulement les jours de sa mission.'}</div>
      </div>
    </div>
  );
}
