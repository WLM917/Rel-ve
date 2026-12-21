'use client';
import { useCallback, useEffect, useState } from 'react';
import { fmtMin } from '@/lib/util';
import { api, useAction, WeekNav } from '../ui';

export function Hours({ start, setStart }: { start: string; setStart: (s: string) => void }) {
  const [d, setD] = useState<any>(null);
  const a = useAction();
  const load = useCallback(async () => setD(await api(`/api/manager?view=hours&start=${start}`)), [start]);
  useEffect(() => { load().catch((e) => a.setErr(e.message)); }, [load]);
  if (!d) return <p className="mute">{a.err || 'Chargement…'}</p>;
  const worked = d.rows.reduce((s: number, r: any) => s + r.workedMin, 0);
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row between">
        <div><h1>Heures badgées</h1><div className="soft" style={{ marginTop: 6 }}>{fmtMin(worked)} travaillées par l'équipe {d.label}</div></div>
        <WeekNav start={start} onChange={setStart} />
      </div>
      <div className="card scroll" style={{ padding: '8px 12px' }}>
        <table className="tbl" style={{ minWidth: 560 }}>
          <thead><tr><th>Personne</th><th className="num">Contrat</th><th className="num">Prévu</th><th className="num">Badgé</th><th className="num">Écart à ce jour</th></tr></thead>
          <tbody>
            {d.rows.length === 0 && <tr><td colSpan={5} className="mute">Personne dans l'équipe cette semaine.</td></tr>}
            {d.rows.map((r: any) => (
              <tr key={r.id}>
                <td><b>{r.name}</b><div className="mute small">{r.poste || '—'}{r.contract === 'interim' ? ' · intérim' : ''}{r.ongoing ? ' · en service' : ''}</div>
                  {r.missing > 0 && <div className="small warn">{r.missing} fin de service non badgée</div>}</td>
                <td className="num">{fmtMin(r.weekly_hours * 60)}</td>
                <td className="num">{fmtMin(r.plannedMin)}</td>
                <td className="num"><b>{fmtMin(r.workedMin)}</b></td>
                <td className="num" style={{ color: r.workedMin - r.plannedToDate < 0 ? 'var(--warn)' : 'var(--soft)' }}>{fmtMin(r.workedMin - r.plannedToDate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mute small">« Prévu » vient du planning, pauses comprises ; « Badgé » vient de la badgeuse, pauses retirées. L'écart compare le badgé au prévu jusqu'à aujourd'hui.</div>
    </div>
  );
}
