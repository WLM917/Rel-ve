import { currentUser, isBoss, newToken, normPoste, uniquePin, type User } from '@/lib/auth';
import { one, q, tx } from '@/lib/db';
import { counters, PERSON_COLS, type Person } from '@/lib/counter';
import { sessionsFor } from '@/lib/hours';
import { asConvention, checkReal, checkWeek, CONVENTIONS, holidayOf, splitWeek } from '@/lib/rules';
import { activityOf, splitPostes } from '@/lib/activity';
import { AuthError, fail, guard, ok, originOf, readBody, str, UserError } from '@/lib/http';
import { planById } from '@/lib/plans';
import { sendPush } from '@/lib/push';
import {
  addDays, contractMinutes, isDate, orgSearchKey, isTime, mondayOf, shiftMinutes, shortDay, today, weekDays, weekLabel, weekState, type Preset,
} from '@/lib/util';

export const dynamic = 'force-dynamic';

// Qui gère, et quoi : le responsable voit tout ; un manager ne voit que les postes qu'on lui a confiés (et lui-même).
type Ctx = { u: User; org: string; owner: boolean; all: boolean; postes: string[]; housekeeping: boolean };

async function manager(): Promise<Ctx> {
  const u = await currentUser();
  if (!u || !isBoss(u)) throw new AuthError('Connectez-vous avec un compte responsable ou manager.');
  const owner = u.role === 'manager';
  const postes = owner ? [] : (u.lead_postes || []).map(normPoste).filter(Boolean);
  const all = owner || postes.length === 0;
  const o = await one<{ housekeeping_poste: string; kind: string; floor_postes: string; kitchen_postes: string }>(
    'select housekeeping_poste, kind, floor_postes, kitchen_postes from orgs where id = $1', [u.org_id]);
  // Hôtel : l'effectif concerne les étages. Restaurant, café, commerce : la salle et la cuisine.
  const effPostes = activityOf(o?.kind).mode === 'rooms' ? [o?.housekeeping_poste] : [...splitPostes(o?.floor_postes), ...splitPostes(o?.kitchen_postes)];
  return { u, org: u.org_id, owner, all, postes, housekeeping: all || effPostes.some((p) => postes.includes(normPoste(p))) };
}

const sees = (c: Ctx, p: { id: string; poste: string }) => c.all || p.id === c.u.id || c.postes.includes(normPoste(p.poste));

function ownerOnly(c: Ctx) {
  if (!c.owner) throw new UserError("Seul le responsable de l'établissement peut faire ça.");
}

function housekeepingOnly(c: Ctx) {
  if (!c.housekeeping) throw new UserError("L'effectif des étages est géré par le responsable ou le manager des étages.");
}

function checkPoste(c: Ctx, poste: string) {
  if (c.all || c.postes.includes(normPoste(poste))) return;
  throw new UserError(`Vous gérez seulement : ${c.u.lead_postes.join(', ')}. Choisissez un de ces postes.`);
}

async function allowedIds(c: Ctx) {
  const rows = await q<{ id: string; poste: string }>(
    `select id, poste from users where org_id = $1 and role = 'employee' and active`, [c.org]);
  return rows.filter((r) => sees(c, r)).map((r) => r.id);
}

function leadFields(b: any) {
  const lead = b.lead === true;
  const raw: string[] = lead && Array.isArray(b.leadPostes) ? b.leadPostes.map((p: unknown) => str(p, 40)).filter(Boolean) : [];
  const postes = [...new Map(raw.map((p) => [normPoste(p), p])).values()].slice(0, 12);
  return { lead, postes };
}

const startOf = (v: unknown) => mondayOf(isDate(v) ? v : today());

type Shift = {
  id: string; user_id: string; day: string;
  d_on: boolean; d_start: string; d_end: string; d_label: string;
  p_on: boolean; p_start: string; p_end: string; p_label: string;
};

const isDirty = (s: Shift) =>
  s.d_on !== s.p_on || (s.d_on && (s.d_start !== s.p_start || s.d_end !== s.p_end || (s.d_label || '') !== (s.p_label || '')));

function activeEmployees(orgId: string, start: string, end: string) {
  return q(
    `select id, name, poste, contract, mission_start, mission_end, weekly_hours, minor
       from users
      where org_id = $1 and role = 'employee' and active
        and not (contract = 'interim' and (mission_end < $2 or mission_start > $3))
      order by poste, name`, [orgId, start, end]);
}

