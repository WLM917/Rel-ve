'use client';
import { useCallback, useEffect, useState } from 'react';
import { dayMonth, today } from '@/lib/util';
import { api, useAction } from './ui';

const when = (t: string) => new Date(t).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
const STATUS: Record<string, [string, string]> = { todo: ['À faire', 'var(--gold2)'], doing: ['En cours', 'var(--gold2)'], done: ['Terminée', 'var(--ok)'] };

/**
 * Cahier de consignes : ce qu'une équipe transmet à une autre (réception, étages, maintenance, cuisine, direction…).
 * compact : la version de l'accueil du salarié (les consignes ouvertes de son service, et « Tout voir »).
 */
export function NotesBoard({ compact = false }: { compact?: boolean }) {
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const [d, setD] = useState<any>(null);
  const [service, setService] = useState('');
  const [adding, setAdding] = useState(false);
  const [all, setAll] = useState(!compact);
  const a = useAction();
  const load = useCallback(async () => setD(await api(`/api/ops?view=notes${tab === 'done' ? '&status=done' : ''}`)), [tab]);
  useEffect(() => { load().catch((e) => a.setErr(e.message)); }, [load]);
  useEffect(() => { const t = setInterval(() => load().catch(() => {}), 60000); return () => clearInterval(t); }, [load]);
  if (!d) return compact ? null : <p className="mute">{a.err || 'Chargement…'}</p>;
  const list = d.notes.filter((n: any) => !service || n.service === service);
  const unread = d.notes.filter((n: any) => !n.read).length;
  const shown = all ? list : list.slice(0, 3);
  if (compact && !d.notes.length && !adding) return (
    <div className="card row between" style={{ gap: 8 }}>
      <div><b>Consignes</b><div className="mute small">Rien en cours pour votre service.</div></div>
      <button type="button" className="btn small" onClick={() => setAdding(true)}>Laisser une consigne</button>
    </div>
  );
  return (
    <div className={compact ? 'card stack' : 'stack'} style={{ gap: compact ? 10 : 16 }}>
      <div className="row between">
        {compact ? <b style={{ fontSize: 17 }}>Consignes{unread ? <span className="pill gold" style={{ marginLeft: 8 }}>{unread} nouvelle{unread > 1 ? 's' : ''}</span> : null}</b>
          : <div><h1>Cahier de consignes</h1><div className="soft" style={{ marginTop: 4 }}>Ce que chaque équipe transmet aux autres : rien ne se perd entre le matin, le soir et la nuit.</div></div>}
        {!adding && <button type="button" className={compact ? 'btn small' : 'btn gold'} onClick={() => setAdding(true)}>{compact ? 'Laisser une consigne' : 'Nouvelle consigne'}</button>}
      </div>
      {adding && <NewNote d={d} close={() => setAdding(false)} done={async () => { setAdding(false); setTab('open'); await load(); }} />}
      {!compact && (
        <div className="row" style={{ gap: 10 }}>
          <div className="chips">
            <button type="button" className="chip" aria-pressed={tab === 'open'} onClick={() => setTab('open')}>En cours</button>
            <button type="button" className="chip" aria-pressed={tab === 'done'} onClick={() => setTab('done')}>Terminées (30 jours)</button>
          </div>
          <select className="input" style={{ width: 'auto', minWidth: 200 }} value={service} onChange={(e) => setService(e.target.value)}>
            <option value="">Tous les services</option>
            {d.services.map((s: string) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      )}
      {!list.length && <div className="mute small">{tab === 'done' ? 'Aucune consigne terminée ces 30 derniers jours.' : 'Aucune consigne en cours.'}</div>}
      {shown.map((n: any) => <Note key={n.id} n={n} reload={load} compact={compact} />)}
      {compact && list.length > 3 && <button type="button" className="btn small" onClick={() => setAll(!all)}>{all ? 'Moins' : `Tout voir (${list.length})`}</button>}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

function NewNote({ d, close, done }: { d: any; close: () => void; done: () => Promise<void> }) {
  const [f, setF] = useState({ service: d.services[0], title: '', body: '', assigneeId: '', due: '', urgent: false });
  const a = useAction();
  return (
    <div className="card line stack" style={{ gap: 10, borderColor: 'var(--gold2)' }}>
      <b>Nouvelle consigne</b>
      <div className="grid2">
        <label className="field">Pour<select className="input" value={f.service} onChange={(e) => setF({ ...f, service: e.target.value })}>{d.services.map((s: string) => <option key={s} value={s}>{s}</option>)}</select></label>
        <label className="field">Responsable (facultatif)
          <select className="input" value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}>
            <option value="">Le premier qui la prend</option>
            {d.people.map((p: any) => <option key={p.id} value={p.id}>{p.name}{p.poste ? ` · ${p.poste}` : ''}</option>)}
          </select>
        </label>
      </div>
      <label className="field">La consigne<input className="input" value={f.title} maxLength={120} placeholder="Ex. Chambre 312 : la clim fait du bruit, prévoir la maintenance" onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
      <label className="field">Détails (facultatif)<textarea className="input" rows={3} maxLength={2000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
      <div className="row" style={{ gap: 10 }}>
        <label className="field" style={{ maxWidth: 200 }}>Pour le (facultatif)<input className="input" type="date" min={today()} value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></label>
        <label className="row" style={{ gap: 8, alignSelf: 'end', minHeight: 46, flexWrap: 'nowrap' }}>
          <input type="checkbox" checked={f.urgent} onChange={(e) => setF({ ...f, urgent: e.target.checked })} style={{ width: 22, height: 22 }} />
          <span>Urgent <span className="mute small">(prévient tout le service sur son téléphone)</span></span>
        </label>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn gold" disabled={a.busy || f.title.trim().length < 3} onClick={() => a.run(async () => { await api('/api/ops', { action: 'note-create', ...f }); await done(); })}>Transmettre</button>
        <button type="button" className="btn" onClick={close}>Annuler</button>
      </div>
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

function Note({ n, reload, compact }: { n: any; reload: () => Promise<void>; compact: boolean }) {
  const [open, setOpen] = useState(!compact);
  const [reply, setReply] = useState('');
  const [confirm, setConfirm] = useState(false);
  const a = useAction();
  const act = (action: string, extra: any = {}) => a.run(async () => { await api('/api/ops', { action, id: n.id, ...extra }); setReply(''); await reload(); });
  return (
    <div className={compact ? 'stack' : 'card stack'} style={{ gap: 6, paddingTop: compact ? 8 : undefined, borderTop: compact ? '1px solid var(--line)' : undefined, borderLeft: n.urgent && n.status !== 'done' ? '3px solid var(--minus)' : undefined, paddingLeft: n.urgent && n.status !== 'done' ? 12 : undefined }}>
      <button type="button" onClick={() => { setOpen(!open); if (!n.read) act('note-read'); }} className="stack" style={{ gap: 4, background: 'none', border: 0, color: 'inherit', textAlign: 'left', padding: 0, cursor: 'pointer' }} aria-expanded={open}>
        <span className="row between" style={{ gap: 6 }}>
          <span className="row" style={{ gap: 6 }}>
            <span className="pill">{n.service}</span>
            {n.urgent && n.status !== 'done' && <span className="pill" style={{ background: 'var(--minus)', color: '#fff', border: 0 }}>Urgent</span>}
            {!n.read && <span className="pill gold">Nouveau</span>}
          </span>
          <span className="small" style={{ color: n.late ? 'var(--minus)' : STATUS[n.status][1], fontWeight: 600, whiteSpace: 'nowrap' }}>{n.late ? 'En retard' : STATUS[n.status][0]}</span>
        </span>
        <b>{n.title}</b>
      </button>
      <div className="mute small">
        {n.author || '—'}, {when(n.createdAt)}{n.assignee ? ` · responsable : ${n.assignee}` : ''}{n.due ? ` · pour le ${dayMonth(n.due)}` : ''}{n.status === 'done' && n.doneBy ? ` · terminée par ${n.doneBy}` : ''} · lu par {n.readers}
      </div>
      {open && (
        <>
          {n.body && <div style={{ whiteSpace: 'pre-line' }}>{n.body}</div>}
          {n.comments.map((c: any) => <div key={c.id} className="small" style={{ paddingLeft: 10, borderLeft: '2px solid var(--line2)' }}><b>{c.name || '—'}</b> <span className="mute">{when(c.at)}</span><br />{c.body}</div>)}
          <div className="row" style={{ gap: 6 }}>
            {!n.read && <button type="button" className="btn small" disabled={a.busy} onClick={() => act('note-read')}>J’ai lu</button>}
            {n.status === 'todo' && <button type="button" className="btn small" disabled={a.busy} onClick={() => act('note-status', { status: 'doing' })}>Je m’en occupe</button>}
            {n.status !== 'done' && <button type="button" className="btn gold small" disabled={a.busy} onClick={() => act('note-status', { status: 'done' })}>Terminée</button>}
            {n.status === 'done' && <button type="button" className="btn small" disabled={a.busy} onClick={() => act('note-status', { status: 'todo' })}>Rouvrir</button>}
            {n.canDelete && !confirm && <button type="button" className="btn small" onClick={() => setConfirm(true)}>Supprimer</button>}
            {confirm && <><button type="button" className="btn small danger" disabled={a.busy} onClick={() => act('note-delete')}>Supprimer pour de bon</button><button type="button" className="btn small" onClick={() => setConfirm(false)}>Annuler</button></>}
          </div>
          {n.status !== 'done' && (
            <div className="row" style={{ gap: 6 }}>
              <input className="input" style={{ flex: '1 1 200px' }} placeholder="Répondre (ex. technicien prévenu, passe demain 9 h)" maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && reply.trim()) act('note-comment', { body: reply }); }} />
              <button type="button" className="btn small" disabled={a.busy || !reply.trim()} onClick={() => act('note-comment', { body: reply })}>Envoyer</button>
            </div>
          )}
          {a.err && <div className="err" role="alert">{a.err}</div>}
        </>
      )}
    </div>
  );
}
