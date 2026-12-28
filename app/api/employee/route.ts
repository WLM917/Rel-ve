import { currentUser, normPoste } from '@/lib/auth';
import { absCode, absLabel, dayCount, rangeText } from '@/lib/absence';
import { one, q } from '@/lib/db';
import { counters, PERSON_COLS, type Person } from '@/lib/counter';
import { sessionsFor } from '@/lib/hours';
import { asConvention, checkReal, splitWeek } from '@/lib/rules';
import { AuthError, fail, guard, ok, originOf, readBody, UserError } from '@/lib/http';
import { sendPush, vapidPublicKey } from '@/lib/push';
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
    const notAbsent = 'not exists (select 1 from absences a where a.user_id = shifts.user_id and a.day = shifts.day)';
    const [unseen, next, todays, toSign, absToday] = await Promise.all([
      q('select id, title, body, created_at from notifications where user_id = $1 and seen_at is null order by created_at desc limit 10', [u.id]),
      q(`select day, p_start as start, p_end as "end", p_label as label from shifts
          where user_id = $1 and p_on and day > $2 and ${notAbsent} order by day, p_start limit 1`, [u.id, t]),
      q(`select day, p_start as start, p_end as "end", p_label as label from shifts
          where user_id = $1 and p_on and day = $2 and ${notAbsent} order by p_start`, [u.id, t]),
      q("select id, title from contracts where user_id = $1 and status = 'sent' order by sent_at desc limit 1", [u.id]),
      one<{ code: string }>('select code from absences where user_id = $1 and day = $2', [u.id, t]),
    ]);
    const s = (await sessionsFor(u.org_id, [u.id], t, 1)).get(u.id) || [];
    return ok({ today: t, unseen, next: next[0] || null, todays, sessionsToday: s, counter: await myCounter(), toSign: toSign[0] || null,
      absence: absToday ? absLabel(absToday.code) : null });
  }

  if (view === 'week') {
    const end = addDays(start, 6);
    const [shifts, absences, requests] = await Promise.all([
      q(`select id, day, p_start as start, p_end as "end", p_label as label from shifts
          where user_id = $1 and p_on and day between $2 and $3 order by day, p_start`, [u.id, start, end]),
      q<{ day: string; code: string }>('select day, code from absences where user_id = $1 and day between $2 and $3', [u.id, start, end]),
      // Ses demandes : en attente, et les réponses du dernier mois.
      q(`select id, code, day_from, day_to, note, status, answer, created_at from absence_requests
          where user_id = $1 and status <> 'cancelled' and (status = 'pending' or day_to >= $2) order by day_from desc limit 30`, [u.id, addDays(today(), -31)]),
    ]);
    return ok({
      start, label: weekLabel(start), days: weekDays(start), shifts,
      absences: absences.map((a) => ({ ...a, label: absLabel(a.code) })),
      requests: requests.map((r: any) => ({ ...r, label: absLabel(r.code) })),
    });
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

  if (b.action === 'absence-request') {
    // Une demande d'absence (congés, RTT, arrêt maladie…), du premier au dernier jour. La direction ou son manager répond.
    const code = absCode(b.code);
    if (!code) throw new UserError("Choisissez le type d'absence (ou un code en lettres, 12 au plus).");
    const from = String(b.from || ''), to = String(b.to || '');
    if (!isDate(from) || !isDate(to)) throw new UserError('Choisissez le premier et le dernier jour.');
    if (to < from) throw new UserError('Le dernier jour est avant le premier.');
    if (dayCount(from, to) > 92) throw new UserError('Trois mois au plus par demande.');
    if (from < addDays(today(), -31)) throw new UserError('Le premier jour date de plus d’un mois : voyez directement avec votre responsable.');
    if (to > addDays(today(), 400)) throw new UserError('Plus d’un an à l’avance : c’est trop loin.');
    const note = String(b.note ?? '').trim().slice(0, 300);
    const [clash, open] = await Promise.all([
      one(`select 1 from absence_requests where user_id = $1 and status = 'pending' and day_from <= $3 and day_to >= $2`, [u.id, from, to]),
      one<{ n: number }>(`select count(*)::int as n from absence_requests where user_id = $1 and status = 'pending'`, [u.id]),
    ]);
    if (clash) throw new UserError('Vous avez déjà une demande en attente sur ces jours.');
    if ((open?.n ?? 0) >= 10) throw new UserError('Vous avez déjà 10 demandes en attente.');
    const r = await one<{ id: string }>(
      `insert into absence_requests(org_id, user_id, code, day_from, day_to, note) values ($1, $2, $3, $4, $5, $6) returning id`,
      [u.org_id, u.id, code, from, to, note]);
    // Prévenus : la direction, et les managers qui gèrent son poste (pas la personne elle-même).
    const bosses = await q<{ id: string; role: string; lead_postes: string[] | null }>(
      `select id, role, lead_postes from users where org_id = $1 and active and (role = 'manager' or is_lead) and id <> $2`, [u.org_id, u.id]);
    const to2 = bosses.filter((m) => m.role === 'manager' || !(m.lead_postes || []).length || (m.lead_postes || []).map(normPoste).includes(normPoste(u.poste)));
    await sendPush(to2.map((m) => m.id), { title: "Demande d'absence", body: `${u.name} : ${absLabel(code)} ${rangeText(from, to)}.`, url: '/gestion#planning' }, originOf(req)).catch(() => 0);
    return ok({ id: r!.id });
  }

  if (b.action === 'absence-cancel') {
    // Annuler sa demande tant qu'elle n'a pas de réponse.
    const r = await one(`update absence_requests set status = 'cancelled' where id::text = $1 and user_id = $2 and status = 'pending' returning id`, [String(b.id || ''), u.id]);
    if (!r) throw new UserError('Cette demande a déjà reçu une réponse.');
    return ok();
  }

  throw new UserError('Action inconnue.');
});
