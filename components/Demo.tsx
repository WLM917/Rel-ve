'use client';
import { api, useAction } from './ui';

export function DemoButton({ className = 'btn gold', label = 'Voir la démo', kind = 'restaurant' }: { className?: string; label?: string; kind?: 'hotel' | 'restaurant' }) {
  const a = useAction();
  return (
    <>
      <button type="button" className={className} disabled={a.busy}
        onClick={() => a.run(async () => { window.location.href = (await api('/api/demo', { action: 'start', kind })).to; })}>
        {a.busy ? 'Préparation de la démo…' : label}
      </button>
      {a.err && <span className="err" role="alert">{a.err}</span>}
    </>
  );
}

export type DemoInfo = { ines: { id: string; pin: string }; fatou: { id: string; pin: string }; lead?: { id: string; name: string; label: string }; kiosk: string; kind: string };

const switchTo = async (body: any) => { window.location.href = (await api('/api/demo', body)).to; };

export function DemoBarManager({ demo }: { demo: DemoInfo }) {
  const a = useAction();
  return (
    <div style={{ background: '#2a2418', borderBottom: '1px solid var(--line2)' }}>
      <div className="wrap row between" style={{ paddingTop: 10, paddingBottom: 10 }}>
        <span className="soft small"><b className="gold">Démo</b> · {demo.kind === 'hotel' ? 'hôtel' : 'restaurant'} inventé, effacé au bout de 24 h. Ici vous pouvez passer d'un rôle à l'autre pour tester ; dans la vraie appli, chacun reste dans son espace.</span>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn small" disabled={a.busy} onClick={() => a.run(() => switchTo({ action: 'as', userId: demo.ines.id }))}>Voir l'appli d'Inès (salariée)</button>
          <button className="btn small" disabled={a.busy} onClick={() => a.run(() => switchTo({ action: 'as', userId: demo.fatou.id }))}>Voir l'appli de Fatou (intérimaire)</button>
          {demo.lead && <button className="btn small" disabled={a.busy} onClick={() => a.run(() => switchTo({ action: 'as', userId: demo.lead!.id }))}>Voir l'appli de {demo.lead.name} ({demo.lead.label})</button>}
          <a className="btn small gold" href={`/badgeuse/${demo.kiosk}`} target="_blank" rel="noreferrer">Ouvrir la badgeuse (code d'Inès : {demo.ines.pin})</a>
        </div>
      </div>
      {a.err && <div className="wrap err">{a.err}</div>}
    </div>
  );
}

export function DemoBarEmployee({ name }: { name: string }) {
  const a = useAction();
  return (
    <div className="row between" style={{ background: '#2a2418', borderRadius: 16, padding: '10px 14px', margin: '0 18px' }}>
      <span className="soft small"><b className="gold">Démo</b> · vous voyez l'appli de {name}. Ce bouton de retour n'existe que dans la démo : un vrai employé ne peut jamais ouvrir l'espace responsable.</span>
      <button className="btn small" disabled={a.busy} onClick={() => a.run(() => switchTo({ action: 'manager' }))}>Revenir côté responsable</button>
    </div>
  );
}