async function weekView(c: Ctx, start: string) {
  const orgId = c.org;
  const end = addDays(start, 6);
  const [allEmployees, allShifts, allSeen, org] = await Promise.all([
    activeEmployees(orgId, start, end),
    q<Shift>(
      `select id, user_id, day, d_on, d_start, d_end, d_label, p_on, p_start, p_end, p_label
         from shifts where org_id = $1 and day between $2 and $3
        order by day, coalesce(d_start, p_start)`, [orgId, start, end]),
    q<{ user_id: string; name: string; seen: boolean; poste: string }>(
      `select n.user_id, u.name, u.poste, bool_and(n.seen_at is not null) as seen
         from notifications n join users u on u.id = n.user_id
        where n.org_id = $1 and n.week_start = $2 and u.active
        group by n.user_id, u.name, u.poste order by u.name`, [orgId, start]),
    one<{ presets: Preset[]; convention: string }>('select presets, convention from orgs where id = $1', [orgId]),
  ]);
  const employees = allEmployees.filter((e: any) => sees(c, e));
  const mine = new Set(employees.map((e: any) => e.id));
  const shifts = allShifts.filter((s) => mine.has(s.user_id));
  const seenRows = allSeen.filter((r) => sees(c, { id: r.user_id, poste: r.poste }));
  return {
    start, label: weekLabel(start), days: weekDays(start), employees,
    shifts: shifts.map((s) => ({ ...s, dirty: isDirty(s) })),
    dirty: shifts.filter(isDirty).length,
    published: seenRows.length > 0 || shifts.some((s) => s.p_on),
    seen: { total: seenRows.length, count: seenRows.filter((r) => r.seen).length, unseen: seenRows.filter((r) => !r.seen).map((r) => r.name) },
    presets: org?.presets || [],
    convention: asConvention(org?.convention),
    alerts: checkWeek(start, employees as any, shifts.filter((s) => s.d_on && s.d_start && s.d_end) as any, asConvention(org?.convention), await history(orgId, start)),
    holidays: weekDays(start).map((day) => holidayOf(day)),
  };
}

/** Minutes publiées par personne sur les 11 semaines précédentes (pour la moyenne sur 12 semaines). */
async function history(orgId: string, start: string) {
  const from = addDays(start, -77);
  const rows = await q<{ user_id: string; day: string; p_start: string; p_end: string }>(
    'select user_id, day, p_start, p_end from shifts where org_id = $1 and p_on and day between $2 and $3', [orgId, from, addDays(start, -1)]);
  const res = new Map<string, number[]>();
  for (const r of rows) {
    const w = Math.floor((Date.parse(r.day) - Date.parse(from)) / (7 * 864e5));
    const arr = res.get(r.user_id) || Array(11).fill(0);
    arr[w] += shiftMinutes(r.p_start, r.p_end);
    res.set(r.user_id, arr);
  }
  return res;
}

// Encadrement : managers nommés, et les postes de direction / chef de cuisine / manager.
const isEncadrant = (p: { is_lead?: boolean; poste?: string }) =>
  !!p.is_lead || /direct|g[ée]rant|chef de cuisine|manager|responsable/i.test(p.poste || '');
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const money = (n: number) => Math.round(n * 100) / 100;

async function pilotageView(c: Ctx, start: string) {
  ownerOnly(c);
  const orgId = c.org, end = addDays(start, 6), days = weekDays(start);
  const [people, shifts, rev, org] = await Promise.all([
    q<any>(`select id, name, poste, is_lead, hourly_cost from users where org_id = $1 and role = 'employee' and active order by name`, [orgId]),
    q<{ user_id: string; day: string; d_start: string; d_end: string }>(
      'select user_id, day, d_start, d_end from shifts where org_id = $1 and day between $2 and $3 and d_on', [orgId, start, end]),
    q<{ day: string; forecast: string | null; actual: string | null }>('select day, forecast, actual from revenue where org_id = $1 and day between $2 and $3', [orgId, start, end]),
    one<{ ratio_target: string | null }>('select ratio_target from orgs where id = $1', [orgId]),
  ]);
  const sessions = await sessionsFor(orgId, null, start);
  const cost = new Map(people.map((p) => [p.id, p.hourly_cost == null ? null : Number(p.hourly_cost)]));
  const byId = new Map(people.map((p) => [p.id, p]));
  const missing = new Set<string>();

  const rows = days.map((day) => {
    const ds = shifts.filter((s) => s.day === day);
    let plannedMin = 0, plannedCost = 0, badgedMin = 0, badgedCost = 0;
    for (const s of ds) {
      const m = shiftMinutes(s.d_start, s.d_end), k = cost.get(s.user_id);
      plannedMin += m;
      if (k == null) missing.add(s.user_id); else plannedCost += (m / 60) * k;
    }
    for (const [uid, list] of sessions) {
      if (!byId.has(uid)) continue;
      for (const x of list.filter((x) => x.day === day)) {
        const k = cost.get(uid);
        badgedMin += x.workMin;
        if (k == null) missing.add(uid); else badgedCost += (x.workMin / 60) * k;
      }
    }
    // Encadrement en même temps : chaque paire d'encadrants dont les services se chevauchent.
    const lead = ds.filter((s) => isEncadrant(byId.get(s.user_id) || {}));
    const overlaps: any[] = [];
    for (let i = 0; i < lead.length; i++) for (let j = i + 1; j < lead.length; j++) {
      const a = lead[i], b = lead[j];
      if (a.user_id === b.user_id) continue;
      const a1 = toMin(a.d_start), a2 = a1 + shiftMinutes(a.d_start, a.d_end);
      const b1 = toMin(b.d_start), b2 = b1 + shiftMinutes(b.d_start, b.d_end);
      const from = Math.max(a1, b1), to = Math.min(a2, b2);
      if (to - from < 60) continue;
      const ka = cost.get(a.user_id), kb = cost.get(b.user_id);
      const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      overlaps.push({
        a: byId.get(a.user_id).name, b: byId.get(b.user_id).name, from: hhmm(from), to: hhmm(to), minutes: to - from,
        cost: ka == null || kb == null ? null : money(((to - from) / 60) * (ka + kb)),
      });
    }
    const r = rev.find((x) => x.day === day);
    return {
      day, plannedMin, plannedCost: money(plannedCost), badgedMin, badgedCost: money(badgedCost),
      forecast: r?.forecast == null ? null : Number(r.forecast), actual: r?.actual == null ? null : Number(r.actual), overlaps,
    };
  });
  return {
    start, label: weekLabel(start), rows,
    target: org?.ratio_target == null ? null : Number(org.ratio_target),
    missing: [...missing].map((id) => byId.get(id)?.name).filter(Boolean).sort(),
    encadrants: people.filter(isEncadrant).map((p) => p.name),
  };
}

