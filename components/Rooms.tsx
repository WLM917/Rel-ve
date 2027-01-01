'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { addDays, fmtMin, longDay, today } from '@/lib/util';
import { api, useAction } from './ui';

const KIND: Record<string, string> = { depart: 'Départ', recouche: 'Recouche' };
const hhmm = (t: string | null) => (t ? new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }) : '');
const tone = (i: any) => (i.status === 'blocked' ? 'var(--minus)' : i.checked_at ? 'var(--ok)' : i.status === 'done' ? 'var(--ok)' : i.status === 'doing' ? 'var(--gold2)' : 'var(--line2)');
const stateText = (i: any) => (i.status === 'blocked' ? `Bloquée${i.note ? ` : ${i.note}` : ''}` : i.checked_at ? `Contrôlée${i.checked_by ? ` par ${i.checked_by.split(' ')[0]}` : ''}` : i.status === 'done' ? `Faite à ${hhmm(i.done_at)}` : i.status === 'doing' ? 'En cours' : 'À faire');

function Chip({ i, onClick }: { i: any; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title={`${i.number} · ${KIND[i.kind]} · ${stateText(i)}`}
      style={{ minWidth: 62, minHeight: 44, borderRadius: 12, border: `2px solid ${tone(i)}`, background: i.checked_at ? 'rgba(120,200,140,.18)' : i.status === 'blocked' ? 'rgba(230,90,80,.15)' : 'transparent', color: 'inherit', padding: '2px 8px', cursor: 'pointer' }}>
      <b style={{ display: 'block', fontSize: 15 }}>{i.number}</b>
      <small style={{ color: 'var(--soft)' }}>{i.kind === 'depart' ? 'D' : 'R'}{i.checked_at ? ' ✓✓' : i.status === 'done' ? ' ✓' : i.status === 'blocked' ? ' !' : i.status === 'doing' ? ' …' : ''}</small>
    </button>
  );
}

