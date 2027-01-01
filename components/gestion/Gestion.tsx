'use client';
import { useEffect, useState } from 'react';
import { mondayOf, today } from '@/lib/util';
import { api, Bell } from '../ui';
import { DemoBarManager, type DemoInfo } from '../Demo';
import { Messages, useUnread } from '../Messages';
import { Effectif } from './Effectif';
import { Hours } from './Hours';
import { Pilotage } from './Pilotage';
import { Planning, type Focus } from './Planning';
import { Settings } from './Settings';
import { Team, usePending } from './Team';
import { RoomsBoard } from '../Rooms';
import { NotesBoard } from '../Notes';
import { can, type Access } from '@/lib/access';

const TABS = [['planning', 'Planning'], ['chambres', 'Chambres'], ['consignes', 'Consignes'], ['messages', 'Messages'], ['equipe', 'Équipe'], ['effectif', 'Effectif'], ['heures', 'Heures'], ['pilotage', 'Pilotage'], ['reglages', 'Réglages']] as const;
type Tab = (typeof TABS)[number][0];
const DOT = { marginLeft: 6, background: 'var(--minus)', color: '#fff', border: 0, minHeight: 20, padding: '0 7px' };

export type Scope = { owner: boolean; name: string; label: string; housekeeping: boolean; access: Access | null; direction: boolean; role: string; rooms?: boolean };

// Les onglets selon l'accès : la RH n'a ni Effectif, ni Pilotage, ni Réglages ; la comptabilité n'a ni Équipe, ni Effectif, ni Réglages.
const showTab = (k: Tab, s: Scope) => {
  if (k === 'chambres') return !!s.rooms;
  if (k === 'reglages') return can.settings(s.access);
  if (k === 'pilotage') return can.costs(s.access);
  if (k === 'effectif') return can.plan(s.access);
  if (k === 'equipe') return can.team(s.access);
  return true;
};

export function Gestion({ orgName, demo, scope }: { orgName: string; demo?: DemoInfo | null; scope: Scope }) {
  const tabs = TABS.filter(([k]) => showTab(k, scope));
  const [tab, setTabState] = useState<Tab>('planning');
  const [start, setStart] = useState(mondayOf(today()));
  const unread = useUnread();
  const { team: pending, absences: absAsked } = usePending();
  // Groupe : les établissements de ce compte, pour passer de l'un à l'autre depuis l'en-tête.
  const [orgs, setOrgs] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => { if (scope.direction) api('/api/manager?view=orgs').then((r) => setOrgs(r.orgs || [])).catch(() => {}); }, [scope.direction]);
  // Depuis Effectif : le planning s'ouvre sur un jour, avec seulement les personnes d'un poste.
  const [focus, setFocus] = useState<Focus | null>(null);
  useEffect(() => {
    const read = () => {
      const h = window.location.hash.slice(1) as Tab;
      if (tabs.some(([k]) => k === h)) setTabState(h);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const setTab = (t: Tab) => { if (!tabs.some(([k]) => k === t)) return; setTabState(t); if (t !== 'planning') setFocus(null); history.replaceState(null, '', `#${t}`); window.scrollTo(0, 0); };
  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="row" style={{ gap: '10px 24px' }}>
            <span className="brand"><Bell dark />Relève</span>
            <nav className="tabs" aria-label="Espace responsable">
              {tabs.map(([k, l]) => <button key={k} type="button" className="tab" aria-pressed={tab === k} onClick={() => setTab(k)}>{l}{k === 'messages' && unread > 0 && tab !== 'messages' ? <span className="pill" style={DOT}>{unread}</span> : null}{k === 'equipe' && pending > 0 ? <span className="pill" style={DOT} aria-label={`${pending} demande(s) en attente`}>{pending}</span> : null}{k === 'planning' && absAsked > 0 ? <span className="pill" style={DOT} aria-label={`${absAsked} demande(s) d'absence en attente`}>{absAsked}</span> : null}</button>)}
            </nav>
          </div>
          {scope.direction ? (
            <span className="small" style={{ textAlign: 'right' }}>
              {orgs.length > 1 ? (
                <select aria-label="Établissement" className="orgpick" value={orgs.find((o) => o.name === orgName)?.id || ''}
                  onChange={(e) => api('/api/manager', { action: 'org-switch', orgId: e.target.value }).then(() => { window.location.href = '/gestion'; })}>
                  {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              ) : <b>{orgName}</b>}
              <br />{scope.role} · {scope.name} · <a href="/aide" style={{ color: 'inherit' }}>Aide</a>
            </span>
          ) : (
            <div className="row" style={{ gap: 10 }}>
              <span className="small" style={{ textAlign: 'right' }}><b>{orgName}</b><br />Manager · {scope.label} · <a href="/aide" style={{ color: 'inherit' }}>Aide</a></span>
              <a className="btn dark small" href="/espace">Mon planning</a>
            </div>
          )}
        </div>
      </header>
      {demo && <DemoBarManager demo={demo} />}
      <main className="wrap" style={{ paddingTop: 26, paddingBottom: 60 }}>
        <div style={{ padding: '0 max(0px, 0vw)' }}>
          {tab === 'planning' && <Planning start={start} setStart={setStart} goTeam={() => setTab('equipe')} goEffectif={() => setTab('effectif')} focus={focus} setFocus={setFocus} />}
          {tab === 'chambres' && <RoomsBoard />}
          {tab === 'consignes' && <NotesBoard />}
          {tab === 'messages' && <Messages split role="manager" />}
          {tab === 'equipe' && <Team />}
          {tab === 'effectif' && <Effectif start={start} setStart={setStart} goTeam={() => setTab('equipe')} goPlanning={(f) => { setStart(mondayOf(f.day)); setTab('planning'); setFocus(f); }} />}
          {tab === 'heures' && <Hours start={start} setStart={setStart} owner={scope.owner} access={scope.access} direction={scope.direction} />}
          {tab === 'pilotage' && <Pilotage start={start} setStart={setStart} goTeam={() => setTab('equipe')} />}
          {tab === 'reglages' && <Settings />}
        </div>
      </main>
    </>
  );
}