function requests(orgId: string) {
  return q(
    `select id, name, identifier, status, created_at from join_requests
      where org_id = $1 and status = 'pending' order by created_at`, [orgId]);
}

async function peopleCount(orgId: string) {
  const r = await one<{ n: number }>(
    `select count(*)::int as n from users where org_id = $1 and role = 'employee' and active
        and not (contract = 'interim' and mission_end < $2)`, [orgId, today()]);
  return r?.n || 0;
}

async function team(c: Ctx) {
  const rows = await q<any>(
    `select id, name, poste, contract, mission_start, mission_end, weekly_hours, badge_pin, invite_token,
            (password_hash is not null) as activated, is_lead, lead_postes, hourly_cost, minor, hire_date, dpae_at, dpae_ref, onboarding,
            (select count(*)::int from documents d where d.user_id = users.id) as docs,
            (select status from contracts k where k.user_id = users.id and k.status <> 'cancelled' order by k.created_at desc limit 1) as contract_status
       from users where org_id = $1 and role = 'employee' and active order by name`, [c.org]);
  // Le coût horaire et le dossier d'embauche sont réservés à la direction.
  return rows.filter((r) => sees(c, r)).map((r) => (c.owner ? r : { ...r, hourly_cost: undefined, dpae_at: undefined, dpae_ref: undefined, onboarding: undefined, docs: undefined, contract_status: undefined }));
}

async function effectifView(orgId: string, start: string) {
  const end = addDays(start, 6);
  const org = await one<any>(
    `select name, kind, min_depart, min_recouche, work_minutes, housekeeping_poste, covers_per_server, covers_per_cook, floor_postes, kitchen_postes
       from orgs where id = $1`, [orgId]);
  const act = activityOf(org.kind);
  const occ = await q<{ day: string; departs: number; recouches: number; covers: number }>(
    'select day, departs, recouches, covers from occupancy where org_id = $1 and day between $2 and $3', [orgId, start, end]);
  const plannedRows = await q<{ day: string; name: string; poste: string }>(
    `select distinct s.day, u.name, u.poste from shifts s join users u on u.id = s.user_id
      where s.org_id = $1 and s.day between $2 and $3 and s.d_on and u.active`, [orgId, start, end]);
  const interims = await q(
    `select name, poste, mission_start, mission_end from users
      where org_id = $1 and role = 'employee' and active and contract = 'interim' and mission_end >= $2
      order by mission_start`, [orgId, start]);
  const inList = (poste: string, list: string[]) => list.some((x) => normPoste(x) === normPoste(poste));
  const first = (n: string) => n.split(' ')[0];

  if (act.mode === 'rooms') {
    const days = weekDays(start).map((day) => {
      const o = occ.find((x) => x.day === day);
      const departs = o?.departs ?? 0, recouches = o?.recouches ?? 0;
      const minutes = departs * org.min_depart + recouches * org.min_recouche;
      const raw = minutes / org.work_minutes;
      const need = minutes ? Math.ceil(raw - 1e-9) : 0;
      const names = plannedRows.filter((p) => p.day === day && inList(p.poste, [org.housekeeping_poste])).map((p) => first(p.name));
      return { day, departs, recouches, minutes, raw, need, planned: names.length, names, gap: Math.max(0, need - names.length) };
    });
    const gap = days.reduce((a, d) => a + d.gap, 0);
    return { mode: 'rooms', activity: act, start, label: weekLabel(start), org, days, gap, interimsNeeded: Math.ceil(gap / 5), interims, filled: occ.length > 0 };
  }

  // Restaurant, café, bar, commerce… : à partir des couverts (ou clients) prévus.
  const floor = splitPostes(org.floor_postes), kitchen = splitPostes(org.kitchen_postes);
  const days = weekDays(start).map((day) => {
    const covers = occ.find((x) => x.day === day)?.covers ?? 0;
    const needFloor = covers ? Math.ceil(covers / org.covers_per_server - 1e-9) : 0;
    const needKitchen = covers && kitchen.length ? Math.ceil(covers / org.covers_per_cook - 1e-9) : 0;
    const f = plannedRows.filter((p) => p.day === day && inList(p.poste, floor)).map((p) => first(p.name));
    const k = plannedRows.filter((p) => p.day === day && inList(p.poste, kitchen)).map((p) => first(p.name));
    return {
      day, covers, needFloor, needKitchen, floorNames: f, kitchenNames: k,
      gapFloor: Math.max(0, needFloor - f.length), gapKitchen: Math.max(0, needKitchen - k.length),
      need: needFloor + needKitchen, planned: f.length + k.length, gap: Math.max(0, needFloor - f.length) + Math.max(0, needKitchen - k.length),
    };
  });
  const gap = days.reduce((a, d) => a + d.gap, 0);
  return { mode: 'covers', activity: act, start, label: weekLabel(start), org: { ...org, floor, kitchen }, days, gap, interimsNeeded: Math.ceil(gap / 5), interims, filled: occ.some((o) => o.covers > 0) };
}

