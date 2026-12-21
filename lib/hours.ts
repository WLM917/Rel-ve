import { q } from './db';
import { addDays, parisParts } from './util';

export type Session = {
  day: string; start: string; end: string | null; pauseMin: number; workMin: number; ongoing: boolean; missingEnd: boolean;
};

type Ev = { user_id: string; kind: string; at: string | Date };

function build(events: Ev[]): Session[] {
  const out: Session[] = [];
  let cur: { startT: number; pauseMs: number; pauseStart: number | null; lastT: number } | null = null;
  const fin = (c: NonNullable<typeof cur>, endT: number, ongoing: boolean, missingEnd: boolean) => {
    let pause = c.pauseMs;
    if (c.pauseStart != null) pause += Math.max(0, endT - c.pauseStart);
    const work = Math.max(0, endT - c.startT - pause);
    out.push({
      day: parisParts(new Date(c.startT)).date,
      start: parisParts(new Date(c.startT)).time,
      end: ongoing || missingEnd ? null : parisParts(new Date(endT)).time,
      pauseMin: Math.round(pause / 60000),
      workMin: Math.round(work / 60000),
      ongoing, missingEnd,
    });
  };
  for (const e of events) {
    const t = new Date(e.at).getTime();
    if (e.kind === 'start') {
      if (cur) fin(cur, cur.lastT, false, true);
      cur = { startT: t, pauseMs: 0, pauseStart: null, lastT: t };
    } else if (!cur) {
      continue;
    } else if (e.kind === 'pause_start') {
      if (cur.pauseStart == null) cur.pauseStart = t;
      cur.lastT = t;
    } else if (e.kind === 'pause_end') {
      if (cur.pauseStart != null) { cur.pauseMs += t - cur.pauseStart; cur.pauseStart = null; }
      cur.lastT = t;
    } else if (e.kind === 'end') {
      fin(cur, t, false, false);
      cur = null;
    }
  }
  if (cur) {
    const now = Date.now();
    const ongoing = now - cur.startT < 16 * 3600e3;
    fin(cur, ongoing ? now : cur.lastT, ongoing, !ongoing);
  }
  return out;
}

/** Les services badgés de la période, rangés par personne. */
export async function sessionsFor(orgId: string, userIds: string[] | null, start: string, days = 7) {
  const params: any[] = [orgId, start, days];
  let filter = '';
  if (userIds) { params.push(userIds); filter = 'and user_id = any($4::uuid[])'; }
  const rows = await q<Ev>(
    `select user_id, kind, at from clock_events
      where org_id = $1 ${filter}
        and at >= ($2::date::timestamp at time zone 'Europe/Paris') - interval '16 hours'
        and at <  (($2::date + $3::int)::timestamp at time zone 'Europe/Paris') + interval '16 hours'
      order by user_id, at`, params);
  const last = addDays(start, days - 1);
  const byUser = new Map<string, Ev[]>();
  for (const r of rows) {
    if (!byUser.has(r.user_id)) byUser.set(r.user_id, []);
    byUser.get(r.user_id)!.push(r);
  }
  const res = new Map<string, Session[]>();
  for (const [u, evs] of byUser) res.set(u, build(evs).filter((s) => s.day >= start && s.day <= last));
  return res;
}

/** Les boutons de la badgeuse autorisés selon le dernier pointage. */
export async function allowedKinds(userId: string) {
  const last = await q<{ kind: string; at: string }>(
    `select kind, at from clock_events where user_id = $1 and at > now() - interval '20 hours' order by at desc limit 1`, [userId]);
  const k = last[0]?.kind;
  if (!k || k === 'end') return { last: null, allowed: ['start'] };
  if (k === 'pause_start') return { last: last[0], allowed: ['pause_end', 'end'] };
  return { last: last[0], allowed: ['pause_start', 'end'] };
}
