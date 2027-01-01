import { currentUser, normPoste } from '@/lib/auth';
import { absCode, absLabel, dayCount, rangeText } from '@/lib/absence';
import { clashOf, type Unavail } from '@/lib/avail';
import { samePoste } from '@/lib/staffing';
import { leaveOf } from '@/lib/leave';
import { one, q } from '@/lib/db';
import { counters, PERSON_COLS, type Person } from '@/lib/counter';
import { sessionsFor } from '@/lib/hours';
import { asConvention, checkReal, splitWeek } from '@/lib/rules';
import { AuthError, fail, guard, ok, originOf, readBody, UserError } from '@/lib/http';
import { sendPush, vapidPublicKey } from '@/lib/push';
import { addDays, contractMinutes, isDate, isTime, mondayOf, today, weekDays, weekLabel, weekState } from '@/lib/util';

export const dynamic = 'force-dynamic';

/** La personne peut tenir ce poste : c'est le sien, ou une de ses compétences (fixées par la direction). */
const canDo = (u: { poste: string; skills?: string[] | null }, poste: string) =>
  samePoste(poste, u.poste || '') || (u.skills || []).some((k) => samePoste(k, poste));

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
    const [shifts, absences, requests, unavail, swaps] = await Promise.all([
      q(`select id, day, p_start as start, p_end as "end", p_label as label from shifts
          where user_id = $1 and p_on and day between $2 and $3 order by day, p_start`, [u.id, start, end]),
      q<{ day: string; code: string }>('select day, code from absences where user_id = $1 and day between $2 and $3', [u.id, start, end]),
      // Ses demandes : en attente, et les réponses du dernier mois.
      q(`select id, code, day_from, day_to, note, status, answer, created_at from absence_requests
          where user_id = $1 and status <> 'cancelled' and (status = 'pending' or day_to >= $2) order by day_from desc limit 30`, [u.id, addDays(today(), -31)]),
      q<Unavail>(`select id, user_id, weekday, day, t_start, t_end, note from unavailability where user_id = $1 and (day is null or day >= $2) order by weekday nulls last, day`, [u.id, today()]),
      // Échanges : les siens (en cours, et les réponses des deux dernières semaines) et ceux proposés par les collègues du même poste.
      q<any>(`select w.id, w.shift_id, w.day, w.t_start, w.t_end, w.note, w.status, w.from_user, w.to_user, f.name as from_name, f.poste as from_poste, t.name as to_name
                from shift_swaps w join users f on f.id = w.from_user left join users t on t.id = w.to_user
               where w.org_id = $1 and w.day >= $2 and (w.from_user = $3 or w.to_user = $3 or w.status = 'open') and w.status <> 'cancelled'
                 and (w.status in ('open', 'taken') or w.decided_at > now() - interval '14 days')
               order by w.day, w.t_start`, [u.org_id, today(), u.id]),
    ]);
    const first = (n: string | null) => (n || '').split(' ')[0];
    return ok({
      start, label: weekLabel(start), days: weekDays(start), shifts,
      absences: absences.map((a) => ({ ...a, label: absLabel(a.code) })),
      requests: requests.map((r: any) => ({ ...r, label: absLabel(r.code) })),
      unavail,
      leave: u.contract === 'interim' ? null : await (async () => {
        const me = await one<any>('select cp_base, cp_base_at, hire_date, created_at::date as created from users where id = $1', [u.id]);
        const abs = await q<{ day: string; code: string }>(`select day, code from absences where user_id = $1 and code in ('CP', 'AM', 'CSS')`, [u.id]);
        return leaveOf({ base: me.cp_base == null ? null : Number(me.cp_base), baseAt: me.cp_base_at, start: me.hire_date || me.created }, abs);
      })(),
      mySwaps: swaps.filter((w) => w.from_user === u.id || w.to_user === u.id)
        .map((w) => ({ id: w.id, shiftId: w.shift_id, day: w.day, start: w.t_start, end: w.t_end, status: w.status, mine: w.from_user === u.id, from: first(w.from_name), to: first(w.to_name) })),
      // Missions d'extras (ouvertes à son poste, ou à ce qu'il sait faire) et remplacements d'urgence où on lui demande de venir.
      missions: (await q<any>(
        `select m.id, m.day, m.t_start as start, m.t_end as "end", m.poste, m.places, m.note, m.status, m.urgent, m.invited, m.replaces_user, r.name as replaces_name, a.status as mine
           from missions m left join mission_applicants a on a.mission_id = m.id and a.user_id = $2 left join users r on r.id = m.replaces_user
          where m.org_id = $1 and m.day >= $3 and (m.status = 'open' or a.status in ('applied', 'chosen', 'not_chosen'))
            and m.status <> 'cancelled' and (m.replaces_user is null or m.replaces_user <> $2) order by m.urgent desc, m.day, m.t_start limit 20`, [u.org_id, u.id, today()]))
        .filter((m) => m.mine || (m.invited ? m.invited.includes(u.id) : (m.poste === '*' || canDo(u, m.poste))))
        .map(({ invited, replaces_user, replaces_name, ...m }) => ({ ...m, replaces: m.urgent ? (replaces_name || '').split(' ')[0] : null })),
      offers: swaps.filter((w) => w.status === 'open' && w.from_user !== u.id && canDo(u, w.from_poste || ''))
        .map((w) => ({ id: w.id, day: w.day, start: w.t_start, end: w.t_end, note: w.note, from: first(w.from_name) })),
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
    await tellBosses(u, { title: "Demande d'absence", body: `${u.name} : ${absLabel(code)} ${rangeText(from, to)}.`, url: '/gestion#planning' }, originOf(req));
    return ok({ id: r!.id });
  }

  if (b.action === 'absence-cancel') {
    // Annuler sa demande tant qu'elle n'a pas de réponse.
    const r = await one(`update absence_requests set status = 'cancelled' where id::text = $1 and user_id = $2 and status = 'pending' returning id`, [String(b.id || ''), u.id]);
    if (!r) throw new UserError('Cette demande a déjà reçu une réponse.');
    return ok();
  }

  if (b.action === 'unavail-add') {
    // Une indisponibilité : chaque semaine (weekday 0 = lundi) ou un jour précis ; toute la journée ou des heures.
    const weekday = b.weekday === null || b.weekday === undefined || b.weekday === '' ? null : Number(b.weekday);
    const day = weekday === null ? String(b.day || '') : null;
    if (weekday !== null && !(Number.isInteger(weekday) && weekday >= 0 && weekday <= 6)) throw new UserError('Jour de la semaine invalide.');
    if (weekday === null && (!isDate(day!) || day! < today())) throw new UserError('Choisissez un jour à venir.');
    const whole = !b.start && !b.end;
    if (!whole && (!isTime(b.start) || !isTime(b.end) || b.start === b.end)) throw new UserError('Indiquez les heures (de … à …), ou toute la journée.');
    const n = await one<{ n: number }>('select count(*)::int as n from unavailability where user_id = $1', [u.id]);
    if ((n?.n ?? 0) >= 40) throw new UserError('40 indisponibilités au plus : retirez-en une ancienne.');
    await q(`insert into unavailability(org_id, user_id, weekday, day, t_start, t_end, note) values ($1, $2, $3, $4, $5, $6, $7)`,
      [u.org_id, u.id, weekday, day, whole ? null : b.start, whole ? null : b.end, String(b.note ?? '').trim().slice(0, 80)]);
    return ok();
  }

  if (b.action === 'unavail-delete') {
    await q('delete from unavailability where id::text = $1 and user_id = $2', [String(b.id || ''), u.id]);
    return ok();
  }

  if (b.action === 'mission-apply' || b.action === 'mission-withdraw') {
    // Se proposer pour une mission (ou retirer sa proposition tant que le responsable n'a pas choisi).
    const m = await one<any>(`select * from missions where id::text = $1 and org_id = $2`, [String(b.id || ''), u.org_id]);
    if (!m || m.status !== 'open' || m.day < today()) throw new UserError('Cette mission n’est plus ouverte.');
    if (b.action === 'mission-withdraw') {
      await q(`update mission_applicants set status = 'withdrawn' where mission_id = $1 and user_id = $2 and status = 'applied'`, [m.id, u.id]);
      return ok();
    }
    if (m.invited ? !m.invited.includes(u.id) : (m.poste !== '*' && !canDo(u, m.poste))) throw new UserError('Cette mission est pour un autre poste.');
    if (await one('select 1 from shifts where user_id = $1 and day = $2 and (d_on or p_on)', [u.id, m.day])) throw new UserError('Vous travaillez déjà ce jour-là.');
    await q(`insert into mission_applicants(mission_id, user_id) values ($1, $2) on conflict (mission_id, user_id) do update set status = 'applied', created_at = now()
             where mission_applicants.status = 'withdrawn'`, [m.id, u.id]);
    await tellBosses(u, m.urgent
      ? { title: 'Remplacement : une personne peut venir', body: `${u.name} peut venir ${rangeText(m.day, m.day)}, ${m.t_start}–${m.t_end}. Choisissez dans le planning.`, url: '/gestion#planning' }
      : { title: 'Disponible pour une mission', body: `${u.name} se propose ${rangeText(m.day, m.day)}, ${m.t_start}–${m.t_end}.`, url: '/gestion#planning' }, originOf(req));
    return ok();
  }

  if (b.action === 'swap-offer') {
    // Proposer un de ses horaires publiés à venir aux collègues du même poste.
    const sh = await one<any>(`select id, day, p_start, p_end from shifts where id::text = $1 and user_id = $2 and p_on and d_on and day >= $3`, [String(b.shiftId || ''), u.id, today()]);
    if (!sh) throw new UserError('Cet horaire ne peut pas être proposé (passé ou pas publié).');
    if (await one(`select 1 from shift_swaps where shift_id = $1 and status in ('open', 'taken')`, [sh.id])) throw new UserError('Cet horaire est déjà proposé.');
    await q(`insert into shift_swaps(org_id, shift_id, from_user, day, t_start, t_end, note) values ($1, $2, $3, $4, $5, $6, $7)`,
      [u.org_id, sh.id, u.id, sh.day, sh.p_start, sh.p_end, String(b.note ?? '').trim().slice(0, 200)]);
    const mates = (await q<{ id: string; poste: string; skills: string[] }>(`select id, poste, skills from users where org_id = $1 and role = 'employee' and active and id <> $2`, [u.org_id, u.id]))
      .filter((m) => canDo(m, u.poste || ''));
    await sendPush(mates.map((m) => m.id), { title: 'Horaire proposé', body: `${u.name.split(' ')[0]} propose son horaire ${rangeText(sh.day, sh.day)}, ${sh.p_start}–${sh.p_end}.`, url: '/espace#planning' }, originOf(req)).catch(() => 0);
    return ok();
  }

  if (b.action === 'swap-take') {
    // Prendre l'horaire proposé par un collègue : le responsable doit encore valider.
    const w = await one<any>(`select w.*, f.poste as from_poste, f.name as from_name from shift_swaps w join users f on f.id = w.from_user
                               where w.id::text = $1 and w.org_id = $2`, [String(b.id || ''), u.org_id]);
    if (!w || w.status !== 'open' || w.day < today()) throw new UserError('Cet horaire n’est plus proposé.');
    if (w.from_user === u.id) throw new UserError('C’est votre propre horaire.');
    if (!canDo(u, w.from_poste || '')) throw new UserError('Cet horaire est proposé à un autre poste.');
    if (await one(`select 1 from shifts where user_id = $1 and day = $2 and (p_on or d_on)`, [u.id, w.day])) throw new UserError('Vous travaillez déjà ce jour-là.');
    if (await one(`select 1 from absences where user_id = $1 and day = $2`, [u.id, w.day])) throw new UserError('Vous êtes absent ce jour-là.');
    const mineU = await q<Unavail>('select id, user_id, weekday, day, t_start, t_end, note from unavailability where user_id = $1', [u.id]);
    if (clashOf(mineU, u.id, w.day, w.t_start, w.t_end)) throw new UserError('Vous avez indiqué ne pas être disponible à ce moment-là.');
    const r = await one(`update shift_swaps set status = 'taken', to_user = $1, taken_at = now() where id = $2 and status = 'open' returning id`, [u.id, w.id]);
    if (!r) throw new UserError('Un collègue vient de le prendre.');
    const body = `${u.name} prend l’horaire de ${w.from_name} ${rangeText(w.day, w.day)}, ${w.t_start}–${w.t_end}. À valider dans le planning.`;
    await tellBosses(u, { title: "Échange d'horaire à valider", body, url: '/gestion#planning' }, originOf(req));
    await sendPush([w.from_user], { title: 'Votre horaire est pris', body: `${u.name.split(' ')[0]} le prend. Votre responsable doit encore valider.`, url: '/espace#planning' }, originOf(req)).catch(() => 0);
    return ok();
  }

  if (b.action === 'swap-cancel') {
    // Celui qui propose retire sa proposition ; celui qui avait pris l'horaire le rend (il redevient proposé).
    const id = String(b.id || '');
    const mine = await one(`update shift_swaps set status = 'cancelled' where id::text = $1 and from_user = $2 and status in ('open', 'taken') returning id`, [id, u.id]);
    if (mine) return ok();
    const back = await one(`update shift_swaps set status = 'open', to_user = null, taken_at = null where id::text = $1 and to_user = $2 and status = 'taken' returning id`, [id, u.id]);
    if (!back) throw new UserError('Cet échange a déjà reçu une réponse.');
    return ok();
  }

  throw new UserError('Action inconnue.');
});

/** Prévient la direction et les managers du poste de la personne (jamais la personne elle-même). */
async function tellBosses(u: { id: string; org_id: string; poste: string }, msg: { title: string; body: string; url: string }, origin: string) {
  const bosses = await q<{ id: string; role: string; lead_postes: string[] | null }>(
    `select id, role, lead_postes from users where active and id <> $2
        and ((org_id = $1 and (role = 'manager' or is_lead)) or (role = 'manager' and id in (select user_id from org_access where org_id = $1)))`, [u.org_id, u.id]);
  const to = bosses.filter((m) => m.role === 'manager' || !(m.lead_postes || []).length || (m.lead_postes || []).map(normPoste).includes(normPoste(u.poste)));
  await sendPush(to.map((m) => m.id), msg, origin).catch(() => 0);
}
