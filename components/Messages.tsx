'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { parisParts, today } from '@/lib/util';
import { api, useAction } from './ui';

const when = (iso: string) => {
  const p = parisParts(new Date(iso));
  if (p.date === today()) return p.time;
  return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'Europe/Paris' }) + ' ' + p.time;
};
const convName = (c: any) => (c.kind === 'direct' ? c.other || 'Message privé' : c.name);

function Avatar({ c }: { c: any }) {
  const label = c.announce ? 'A' : c.all_members ? 'É' : convName(c).split(' ').map((w: string) => w[0]).join('').slice(0, 2).toUpperCase();
  return (
    <span aria-hidden="true" style={{ width: 46, height: 46, flex: 'none', borderRadius: 23, display: 'grid', placeItems: 'center', fontWeight: 700,
      background: c.announce ? 'var(--gold)' : c.kind === 'direct' ? 'var(--panel2)' : '#2f2716', color: c.announce ? 'var(--dark)' : 'var(--gold2)', border: '1px solid var(--line2)' }}>
      {label}
    </span>
  );
}

const label = (p: any) => (p.role === 'manager' ? 'Responsable' : p.is_lead ? `Manager${p.poste ? ` · ${p.poste}` : ''}` : p.poste || '');

export function Messages({ split = false, role }: { split?: boolean; role: 'manager' | 'employee' }) {
  const [convs, setConvs] = useState<any[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [pane, setPane] = useState<'list' | 'new' | 'group'>('list');
  const [editGroup, setEditGroup] = useState<any>(null);
  const [boss, setBoss] = useState(role === 'manager');
  const a = useAction();
  const load = useCallback(async () => { const r = await api('/api/messages?view=list'); setConvs(r.convs); setBoss(!!r.boss); return r.convs; }, []);
  useEffect(() => {
    load().then((list) => { if (split && list?.length) setOpen((o) => o || list[0].id); }).catch((e) => a.setErr(e.message));
    const t = setInterval(() => load().catch(() => {}), 12000);
    return () => clearInterval(t);
  }, [load, split]);

  const openConv = (id: string) => { setPane('list'); setOpen(id); };
  const back = () => { setOpen(null); load().catch(() => {}); };

  const list = (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row between">
        <h1>Messages</h1>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn small" onClick={() => setPane('new')}>Message privé</button>
          {boss && <button className="btn small gold" onClick={() => { setEditGroup(null); setPane('group'); }}>Nouveau groupe</button>}
        </div>
      </div>
      {!convs ? <p className="mute">{a.err || 'Chargement…'}</p> : (
        <div className="card" style={{ padding: 6 }}>
          {convs.map((c) => {
            const last = c.last;
            const preview = !last ? 'Aucun message pour l’instant' : last.deleted ? 'Message supprimé'
              : `${last.author ? last.author.split(' ')[0] + ' : ' : ''}${last.photo && !last.body ? 'Photo' : last.body}`;
            return (
              <button key={c.id} type="button" onClick={() => openConv(c.id)} aria-pressed={open === c.id}
                style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left', border: 0, borderRadius: 14, padding: '10px 10px',
                  background: open === c.id ? '#211c13' : 'transparent', color: 'inherit' }}>
                <Avatar c={c} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span className="row between" style={{ flexWrap: 'nowrap' }}>
                    <b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{convName(c)}</b>
                    {last && <span className="mute small" style={{ flex: 'none' }}>{when(last.created_at)}</span>}
                  </span>
                  <span className="row between" style={{ flexWrap: 'nowrap' }}>
                    <span className="soft small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{preview}</span>
                    {c.unread > 0 && <span className="pill gold" style={{ flex: 'none' }}>{c.unread}</span>}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div className="mute small">« Annonces » : seuls les responsables y écrivent, et ils voient qui a lu. « Toute l'équipe » : tout le monde peut écrire.</div>
    </div>
  );

  const side = pane === 'new'
    ? <NewChat onCancel={() => setPane('list')} onOpen={(id) => { load().catch(() => {}); openConv(id); }} />
    : pane === 'group'
      ? <GroupForm group={editGroup} onCancel={() => setPane('list')} onSaved={(id) => { load().catch(() => {}); openConv(id); }} />
      : null;

  if (split) {
    return (
      <div className="msgs">
        <div style={{ minWidth: 0 }}>{side || list}</div>
        <div style={{ minWidth: 0 }}>
          {open ? <Conv key={open} id={open} onBack={back} onChanged={load} onEditGroup={(g) => { setEditGroup(g); setPane('group'); }} onDeleted={() => { setOpen(null); load(); }} />
            : <div className="card mute" style={{ height: '100%', display: 'grid', placeItems: 'center' }}>Choisissez une discussion.</div>}
        </div>
      </div>
    );
  }
  return (
    <>
      {side || list}
      {open && <Conv key={open} id={open} full onBack={back} onChanged={load} onEditGroup={(g) => { setEditGroup(g); setOpen(null); setPane('group'); }} onDeleted={() => { setOpen(null); load(); }} />}
    </>
  );
}

function Conv({ id, full = false, onBack, onChanged, onEditGroup, onDeleted }: {
  id: string; full?: boolean; onBack: () => void; onChanged: () => void; onEditGroup: (g: any) => void; onDeleted: () => void;
}) {
  const [d, setD] = useState<any>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);
  const a = useAction();
  const load = useCallback(async () => setD(await api(`/api/messages?view=conv&id=${id}`)), [id]);
  useEffect(() => {
    load().then(() => onChanged()).catch((e) => a.setErr(e.message));
    const t = setInterval(() => load().catch(() => {}), 4000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    const el = box.current;
    if (!el || !d) return;
    const n = d.messages.length;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (n !== lastCount.current && (near || lastCount.current === 0)) el.scrollTop = el.scrollHeight;
    lastCount.current = n;
  }, [d]);
  useEffect(() => {
    if (!full) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onBack(); };
    window.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [full, onBack]);

  const del = (mid: string) => a.run(async () => { await api('/api/messages', { action: 'delete', id: mid }); setSel(null); await load(); });

  const wrapStyle: React.CSSProperties = full
    ? { position: 'fixed', inset: 0, zIndex: 40, background: 'var(--bg)', display: 'flex', flexDirection: 'column' }
    : { height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--panel)', borderRadius: 20, overflow: 'hidden' };

  return (
    <div style={wrapStyle} role={full ? 'dialog' : undefined} aria-label={d?.conv?.title}>
      <div className="row between" style={{ flexWrap: 'nowrap', padding: full ? 'calc(12px + env(safe-area-inset-top)) 14px 10px' : '12px 16px', borderBottom: '1px solid var(--line)' }}>
        <div className="row" style={{ flexWrap: 'nowrap', minWidth: 0 }}>
          {full && <button className="btn small" onClick={onBack} aria-label="Retour aux discussions">‹</button>}
          <div style={{ minWidth: 0 }}>
            <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 18 }}>{d?.conv?.title || '…'}</b>
            {d && <span className="mute small">{d.conv.kind === 'direct' ? 'Message privé' : d.conv.announce ? 'Seuls les responsables écrivent' : `${d.conv.size} personnes`}</span>}
          </div>
        </div>
        {d?.canManage && (
          <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
            <button className="btn small" onClick={() => onEditGroup({ id: d.conv.id, name: d.conv.name, members: d.conv.members })}>Modifier</button>
            <button className="btn small danger" onClick={() => setConfirmDel(true)}>Supprimer</button>
          </div>
        )}
      </div>
      {confirmDel && (
        <div className="row between" style={{ padding: '10px 16px', background: '#2a2418' }}>
          <span className="soft small">Supprimer ce groupe et tous ses messages ?</span>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn small danger" onClick={() => a.run(async () => { await api('/api/messages', { action: 'group-delete', id }); onDeleted(); })}>Supprimer</button>
            <button className="btn small" onClick={() => setConfirmDel(false)}>Annuler</button>
          </div>
        </div>
      )}
      <div ref={box} style={{ flex: 1, overflowY: 'auto', padding: '14px 14px 6px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {!d ? <p className="mute">{a.err || 'Chargement…'}</p> : d.messages.length === 0
          ? <p className="mute" style={{ margin: 'auto', textAlign: 'center' }}>Pas encore de message.{d.canWrite ? ' Écrivez le premier.' : ''}</p>
          : d.messages.map((m: any, i: number) => {
            const prev = d.messages[i - 1];
            const showName = !m.mine && d.conv.kind === 'group' && (!prev || prev.user_id !== m.user_id);
            const canDel = !m.deleted && (m.mine || d.boss);
            const r = d.reads[m.id];
            return (
              <div key={m.id} style={{ display: 'flex', flexDirection: 'column', alignItems: m.mine ? 'flex-end' : 'flex-start' }}>
                {showName && <span className="small gold" style={{ margin: '4px 6px 2px', fontWeight: 600 }}>{m.author || 'Ancien membre'}</span>}
                <button type="button" onClick={() => canDel && setSel(sel === m.id ? null : m.id)}
                  style={{ maxWidth: 'min(78%, 520px)', textAlign: 'left', border: 0, borderRadius: 16, padding: m.file_id && !m.body ? 4 : '8px 12px',
                    background: m.deleted ? 'transparent' : m.mine ? 'var(--gold2)' : 'var(--panel2)', color: m.mine && !m.deleted ? 'var(--dark)' : 'var(--ink)',
                    outline: m.deleted ? '1px dashed var(--line2)' : undefined, cursor: canDel ? 'pointer' : 'default' }}>
                  {m.deleted ? <i className="mute small">Message supprimé</i> : (
                    <>
                      {m.file_id && <img src={`/api/messages/file/${m.file_id}`} alt="Photo envoyée" style={{ display: 'block', maxWidth: '100%', maxHeight: 360, borderRadius: 12 }} />}
                      {m.body && <span style={{ display: 'block', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: m.file_id ? '6px 8px 2px' : 0 }}>{m.body}</span>}
                    </>
                  )}
                </button>
                <span className="mute" style={{ fontSize: 12, margin: '2px 6px' }}>
                  {when(m.created_at)}{r ? ` · vu par ${r.seen} sur ${r.total}` : ''}
                </span>
                {sel === m.id && (
                  <button className="btn small danger" style={{ marginTop: 4 }} disabled={a.busy} onClick={() => del(m.id)}>Supprimer ce message</button>
                )}
              </div>
            );
          })}
      </div>
      {d && (d.canWrite
        ? <Composer convId={id} onSent={load} full={full} />
        : <div className="mute small" style={{ padding: '12px 16px calc(12px + env(safe-area-inset-bottom))', borderTop: '1px solid var(--line)' }}>Seuls les responsables écrivent dans les annonces.</div>)}
      {a.err && <div className="err" style={{ padding: '0 16px 8px' }}>{a.err}</div>}
    </div>
  );
}

async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Photo illisible.')); i.src = url; });
    const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    let q = 0.8, out = c.toDataURL('image/jpeg', q);
    while (out.length > 1_100_000 && q > 0.4) { q -= 0.15; out = c.toDataURL('image/jpeg', q); }
    return out;
  } finally { URL.revokeObjectURL(url); }
}

function Composer({ convId, onSent, full }: { convId: string; onSent: () => Promise<any>; full: boolean }) {
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const a = useAction();
  const fileRef = useRef<HTMLInputElement>(null);
  const send = () => {
    if (!text.trim() && !photo) return;
    a.run(async () => {
      await api('/api/messages', { action: 'send', convId, body: text, image: photo || undefined });
      setText(''); setPhoto(null);
      await onSent();
    });
  };
  return (
    <div style={{ borderTop: '1px solid var(--line)', padding: `10px 12px ${full ? 'calc(10px + env(safe-area-inset-bottom))' : '10px'}` }}>
      {photo && (
        <div className="row" style={{ marginBottom: 8 }}>
          <img src={photo} alt="Photo à envoyer" style={{ height: 64, borderRadius: 10 }} />
          <button className="btn small" onClick={() => setPhoto(null)}>Retirer la photo</button>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (f) a.run(async () => setPhoto(await shrink(f)));
        }} />
        <button type="button" className="btn" style={{ width: 46, padding: 0, flex: 'none' }} aria-label="Ajouter une photo" onClick={() => fileRef.current?.click()}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h3l2-3h6l2 3h3v12H4zM12 17a4 4 0 1 0 0-8a4 4 0 0 0 0 8" /></svg>
        </button>
        <textarea className="input" aria-label="Votre message" placeholder="Écrire un message…" rows={1} value={text} maxLength={2000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(); } }}
          style={{ resize: 'none', padding: '11px 12px', minHeight: 46, maxHeight: 140, fieldSizing: 'content' } as any} />
        <button type="button" className="btn gold" style={{ flex: 'none' }} disabled={a.busy || (!text.trim() && !photo)} onClick={send}>Envoyer</button>
      </div>
      {a.err && <div className="err small" style={{ marginTop: 6 }}>{a.err}</div>}
    </div>
  );
}