async function hoursView(c: Ctx, start: string) {
  const orgId = c.org;
  const end = addDays(start, 6);
  const employees = (await activeEmployees(orgId, start, end)).filter((e: any) => sees(c, e));
  const shifts = await q<{ user_id: string; day: string; d_start: string; d_end: string }>(
    'select user_id, day, d_start, d_end from shifts where org_id = $1 and day between $2 and $3 and d_on', [orgId, start, end]);
  const t = today();
  const sessions = await sessionsFor(orgId, null, start);
  // Le compteur cumulé de toute l'équipe (pas seulement les présents cette semaine).
  const people = (await q<Person & { name: string; poste: string }>(
    `select ${PERSON_COLS}, name, poste from users where org_id = $1 and role = 'employee' and active order by name`, [orgId]))
    .filter((p) => sees(c, p as any));
  const cnt = await counters(orgId, people);
  const conv = asConvention((await one<{ convention: string }>('select convention from orgs where id = $1', [orgId]))?.convention);
  const realPeople = employees.map((e: any) => ({ id: e.id, name: e.name, poste: e.poste, minor: e.minor }));
  return {
    convention: conv,
    realAlerts: checkReal(realPeople, sessions as any, conv),
    start, label: weekLabel(start), state: weekState(start),
    counters: people.map((p) => ({ id: p.id, name: p.name, poste: p.poste, contract: p.contract, ...cnt.get(p.id)! })),
    rows: employees.map((e: any) => {
      const mine = shifts.filter((s) => s.user_id === e.id);
      const plannedMin = mine.reduce((a, s) => a + shiftMinutes(s.d_start, s.d_end), 0);
      const plannedToDate = mine.filter((s) => s.day <= t).reduce((a, s) => a + shiftMinutes(s.d_start, s.d_end), 0);
      const list = sessions.get(e.id) || [];
      const contractMin = contractMinutes(Number(e.weekly_hours), start, e.contract === 'interim' ? e.mission_start : null, e.contract === 'interim' ? e.mission_end : null);
      const workedMin = list.reduce((a, s) => a + s.workMin, 0);
      return {
        id: e.id, name: e.name, poste: e.poste, contract: e.contract, weekly_hours: Number(e.weekly_hours),
        contractMin, split: splitWeek(workedMin, contractMin, Number(e.weekly_hours), conv),
        plannedMin, plannedToDate, workedMin,
        missing: list.filter((s) => s.missingEnd).length, ongoing: list.some((s) => s.ongoing),
      };
    }),
  };
}

export const GET = guard(async (req) => {
  const c = await manager();
  const p = new URL(req.url).searchParams;
  const start = startOf(p.get('start'));
  switch (p.get('view')) {
    case 'week': return ok(await weekView(c, start));
    case 'team': return ok({
      team: await team(c), requests: await requests(c.org),
      direction: await q("select id, name from users where org_id = $1 and role = 'manager' and active order by created_at", [c.org]),
      me: { id: c.u.id, owner: c.owner, all: c.all, postes: c.u.lead_postes || [] },
    });
    case 'pending': return ok({ pending: (await requests(c.org)).length });
    case 'effectif': housekeepingOnly(c); return ok(await effectifView(c.org, start));
    case 'hours': return ok(await hoursView(c, start));
    case 'pilotage': return ok(await pilotageView(c, start));
    case 'settings':
      ownerOnly(c);
      return ok({
        org: await one('select name, kind, city, kiosk_token, min_depart, min_recouche, work_minutes, housekeeping_poste, presets, created_at, is_demo, convention, ratio_target, legal, plan from orgs where id = $1', [c.org]),
        conventions: CONVENTIONS,
        people: await peopleCount(c.org),
      });
    default: return fail('Vue inconnue.');
  }
});

