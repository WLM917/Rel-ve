'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, useAction } from './ui';

const when = (t: string) => new Date(t).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** Signaler un problème : il arrive chez le support de Relève ; la réponse s'affiche ici et sur le téléphone. */
export function HelpReport({ signedIn }: { signedIn: boolean }) {
  const [f, setF] = useState({ subject: '', body: '', contact: '', name: '' });
  const [sent, setSent] = useState(false);
  const a = useAction();
  if (sent) return <div className="card line note" role="status">Merci, votre signalement est bien arrivé.{signedIn ? ' Vous suivez la réponse juste en dessous, et vous serez prévenu sur votre téléphone.' : ' Nous vous répondons à l’adresse ou au numéro indiqué.'} <button type="button" className="linkish" onClick={() => { setSent(false); setF({ subject: '', body: '', contact: '', name: '' }); }}>En signaler un autre</button></div>;
  return (
    <form className="card stack" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); a.run(async () => {
      await api('/api/support', { action: 'report', ...f, page: document.referrer ? new URL(document.referrer).pathname + new URL(document.referrer).hash : '' });
      setSent(true); window.dispatchEvent(new Event('releve:tickets'));
    }); }}>
      <div className="soft small">Dites ce que vous faisiez et ce qui s’est passé (un message d’erreur, un bouton qui ne répond pas…). Pas de mot de passe ni de numéro de sécurité sociale ici.</div>
      <label className="field" htmlFor="hr-s">En quelques mots
        <input id="hr-s" className="input" value={f.subject} maxLength={120} required placeholder="Ex. Impossible de publier le planning" onChange={(e) => setF({ ...f, subject: e.target.value })} />
      </label>
      <label className="field" htmlFor="hr-b">Ce qui s’est passé
        <textarea id="hr-b" className="input" rows={5} value={f.body} maxLength={4000} required onChange={(e) => setF({ ...f, body: e.target.value })} />
      </label>
      {!signedIn && (
        <div className="grid2">
          <label className="field" htmlFor="hr-n">Votre nom<input id="hr-n" className="input" value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="field" htmlFor="hr-c">E-mail ou téléphone pour vous répondre<input id="hr-c" className="input" value={f.contact} maxLength={120} required onChange={(e) => setF({ ...f, contact: e.target.value })} /></label>
        </div>
      )}
      <div className="err" role="alert">{a.err}</div>
      <div><button className="btn gold" disabled={a.busy}>{a.busy ? 'Envoi…' : 'Envoyer au support'}</button></div>
    </form>
  );
}

export function MyTickets() {
  const [list, setList] = useState<any[] | null>(null);
  const load = useCallback(() => { api('/api/support?view=mine').then((r) => setList(r.tickets)).catch(() => setList([])); }, []);
  useEffect(() => { load(); window.addEventListener('releve:tickets', load); return () => window.removeEventListener('releve:tickets', load); }, [load]);
  if (!list?.length) return null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <h3>Vos signalements</h3>
      {list.map((t) => (
        <div key={t.id} className="card stack" style={{ gap: 6 }}>
          <div className="row between"><b>{t.subject}</b><span className={`pill${t.status === 'done' ? ' gold' : ''}`}>{t.statusLabel}</span></div>
          <div className="mute small">Envoyé le {when(t.created_at)}</div>
          {t.answer ? <div className="card line" style={{ padding: 12 }}><div className="small soft">Réponse du support{t.answered_at ? ` · ${when(t.answered_at)}` : ''}</div><div style={{ whiteSpace: 'pre-line' }}>{t.answer}</div></div>
            : <div className="mute small">Pas encore de réponse.</div>}
        </div>
      ))}
    </div>
  );
}

/** Page du support (/support) : les problèmes signalés, et la réponse. */
export function SupportDesk() {
  const [list, setList] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { api('/api/support?view=all').then((r) => setList(r.tickets)).catch((e) => setErr(e.message)); }, []);
  useEffect(() => { load(); }, [load]);
  if (!list) return <p className="mute">{err || 'Chargement…'}</p>;
  if (!list.length) return <div className="card mute">Aucun problème signalé pour l’instant.</div>;
  return <div className="stack" style={{ gap: 12 }}>{list.map((t) => <Ticket key={t.id} t={t} reload={load} />)}</div>;
}

function Ticket({ t, reload }: { t: any; reload: () => void }) {
  const [answer, setAnswer] = useState(t.answer || '');
  const a = useAction();
  const save = (status: string) => a.run(async () => { await api('/api/support', { action: 'answer', id: t.id, answer, status }); reload(); });
  return (
    <div className="card stack" style={{ gap: 8, opacity: t.status === 'done' ? 0.75 : 1 }}>
      <div className="row between"><b>{t.subject}</b><span className={`pill${t.status === 'done' ? ' gold' : ''}`}>{t.statusLabel}</span></div>
      <div className="mute small">{when(t.created_at)} · {t.user_name || t.name || 'Sans compte'}{t.user_role ? ` (${t.user_role === 'manager' ? 'direction' : 'employé'})` : ''}{t.org_name ? ` · ${t.org_name}${t.org_kind ? `, ${t.org_kind.toLowerCase()}` : ''}` : ''}{t.contact ? ` · ${t.contact}` : ''}{t.page ? ` · page ${t.page}` : ''}</div>
      <div style={{ whiteSpace: 'pre-line' }}>{t.body}</div>
      {t.ua && <div className="mute small" style={{ wordBreak: 'break-all' }}>{t.ua}</div>}
      <textarea className="input" rows={3} value={answer} maxLength={4000} placeholder="Votre réponse (la personne la voit dans l’aide et sur son téléphone)" onChange={(e) => setAnswer(e.target.value)} />
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn small" disabled={a.busy} onClick={() => save('doing')}>En cours</button>
        <button type="button" className="btn gold small" disabled={a.busy} onClick={() => save('done')}>Répondre et marquer résolu</button>
        {t.status === 'done' && <button type="button" className="btn small" disabled={a.busy} onClick={() => save('open')}>Rouvrir</button>}
      </div>
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}
