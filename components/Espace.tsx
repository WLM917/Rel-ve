'use client';
import { CounterCard } from './Counter';
import { splitText } from '@/lib/rules';
import { useCallback, useEffect, useState } from 'react';
import { addDays, balance, cap, dayMonth, fmtDay, fmtMin, longDay, mondayOf, today, TONE } from '@/lib/util';
import { ABSENCES, rangeText } from '@/lib/absence';
import { unavailOn, unavailText, unavailWhen, WEEKDAY_NAMES } from '@/lib/avail';
import { api, Bell, clearOffline, logout, useAction, WeekNav } from './ui';
import { DemoBarEmployee } from './Demo';
import { MonDossier } from './MonDossier';
import { MyRooms } from './Rooms';
import { NotesBoard } from './Notes';
import { Messages, useUnread } from './Messages';

type Me = { id: string; name: string; poste: string; org: string; pin: string | null; contract: string; missionStart: string | null; missionEnd: string | null };
const TABS = [
  ['accueil', 'Accueil', 'M4 17a8 8 0 0 1 16 0M3 20h18M12 9V6M10 5h4'],
  ['planning', 'Planning', 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4'],
  ['messages', 'Messages', 'M4 5h16v11H9l-5 4z'],
  ['heures', 'Heures', 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 7v5l3 2'],
  ['profil', 'Profil', 'M12 12a4 4 0 1 0 0-8a4 4 0 0 0 0 8M4 21a8 8 0 0 1 16 0'],
] as const;

export function Espace({ me, demo, lead }: { me: Me; demo?: boolean; lead?: string | null }) {
  const [tab, setTab] = useState<string>('accueil');
  const [start, setStart] = useState(mondayOf(today()));
  const unread = useUnread();
  useEffect(() => { (async () => {
    if (!('serviceWorker' in navigator)) return;
    // Un autre compte avait utilisé cet appareil (sans se déconnecter) : on efface son planning gardé avant tout.
    try {
      const was = localStorage.getItem('releve-user');
      if (was && was !== me.id) await clearOffline();
      localStorage.setItem('releve-user', me.id);
    } catch { /* stockage indisponible */ }
    navigator.serviceWorker.register('/sw.js').catch(() => {});
    // Garder cette page, ses fichiers et le planning de la semaine sur le téléphone, pour les voir sans réseau
    // (la première fois, la page est chargée avant que le service worker s'en occupe).
    const warm = () => {
      const files = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.includes('/_next/static/'));
      for (const u of ['/espace', `/api/employee?view=week&start=${mondayOf(today())}`, '/api/employee?view=home', ...files])
        fetch(u, { credentials: 'same-origin', headers: u === '/espace' ? { accept: 'text/html' } : {} }).catch(() => {});
    };
    if (navigator.serviceWorker.controller) warm();
    else navigator.serviceWorker.addEventListener('controllerchange', warm, { once: true });
  })(); }, []);
  useEffect(() => {
    const read = () => { const h = window.location.hash.slice(1); if (TABS.some(([k]) => k === h)) setTab(h); };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const go = (t: string) => { setTab(t); window.scrollTo(0, 0); };
  return (
    <div className="phone">
      <header className="row between" style={{ padding: 'calc(18px + env(safe-area-inset-top)) 18px 6px' }}>
        <span className="row" style={{ gap: 10 }}><Bell /><span style={{ font: '400 24px var(--title)', color: 'var(--gold2)' }}>Relève</span></span>
        <span className="mute small">{me.org}</span>
      </header>
      {demo && <DemoBarEmployee name={me.name.split(' ')[0]} />}
      <OfflineBar />
      {lead && (
        <a href="/gestion" className="row between" style={{ margin: '10px 18px 0', padding: '12px 16px', borderRadius: 16, background: 'var(--gold2)', color: 'var(--dark)', textDecoration: 'none' }}>
          <span><b>Vous êtes manager</b><br /><span className="small">{lead}</span></span>
          <b>Gérer l'équipe →</b>
        </a>
      )}
      <main>
        {tab === 'accueil' && <Accueil me={me} goPlanning={() => go('planning')} goProfil={() => go('profil')} goHeures={() => go('heures')} />}
        {tab === 'planning' && <PlanningEmp me={me} start={start} setStart={setStart} />}
        {tab === 'messages' && <Messages role="employee" />}
        {tab === 'heures' && <HeuresEmp start={start} setStart={setStart} />}
        {tab === 'profil' && <Profil me={me} />}
      </main>
      <nav className="bottom" aria-label="Navigation">
        <div className="in">
          {TABS.map(([k, l, d]) => (
            <button key={k} type="button" aria-pressed={tab === k} onClick={() => go(k)}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>{l}
              {k === 'messages' && unread > 0 && tab !== 'messages' && <span className="badge" aria-label={`${unread} non lus`}>{unread}</span>}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

/** Noter quand le planning a été chargé avec du réseau (pour dire de quand date ce qu'on voit hors connexion). */
const synced = () => { try { if (navigator.onLine) localStorage.setItem('releve-sync', new Date().toISOString()); } catch { /* stockage indisponible */ } };

/** Sans réseau : le dernier planning ouvert reste affiché (gardé sur le téléphone), avec sa date. */
function OfflineBar() {
  const [off, setOff] = useState(false);
  const [at, setAt] = useState('');
  useEffect(() => {
    const upd = () => { setOff(!navigator.onLine); try { setAt(localStorage.getItem('releve-sync') || ''); } catch { /* */ } };
    upd();
    window.addEventListener('online', upd); window.addEventListener('offline', upd);
    return () => { window.removeEventListener('online', upd); window.removeEventListener('offline', upd); };
  }, []);
  if (!off) return null;
  const when = at ? new Date(at).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <div role="status" style={{ margin: '10px 18px 0', padding: '10px 14px', borderRadius: 14, border: '1px solid var(--warn)', color: 'var(--warn)' }} className="small">
      <b>Hors connexion.</b> Vous voyez le dernier planning enregistré sur ce téléphone{when ? ` (${when})` : ''}. La badgeuse, les demandes et les messages reviendront avec le réseau.
    </div>
  );
}

function Mission({ me }: { me: Me }) {
  if (me.contract !== 'interim' || !me.missionStart || !me.missionEnd) return null;
  const day = (s: string) => new Date(s + 'T12:00:00Z').getTime();
  const total = Math.round((day(me.missionEnd) - day(me.missionStart)) / 864e5) + 1;
  const done = Math.min(total, Math.max(0, Math.round((day(today()) - day(me.missionStart)) / 864e5) + 1));
  return (
    <div className="card goldcard stack" style={{ gap: 6 }}>
      <div style={{ fontWeight: 600 }}>Votre mission{me.poste ? ` · ${me.poste}` : ''}</div>
      <div style={{ font: '400 27px/1.1 var(--title)' }}>Du {dayMonth(me.missionStart)} au {dayMonth(me.missionEnd)}</div>
      <div className="bar" style={{ background: '#c9a75a' }}><div style={{ width: `${(done / total) * 100}%`, background: 'var(--dark)' }} /></div>
      <div className="small" style={{ fontWeight: 500 }}>{done ? `Jour ${done} sur ${total}` : `Commence le ${dayMonth(me.missionStart)}`}</div>
    </div>
  );
}

function Accueil({ me, goPlanning, goProfil, goHeures }: any) {
  const [d, setD] = useState<any>(null);
  const [push, setPush] = useState<string>('');
  const a = useAction();
  const load = useCallback(async () => { setD(await api('/api/employee?view=home')); synced(); }, []);
  useEffect(() => { load().catch((e) => a.setErr(e.message)); pushState().then(setPush); }, [load]);
  if (!d) return <p className="mute">{a.err || 'Chargement…'}</p>;
  const ongoing = d.sessionsToday.find((s: any) => s.ongoing);
  return (
    <>
      <div>
        <h1>Bonjour {me.name.split(' ')[0]}</h1>
        <div className="mute" style={{ marginTop: 4 }}>{longDay(d.today)}</div>
      </div>
      {d.unseen.length > 0 && (
        <div className="card goldcard stack" style={{ gap: 10 }}>
          {d.unseen.slice(0, 3).map((n: any) => (
            <div key={n.id}>
              <div style={{ fontWeight: 700, fontSize: 17 }}>{n.title}</div>
              {n.body && <div style={{ whiteSpace: 'pre-line', marginTop: 4 }}>{n.body}</div>}
            </div>
          ))}
          <button className="btn dark block" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/employee', { action: 'seen' }); await load(); })}>J'ai vu</button>
        </div>
      )}
      {d.toSign && (
        <button className="card goldcard row between" onClick={goProfil} style={{ border: 0, textAlign: 'left' }}>
          <div><div style={{ fontWeight: 700, fontSize: 17 }}>Un contrat attend votre signature</div><div className="small">{d.toSign.title}</div></div>
          <b style={{ whiteSpace: 'nowrap' }}>Lire et signer →</b>
        </button>
      )}
      <Mission me={me} />
      <div className="card stack" style={{ gap: 4 }}>
        <div className="mute small">Aujourd'hui</div>
        {d.todays.length ? d.todays.map((s: any, i: number) => (
          <div key={i} className="row between"><b>{s.label || 'Service'}</b><span style={{ font: '400 24px var(--title)' }}>{s.start} – {s.end}</span></div>
        )) : d.absence ? <b><span className="abs-tag">{d.absence}</span></b> : <b>Repos</b>}
        {ongoing && <div className="note small">En service depuis {ongoing.start}{ongoing.pauseMin ? `, ${ongoing.pauseMin} min de pause` : ''}</div>}
      </div>
      <MyRooms />
      <button className="card row between" onClick={goPlanning} style={{ border: 0, color: 'inherit', textAlign: 'left' }}>
        <div><div className="mute small">Prochain service</div><b>{d.next ? `${longDay(d.next.day)}${d.next.label ? ` · ${d.next.label}` : ''}` : 'Rien de prévu pour l’instant'}</b></div>
        {d.next && <span style={{ font: '400 21px var(--title)', whiteSpace: 'nowrap' }}>{d.next.start} – {d.next.end}</span>}
      </button>
      <NotesBoard compact />
      <CounterCard c={d.counter} onOpen={goHeures} />
      {push && push !== 'on' && (
        <div className="card line stack" style={{ gap: 8 }}>
          <b>Soyez prévenu quand votre planning change</b>
          <div className="soft small">Activez les notifications : plus besoin de vérifier tous les jours.</div>
          <button className="btn gold" onClick={goProfil}>Activer les notifications</button>
        </div>
      )}
    </>
  );
}

function PlanningEmp({ me, start, setStart }: any) {
  const [d, setD] = useState<any>(null);
  const a = useAction();
  const load = useCallback(async () => { setD(await api(`/api/employee?view=week&start=${start}`)); synced(); }, [start]);
  useEffect(() => { setD(null); load().catch((e) => a.setErr(navigator.onLine ? e.message : 'Hors connexion : cette semaine n’a pas encore été ouverte sur ce téléphone.')); }, [load]);
  // « Je ne pourrai pas venir » sous un horaire : la demande d'absence s'ouvre sur ce jour-là.
  const [ask, setAsk] = useState<{ code: string; from: string; n: number } | null>(null);
  const t = today();
  const min = me.missionStart ? mondayOf(me.missionStart) : undefined;
  const max = me.missionEnd ? mondayOf(me.missionEnd) : undefined;
  return (
    <>
      <h1>Mon planning</h1>
      <WeekNav start={start} onChange={setStart} min={min} max={max} />
      {!d ? <p className="mute">{a.err || 'Chargement…'}</p> : (
        <div>
          {d.days.map((day: string) => {
            const abs = d.absences.find((x: any) => x.day === day);
            const list = abs ? [] : d.shifts.filter((s: any) => s.day === day);
            const asked = !abs && d.requests.find((r: any) => r.status === 'pending' && r.day_from <= day && r.day_to >= day);
            const un = d.unavail.length ? unavailOn(d.unavail, d.unavail[0].user_id, day) : [];
            const out = me.missionEnd && (day > me.missionEnd || day < me.missionStart);
            return (
              <div className="day" key={day}>
                <div className={`date${day === t ? ' now' : ''}`}><span>{fmtDay(day, { weekday: 'short' })}</span><b>{Number(day.slice(8))}</b></div>
                <div className="stack" style={{ gap: 2 }}>
                  {abs ? <span><span className="abs-tag">{abs.label}</span></span> : list.length ? list.map((s: any) => (
                    <div key={s.id} className="stack" style={{ gap: 2 }}>
                      <div className="row between"><b>{s.start} – {s.end}</b><span className="mute small">{s.label}</span></div>
                      <SwapLine shift={s} swap={d.mySwaps.find((w: any) => w.shiftId === s.id && w.mine && (w.status === 'open' || w.status === 'taken'))} future={day >= t} reload={load} />
                      {day >= t && day <= addDays(t, 2) && !asked && <div><button type="button" className="linkish small" onClick={() => { setAsk({ code: 'AM', from: day, n: Date.now() }); setTimeout(() => document.getElementById('absence-ask')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50); }}>Je ne pourrai pas venir</button></div>}
                    </div>
                  )) : <span className="mute">{out ? 'Hors mission' : 'Repos'}</span>}
                  {un.length > 0 && <span className="small" style={{ color: 'var(--warn)' }}>Vous avez dit ne pas pouvoir : {un.map(unavailText).join(', ')}</span>}
                  {asked && <span className="small" style={{ color: 'var(--gold2)' }}>{asked.label} demandé · en attente</span>}
                  {day === me.missionEnd && <span className="note small">Dernier jour de mission</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="mute small">Vous voyez la dernière version publiée par votre responsable.</div>
      {d && <Missions list={d.missions} reload={load} />}
      {d && <Offers list={d.offers} taken={d.mySwaps.filter((w: any) => !w.mine)} reload={load} />}
      {d?.leave && (
        <div className="card row between" style={{ gap: 8 }}>
          <div><b>Congés payés</b><div className="mute small">Acquis {String(d.leave.acquired).replace('.', ',')} j{d.leave.base ? ` + solde repris ${String(d.leave.base).replace('.', ',')} j` : ''} − pris {d.leave.taken} j. Indicatif : votre bulletin de paie fait foi.</div></div>
          <div style={{ textAlign: 'right' }}><b className="gold" style={{ fontSize: 24 }}>{String(d.leave.balance).replace('.', ',')} j</b>{d.leave.planned > 0 && <div className="mute small">dont {d.leave.planned} posé{d.leave.planned > 1 ? 's' : ''} à venir</div>}</div>
        </div>
      )}
      {d && <AbsenceAsk onSent={load} preset={ask} />}
      {d && <MyRequests list={d.requests} reload={load} />}
      {d && <Availability list={d.unavail} reload={load} />}
    </>
  );
}

/** Demander une absence à son responsable : mêmes types que dans le planning du responsable. */
function AbsenceAsk({ onSent, preset }: { onSent: () => Promise<void>; preset?: { code: string; from: string; n: number } | null }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('CP');
  const [other, setOther] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [done, setDone] = useState('');
  const a = useAction();
  useEffect(() => { if (preset) { setCode(preset.code); setFrom(preset.from); setTo(preset.from); setDone(''); setOpen(true); } }, [preset?.n]);
  const send = () => a.run(async () => {
    await api('/api/employee', { action: 'absence-request', code: code === 'AUTRE' ? other : code, from, to: to || from, note });
    setOpen(false); setFrom(''); setTo(''); setNote(''); setOther('');
    setDone('Demande envoyée à votre responsable. Vous serez prévenu de sa réponse.');
    await onSent();
  });
  if (!open) return (
    <div className="stack" style={{ gap: 8 }} id="absence-ask">
      {done && <div className="note" role="status">{done}</div>}
      <button type="button" className="btn gold block" onClick={() => { setOpen(true); setDone(''); }}>Demander une absence</button>
    </div>
  );
  return (
    <div className="card stack" id="absence-ask">
      <h3>Demander une absence</h3>
      {preset && from === preset.from && from <= addDays(today(), 1) && <div className="soft small">Pour aujourd’hui ou demain : votre responsable est prévenu tout de suite et peut chercher un remplaçant. Appelez-le aussi si c’est urgent.</div>}
      <div className="chips" role="group" aria-label="Type d'absence">
        {ABSENCES.map(([c, l]) => <button key={c} type="button" className="chip" aria-pressed={code === c} onClick={() => setCode(c)}>{l}</button>)}
        <button type="button" className="chip" aria-pressed={code === 'AUTRE'} onClick={() => setCode('AUTRE')}>Autre code</button>
      </div>
      {code === 'AUTRE' && (
        <input className="input" aria-label="Code d'absence" placeholder="Code donné par votre responsable (ex. ABS)" maxLength={12} value={other}
          onChange={(e) => setOther(e.target.value.replace(/[^\p{L}]/gu, ''))} />
      )}
      <div className="row" style={{ gap: 8 }}>
        <label className="field" style={{ flex: '1 1 140px' }}>Premier jour
          <input className="input" type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); }} />
        </label>
        <label className="field" style={{ flex: '1 1 140px' }}>Dernier jour
          <input className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      {from && to >= from && <div className="soft small">{cap(rangeText(from, to))}.</div>}
      {code === 'AM' && <div className="soft small">Votre arrêt de travail est aussi à envoyer à l’Assurance maladie sous 48 heures, et à votre employeur, en général dans le même délai.</div>}
      <label className="field">Un mot pour votre responsable (facultatif)
        <textarea className="input" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn gold" disabled={a.busy || !from || (code === 'AUTRE' && !other)} onClick={send}>Envoyer la demande</button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>Annuler</button>
      </div>
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

const ASK_STATE: Record<string, [string, string]> = { pending: ['En attente', 'var(--gold2)'], approved: ['Acceptée', 'var(--ok)'], refused: ['Refusée', 'var(--warn)'] };

/** Ses demandes : en attente (on peut les annuler), et les réponses du dernier mois. */
function MyRequests({ list, reload }: { list: any[]; reload: () => Promise<void> }) {
  const a = useAction();
  if (!list?.length) return null;
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h3>Mes demandes</h3>
      {list.map((r: any) => {
        const [state, color] = ASK_STATE[r.status] || [r.status, 'inherit'];
        return (
          <div key={r.id} className="stack" style={{ gap: 4, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
            <div className="row between"><b>{r.label}</b><span className="small" style={{ color, fontWeight: 700 }}>{state}</span></div>
            <div className="soft small">{cap(rangeText(r.day_from, r.day_to))}</div>
            {r.answer && <div className="small">Réponse : « {r.answer} »</div>}
            {r.status === 'pending' && (
              <div><button type="button" className="btn small" disabled={a.busy}
                onClick={() => a.run(async () => { await api('/api/employee', { action: 'absence-cancel', id: r.id }); await reload(); })}>Annuler la demande</button></div>
            )}
          </div>
        );
      })}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

function HeuresEmp({ start, setStart }: any) {
  const [d, setD] = useState<any>(null);
  const a = useAction();
  useEffect(() => { setD(null); api(`/api/employee?view=hours&start=${start}`).then(setD).catch((e) => a.setErr(e.message)); }, [start]);
  return (
    <>
      <h1>Mes heures</h1>
      {d && <CounterCard c={d.counter} detail />}
      <h2 style={{ font: '400 24px var(--title)', margin: '8px 0 0' }}>Semaine par semaine</h2>
      <WeekNav start={start} onChange={setStart} max={mondayOf(today())} />
      {!d ? <p className="mute">{a.err || 'Chargement…'}</p> : (
        <>
          <div className="card goldcard"><div className="big">{fmtMin(d.total)}</div><div style={{ fontWeight: 500, marginTop: 4 }}>badgées {d.label}</div></div>
          <Bilan d={d} />
          {d.realAlerts?.length > 0 && (
            <div className="card line stack" style={{ gap: 6 }}>
              <b>À savoir sur tes pauses et ton repos</b>
              {d.realAlerts.map((x: any, i: number) => <div key={i} className="small soft">{longDay(x.day)} : {x.text}</div>)}
              <div className="mute small">La loi prévoit une pause de 20 min dès 6 h de travail et 11 h de repos entre deux journées. Pense à badger tes pauses.</div>
            </div>
          )}
          <div>
            {d.sessions.length === 0 && <div className="mute">Aucun pointage cette semaine.</div>}
            {d.sessions.map((s: any, i: number) => (
              <div key={i} className="row between" style={{ borderTop: '1px solid #2b2519', padding: '10px 0' }}>
                <div>
                  <b>{longDay(s.day)}</b>
                  <div className="mute small">{s.start} – {s.end || (s.ongoing ? 'en cours' : '?')}{s.pauseMin ? `, pause ${s.pauseMin} min` : ''}</div>
                  {s.missingEnd && <div className="warn small">Fin de service non badgée</div>}
                </div>
                <span style={{ font: '400 20px var(--title)' }}>{fmtMin(s.workMin)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function Bilan({ d }: { d: any }) {
  const b = balance(d.total, d.contractMin, d.state);
  if (b.tone === 'none') return null;
  const big = b.tone === 'plus' || b.tone === 'minus' || b.tone === 'zero';
  const msg = {
    plus: 'Heures sup : vous avez fait plus que votre contrat.',
    minus: 'Heures en moins par rapport à votre contrat.',
    zero: 'Pile les heures de votre contrat.',
    todo: 'Il vous reste ces heures à faire cette semaine.',
  }[b.tone];
  return (
    <div className="card row between" style={{ alignItems: 'center' }}>
      <div>
        <div className="mute small">Contrat : {fmtMin(d.contractMin)} cette semaine</div>
        <div className="soft small" style={{ marginTop: 2 }}>{msg}</div>
        {b.tone === 'plus' && d.split && splitText(d.split) && <div className="small" style={{ marginTop: 4, color: 'var(--plus)' }}>Dont {splitText(d.split)}</div>}
      </div>
      <div style={{ font: `400 ${big ? 34 : 22}px var(--title)`, color: TONE[b.tone], whiteSpace: 'nowrap' }}>{b.text}</div>
    </div>
  );
}

const b64 = (s: string) => {
  const p = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;

async function pushState(): Promise<string> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return isIos() && !standalone() ? 'ios' : 'none';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub && Notification.permission === 'granted') {
    api('/api/employee', { action: 'subscribe', subscription: sub.toJSON() }).catch(() => {});
    return 'on';
  }
  return 'off';
}

async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications refusées. Autorisez-les dans les réglages du téléphone, puis réessayez.');
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const { key } = await api('/api/employee?view=push-key');
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) }));
  await api('/api/employee', { action: 'subscribe', subscription: sub.toJSON() });
}

function Profil({ me }: { me: Me }) {
  const [show, setShow] = useState(false);
  const [push, setPush] = useState('');
  const a = useAction();
  useEffect(() => { pushState().then(setPush); }, []);
  return (
    <>
      <div><h1>{me.name}</h1><div className="mute" style={{ marginTop: 4 }}>{me.poste || 'Poste non indiqué'} · {me.org}</div></div>
      <Mission me={me} />
      {me.pin && (
        <div className="card row between">
          <div><div className="mute small">Mon code badgeuse</div><div style={{ font: '400 32px var(--title)', letterSpacing: 6, color: 'var(--gold2)' }}>{show ? me.pin : '••••'}</div></div>
          <button className="btn small" onClick={() => setShow(!show)}>{show ? 'Masquer' : 'Afficher'}</button>
        </div>
      )}
      <MonDossier />
      <div className="card stack" style={{ gap: 10 }}>
        <h3>Notifications</h3>
        {push === 'on' && <div className="note">Activées sur ce téléphone. Vous serez prévenu à chaque changement.</div>}
        {push === 'off' && <><div className="soft small">Recevez une alerte dès que votre planning change.</div>
          <button className="btn gold" disabled={a.busy} onClick={() => a.run(async () => { await enablePush(); setPush('on'); })}>Activer les notifications</button></>}
        {push === 'denied' && <div className="warn small">Les notifications sont bloquées. Autorisez-les pour ce site dans les réglages du téléphone ou du navigateur.</div>}
        {push === 'ios' && <div className="soft small">Sur iPhone : touchez le bouton Partager de Safari, puis « Sur l'écran d'accueil ». Ouvrez ensuite Relève depuis l'icône et revenez ici pour activer les notifications.</div>}
        {push === 'none' && <div className="soft small">Ce navigateur ne gère pas les notifications. Essayez avec Chrome ou Safari à jour.</div>}
        <div className="err" role="alert">{a.err}</div>
      </div>
      <a className="btn" href="/aide">Aide et signaler un problème</a>
      <button className="btn" onClick={logout}>Se déconnecter</button>
    </>
  );
}

/** Sous un horaire à venir : le proposer aux collègues du même poste, ou voir où en est la proposition. */
function SwapLine({ shift, swap, future, reload }: any) {
  const a = useAction();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  if (swap) return (
    <div className="row" style={{ gap: 8 }}>
      <span className="small" style={{ color: 'var(--gold2)' }}>{swap.status === 'open' ? 'Proposé à vos collègues' : `${swap.to} le prend · en attente du responsable`}</span>
      <button type="button" className="btn small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/employee', { action: 'swap-cancel', id: swap.id }); await reload(); })}>Retirer</button>
      {a.err && <span className="err small">{a.err}</span>}
    </div>
  );
  if (!future) return null;
  if (!asking) return <div><button type="button" className="btn small" onClick={() => setAsking(true)}>Proposer à un collègue</button></div>;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <input className="input" placeholder="Un mot pour vos collègues (facultatif)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn gold small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/employee', { action: 'swap-offer', shiftId: shift.id, note }); setAsking(false); await reload(); })}>Proposer cet horaire</button>
        <button type="button" className="btn small" onClick={() => setAsking(false)}>Annuler</button>
      </div>
      <div className="mute small">Vos collègues du même poste sont prévenus. Celui qui le prend le fait valider par votre responsable ; d’ici là, l’horaire reste le vôtre.</div>
      {a.err && <div className="err small" role="alert">{a.err}</div>}
    </div>
  );
}

/** Les horaires que des collègues du même poste proposent : on peut en prendre un (le responsable valide). */
function Offers({ list, taken, reload }: { list: any[]; taken: any[]; reload: () => Promise<void> }) {
  const a = useAction();
  const mine = taken.filter((w) => w.status === 'taken' || w.status === 'approved' || w.status === 'refused');
  if (!list.length && !mine.length) return null;
  const stateOf: Record<string, string> = { taken: 'en attente du responsable', approved: 'validé, c’est maintenant le vôtre', refused: 'refusé par le responsable' };
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h3>Horaires proposés par vos collègues</h3>
      {mine.map((w) => (
        <div key={w.id} className="row between" style={{ gap: 8 }}>
          <span className="small">{cap(rangeText(w.day, w.day))}, <b>{w.start}–{w.end}</b> (de {w.from}) : {stateOf[w.status]}</span>
          {w.status === 'taken' && <button type="button" className="btn small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/employee', { action: 'swap-cancel', id: w.id }); await reload(); })}>Le rendre</button>}
        </div>
      ))}
      {list.map((w) => (
        <div key={w.id} className="stack" style={{ gap: 4, paddingTop: 8, borderTop: '1px solid var(--line)' }}>
          <div><b>{cap(rangeText(w.day, w.day))}, {w.start}–{w.end}</b> <span className="mute small">· proposé par {w.from}</span></div>
          {w.note && <div className="soft small">« {w.note} »</div>}
          <div><button type="button" className="btn gold small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/employee', { action: 'swap-take', id: w.id }); await reload(); })}>Je le prends</button></div>
        </div>
      ))}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

/** Mes disponibilités : quand je ne peux pas travailler, chaque semaine ou un jour précis. Le responsable le voit dans le planning. */
function Availability({ list, reload }: { list: any[]; reload: () => Promise<void> }) {
  const a = useAction();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'week' | 'day'>('week');
  const [weekday, setWeekday] = useState(0);
  const [day, setDay] = useState('');
  const [whole, setWhole] = useState(true);
  const [start, setStart] = useState('18:00');
  const [end, setEnd] = useState('23:00');
  const [note, setNote] = useState('');
  const add = () => a.run(async () => {
    await api('/api/employee', { action: 'unavail-add', ...(kind === 'week' ? { weekday } : { day }), ...(whole ? {} : { start, end }), note });
    setOpen(false); setNote(''); setDay('');
    await reload();
  });
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h3>Mes disponibilités</h3>
      <div className="soft small">Dites quand vous ne pouvez pas travailler (cours, garde d’enfants…). Votre responsable le voit dans le planning ; ce n’est pas une demande d’absence.</div>
      {list.map((u) => (
        <div key={u.id} className="row between" style={{ gap: 8 }}>
          <span className="small"><b>{unavailWhen(u, (x: string) => fmtDay(x, { weekday: 'long', day: 'numeric', month: 'long' }))}</b> : {unavailText(u)}</span>
          <button type="button" className="btn small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/employee', { action: 'unavail-delete', id: u.id }); await reload(); })}>Retirer</button>
        </div>
      ))}
      {!list.length && !open && <div className="mute small">Disponible tout le temps pour l’instant.</div>}
      {!open ? <div><button type="button" className="btn small" onClick={() => setOpen(true)}>Ajouter une indisponibilité</button></div> : (
        <div className="stack" style={{ gap: 8 }}>
          <div className="chips">
            <button type="button" className="chip" aria-pressed={kind === 'week'} onClick={() => setKind('week')}>Chaque semaine</button>
            <button type="button" className="chip" aria-pressed={kind === 'day'} onClick={() => setKind('day')}>Un jour précis</button>
          </div>
          {kind === 'week'
            ? <label className="field">Jour<select className="input" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>{WEEKDAY_NAMES.map((n, i) => <option key={n} value={i}>Chaque {n}</option>)}</select></label>
            : <label className="field">Jour<input className="input" type="date" min={today()} value={day} onChange={(e) => setDay(e.target.value)} /></label>}
          <div className="chips">
            <button type="button" className="chip" aria-pressed={whole} onClick={() => setWhole(true)}>Toute la journée</button>
            <button type="button" className="chip" aria-pressed={!whole} onClick={() => setWhole(false)}>Certaines heures</button>
          </div>
          {!whole && (
            <div className="row" style={{ gap: 8 }}>
              <label className="field" style={{ flex: 1 }}>De<input className="input" type="time" value={start} onChange={(e) => setStart(e.target.value)} /></label>
              <label className="field" style={{ flex: 1 }}>À<input className="input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
            </div>
          )}
          <input className="input" placeholder="Raison (facultatif, ex. cours)" maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn gold small" disabled={a.busy || (kind === 'day' && !day)} onClick={add}>Enregistrer</button>
            <button type="button" className="btn small" onClick={() => setOpen(false)}>Annuler</button>
          </div>
        </div>
      )}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

/** Les missions à pourvoir : on dit qu'on est disponible, le responsable choisit ; l'horaire arrive alors dans le planning. */
function Missions({ list, reload }: { list: any[]; reload: () => Promise<void> }) {
  const a = useAction();
  if (!list?.length) return null;
  const state: Record<string, [string, string]> = { applied: ['Vous êtes proposé · en attente', 'var(--gold2)'], chosen: ['Vous êtes choisi : l’horaire est dans votre planning', 'var(--ok)'], not_chosen: ['Pourvue par quelqu’un d’autre', 'var(--mute)'] };
  return (
    <div className="card line stack" style={{ gap: 10, borderColor: 'var(--gold2)' }}>
      <h3>{list.some((m) => m.urgent && m.status === 'open') ? 'Remplacements et missions' : 'Missions à pourvoir'}</h3>
      {list.map((m) => (
        <div key={m.id} className="stack" style={{ gap: 4, paddingTop: 8, borderTop: '1px solid var(--line)' }}>
          {m.urgent && <div className="small" style={{ color: 'var(--warn)', fontWeight: 700 }}>Remplacement urgent{m.replaces ? ` · à la place de ${m.replaces}` : ''}</div>}
          <div><b>{cap(rangeText(m.day, m.day))}, {m.start}–{m.end}</b> <span className="mute small">· {m.poste === '*' ? 'toute l’équipe' : m.poste}{m.places > 1 ? ` · ${m.places} places` : ''}</span></div>
          {m.note && <div className="soft small">« {m.note} »</div>}
          {m.mine && state[m.mine] && <div className="small" style={{ color: state[m.mine][1], fontWeight: 600 }}>{state[m.mine][0]}</div>}
          {m.status === 'open' && (!m.mine || m.mine === 'withdrawn') && <div><button type="button" className="btn gold small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/employee', { action: 'mission-apply', id: m.id }); await reload(); })}>Je suis disponible</button></div>}
          {m.status === 'open' && m.mine === 'applied' && <div><button type="button" className="btn small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/employee', { action: 'mission-withdraw', id: m.id }); await reload(); })}>Je ne suis plus disponible</button></div>}
        </div>
      ))}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}