async function employeeOf(c: Ctx, id: unknown) {
  const e = await one<any>(
    `select id, name, poste, contract, mission_start, mission_end, is_lead from users
      where id::text = $1 and org_id = $2 and role = 'employee' and active`,
    [String(id || ''), c.org]);
  if (!e || !sees(c, e)) throw new UserError('Employé introuvable dans votre équipe.');
  return e;
}

// Un manager ne touche pas à la fiche d'un autre manager : c'est le rôle du responsable.
function notOtherLead(c: Ctx, e: any) {
  if (!c.owner && e.is_lead && e.id !== c.u.id) throw new UserError("Seul le responsable peut modifier la fiche d'un autre manager.");
}

function costOf(v: unknown) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  if (!(n >= 0 && n <= 500)) throw new UserError('Le coût horaire doit être un nombre entre 0 et 500 €.');
  return Math.round(n * 100) / 100;
}

function employeeFields(b: any) {
  const name = str(b.name, 80), poste = str(b.poste, 40);
  const contract = b.contract === 'interim' ? 'interim' : 'salarie';
  const weekly = Number(b.weeklyHours ?? 35);
  if (!name) throw new UserError('Indiquez le nom.');
  if (!(weekly >= 0 && weekly <= 60)) throw new UserError("Les heures par semaine doivent être entre 0 et 60.");
  let ms: string | null = null, me: string | null = null;
  if (contract === 'interim') {
    if (!isDate(b.missionStart) || !isDate(b.missionEnd)) throw new UserError('Indiquez les dates de début et de fin de mission.');
    if (b.missionEnd < b.missionStart) throw new UserError('La fin de mission doit venir après le début.');
    ms = b.missionStart; me = b.missionEnd;
  }
  return { name, poste, contract, weekly, ms, me };
}

