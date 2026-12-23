import { currentUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { counters, PERSON_COLS, type Person } from '@/lib/counter';
import { sessionsFor } from '@/lib/hours';
import { asConvention, checkReal, splitWeek } from '@/lib/rules';
import { AuthError, fail, guard, ok, readBody, UserError } from '@/lib/http';
import { vapidPublicKey } from '@/lib/push';
import { addDays, contractMinutes, isDate, mondayOf, today, weekDays, weekLabel, weekState } from '@/lib/util';

export const dynamic = 'force-dynamic';

async function employee() {
  const u = await currentUser();
  if (!u) throw new AuthError('Connectez-vous.');
  if (u.expired) throw new UserError('Votre mission est terminée : votre accès est fermé.');
  return u;
}

export const GET = guard(async (req) => {
  const u = await employee();
  const p = new URL(req.url).searchParams;
  const start = mondayOf(isDate(p.get('start')) ? p.get('start')! : today());
  const view = p.get('view');

  const myCounter = async () => {
    const p = await one<Person>(`select ${PERSON_COLS} from users where id = $1`, [u.id]);
    return p ? (await counters(u.org_id, [p])).get(u.id) : null;
  };

  if (view === 'home') {
    const t = today();
    const [unseen, next, todays, toSign] = await Promise.all([
      q('select id, title, body, created_at from notifications where user_id = $1 and seen_at is null order by created_at desc limit 10', [u.id]),
      q(`select day, p_start as start, p_end as "end", p_label as label from shifts
          where user_id = $1 and p_on and day > $2 order by day, p_start limit 1`, [u.id, t]),
      q(`select day, p_start as start, p_end as "end", p_label as label from shifts
          where user_id = $1 and p_on and day = $2 order by p_start`, [u.id, t]),
      q("select id, title from contracts where user_id = $1 and status = 'sent' order by sent_at desc limit 1", [u.id]),
    ]);
    const s = (await sessionsFor(u.org_id, [u.id], t, 1)).get(u.id) || [];
    return ok({ today: t, unseen, next: next[0] || null, todays, sessionsToday: s, counter: await myCounter(), toSign: toSign[0] || null });
  }

  if (view === 'week') {
    const shifts = await q(
      `select id, day, p_start as start, p_end as "end", p_label as label from shifts
        where user_id = $1 and p_on and day between $2 and $3 order by day, p_start`, [u.id, start, addDays(start, 6)]);
    return ok({ start, label: weekLabel(start), days: weekDays(start), shifts });
  }

  if (view === 'hours') {
    const sessions = (await sessionsFor(u.org_id, [u.id], start)).get(u.id) || [];
    const interim = u.contract === 'interim';
    const total = sessions.reduce((a, s) => a + s.workMin, 0);
    const contractMin = contractMinutes(Number(u.weekly_hours), start, interim ? u.mission_start : null, interim ? u.mission_end : null);
    const conv = asConvention((await one<{ convention: string }>('select convention from orgs where id = $1', [u.org_id]))?.convention);
    return ok({
      start, label: weekLabel(start), sessions, total,
      state: weekState(start), weeklyHours: Number(u.weekly_hours), contractMin,
      split: splitWeek(total, contractMin, Number(u.weekly_hours), conv),
      realAlerts: checkReal([{ id: u.id, name: u.name, poste: u.poste, minor: (await one<{ minor: boolean }>('select minor from users where id = $1', [u.id]))?.minor }], new Map([[u.id, sessions as any]]), conv),
      counter: await myCounter(),
    });
  }

  if (view === 'push-key') return ok({ key: await vapidPublicKey() });

  return fail('Vue inconnue.');
});

export const POST = guard(async (req) => {
  const u = await employee();
  const b = await readBody(req);

  if (b.action === 'seen') {
    await q('update notifications set seen_at = now() where user_id = $1 and seen_at is null', [u.id]);
    return ok();
  }

  if (b.action === 'subscribe') {
    const s = b.subscription;
    const endpoint = String(s?.endpoint || '');
    if (!/^https:\/\//.test(endpoint) || !s?.keys?.p256dh || !s?.keys?.auth) throw new UserError('Abonnement invalide.');
    await q(
      `insert into push_subs(user_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)
       on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
      [u.id, endpoint.slice(0, 1000), String(s.keys.p256dh).slice(0, 200), String(s.keys.auth).slice(0, 100)]);
    return ok();
  }

  if (b.action === 'unsubscribe') {
    await q('delete from push_subs where user_id = $1 and endpoint = $2', [u.id, String(b.endpoint || '')]);
    return ok();
  }

  throw new UserError('Action inconnue.');
});