function usePeople() {
  const [people, setPeople] = useState<any[] | null>(null);
  useEffect(() => { api('/api/messages?view=people').then((r) => setPeople(r.people)).catch(() => setPeople([])); }, []);
  return people;
}

function NewChat({ onCancel, onOpen }: { onCancel: () => void; onOpen: (id: string) => void }) {
  const people = usePeople();
  const [search, setSearch] = useState('');
  const a = useAction();
  const shown = (people || []).filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row between"><h2>Message privé</h2><button className="btn small" onClick={onCancel}>Annuler</button></div>
      <input className="input" aria-label="Chercher une personne" placeholder="Chercher une personne" value={search} onChange={(e) => setSearch(e.target.value)} />
      {!people ? <p className="mute">Chargement…</p> : (
        <div className="card" style={{ padding: 6 }}>
          {shown.length === 0 && <div className="mute" style={{ padding: 10 }}>Personne trouvé.</div>}
          {shown.map((p) => (
            <button key={p.id} type="button" disabled={a.busy} onClick={() => a.run(async () => onOpen((await api('/api/messages', { action: 'direct', userId: p.id })).id))}
              style={{ display: 'flex', justifyContent: 'space-between', width: '100%', border: 0, background: 'transparent', color: 'inherit', padding: '12px 10px', borderRadius: 12, textAlign: 'left' }}>
              <b>{p.name}</b><span className="mute small">{label(p)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="err">{a.err}</div>
    </div>
  );
}

function GroupForm({ group, onCancel, onSaved }: { group: any; onCancel: () => void; onSaved: (id: string) => void }) {
  const people = usePeople();
  const [name, setName] = useState(group?.name || '');
  const [chosen, setChosen] = useState<string[]>((group?.members || []).map((m: any) => m.id));
  const a = useAction();
  const postes = [...new Set((people || []).map((p) => p.poste).filter(Boolean))] as string[];
  const toggle = (id: string) => setChosen(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  return (
    <form className="stack" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); a.run(async () => onSaved((await api('/api/messages', { action: 'group-save', id: group?.id, name, memberIds: chosen })).id)); }}>
      <div className="row between"><h2>{group ? 'Modifier le groupe' : 'Nouveau groupe'}</h2><button type="button" className="btn small" onClick={onCancel}>Annuler</button></div>
      <label className="field" htmlFor="gr-name">Nom du groupe
        <input id="gr-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Étages, Réception, Équipe du soir…" required />
      </label>
      {postes.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="soft small">Ajouter tout un service</span>
          <div className="chips">
            {postes.map((po) => (
              <button type="button" key={po} className="chip" onClick={() => {
                if (!name) setName(po);
                setChosen([...new Set([...chosen, ...(people || []).filter((p) => p.poste === po).map((p) => p.id)])]);
              }}>{po}</button>
            ))}
          </div>
        </div>
      )}
      <div className="card" style={{ padding: 6 }}>
        {!people ? <p className="mute">Chargement…</p> : people.map((p) => (
          <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 10px', cursor: 'pointer' }}>
            <input type="checkbox" checked={chosen.includes(p.id)} onChange={() => toggle(p.id)} style={{ width: 20, height: 20, accentColor: '#d8b25c' }} />
            <span style={{ flex: 1 }}><b>{p.name}</b> <span className="mute small">{label(p)}</span></span>
          </label>
        ))}
      </div>
      <div className="err" role="alert">{a.err}</div>
      <button className="btn gold" disabled={a.busy}>{group ? 'Enregistrer' : `Créer le groupe (${chosen.length + 1} personnes avec vous)`}</button>
    </form>
  );
}

/** Nombre de messages non lus, pour les pastilles. */
export function useUnread() {
  const [n, setN] = useState(0);
  useEffect(() => {
    let stop = false;
    const tick = () => api('/api/messages?view=unread').then((r) => { if (!stop) setN(r.unread); }).catch(() => {});
    tick();
    const t = setInterval(tick, 20000);
    return () => { stop = true; clearInterval(t); };
  }, []);
  return n;
}
