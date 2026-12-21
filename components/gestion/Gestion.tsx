'use client';
import { useEffect, useState } from 'react';
import { mondayOf, today } from '@/lib/util';
import { Bell } from '../ui';
import { DemoBarManager, type DemoInfo } from '../Demo';
import { Messages, useUnread } from '../Messages';
import { Effectif } from './Effectif';
import { Hours } from './Hours';
import { Planning } from './Planning';
import { Settings } from './Settings';
import { Team, usePending } from './Team';

const TABS = [['planning', 'Planning'], ['messages', 'Messages'], ['equipe', 'Équipe'], ['effectif', 'Effectif'], ['heures', 'Heures'], ['reglages', 'Réglages']] as const;
type Tab = (typeof TABS)[number][0];
const DOT = { marginLeft: 6, background: 'var(--minus)', color: '#fff', border: 0, minHeight: 20, padding: '0 7px' };

export function Gestion({ orgName, demo }: { orgName: string; demo?: DemoInfo | null }) {
  const [tab, setTabState] = useState<Tab>('planning');
  const [start, setStart] = useState(mondayOf(today()));
  const unread = useUnread();
  const pending = usePending();
  useEffect(() => {
    const read = () => {
      const h = window.location.hash.slice(1) as Tab;
      if (TABS.some(([k]) => k === h)) setTabState(h);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const setTab = (t: Tab) => { setTabState(t); history.replaceState(null, '', `#${t}`); window.scrollTo(0, 0); };
  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="row" style={{ gap: '10px 24px' }}>
            <span className="brand"><Bell dark />Relève</span>
            <nav className="tabs" aria-label="Espace responsable">
              {TABS.map(([k, l]) => <button key={k} type="button" className="tab" aria-pressed={tab === k} onClick={() => setTab(k)}>{l}{k === 'messages' && unread > 0 && tab !== 'messages' ? <span className="pill" style={DOT}>{unread}</span> : null}{k === 'equipe' && pending > 0 ? <span className="pill" style={DOT} aria-label={`${pending} demande(s) en attente`}>{pending}</span> : null}</button>)}
            </nav>
          </div>
          <b>{orgName}</b>
        </div>
      </header>
      {demo && <DemoBarManager demo={demo} />}
      <main className="wrap" style={{ paddingTop: 26, paddingBottom: 60 }}>
        <div style={{ padding: '0 max(0px, 0vw)' }}>
          {tab === 'planning' && <Planning start={start} setStart={setStart} goTeam={() => setTab('equipe')} />}
          {tab === 'messages' && <Messages split role="manager" />}
          {tab === 'equipe' && <Team />}
          {tab === 'effectif' && <Effectif start={start} setStart={setStart} goTeam={() => setTab('equipe')} />}
          {tab === 'heures' && <Hours start={start} setStart={setStart} />}
          {tab === 'reglages' && <Settings />}
        </div>
      </main>
    </>
  );
}
