'use client';
import { counterBadge, dayMonth, fmtMin, TONE } from '@/lib/util';

/** La grosse carte « Mon compteur d'heures » de l'appli employé. */
export function CounterCard({ c, onOpen, detail }: { c: any; onOpen?: () => void; detail?: boolean }) {
  if (!c) return null;
  const b = counterBadge(c.total);
  const sub = c.counted
    ? `Depuis le ${dayMonth(c.from)} · ${c.counted} semaine${c.counted > 1 ? 's' : ''} terminée${c.counted > 1 ? 's' : ''}`
    : `Le compteur démarre le ${dayMonth(c.from)} : il se remplit à la fin de chaque semaine badgée.`;
  const body = (
    <>
      <div className="row between" style={{ alignItems: 'center', gap: 12 }}>
        <div>
          <div className="mute small">Mon compteur d'heures</div>
          <div style={{ fontWeight: 700, fontSize: 18, color: TONE[b.tone], marginTop: 2 }}>{b.label}</div>
        </div>
        <div style={{ font: '400 40px var(--title)', color: TONE[b.tone], whiteSpace: 'nowrap' }}>{b.text}</div>
      </div>
      <div className="soft small">{b.long}</div>
      <div className="mute small">{sub}</div>
    </>
  );
  return (
    <>
      {onOpen ? (
        <button className="card stack" onClick={onOpen} style={{ gap: 6, textAlign: 'left', color: 'inherit', border: `1px solid ${TONE[b.tone]}`, font: 'inherit', cursor: 'pointer' }}>{body}</button>
      ) : (
        <div className="card stack" style={{ gap: 6, border: `1px solid ${TONE[b.tone]}` }}>{body}</div>
      )}
      {detail && c.weeks?.length > 0 && (
        <div className="card stack" style={{ gap: 2 }}>
          <div className="mute small" style={{ marginBottom: 4 }}>Ce qui compose mon compteur</div>
          {c.weeks.map((w: any) => {
            const t = counterBadge(w.diff);
            return (
              <div key={w.start} className="row between" style={{ borderTop: '1px solid #2b2519', padding: '8px 0' }}>
                <div><b>Semaine du {dayMonth(w.start)}</b><div className="mute small">{fmtMin(w.worked)} badgées pour {fmtMin(w.contract)} au contrat</div></div>
                <b style={{ color: TONE[t.tone], whiteSpace: 'nowrap' }}>{t.text}</b>
              </div>
            );
          })}
          {c.skipped > 0 && <div className="mute small" style={{ marginTop: 6 }}>{c.skipped} semaine{c.skipped > 1 ? 's' : ''} sans pointage (congés, absence…) non comptée{c.skipped > 1 ? 's' : ''}.</div>}
        </div>
      )}
    </>
  );
}