export const POST = guard(async (req) => {
  const c = await manager();
  const org = c.org;
  const b = await readBody(req);

  switch (b.action) {
    case 'shift-save': {
      const e = await employeeOf(c, b.userId);
      if (!isDate(b.day)) throw new UserError('Jour invalide.');
      if (!isTime(b.start) || !isTime(b.end)) throw new UserError('Horaires invalides (format 07:00).');
      if (e.contract === 'interim' && (b.day < e.mission_start || b.day > e.mission_end))
        throw new UserError(`${e.name} n'est pas en mission ce jour-là.`);
      const label = str(b.label, 30);
      if (b.id) {
        const r = await q(
          `update shifts set d_on = true, d_start = $1, d_end = $2, d_label = $3, updated_at = now()
            where id::text = $4 and org_id = $5 and user_id = $6 returning id`, [b.start, b.end, label, String(b.id), org, e.id]);
        if (!r.length) throw new UserError('Horaire introuvable.');
      } else {
        await q(`insert into shifts(org_id, user_id, day, d_start, d_end, d_label) values ($1, $2, $3, $4, $5, $6)`,
          [org, e.id, b.day, b.start, b.end, label]);
      }
      return ok();
    }

    case 'shift-delete': {
      const id = String(b.id || '');
      const owner = await one<{ id: string; poste: string }>(
        'select u.id, u.poste from shifts s join users u on u.id = s.user_id where s.id::text = $1 and s.org_id = $2', [id, org]);
      if (!owner || !sees(c, owner)) throw new UserError('Horaire introuvable.');
      const gone = await q('delete from shifts where id::text = $1 and org_id = $2 and p_on = false returning id', [id, org]);
      if (!gone.length) await q('update shifts set d_on = false, updated_at = now() where id::text = $1 and org_id = $2', [id, org]);
      return ok();
    }

    case 'publish': {
      const start = startOf(b.start), end = addDays(start, 6);
      const ids = await allowedIds(c);
      const res = await tx(async (db) => {
        const rows: Shift[] = (await db.query(
          `select s.* from shifts s join users u on u.id = s.user_id
            where s.org_id = $1 and s.day between $2 and $3 and u.active and s.user_id = any($4::uuid[]) for update of s`,
          [org, start, end, ids])).rows;
        if (!rows.some(isDirty)) return null;
        const before = (await db.query('select 1 from notifications where org_id = $1 and week_start = $2 limit 1', [org, start])).rows.length > 0
          || rows.some((r) => r.p_on);
        const users = [...new Set(rows.map((r) => r.user_id))];
        const fmt = (list: Shift[], pre: 'd' | 'p') =>
          list.filter((r) => r[`${pre}_on`]).map((r) => `${r[`${pre}_start`]}–${r[`${pre}_end`]}`).sort();
        const notes: { userId: string; title: string; body: string }[] = [];
        for (const userId of users) {
          const mine = rows.filter((r) => r.user_id === userId);
          const lines: string[] = [];
          for (const day of weekDays(start)) {
            const d = mine.filter((r) => r.day === day);
            const a = fmt(d, 'd'), p = fmt(d, 'p');
            if (a.join() !== p.join()) lines.push(`${shortDay(day)} : ${a.join(', ') || 'repos'}${before ? ` (avant : ${p.join(', ') || 'repos'})` : ''}`);
          }
          if (!lines.length) continue;
          notes.push(before
            ? { userId, title: `Votre planning ${weekLabel(start)} a changé`, body: lines.join('\n') }
            : { userId, title: `Votre planning ${weekLabel(start)} est disponible`, body: lines.join('\n') });
        }
        await db.query('delete from shifts where org_id = $1 and day between $2 and $3 and d_on = false and user_id = any($4::uuid[])',
          [org, start, end, ids]);
        await db.query(
          `update shifts set p_on = d_on, p_start = d_start, p_end = d_end, p_label = d_label
            where org_id = $1 and day between $2 and $3 and user_id = any($4::uuid[])`, [org, start, end, ids]);
        for (const n of notes)
          await db.query('insert into notifications(org_id, user_id, week_start, title, body) values ($1, $2, $3, $4, $5)',
            [org, n.userId, start, n.title, n.body]);
        return notes;
      });
      if (!res) return ok({ notified: 0, message: 'Rien de nouveau à publier.' });
      const origin = originOf(req);
      await Promise.all(res.map((n) => sendPush([n.userId], { title: n.title, body: n.body, url: '/espace' }, origin)));
      return ok({ notified: res.length });
    }

    case 'copy-week': {
      const start = startOf(b.start), end = addDays(start, 6);
      const r = await q(
        `insert into shifts(org_id, user_id, day, d_start, d_end, d_label)
         select s.org_id, s.user_id, s.day + 7, s.d_start, s.d_end, s.d_label
           from shifts s join users u on u.id = s.user_id
          where s.org_id = $1 and s.day between $2 and $3 and s.d_on and u.active and s.user_id = any($4::uuid[])
            and not exists (select 1 from shifts t where t.user_id = s.user_id and t.day = s.day + 7 and t.d_on)
            and not (u.contract = 'interim' and (s.day + 7 > u.mission_end or s.day + 7 < u.mission_start))
         returning id`, [org, start, end, await allowedIds(c)]);
      return ok({ copied: r.length });
    }

    case 'remind': {
      const start = startOf(b.start);
      const ids = new Set(await allowedIds(c));
      const rows = (await q<{ user_id: string }>(
        `select distinct user_id from notifications where org_id = $1 and week_start = $2 and seen_at is null`, [org, start]))
        .filter((r) => ids.has(r.user_id));
      const sent = await sendPush(rows.map((r) => r.user_id),
        { title: 'Pensez à regarder votre planning', body: `Votre planning ${weekLabel(start)} vous attend dans l'appli.`, url: '/espace' },
        originOf(req));
      return ok({ users: rows.length, sent });
    }

    case 'employee-add': {
      const f = employeeFields(b);
      checkPoste(c, f.poste);
      const pin = await uniquePin(org);
      const e = await one(
        `insert into users(org_id, role, name, poste, contract, mission_start, mission_end, weekly_hours, invite_token, badge_pin)
         values ($1, 'employee', $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [org, f.name, f.poste, f.contract, f.ms, f.me, f.weekly, newToken(), pin]);
      if (c.owner && b.lead === true) {
        const l = leadFields(b);
        await q('update users set is_lead = true, lead_postes = $1 where id = $2', [l.postes, (e as any).id]);
      }
      if (c.owner && 'hourlyCost' in b) await q('update users set hourly_cost = $1 where id = $2', [costOf(b.hourlyCost), (e as any).id]);
      await q('update users set minor = $1, hire_date = $2 where id = $3', [b.minor === true, isDate(b.hireDate) ? b.hireDate : null, (e as any).id]);
      return ok({ id: (e as any).id });
    }

    case 'employee-update': {
      const e = await employeeOf(c, b.id);
      notOtherLead(c, e);
      const f = employeeFields(b);
      if (normPoste(f.poste) !== normPoste(e.poste)) checkPoste(c, f.poste);
      if (c.owner && 'lead' in b) {
        const l = leadFields(b);
        await q('update users set is_lead = $1, lead_postes = $2 where id = $3', [l.lead, l.postes, e.id]);
      }
      if (c.owner && 'hourlyCost' in b) await q('update users set hourly_cost = $1 where id = $2', [costOf(b.hourlyCost), e.id]);
      if ('minor' in b) await q('update users set minor = $1 where id = $2', [b.minor === true, e.id]);
      if ('hireDate' in b) await q('update users set hire_date = $1 where id = $2', [isDate(b.hireDate) ? b.hireDate : null, e.id]);
      await q(
        `update users set name = $1, poste = $2, contract = $3, mission_start = $4, mission_end = $5, weekly_hours = $6 where id = $7`,
        [f.name, f.poste, f.contract, f.ms, f.me, f.weekly, e.id]);
      return ok();
    }

    case 'employee-reset': {
      const e = await employeeOf(c, b.id);
      notOtherLead(c, e);
      await q('update users set invite_token = $1, identifier = null, password_hash = null where id = $2', [newToken(), e.id]);
      await q('delete from push_subs where user_id = $1', [e.id]);
      return ok();
    }

    case 'employee-remove': {
      const e = await employeeOf(c, b.id);
      notOtherLead(c, e);
      if (e.id === c.u.id) throw new UserError('Vous ne pouvez pas vous retirer vous-même : demandez au responsable.');
      await q('update users set active = false, invite_token = null, badge_pin = null, identifier = null, is_lead = false where id = $1', [e.id]);
      await q('delete from shifts where user_id = $1 and day >= $2', [e.id, today()]);
      await q('delete from push_subs where user_id = $1', [e.id]);
      return ok();
    }

    case 'request-accept': {
      const linkTo = String(b.linkTo || 'new');
      let newPoste = str(b.poste, 40);
      if (!newPoste && !c.all && c.u.lead_postes.length === 1) newPoste = c.u.lead_postes[0];
      if (linkTo === 'new') checkPoste(c, newPoste);
      const res = await tx(async (db) => {
        const r = (await db.query(
          `select id, name, identifier, password_hash from join_requests
            where id::text = $1 and org_id = $2 and status = 'pending' for update`, [String(b.id || ''), org])).rows[0];
        if (!r) throw new UserError('Cette demande a déjà été traitée.');
        const taken = (await db.query('select 1 from users where identifier = $1', [r.identifier])).rows[0];
        if (taken) throw new UserError('Ce téléphone ou cet e-mail a déjà un compte dans Relève.');
        let userId: string;
        if (linkTo !== 'new') {
          const e = (await db.query(
            `select id, poste from users where id::text = $1 and org_id = $2 and role = 'employee' and active and password_hash is null for update`,
            [linkTo, org])).rows[0];
          if (!e) throw new UserError('Cette fiche a déjà un accès ou n’existe plus. Choisissez « Nouvelle personne ».');
          if (!sees(c, e)) throw new UserError("Cette personne ne fait pas partie de votre service.");
          await db.query('update users set identifier = $1, password_hash = $2, invite_token = null where id = $3',
            [r.identifier, r.password_hash, e.id]);
          userId = e.id;
        } else {
          const weekly = Number(b.weeklyHours ?? 35);
          if (!(weekly >= 0 && weekly <= 60)) throw new UserError('Les heures par semaine doivent être entre 0 et 60.');
          const u = (await db.query(
            `insert into users(org_id, role, name, poste, weekly_hours, identifier, password_hash)
             values ($1, 'employee', $2, $3, $4, $5, $6) returning id`,
            [org, r.name, newPoste, weekly, r.identifier, r.password_hash])).rows[0];
          userId = u.id;
        }
        await db.query('delete from join_requests where id = $1', [r.id]);
        return { userId, created: linkTo === 'new' };
      });
      if (res.created) await q('update users set badge_pin = $1 where id = $2', [await uniquePin(org), res.userId]);
      return ok({ id: res.userId });
    }

    case 'revenue': {
      ownerOnly(c);
      if (!isDate(b.day)) throw new UserError('Jour invalide.');
      const val = (v: unknown) => {
        if (v === '' || v == null) return null;
        const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
        if (!(n >= 0 && n < 1e8)) throw new UserError("Le chiffre d'affaires doit être un montant positif.");
        return Math.round(n * 100) / 100;
      };
      await q(
        `insert into revenue(org_id, day, forecast, actual) values ($1, $2, $3, $4)
         on conflict (org_id, day) do update set forecast = excluded.forecast, actual = excluded.actual`,
        [org, b.day, val(b.forecast), val(b.actual)]);
      return ok();
    }

    case 'counter-reset': {
      const e = await employeeOf(c, b.id);
      notOtherLead(c, e);
      const from = mondayOf(today());
      await q('update users set counter_from = $1 where id = $2', [from, e.id]);
      return ok({ from });
    }

    case 'request-refuse': {
      const r = await one<{ id: string }>(
        `update join_requests set status = 'refused' where id::text = $1 and org_id = $2 and status = 'pending' returning id`,
        [String(b.id || ''), org]);
      if (!r) throw new UserError('Cette demande a déjà été traitée.');
      return ok();
    }

    case 'occupancy': {
      housekeepingOnly(c);
      if (!isDate(b.day)) throw new UserError('Jour invalide.');
      if ('covers' in b) {
        const cv = Math.round(Number(b.covers) || 0);
        if (cv < 0 || cv > 20000) throw new UserError('Nombre de couverts invalide.');
        await q(
          `insert into occupancy(org_id, day, covers) values ($1, $2, $3)
           on conflict (org_id, day) do update set covers = excluded.covers`, [org, b.day, cv]);
        return ok();
      }
      const dep = Math.round(Number(b.departs) || 0), rec = Math.round(Number(b.recouches) || 0);
      if (dep < 0 || rec < 0 || dep > 3000 || rec > 3000) throw new UserError('Nombre de chambres invalide.');
      await q(
        `insert into occupancy(org_id, day, departs, recouches) values ($1, $2, $3, $4)
         on conflict (org_id, day) do update set departs = excluded.departs, recouches = excluded.recouches`, [org, b.day, dep, rec]);
      return ok();
    }

    case 'settings': {
      ownerOnly(c);
      if ('convention' in b) await q('update orgs set convention = $1 where id = $2', [asConvention(b.convention), org]);
      if ('ratioTarget' in b) {
        const t = b.ratioTarget === '' || b.ratioTarget == null ? null : Number(String(b.ratioTarget).replace(',', '.'));
        if (t != null && !(t > 0 && t < 100)) throw new UserError("L'objectif de ratio doit être un pourcentage entre 1 et 99.");
        await q('update orgs set ratio_target = $1 where id = $2', [t, org]);
      }
      const name = str(b.name, 80), kind = str(b.kind, 30) || 'Hôtel', hk = str(b.housekeepingPoste, 40) || 'Étages', city = str(b.city, 60);
      const md = Math.round(Number(b.minDepart)), mr = Math.round(Number(b.minRecouche)), wm = Math.round(Number(b.workMinutes));
      if (!name) throw new UserError("Indiquez le nom de l'établissement.");
      if (!(md >= 5 && md <= 180 && mr >= 5 && mr <= 180)) throw new UserError('Les minutes par chambre doivent être entre 5 et 180.');
      if (!(wm >= 60 && wm <= 720)) throw new UserError('La journée de travail doit être entre 1 h et 12 h.');
      const presets: Preset[] = (Array.isArray(b.presets) ? b.presets : []).slice(0, 8)
        .map((p: any) => ({ label: str(p?.label, 20), start: String(p?.start || ''), end: String(p?.end || '') }))
        .filter((p: Preset) => p.label && isTime(p.start) && isTime(p.end));
      await q(
        `update orgs set name = $1, kind = $2, housekeeping_poste = $3, min_depart = $4, min_recouche = $5, work_minutes = $6, presets = $7, city = $8, search_key = $9
          where id = $10`, [name, kind, hk, md, mr, wm, JSON.stringify(presets), city, orgSearchKey(name, city, kind), org]);
      return ok();
    }

    case 'plan': {
      ownerOnly(c);
      const p = planById(b.plan);
      if (!p) throw new UserError('Choisissez une formule.');
      await q('update orgs set plan = $1 where id = $2', [p.id, org]);
      return ok();
    }

    case 'legal': {
      ownerOnly(c);
      const L = b.legal && typeof b.legal === 'object' ? b.legal : {};
      const legal = { company: str(L.company, 120), siret: str(L.siret, 20).replace(/\s/g, ''), address: str(L.address, 200), naf: str(L.naf, 10).toUpperCase(), retraite: str(L.retraite, 120), prevoyance: str(L.prevoyance, 120), signer: str(L.signer, 80) };
      if (legal.siret && !/^\d{14}$/.test(legal.siret)) throw new UserError('Le SIRET doit contenir 14 chiffres.');
      await q('update orgs set legal = $1 where id = $2', [legal, org]);
      return ok();
    }

    case 'effectif-settings': {
      housekeepingOnly(c);
      if (b.mode === 'covers') {
        const cs = Math.round(Number(b.coversPerServer)), ck = Math.round(Number(b.coversPerCook));
        if (!(cs >= 1 && cs <= 500 && ck >= 1 && ck <= 500)) throw new UserError('Les couverts par personne doivent être entre 1 et 500.');
        await q('update orgs set covers_per_server = $1, covers_per_cook = $2, floor_postes = $3, kitchen_postes = $4 where id = $5',
          [cs, ck, str(b.floorPostes, 120) || 'Salle', str(b.kitchenPostes, 120), org]);
        return ok();
      }
      const hk = str(b.housekeepingPoste, 40) || 'Étages';
      const md = Math.round(Number(b.minDepart)), mr = Math.round(Number(b.minRecouche)), wm = Math.round(Number(b.workMinutes));
      if (!(md >= 5 && md <= 180 && mr >= 5 && mr <= 180)) throw new UserError('Les minutes par chambre doivent être entre 5 et 180.');
      if (!(wm >= 60 && wm <= 720)) throw new UserError('La journée de travail doit être entre 1 h et 12 h.');
      await q('update orgs set housekeeping_poste = $1, min_depart = $2, min_recouche = $3, work_minutes = $4 where id = $5', [hk, md, mr, wm, org]);
      return ok();
    }

    case 'kiosk-reset': {
      ownerOnly(c);
      await q('update orgs set kiosk_token = $1 where id = $2', [newToken(18), org]);
      return ok();
    }

    default:
      throw new UserError('Action inconnue.');
  }
});