/** Gouvernante et direction : les chambres du jour, qui fait quoi, où on en est. */
export function RoomsBoard() {
  const [day, setDay] = useState(today());
  const [d, setD] = useState<any>(null);
  const [pick, setPick] = useState<string[] | null>(null);
  const [room, setRoom] = useState<any>(null);
  const [panel, setPanel] = useState<'' | 'day' | 'rooms'>('');
  const [msg, setMsg] = useState('');
  const a = useAction();
  const load = useCallback(async () => setD(await api(`/api/ops?view=rooms&day=${day}`)), [day]);
  useEffect(() => { setD(null); setPick(null); setMsg(''); load().catch((e) => a.setErr(e.message)); }, [load]);
  // Le jour même, l'avancement se met à jour tout seul.
  useEffect(() => { if (day !== today()) return; const t = setInterval(() => load().catch(() => {}), 30000); return () => clearInterval(t); }, [day, load]);
  const staff = d?.staff || [];
  const chosen = pick ?? staff.filter((s: any) => s.hk && !s.off).map((s: any) => s.id);
  const byPerson = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const i of d?.items || []) { const k = i.assignee || ''; m.set(k, [...(m.get(k) || []), i]); }
    for (const [k, v] of m) m.set(k, v.sort((x, y) => (x.floor || '').localeCompare(y.floor || '', 'fr', { numeric: true }) || x.number.localeCompare(y.number, 'fr', { numeric: true })));
    return m;
  }, [d]);
  if (!d) return <p className="mute">{a.err || 'Chargement des chambres…'}</p>;
  const s = d.summary;
  const distribute = (all: boolean) => a.run(async () => {
    const r = await api('/api/ops', { action: 'rooms-distribute', day, userIds: chosen, all });
    setMsg(`${r.assigned} chambre${r.assigned > 1 ? 's' : ''} réparties entre ${r.people} personne${r.people > 1 ? 's' : ''}${day === today() ? ', prévenues sur leur téléphone' : ''}.`); await load();
  });
  const people = staff.filter((p: any) => chosen.includes(p.id) || byPerson.has(p.id));
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row between">
        <div><h1>Chambres</h1><div className="soft" style={{ marginTop: 4 }}>{longDay(day)}</div></div>
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn small" aria-label="Jour précédent" onClick={() => setDay(addDays(day, -1))}>‹</button>
          <input className="input" type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} style={{ width: 160 }} />
          <button type="button" className="btn small" aria-label="Jour suivant" onClick={() => setDay(addDays(day, 1))}>›</button>
          {day !== today() && <button type="button" className="btn small" onClick={() => setDay(today())}>Aujourd’hui</button>}
        </div>
      </div>

      {!d.rooms.length ? <Setup onDone={load} /> : (
        <>
          {s.total > 0 ? (
            <div className="card stack" style={{ gap: 8 }}>
              <div className="row between">
                <b style={{ fontSize: 18 }}>{s.done} / {s.total} chambres faites</b>
                <span className="small soft">{s.departs} départ{s.departs > 1 ? 's' : ''} · {s.recouches} recouche{s.recouches > 1 ? 's' : ''} · {s.checked} contrôlée{s.checked > 1 ? 's' : ''}{s.blocked ? ` · ` : ''}{s.blocked ? <b style={{ color: 'var(--minus)' }}>{s.blocked} bloquée{s.blocked > 1 ? 's' : ''}</b> : null}</span>
              </div>
              <div className="bar"><div style={{ width: `${(s.done / s.total) * 100}%`, background: 'var(--ok)' }} /></div>
            </div>
          ) : <div className="card line soft small">Pas encore de chambres pour ce jour : entrez les départs et les recouches (copiés du rapport de votre logiciel hôtelier), ou touchez les chambres une par une.</div>}
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className={s.total ? 'btn' : 'btn gold'} onClick={() => setPanel(panel === 'day' ? '' : 'day')}>{panel === 'day' ? 'Fermer' : 'Départs et recouches du jour'}</button>
            <button type="button" className="btn small" onClick={() => setPanel(panel === 'rooms' ? '' : 'rooms')}>{panel === 'rooms' ? 'Fermer' : `Les ${d.rooms.length} chambres de l’hôtel`}</button>
          </div>
          {panel === 'day' && <DayLists d={d} day={day} reload={load} close={() => setPanel('')} said={setMsg} />}
          {panel === 'rooms' && <RoomList d={d} reload={load} />}

          {s.total > 0 && (
            <div className="card stack" style={{ gap: 10 }}>
              <b>Qui fait les chambres</b>
              {staff.length === 0 ? <div className="small warn">Personne au planning ce jour-là. Ajoutez les horaires dans le Planning, puis revenez ici.</div> : (
                <div className="chips">
                  {staff.filter((p: any) => !p.off).map((p: any) => (
                    <button key={p.id} type="button" className="chip" aria-pressed={chosen.includes(p.id)} onClick={() => setPick(chosen.includes(p.id) ? chosen.filter((x: string) => x !== p.id) : [...chosen, p.id])}>
                      {p.name.split(' ')[0]} <span style={{ fontWeight: 400, opacity: 0.75 }}>{p.start}–{p.end}{!p.hk ? ` · ${p.poste}` : ''}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="row" style={{ gap: 8 }}>
                <button type="button" className="btn gold" disabled={a.busy || !chosen.length || !s.unassigned} onClick={() => distribute(false)}>Répartir automatiquement{s.unassigned ? ` (${s.unassigned})` : ''}</button>
                <button type="button" className="btn small" disabled={a.busy || !chosen.length} onClick={() => distribute(true)}>Tout répartir à nouveau</button>
              </div>
              <div className="mute small">Chacun reçoit une part proportionnelle à son temps de service, en gardant ses chambres sur le même étage. Départ : {d.cost.depart} min, recouche : {d.cost.recouche} min (réglés dans Effectif), multipliés par la difficulté de la chambre. Les chambres commencées ne bougent pas.</div>
            </div>
          )}
          {(msg || a.err) && <div role="status" className={a.err ? 'err' : 'note'}>{a.err || msg}</div>}

          {byPerson.get('')?.length ? (
            <div className="card line stack" style={{ gap: 8, borderColor: 'var(--gold2)' }}>
              <b>Pas encore attribuées ({byPerson.get('')!.length})</b>
              <div className="row" style={{ gap: 6 }}>{byPerson.get('')!.map((i: any) => <Chip key={i.room_id} i={i} onClick={() => setRoom(i)} />)}</div>
            </div>
          ) : null}
          {people.map((p: any) => {
            const list = byPerson.get(p.id) || [];
            const load = list.reduce((t: number, i: any) => t + i.minutes, 0);
            const done = list.filter((i: any) => i.status === 'done').length;
            return (
              <div key={p.id} className="card stack" style={{ gap: 8 }}>
                <div className="row between" style={{ alignItems: 'flex-start' }}>
                  <div><b>{p.name}</b><div className="mute small">{p.off ? 'Pas au planning ce jour-là' : `${p.start}–${p.end}`}{p.hk ? '' : ` · ${p.poste}`}</div></div>
                  <div className="small" style={{ textAlign: 'right' }}>
                    <b>{done} / {list.length}</b> faites<br />
                    <span style={{ color: p.available && load > p.available ? 'var(--warn)' : 'var(--soft)' }}>{fmtMin(load)} estimées{p.available ? ` / ${fmtMin(p.available)}` : ''}</span>
                  </div>
                </div>
                {list.length ? <div className="row" style={{ gap: 6 }}>{list.map((i: any) => <Chip key={i.room_id} i={i} onClick={() => setRoom(i)} />)}</div> : <div className="mute small">Aucune chambre.</div>}
                {p.available > 0 && load > p.available && <div className="small warn">Plus de chambres que de temps de service : passez-en à quelqu’un d’autre (touchez une chambre).</div>}
              </div>
            );
          })}
          <div className="mute small">D = départ, R = recouche. ✓ faite, ✓✓ contrôlée, ! bloquée, … en cours. Chacun voit ses chambres dans son appli et les marque faites ou bloquées.</div>
        </>
      )}
      {room && <RoomSheet i={room} d={d} day={day} close={() => setRoom(null)} reload={async () => { await load(); setRoom(null); }} />}
    </div>
  );
}

function Setup({ onDone }: { onDone: () => Promise<void> }) {
  const [text, setText] = useState('');
  const a = useAction();
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h3>Les chambres de l’hôtel</h3>
      <div className="soft small">À faire une fois : tapez les numéros des chambres. Des plages marchent (101-120). L’étage se déduit du numéro ; vous réglerez ensuite la difficulté des suites.</div>
      <textarea className="input" rows={3} placeholder="Ex. 101-118, 201-220, 301-320, 401-412" value={text} onChange={(e) => setText(e.target.value)} />
      <div><button type="button" className="btn gold" disabled={a.busy || !text.trim()} onClick={() => a.run(async () => { await api('/api/ops', { action: 'rooms-setup', text }); await onDone(); })}>Enregistrer les chambres</button></div>
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

function DayLists({ d, day, reload, close, said }: any) {
  const num = (k: string) => d.items.filter((i: any) => i.kind === k).map((i: any) => i.number).join(' ');
  const [dep, setDep] = useState(num('depart'));
  const [rec, setRec] = useState(num('recouche'));
  const a = useAction();
  const floors = [...new Set(d.rooms.map((r: any) => r.floor || '—'))] as string[];
  const kindOf = (id: string) => d.items.find((i: any) => i.room_id === id)?.kind || '';
  const next = (k: string) => (k === '' ? 'depart' : k === 'depart' ? 'recouche' : '');
  return (
    <div className="card line stack" style={{ gap: 10 }}>
      <div className="soft small">Collez les numéros depuis le rapport des départs de votre logiciel hôtelier (le reste du texte, noms ou dates, est ignoré), ou touchez les chambres en dessous. Les chiffres vont aussi dans Effectif.</div>
      <div className="grid2">
        <label className="field">Départs (chambre à refaire à fond)<textarea className="input" rows={3} value={dep} onChange={(e) => setDep(e.target.value)} placeholder="Ex. 104 112 203 207" /></label>
        <label className="field">Recouches (client qui reste)<textarea className="input" rows={3} value={rec} onChange={(e) => setRec(e.target.value)} placeholder="Ex. 101 102 205" /></label>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn gold small" disabled={a.busy} onClick={() => a.run(async () => {
          const r = await api('/api/ops', { action: 'room-day-set', day, departs: dep, recouches: rec });
          said(`${r.departs} départ${r.departs > 1 ? 's' : ''} et ${r.recouches} recouche${r.recouches > 1 ? 's' : ''} enregistrés.${r.ignoredCount ? ` Pas dans la liste des chambres, donc laissés de côté : ${r.ignored.join(', ')}${r.ignoredCount > r.ignored.length ? '…' : ''}.` : ''}`);
          await reload(); close();
        })}>Enregistrer la liste du jour</button>
      </div>
      <div className="err" role="alert">{a.err}</div>
      <div className="soft small">Ou touchez une chambre : libre → départ → recouche → libre.</div>
      {floors.map((f) => (
        <div key={f} className="stack" style={{ gap: 4 }}>
          <span className="mute small">{f === '—' ? 'Sans étage' : `Étage ${f}`}</span>
          <div className="row" style={{ gap: 6 }}>
            {d.rooms.filter((r: any) => (r.floor || '—') === f).map((r: any) => {
              const k = kindOf(r.id);
              return (
                <button key={r.id} type="button" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/ops', { action: 'room-kind', day, roomId: r.id, kind: next(k) }); await reload(); })}
                  style={{ minWidth: 56, minHeight: 40, borderRadius: 10, border: `1px solid ${k ? 'var(--gold2)' : 'var(--line2)'}`, background: k === 'depart' ? 'var(--gold2)' : k === 'recouche' ? 'rgba(226,184,92,.25)' : 'transparent', color: k === 'depart' ? 'var(--dark)' : 'inherit', cursor: 'pointer' }}>
                  <b>{r.number}</b><small style={{ display: 'block' }}>{k === 'depart' ? 'Départ' : k === 'recouche' ? 'Recouche' : 'libre'}</small>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function RoomList({ d, reload }: any) {
  const [more, setMore] = useState('');
  const a = useAction();
  return (
    <div className="card line stack" style={{ gap: 8 }}>
      <div className="soft small">Difficulté : 1 = chambre normale, 1,5 = grande chambre, 2 = suite. Elle compte dans la répartition.</div>
      <div className="stack" style={{ gap: 0, maxHeight: 380, overflowY: 'auto' }}>
        {d.rooms.map((r: any) => (
          <div key={r.id} className="row between" style={{ gap: 8, padding: '5px 0', borderTop: '1px solid var(--line)', flexWrap: 'nowrap' }}>
            <b style={{ minWidth: 60 }}>{r.number}</b>
            <span className="mute small">Étage</span>
            <input className="input" style={{ width: 70, minHeight: 36 }} defaultValue={r.floor} maxLength={10} onBlur={(e) => e.target.value !== r.floor && a.run(async () => { await api('/api/ops', { action: 'room-update', id: r.id, weight: r.weight, floor: e.target.value }); await reload(); })} />
            <select className="input" style={{ width: 110, minHeight: 36 }} value={String(r.weight)} onChange={(e) => a.run(async () => { await api('/api/ops', { action: 'room-update', id: r.id, weight: e.target.value, floor: r.floor }); await reload(); })}>
              {['0.5', '1', '1.5', '2', '3'].map((w) => <option key={w} value={w}>× {w.replace('.', ',')}</option>)}
            </select>
            <button type="button" className="btn small" aria-label={`Retirer la chambre ${r.number}`} onClick={() => a.run(async () => { await api('/api/ops', { action: 'room-delete', id: r.id }); await reload(); })}>Retirer</button>
          </div>
        ))}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <input className="input" style={{ flex: '1 1 200px' }} placeholder="Ajouter des chambres (ex. 501-510)" value={more} onChange={(e) => setMore(e.target.value)} />
        <button type="button" className="btn small" disabled={a.busy || !more.trim()} onClick={() => a.run(async () => { await api('/api/ops', { action: 'rooms-setup', text: more }); setMore(''); await reload(); })}>Ajouter</button>
      </div>
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

function RoomSheet({ i, d, day, close, reload }: any) {
  const a = useAction();
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [close]);
  return (
    <>
      <button className="shade" aria-label="Fermer" onClick={close} />
      <div className="sheet" role="dialog" aria-label={`Chambre ${i.number}`}>
        <div className="in stack" style={{ gap: 12 }}>
          <div className="row between"><h2>Chambre {i.number}</h2><button className="btn small" onClick={close}>Fermer</button></div>
          <div className="soft">{KIND[i.kind]}{i.floor ? ` · étage ${i.floor}` : ''} · {i.minutes} min estimées · <b style={{ color: tone(i) }}>{stateText(i)}</b></div>
          <label className="field">Qui la fait
            <select className="input" value={i.assignee || ''} disabled={a.busy} onChange={(e) => a.run(async () => { await api('/api/ops', { action: 'room-assign', day, roomId: i.room_id, userId: e.target.value || null }); await reload(); })}>
              <option value="">Personne pour l’instant</option>
              {d.staff.map((p: any) => <option key={p.id} value={p.id}>{p.name}{p.start ? ` (${p.start}–${p.end})` : ''}</option>)}
            </select>
          </label>
          <div className="row" style={{ gap: 8 }}>
            {i.status === 'done' && !i.checked_at && <button type="button" className="btn gold small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/ops', { action: 'room-check', day, roomId: i.room_id }); await reload(); })}>Contrôlée</button>}
            {i.status !== 'done' && <button type="button" className="btn small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/ops', { action: 'room-status', day, roomId: i.room_id, status: 'done' }); await reload(); })}>Marquer faite</button>}
            {i.status !== 'todo' && <button type="button" className="btn small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/ops', { action: 'room-check', day, roomId: i.room_id, reopen: true }); await reload(); })}>{i.status === 'blocked' ? 'Débloquer' : 'À refaire'}</button>}
            {i.status === 'todo' && (
              <button type="button" className="btn small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/ops', { action: 'room-kind', day, roomId: i.room_id, kind: i.kind === 'depart' ? 'recouche' : 'depart' }); await reload(); })}>
                Passer en {i.kind === 'depart' ? 'recouche' : 'départ'}</button>
            )}
            {i.status === 'todo' && <button type="button" className="btn small danger" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/ops', { action: 'room-kind', day, roomId: i.room_id, kind: '' }); await reload(); })}>Retirer du jour</button>}
          </div>
          <div className="err" role="alert">{a.err}</div>
        </div>
      </div>
    </>
  );
}

const REASONS = ['Client présent', 'Ne pas déranger', 'Problème technique'];

/** Femme ou valet de chambre : ses chambres du jour, à marquer faites ou bloquées. Les faites se résument en une ligne. */
export function MyRooms() {
  const [d, setD] = useState<any>(null);
  const [block, setBlock] = useState<string | null>(null);
  const [other, setOther] = useState('');
  const [more, setMore] = useState(false);
  const a = useAction();
  const load = useCallback(async () => setD(await api('/api/ops?view=my-rooms')), []);
  useEffect(() => { load().catch(() => setD({ rooms: [] })); }, [load]);
  if (!d?.rooms?.length) return null;
  const set = (i: any, status: string, reason = '') => a.run(async () => { await api('/api/ops', { action: 'room-status', day: d.day, roomId: i.room_id, status, reason }); setBlock(null); setOther(''); await load(); });
  const done = d.rooms.filter((i: any) => i.status === 'done');
  const blocked = d.rooms.filter((i: any) => i.status === 'blocked');
  const open = d.rooms.filter((i: any) => i.status === 'doing' || i.status === 'todo').sort((x: any, y: any) => Number(y.status === 'doing') - Number(x.status === 'doing'));
  const shown = more ? open : open.slice(0, 5);
  const last = [...done].filter((i: any) => !i.checked_at).sort((x: any, y: any) => String(y.done_at).localeCompare(String(x.done_at)))[0];
  // Une fonction (pas un composant) : le champ « Autre raison » garde le curseur pendant qu'on tape.
  const row = (i: any, first: boolean) => {
    const buttons = (
      <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
        {first && <button type="button" className="btn small" disabled={a.busy} onClick={() => set(i, 'doing')}>Je commence</button>}
        <button type="button" className="btn gold small" disabled={a.busy} onClick={() => set(i, 'done')}>Faite</button>
        <button type="button" className="btn small" aria-label={`Chambre ${i.number} bloquée`} onClick={() => setBlock(i.room_id)}>Bloquée</button>
      </span>
    );
    return (
    <div key={i.room_id} className="stack" style={{ gap: 6, paddingTop: 8, borderTop: '1px solid var(--line)' }}>
      <div className="row between" style={{ flexWrap: 'nowrap', gap: 8 }}>
        <span><b style={{ font: '400 24px var(--title)' }}>{i.number}</b> <span className="small" style={{ color: i.kind === 'depart' ? 'var(--gold2)' : 'var(--soft)' }}>{KIND[i.kind]}</span>{i.weight > 1 && <span className="mute small"> · suite</span>}
          {i.status === 'doing' && <span className="small" style={{ color: 'var(--gold2)', fontWeight: 600 }}> · en cours</span>}{first && <span className="small soft"> · la prochaine</span>}</span>
        {block !== i.room_id && !first && buttons}
      </div>
      {block !== i.room_id && first && buttons}
      {block === i.room_id && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="small soft">Pourquoi ne pouvez-vous pas la faire ?</span>
          <div className="chips">{REASONS.map((r) => <button key={r} type="button" className="chip" disabled={a.busy} onClick={() => set(i, 'blocked', r)}>{r}</button>)}</div>
          <div className="row" style={{ gap: 6 }}>
            <input className="input" style={{ flex: '1 1 160px' }} placeholder="Autre raison" maxLength={120} value={other} onChange={(e) => setOther(e.target.value)} />
            <button type="button" className="btn small" disabled={a.busy || !other.trim()} onClick={() => set(i, 'blocked', other)}>Envoyer</button>
            <button type="button" className="btn small" onClick={() => setBlock(null)}>Annuler</button>
          </div>
        </div>
      )}
    </div>
    );
  };
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="row between"><b style={{ fontSize: 17 }}>Mes chambres aujourd’hui</b><span className="small"><b>{done.length} / {d.rooms.length}</b> faites</span></div>
      <div className="bar"><div style={{ width: `${(done.length / d.rooms.length) * 100}%`, background: 'var(--ok)' }} /></div>
      {blocked.map((i: any) => (
        <div key={i.room_id} className="row between" style={{ gap: 8, paddingTop: 8, borderTop: '1px solid var(--line)' }}>
          <span><b style={{ font: '400 24px var(--title)' }}>{i.number}</b> <span className="small" style={{ color: 'var(--minus)', fontWeight: 600 }}>Bloquée{i.note ? ` : ${i.note}` : ''}</span></span>
          <button type="button" className="btn small" disabled={a.busy} onClick={() => set(i, 'todo')}>Je peux la faire</button>
        </div>
      ))}
      {shown.map((i: any, k: number) => row(i, k === 0 && !open.some((x: any) => x.status === 'doing')))}
      {open.length > 5 && <button type="button" className="btn small" onClick={() => setMore(!more)}>{more ? 'Moins' : `Voir les ${open.length - 5} autres`}</button>}
      {!open.length && !blocked.length && <div className="note small">Toutes vos chambres sont faites. Bravo !</div>}
      {done.length > 0 && (
        <div className="row between small" style={{ gap: 8, paddingTop: 8, borderTop: '1px solid var(--line)' }}>
          <span className="soft">Faites : {done.map((i: any) => `${i.number}${i.checked_at ? ' (contrôlée)' : ''}`).join(', ')}</span>
          {last && <button type="button" className="btn small" disabled={a.busy} onClick={() => set(last, 'todo')}>Annuler la {last.number}</button>}
        </div>
      )}
      <div className="err" role="alert">{a.err}</div>
      <div className="mute small">« Bloquée » prévient tout de suite la gouvernante.</div>
    </div>
  );
}
