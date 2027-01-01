import { accessOf, checkPassword, currentUser, isBoss, newToken, normPoste, uniquePin, type User } from '@/lib/auth';
import { ACCESS_LABEL, ACCESSES, asAccess, can, type Access } from '@/lib/access';
import { one, q, tx } from '@/lib/db';
import { counters, PERSON_COLS, type Person } from '@/lib/counter';
import { sessionsFor } from '@/lib/hours';
import { asConvention, checkReal, checkWeek, CONVENTIONS, holidayOf, splitWeek } from '@/lib/rules';
import { activityOf, cleanMins, cleanRules, splitPostes, stepFor, type CoverRule } from '@/lib/activity';
import { labelFor, nameKey, parseShifts } from '@/lib/importPlanning';
import { cleanCovers, cleanRooms } from '@/lib/countsRead';
import { AuthError, fail, guard, ok, originOf, readBody, str, UserError } from '@/lib/http';
import { cleanPlace, placeFromText } from '@/lib/address';
import { planById } from '@/lib/plans';
import { covers, defaultServices, MAX_SERVICES, samePoste, servicesFrom, sortPostes, type Service } from '@/lib/staffing';
import { sendPush } from '@/lib/push';
import { ABSENCES, absLabel, dayCount, daysBetween, rangeText } from '@/lib/absence';
import { cleanSilae, isPayMonth, payrollFor, silaeFile, SILAE_HOURS, SILAE_VARS } from '@/lib/payroll';
import { API_SCOPES, isScope, newApiKey } from '@/lib/apikeys';
import { clashOf, unavailOn, unavailText, type Unavail } from '@/lib/avail';
import { leaveOf, ouvrable } from '@/lib/leave';
import {
  addDays, cap, contractMinutes, dayMonth, DEFAULT_PRESETS, fmtMin, parisParts, isDate, orgSearchKey, isTime, mondayOf, shiftMinutes, shortDay, today, weekDays, weekLabel, weekState, type Preset,
} from '@/lib/util';

export const dynamic = 'force-dynamic';

// Qui gère, et quoi : le responsable voit tout ; un manager ne voit que les postes qu'on lui a confiés (et lui-même).
// access : l'accès du compte de direction (administrateur du groupe, direction, RH, comptabilité) ; null pour un manager d'équipe.
type Ctx = { u: User; org: string; owner: boolean; all: boolean; postes: string[]; housekeeping: boolean; access: Access | null };

async function manager(): Promise<Ctx> {
  const u = await currentUser();
  if (!u || !isBoss(u)) throw new AuthError('Connectez-vous avec un compte responsable ou manager.');
  const access = accessOf(u);
  // « owner » : la direction (administrateur du groupe ou direction de l'établissement). La RH et la comptabilité voient toute l'équipe,
  // mais seulement pour ce que leur accès permet (voir gate).
  const owner = access === 'admin' || access === 'director';
  const postes = u.role === 'manager' ? [] : (u.lead_postes || []).map(normPoste).filter(Boolean);
  const all = u.role === 'manager' || postes.length === 0;
  const o = await one<{ housekeeping_poste: string; kind: string; floor_postes: string; kitchen_postes: string }>(
    'select housekeeping_poste, kind, floor_postes, kitchen_postes from orgs where id = $1', [u.org_id]);
  // Hôtel : l'effectif concerne les étages. Restaurant, café, commerce : la salle et la cuisine.
  const effPostes = activityOf(o?.kind).mode === 'rooms' ? splitPostes(o?.housekeeping_poste) : [...splitPostes(o?.floor_postes), ...splitPostes(o?.kitchen_postes)];
  return { u, org: u.org_id, owner, all, postes, housekeeping: all || effPostes.some((p) => postes.includes(normPoste(p))), access };
}

// Ce que la RH et la comptabilité peuvent ouvrir et faire ; tout le reste est réservé à la direction et aux managers d'équipe.
const ONLY: Record<'rh' | 'accountant', { views: string[]; actions: string[] }> = {
  rh: {
    views: ['week', 'month', 'team', 'pending', 'hours', 'activity', 'orgs', 'report', 'reports', 'closure', 'payroll'],
    actions: ['employee-add', 'employee-update', 'employee-checked', 'employee-reset', 'employee-remove', 'request-accept', 'request-refuse',
      'team-link', 'absence-set', 'absence-decide', 'cp-base-set', 'postes-bulk', 'org-switch', 'payroll-ids-save'],
  },
  accountant: {
    views: ['week', 'month', 'pending', 'hours', 'pilotage', 'orgs', 'report', 'reports', 'closure', 'group', 'payroll'],
    actions: ['hours-validate', 'month-close', 'revenue', 'counter-reset', 'org-switch', 'payroll-codes-save', 'payroll-ids-save'],
  },
};
function gate(c: Ctx, kind: 'views' | 'actions', name: string) {
  if (c.access !== 'rh' && c.access !== 'accountant') return;
  if (!ONLY[c.access][kind].includes(name)) throw new UserError(`Votre accès (${ACCESS_LABEL[c.access]}) ne permet pas ça. Demandez à la direction.`);
}
const direction = (c: Ctx) => { if (c.u.role !== 'manager') throw new UserError('Réservé à la direction.'); };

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

// Les établissements qu'un compte de direction peut ouvrir : celui ouvert, et ceux de son groupe.
async function orgIdsOf(c: Ctx) {
  const rows = await q<{ org_id: string }>('select org_id from org_access where user_id = $1', [c.u.id]);
  return [...new Set([c.org, ...rows.map((r) => r.org_id)])];
}

async function allowedIds(c: Ctx) {
  const rows = await q<{ id: string; poste: string }>(
    `select id, poste from users where org_id = $1 and role = 'employee' and active`, [c.org]);
  return rows.filter((r) => sees(c, r)).map((r) => r.id);
}

// Historique des changements (Pilotage) : qui a fait quoi, pour qui. Une écriture manquée ne bloque jamais l'action elle-même.
async function audit(c: Ctx, e: { type: string; summary: string; target?: string | null; day?: string | null; before?: string; after?: string }) {
  await q(`insert into planning_audit(org_id, actor_id, target_user_id, event_type, event_day, summary, before_value, after_value)
           values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [c.org, c.u.id, e.target ?? null, e.type, e.day ?? null, e.summary.slice(0, 200), (e.before || '').slice(0, 2000), (e.after || '').slice(0, 2000)]).catch(() => 0);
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
    `select id, name, poste, contract, mission_start, mission_end, weekly_hours, minor, hire_date, skills
       from users
      where org_id = $1 and role = 'employee' and active
        and not (contract = 'interim' and (mission_end < $2 or mission_start > $3))
        -- Une recrue n'apparaît qu'à partir de la semaine où elle commence (ou si elle a déjà un horaire cette semaine-là).
        and (hire_date is null or hire_date <= $3
             or exists (select 1 from shifts s where s.user_id = users.id and s.day between $2 and $3 and (s.d_on or s.p_on)))
      order by poste, name`, [orgId, start, end]);
}

async function weekView(c: Ctx, start: string) {
  const orgId = c.org;
  const end = addDays(start, 6);
  // Un horaire « Retiré » puis remis à la main avant cette correction : on fusionne les deux pour ne garder qu'une case.
  await q(
    `with pairs as (
       select distinct on (g.id) g.id as gone, n.id as fresh, n.d_start, n.d_end, n.d_label
         from shifts g join shifts n on n.org_id = g.org_id and n.user_id = g.user_id and n.day = g.day
        where g.org_id = $1 and g.day between $2 and $3 and not g.d_on and g.p_on and n.d_on and not n.p_on
        order by g.id, (n.d_start = g.p_start and n.d_end = g.p_end) desc, n.d_start
     ), uniq as (select distinct on (fresh) * from pairs order by fresh, gone),
     up as (update shifts s set d_on = true, d_start = u.d_start, d_end = u.d_end, d_label = u.d_label, updated_at = now()
              from uniq u where s.id = u.gone returning u.fresh)
     delete from shifts where id in (select fresh from up)`, [orgId, start, end]);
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
  const absRows = await q<{ user_id: string; day: string; code: string }>(
    'select user_id, day, code from absences where org_id = $1 and day between $2 and $3', [orgId, start, end]);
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
    absences: absRows.filter((r) => mine.has(r.user_id)),
    canImport: c.all && can.plan(c.access),
    can: { plan: can.plan(c.access), team: can.team(c.access) },
    closed: (await q<{ month: string }>(`select month from month_closures where org_id = $1 and status = 'closed' and month = any($2::text[])`, [orgId, [...new Set([start.slice(0, 7), end.slice(0, 7)])]])).map((r) => r.month),
    shortages: shortagesOf((await demandOf(c, start)).staffing),
    absRequests: await absRequestsOf(c),
    // Les indisponibilités de la semaine, jour par jour, et les échanges d'horaires à valider.
    unavail: await (async () => {
      const list = await unavailOf(c.org);
      return [...mine].flatMap((id) => weekDays(start).flatMap((day) => unavailOn(list, id, day).map((x) => ({ user_id: id, day, text: unavailText(x), whole: !x.t_start }))));
    })(),
    swaps: await swapsOf(c),
    missions: await missionsOf(c),
  };
}

// Les missions d'extras à venir (et celles pourvues depuis peu), avec les personnes qui se sont proposées.
async function missionsOf(c: Ctx) {
  const ms = await q<any>(`select m.id, m.day, m.t_start, m.t_end, m.poste, m.places, m.note, m.status, m.urgent, m.replaces_shift, m.invited, r.name as replaces_name
                             from missions m left join users r on r.id = m.replaces_user
                            where m.org_id = $1 and m.day >= $2 and m.status in ('open', 'filled') order by m.day, m.t_start limit 40`, [c.org, today()]);
  if (!ms.length) return [];
  const apps = await q<any>(`select a.mission_id, a.user_id, a.status, u.name, u.poste, u.contract, u.weekly_hours from mission_applicants a join users u on u.id = a.user_id
                              where a.mission_id = any($1::uuid[]) and a.status <> 'withdrawn' and u.active order by a.created_at`, [ms.map((m) => m.id)]);
  return ms.filter((m) => m.poste === '*' || c.all || c.postes.includes(normPoste(m.poste))).map((m) => ({
    id: m.id, day: m.day, start: m.t_start, end: m.t_end, poste: m.poste, places: m.places, note: m.note, status: m.status,
    urgent: m.urgent, shiftId: m.replaces_shift, replaces: m.replaces_name, invited: (m.invited || []).length,
    applicants: apps.filter((a) => a.mission_id === m.id && sees(c, { id: a.user_id, poste: a.poste }))
      .map((a) => ({ userId: a.user_id, name: a.name, poste: a.poste, status: a.status, extra: Number(a.weekly_hours) === 0 })),
  }));
}

const unavailOf = (orgId: string) => q<Unavail>('select id, user_id, weekday, day, t_start, t_end, note from unavailability where org_id = $1', [orgId]);

// Les échanges d'horaires pris par un collègue, à valider (ceux des personnes qu'on gère, des deux côtés).
async function swapsOf(c: Ctx) {
  const rows = await q<any>(
    `select w.id, w.day, w.t_start, w.t_end, w.note, w.from_user, w.to_user, f.name as from_name, f.poste as from_poste, t.name as to_name, t.poste as to_poste
       from shift_swaps w join users f on f.id = w.from_user join users t on t.id = w.to_user
      where w.org_id = $1 and w.status = 'taken' and w.day >= $2 order by w.day, w.t_start`, [c.org, today()]);
  return rows.filter((r) => sees(c, { id: r.from_user, poste: r.from_poste }) && sees(c, { id: r.to_user, poste: r.to_poste }) && r.from_user !== c.u.id && r.to_user !== c.u.id)
    .map((r) => ({ id: r.id, day: r.day, start: r.t_start, end: r.t_end, note: r.note, from: r.from_name, to: r.to_name, poste: r.from_poste }));
}

// Les demandes d'absence en attente des personnes qu'on gère (sa propre demande va à la direction).
async function absRequestsOf(c: Ctx) {
  const rows = await q<any>(
    `select r.id, r.user_id, r.code, r.day_from, r.day_to, r.note, r.created_at, u.name, u.poste, u.is_lead,
            (select count(*)::int from shifts s where s.user_id = r.user_id and s.day between r.day_from and r.day_to and s.d_on) as planned
       from absence_requests r join users u on u.id = r.user_id
      where r.org_id = $1 and r.status = 'pending' and u.active order by r.day_from, r.created_at`, [c.org]);
  const shown = rows.filter((r) => sees(c, { id: r.user_id, poste: r.poste }) && (c.owner || (r.user_id !== c.u.id && !r.is_lead)));
  const leaves = shown.some((r) => r.code === 'CP') ? await leavesOf(c.org, shown.map((r) => r.user_id)) : new Map();
  return shown.map((r) => ({ id: r.id, userId: r.user_id, name: r.name, poste: r.poste, code: r.code, label: absLabel(r.code), from: r.day_from, to: r.day_to, days: dayCount(r.day_from, r.day_to),
    ouvrables: daysBetween(r.day_from, r.day_to).filter(ouvrable).length, note: r.note, planned: r.planned, createdAt: r.created_at, leave: r.code === 'CP' ? leaves.get(r.user_id) || null : null }));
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
  if (!can.costs(c.access)) throw new UserError('Les coûts sont réservés à la direction et à la comptabilité.');
  const orgId = c.org, end = addDays(start, 6), days = weekDays(start);
  const [people, shifts, rev, org] = await Promise.all([
    q<any>(`select id, name, poste, is_lead, hourly_cost from users where org_id = $1 and role = 'employee' and active order by name`, [orgId]),
    q<{ user_id: string; day: string; d_start: string; d_end: string }>(
      'select user_id, day, d_start, d_end from shifts where org_id = $1 and day between $2 and $3 and d_on', [orgId, start, end]),
    q<{ day: string; forecast: string | null; actual: string | null }>('select day, forecast, actual from revenue where org_id = $1 and day between $2 and $3', [orgId, start, end]),
    one<{ ratio_target: string | null; kind: string; services: Service[] | null; min_rules: unknown }>('select ratio_target, kind, services, min_rules from orgs where id = $1', [orgId]),
  ]);
  const act = activityOf(org!.kind);
  const services: Service[] = Array.isArray(org!.services) && org!.services.length ? org!.services : defaultServices(act.mode, act.unit);
  const mins = cleanMins(org!.min_rules, services.map((v) => v.id));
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
    // Encadrement en même temps : les moments où plusieurs cadres sont au planning ensemble (au moins 1 h).
    const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const lead = ds.filter((s) => isEncadrant(byId.get(s.user_id) || {}))
      .map((s) => { const a = toMin(s.d_start); return { uid: s.user_id, a, b: a + shiftMinutes(s.d_start, s.d_end) }; });
    const cuts = [...new Set(lead.flatMap((x) => [x.a, x.b]))].sort((x, y) => x - y);
    const groups: { from: number; to: number; ids: string[] }[] = [];
    for (let i = 0; i + 1 < cuts.length; i++) {
      const ids = [...new Set(lead.filter((x) => x.a <= cuts[i] && x.b >= cuts[i + 1]).map((x) => x.uid))].sort();
      if (ids.length < 2) continue;
      const last = groups[groups.length - 1];
      if (last && last.to === cuts[i] && last.ids.join() === ids.join()) last.to = cuts[i + 1];
      else groups.push({ from: cuts[i], to: cuts[i + 1], ids });
    }
    const overlaps = groups.filter((g) => g.to - g.from >= 60).map((g) => {
      const ks = g.ids.map((id) => cost.get(id));
      // « Demandé » : vos minimums prévoient déjà autant de cadres de chaque poste sur ce service.
      const span = { start: hhmm(g.from), end: hhmm(g.to) };
      const wanted = services.some((svc) => covers(span, svc) && g.ids.every((id) => {
        const poste = byId.get(id).poste || '';
        const same = g.ids.filter((x) => samePoste(byId.get(x).poste || '', poste)).length;
        return (mins.find((m) => m.service === svc.id && samePoste(m.poste, poste))?.n ?? 0) >= same;
      }));
      return {
        names: g.ids.map((id) => byId.get(id).name), from: hhmm(g.from), to: hhmm(g.to), minutes: g.to - g.from, wanted,
        service: services.find((svc) => covers(span, svc))?.label || null,
        cost: ks.some((k) => k == null) ? null : money(((g.to - g.from) / 60) * ks.reduce((a: number, k) => a + (k as number), 0)),
      };
    });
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
            (password_hash is not null) as activated, is_lead, lead_postes, hourly_cost, minor, hire_date, dpae_at, dpae_ref, onboarding, self_added_at, checked, skills, payroll_id,
            (select count(*)::int from documents d where d.user_id = users.id) as docs,
            (select status from contracts k where k.user_id = users.id and k.status <> 'cancelled' order by k.created_at desc limit 1) as contract_status
       from users where org_id = $1 and role = 'employee' and active order by name`, [c.org]);
  const leaves = await leavesOf(c.org);
  // Le coût horaire et le dossier d'embauche sont réservés à la direction et à la RH.
  const full = c.owner || c.access === 'rh';
  return rows.filter((r) => sees(c, r)).map((r) => ({ ...(full ? r : { ...r, hourly_cost: undefined, dpae_at: undefined, dpae_ref: undefined, onboarding: undefined, docs: undefined, contract_status: undefined }), leave: leaves.get(r.id) || null }));
}

// Le solde de congés payés de chaque salarié (pas les intérimaires : leurs congés sont payés par l'agence).
async function leavesOf(orgId: string, ids?: string[]) {
  const people = await q<any>(`select id, cp_base, cp_base_at, hire_date, created_at::date as created from users
                                where org_id = $1 and role = 'employee' and active and contract <> 'interim' ${ids ? 'and id = any($2::uuid[])' : ''}`, ids ? [orgId, ids] : [orgId]);
  const abs = await q<{ user_id: string; day: string; code: string }>(
    `select user_id, day, code from absences where org_id = $1 and code in ('CP', 'AM', 'CSS') ${ids ? 'and user_id = any($2::uuid[])' : ''}`, ids ? [orgId, ids] : [orgId]);
  return new Map(people.map((p) => [p.id, leaveOf({ base: p.cp_base == null ? null : Number(p.cp_base), baseAt: p.cp_base_at, start: p.hire_date || p.created }, abs.filter((a) => a.user_id === p.id))]));
}

/** Reprendre ce que dit le planning : les horaires habituels (pour « Ajouter un horaire ») et les services (Matin, Soir…). */
async function learnFromPlanning(orgId: string, from: string, to: string, opt: { services: boolean }) {
  const o = await one<any>('select kind, services, presets from orgs where id = $1', [orgId]);
  const act = activityOf(o.kind);
  const rows = await q<{ user_id: string; day: string; d_start: string; d_end: string; poste: string }>(
    `select s.user_id, s.day, s.d_start, s.d_end, u.poste from shifts s join users u on u.id = s.user_id
      where s.org_id = $1 and s.day between $2 and $3 and s.d_on and u.active and u.role = 'employee'`, [orgId, from, to]);
  if (!rows.length) return { services: false, presets: false };
  const out = { services: false, presets: false };

  // Les horaires habituels deviennent les boutons « Ajouter un horaire » (si ce sont encore ceux proposés au départ).
  const freq = new Map<string, number>();
  for (const r of rows) freq.set(`${r.d_start}-${r.d_end}`, (freq.get(`${r.d_start}-${r.d_end}`) || 0) + 1);
  const top = [...freq.entries()].filter(([, n]) => n >= 2).sort((x, y) => y[1] - x[1]).slice(0, 8)
    .map(([k]) => { const [st, en] = k.split('-'); return { label: labelFor(st, [], en), start: st, end: en }; })
    .sort((x, y) => x.start.localeCompare(y.start));
  const cur: Preset[] = Array.isArray(o.presets) ? o.presets : [];
  const key = (l: Preset[]) => l.map((x) => `${x.label}|${x.start}|${x.end}`).join(',');
  const isDefault = !cur.length || key(cur) === key(DEFAULT_PRESETS);
  if (top.length) {
    const merged = isDefault ? top : [...cur, ...top.filter((t) => !cur.some((x) => x.start === t.start && x.end === t.end))].slice(0, 10);
    if (key(merged) !== key(cur)) { await q('update orgs set presets = $1 where id = $2', [JSON.stringify(merged), orgId]); out.presets = true; }
  }

  let services: Service[] = Array.isArray(o.services) && o.services.length ? o.services : defaultServices(act.mode, act.unit);
  if (opt.services) {
    const derived = servicesFrom(rows.map((r) => ({ start: r.d_start, end: r.d_end })), act.mode, act.unit);
    if (derived.length) {
      services = derived;
      await q('update orgs set services = $1 where id = $2', [JSON.stringify(services), orgId]);
      out.services = true;
    }
  } else if (!o.services) await q('update orgs set services = $1 where id = $2 and services is null', [JSON.stringify(services), orgId]);

  return out;
}

// Ce que demande la semaine : les chambres (hôtel), les couverts et les paliers (restaurant, commerce), les minimums par poste.
async function demandOf(c: Ctx, start: string) {
  const orgId = c.org;
  const end = addDays(start, 6);
  const org = await one<any>(
    `select name, kind, min_depart, min_recouche, work_minutes, housekeeping_poste, services, cover_rules, min_rules from orgs where id = $1`, [orgId]);
  const act = activityOf(org.kind);
  // Hôtel : combien de personnes aux étages, d'après les départs et les recouches de chaque jour.
  const roomDays = act.mode !== 'rooms' ? [] : await (async () => {
    const occ = await q<{ day: string; departs: number; recouches: number }>(
      'select day, departs, recouches from occupancy where org_id = $1 and day between $2 and $3', [orgId, start, end]);
    return weekDays(start).map((day) => {
      const o = occ.find((x) => x.day === day);
      const departs = o?.departs ?? 0, recouches = o?.recouches ?? 0;
      const minutes = departs * org.min_depart + recouches * org.min_recouche;
      const raw = minutes / org.work_minutes;
      return { day, departs, recouches, minutes, raw, need: minutes ? Math.ceil(raw - 1e-9) : 0, entered: !!o };
    });
  })();
  // Restaurant, café, commerce : les couverts réservés de chaque service, et les paliers de chaque poste.
  const coverInfo = act.mode !== 'covers' ? null : {
    rules: (Array.isArray(org.cover_rules) ? org.cover_rules : []) as CoverRule[],
    byDay: Object.fromEntries(weekDays(start).map((d) => [d, {} as Record<string, number>])),
  };
  if (coverInfo) for (const r of await q<{ day: string; service: string; n: number }>(
    'select day, service, n from service_covers where org_id = $1 and day between $2 and $3', [orgId, start, end])) if (coverInfo.byDay[r.day]) coverInfo.byDay[r.day][r.service] = r.n;
  const staffing = await staffingView(c, start, org, act, roomDays, coverInfo);
  return { org, act, roomDays, coverInfo, staffing };
}

/** Les manques de la semaine, jour par jour : ce qui s'affiche dans Effectif et sous chaque jour du planning. */
function shortagesOf(st: Awaited<ReturnType<typeof staffingView>>) {
  // Une semaine où personne n'est encore au planning : rien à signaler, le planning n'est pas commencé.
  if (!st.days.some((d) => d.services.some((v) => v.staff > 0))) return [];
  return st.days.map((d) => ({
    day: d.day,
    items: d.services.flatMap((v) => v.rows.filter((r) => r.gap > 0)
      .map((r) => ({ service: v.label, poste: r.poste, postes: r.postes, gap: r.gap, planned: r.planned, want: r.want, reason: r.reason, free: r.free }))),
  })).filter((d) => d.items.length);
}

// Peut-on donner cet horaire à cette personne ? Une raison en clair si non (absente, indisponible, repos trop court…).
// Sert au planning automatique et au remplacement d'urgence. « hours » : refuser aussi ce qui dépasse le contrat de la semaine.
type Why = { key: string; text: string } | null;
const WHY_PLURAL: Record<string, [string, string]> = {
  start: ['pas encore arrivée ou hors mission', 'pas encore arrivées ou hors mission'], absent: ['absente', 'absentes'], unavail: ['indisponible', 'indisponibles'],
  minor: ['mineure (pas de nuit)', 'mineures (pas de nuit)'], same: ['travaille déjà ce jour-là', 'travaillent déjà ce jour-là'],
  rest: ['n’aurait pas ses 11 h de repos', 'n’auraient pas leurs 11 h de repos'], six: ['a déjà 6 jours cette semaine', 'ont déjà 6 jours cette semaine'],
  hours: ['a déjà ses heures de contrat', 'ont déjà leurs heures de contrat'],
};
async function checkerFor(c: Ctx, from: string, to: string) {
  const a = addDays(mondayOf(from), -1), z = addDays(mondayOf(to), 7);
  const plan = await q<{ user_id: string; day: string; d_start: string; d_end: string }>(
    'select user_id, day, d_start, d_end from shifts where org_id = $1 and day between $2 and $3 and d_on', [c.org, a, z]);
  const absent = new Map((await q<{ user_id: string; day: string; code: string }>('select user_id, day, code from absences where org_id = $1 and day between $2 and $3', [c.org, a, z]))
    .map((r) => [`${r.user_id}|${r.day}`, r.code]));
  const unavail = await unavailOf(c.org);
  const span = (x: string, y: string) => { const s0 = toMin(x); let s1 = toMin(y); if (s1 <= s0) s1 += 1440; return [s0, s1] as const; };
  const weekMin = (id: string, day: string) => { const w = mondayOf(day), e = addDays(w, 6); return plan.filter((x) => x.user_id === id && x.day >= w && x.day <= e).reduce((t, x) => t + shiftMinutes(x.d_start, x.d_end), 0); };
  const contractOf = (e: any, day: string) => contractMinutes(Number(e.weekly_hours), mondayOf(day), e.contract === 'interim' ? e.mission_start : null, e.contract === 'interim' ? e.mission_end : null);
  const left = (e: any, day: string) => contractOf(e, day) - weekMin(e.id, day);
  function why(e: any, day: string, st: string, en: string, opt: { hours: boolean }): Why {
    if (e.hire_date && day < e.hire_date) return { key: 'start', text: `débute le ${dayMonth(e.hire_date)}` };
    if (e.contract === 'interim' && (day < e.mission_start || day > e.mission_end)) return { key: 'start', text: 'hors de sa mission d’intérim' };
    const abs = absent.get(`${e.id}|${day}`);
    if (abs) return { key: 'absent', text: `absent ce jour-là (${absLabel(abs).toLowerCase()})` };
    const un = clashOf(unavail, e.id, day, st, en);
    if (un) return { key: 'unavail', text: `a dit ne pas être disponible ${unavailText(un)}` };
    const [s0, s1] = span(st, en);
    if (e.minor && (s1 > 22 * 60 || s0 < 6 * 60)) return { key: 'minor', text: 'moins de 18 ans : pas de travail de nuit' };
    const mine = plan.filter((x) => x.user_id === e.id);
    const same = mine.find((x) => x.day === day);
    if (same) return { key: 'same', text: `travaille déjà ce jour-là (${same.d_start}–${same.d_end})` };
    const rest = e.minor ? 12 * 60 : 11 * 60;
    const prev = mine.find((x) => x.day === addDays(day, -1) && s0 + 1440 - span(x.d_start, x.d_end)[1] < rest);
    if (prev) return { key: 'rest', text: `moins de ${rest / 60} h de repos après son service de la veille (fini à ${prev.d_end})` };
    const next = mine.find((x) => x.day === addDays(day, 1) && span(x.d_start, x.d_end)[0] + 1440 - s1 < rest);
    if (next) return { key: 'rest', text: `moins de ${rest / 60} h de repos avant son service du lendemain (à ${next.d_start})` };
    const w = mondayOf(day);
    if (new Set(mine.filter((x) => x.day >= w && x.day <= addDays(w, 6)).map((x) => x.day)).size >= 6) return { key: 'six', text: 'a déjà 6 jours de travail cette semaine' };
    if (opt.hours) {
      const l = left(e, day);
      if (shiftMinutes(st, en) > l) return { key: 'hours', text: l > 0 ? `il ne lui reste que ${fmtMin(l)} sur son contrat cette semaine` : 'a déjà toutes ses heures de contrat cette semaine' };
    }
    return null;
  }
  return { why, left, contractOf, add: (user_id: string, day: string, d_start: string, d_end: string) => plan.push({ user_id, day, d_start, d_end }) };
}

/** « 12 personnes peuvent tenir ce poste : 8 travaillent déjà ce jour-là, 2 absentes… » */
function whySummary(n: number, reasons: string[], poste: string) {
  if (!n) return `Personne dans l’équipe n’a le poste « ${poste} » ni ne sait le tenir (compétences, dans Équipe).`;
  const count = new Map<string, number>();
  for (const k of reasons) count.set(k, (count.get(k) || 0) + 1);
  const parts = [...count].sort((x, y) => y[1] - x[1]).map(([k, m]) => `${m} ${WHY_PLURAL[k]?.[m > 1 ? 1 : 0] || k}`);
  return `${n} ${n > 1 ? 'personnes peuvent' : 'personne peut'} tenir ce poste : ${parts.join(', ')}.`;
}

// Planning proposé : pour chaque manque (chambres, couverts, minimums), les personnes du poste (puis celles qui savent le tenir)
// libres, reposées, disponibles et encore dans leurs heures de contrat, en commençant par celles qui en ont le moins.
// Chaque choix dit pourquoi ; chaque manque restant dit ce qui bloque. Rien n'est publié.
async function autoPlan(c: Ctx, start: string) {
  const { staffing } = await demandOf(c, start);
  const end = addDays(start, 6);
  const services: Service[] = staffing.services;
  const people = (await activeEmployees(c.org, start, end)).filter((e: any) => sees(c, e) && Number(e.weekly_hours) > 0);
  const hist = await q<{ d_start: string; d_end: string; poste: string }>(
    `select s.d_start, s.d_end, u.poste from shifts s join users u on u.id = s.user_id where s.org_id = $1 and s.day between $2 and $3 and s.d_on`, [c.org, addDays(start, -28), end]);
  const presets: Preset[] = (await one<{ presets: Preset[] }>('select presets from orgs where id = $1', [c.org]))?.presets || [];
  const chk = await checkerFor(c, start, end);
  // L'horaire habituel de ce poste à ce service (les 4 dernières semaines), sinon un horaire type, sinon le début du service + 7 h 30.
  const timesFor = (postes: string[], svc: Service): [string, string] => {
    const freq = new Map<string, number>();
    for (const h of hist) if (postes.some((p) => samePoste(p, h.poste || '')) && covers({ start: h.d_start, end: h.d_end }, svc, services)) freq.set(`${h.d_start}|${h.d_end}`, (freq.get(`${h.d_start}|${h.d_end}`) || 0) + 1);
    const best = [...freq].sort((x, y) => y[1] - x[1])[0];
    if (best) return best[0].split('|') as [string, string];
    const p = presets.find((x) => covers({ start: x.start, end: x.end }, svc, services));
    if (p) return [p.start, p.end];
    const a = toMin(svc.start); let b = toMin(svc.end); if (b <= a) b += 1440;
    const e = Math.min(b, a + 450) % 1440;
    return [svc.start, `${String(Math.floor(e / 60)).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}`];
  };
  const proposals: { userId: string; name: string; poste: string; day: string; service: string; start: string; end: string; label: string; why: string }[] = [];
  const missing: { day: string; service: string; poste: string; gap: number; need: string; why: string }[] = [];
  for (const d of staffing.days) for (const v of d.services) for (const r of v.rows.filter((x: any) => x.gap > 0)) {
    const svc = services.find((x) => x.id === v.id)!;
    const [st, en] = timesFor(r.postes, svc);
    let need = r.gap;
    const main = (e: any) => r.postes.some((p: string) => mainPoste(e, p));
    const cands = people.filter((e: any) => r.postes.some((p: string) => canDo(e, p)))
      .sort((a: any, b: any) => Number(main(b)) - Number(main(a)) || chk.left(b, d.day) - chk.left(a, d.day));
    const reasons: string[] = [];
    for (const e of cands as any[]) {
      if (!need) break;
      const no = chk.why(e, d.day, st, en, { hours: true });
      if (no) { reasons.push(no.key); continue; }
      const rest = chk.left(e, d.day) - shiftMinutes(st, en);
      chk.add(e.id, d.day, st, en);
      const skill = !main(e) ? (e.skills || []).find((k: string) => r.postes.some((p: string) => samePoste(p, k))) : null;
      proposals.push({
        userId: e.id, name: e.name, poste: r.poste, day: d.day, service: v.label, start: st, end: en, label: v.label,
        why: `${skill ? `sait aussi tenir « ${skill} » (compétence)` : `poste ${e.poste}`} · libre ce jour-là, repos respecté, disponible · il lui restera ${fmtMin(Math.max(0, rest))} sur ses ${fmtMin(chk.contractOf(e, d.day))} de la semaine`,
      });
      need--;
    }
    if (need) missing.push({ day: d.day, service: v.label, poste: r.poste, gap: need, need: r.reason || '', why: whySummary(cands.length, reasons, r.poste) });
  }
  return { proposals, missing };
}

async function effectifView(c: Ctx, start: string) {
  const { org, act, roomDays, coverInfo, staffing } = await demandOf(c, start);
  const base = { activity: act, start, label: weekLabel(start), staffing, shortages: shortagesOf(staffing) };
  if (act.mode !== 'rooms' || !c.housekeeping) return {
    ...base, rooms: null,
    covers: coverInfo && act.covers ? { ...act.covers, rules: coverInfo.rules, byDay: coverInfo.byDay, canEditRules: c.all } : null,
  };

  const hk = staffing.housekeeping;
  const days = roomDays.map((d) => {
    const v = hk?.byDay[d.day];
    return { ...d, planned: v?.planned ?? 0, names: v?.names ?? [], gap: Math.max(0, d.need - (v?.planned ?? 0)), service: v?.service ?? null, free: v?.free ?? [] };
  });
  const gap = days.reduce((a, d) => a + d.gap, 0);
  const interims = await q(
    `select name, poste, mission_start, mission_end from users
      where org_id = $1 and role = 'employee' and active and contract = 'interim' and mission_end >= $2
      order by mission_start`, [c.org, start]);
  return {
    ...base,
    rooms: { mode: 'rooms', org, days, gap, interimsNeeded: Math.ceil(gap / 5), interims, filled: roomDays.some((d) => d.entered) },
  };
}

// Par service et par poste : qui est prévu au planning, et combien il en faudrait
// d'après les chambres (hôtel), les couverts et les paliers (restaurant, commerce) ou le minimum fixé par la direction.
async function staffingView(c: Ctx, start: string, org: any, act: ReturnType<typeof activityOf>, roomDays: { day: string; need: number; minutes: number }[] = [],
  coverInfo: { rules: CoverRule[]; byDay: Record<string, Record<string, number>> } | null = null) {
  const orgId = c.org, end = addDays(start, 6);
  const services: Service[] = Array.isArray(org.services) && org.services.length ? org.services : defaultServices(act.mode, act.unit);
  const mins = cleanMins(org.min_rules, services.map((v) => v.id));
  const [people, shifts] = await Promise.all([
    activeEmployees(orgId, start, end),
    q<{ user_id: string; day: string; d_start: string; d_end: string }>(
      'select user_id, day, d_start, d_end from shifts where org_id = $1 and day between $2 and $3 and d_on', [orgId, addDays(start, -1), addDays(end, 1)]),
  ]);
  const absent = new Set((await q<{ user_id: string; day: string }>(
    'select user_id, day from absences where org_id = $1 and day between $2 and $3', [orgId, start, end])).map((r) => `${r.user_id}|${r.day}`));
  const unavail = await unavailOf(orgId);
  // Hôtel : les postes suivis pour les chambres (« Femme de chambre, Valet de chambre ») comptent ensemble, sur une seule ligne.
  const hkList = act.mode === 'rooms' ? splitPostes(org.housekeeping_poste) : [];
  const hkPoste: string | null = hkList.length ? hkList.join(' / ') : null;
  const groupOf = (p: string) => (hkPoste && hkList.some((h) => samePoste(h, p)) ? hkPoste : p);
  const same = (a: string, b: string) => samePoste(groupOf(a), groupOf(b));
  const postesOf = (p: string) => (p === hkPoste ? hkList : [p]);
  const mine = (p: string) => c.all || postesOf(groupOf(p)).some((x) => c.postes.includes(normPoste(x)));
  const ruleOf = (p: string) => coverInfo?.rules.find((r) => same(r.poste, p));
  const unit = act.covers?.unit || 'couverts';
  // Un poste qui a des paliers et des couverts tapés cette semaine, ou un minimum, a sa ligne, même sans personne pour l'instant.
  const rulePostes = coverInfo ? coverInfo.rules.filter((r) => Object.values(coverInfo.byDay).some((m) => Object.values(m).some((n) => (stepFor(r, n) ?? 0) > 0))).map((r) => r.poste) : [];
  const postes = sortPostes([...people.map((e: any) => groupOf(e.poste || '')), ...(hkPoste && roomDays.some((d) => d.minutes) ? [hkPoste] : []), ...rulePostes.map(groupOf), ...mins.map((m) => groupOf(m.poste))]).filter(mine);
  const first = (n: string) => n.split(' ')[0];
  const span = (a: string, b: string) => { const x = toMin(a); let y = toMin(b); if (y <= x) y += 1440; return [x, y] as const; };
  // Libre et reposé : pas d'horaire ce jour-là, 11 h de repos avant et après le service (12 h pour un mineur), pas de nuit pour un mineur.
  const restedFor = (e: any, day: string, svc: Service) => {
    const [s0, s1] = span(svc.start, svc.end);
    if (e.minor && (s1 > 22 * 60 || s0 < 6 * 60)) return false;
    if (clashOf(unavail, e.id, day, svc.start, svc.end)) return false;
    const rest = e.minor ? 12 * 60 : 11 * 60;
    const mineShifts = shifts.filter((x) => x.user_id === e.id);
    if (mineShifts.some((x) => x.day === day)) return false;
    const prev = mineShifts.filter((x) => x.day === addDays(day, -1)).map((x) => span(x.d_start, x.d_end)[1] - 1440);
    const next = mineShifts.filter((x) => x.day === addDays(day, 1)).map((x) => span(x.d_start, x.d_end)[0] + 1440);
    return (!prev.length || s0 - Math.max(...prev) >= rest) && (!next.length || Math.min(...next) - s1 >= rest);
  };
  const hkByDay: Record<string, { planned: number; names: string[]; service: string; free: string[]; need: number }> = {};
  const days = weekDays(start).map((day) => {
    // Présents ce jour-là : un intérimaire pendant sa mission, un nouveau à partir de sa date d'embauche.
    // Absent ce jour-là (congé, maladie…) : jamais proposé comme « libre ».
    const present = people.filter((e: any) => (e.contract !== 'interim' || (e.mission_start <= day && e.mission_end >= day)) && (!e.hire_date || e.hire_date <= day) && !absent.has(`${e.id}|${day}`));
    // Tous ceux qui sont au planning comptent, même avant leur date d'embauche (le planning signale ce cas à part).
    const whoOf = (svc: Service, p: string) => people.filter((e: any) => same(e.poste || '', p)
      && shifts.some((s) => s.user_id === e.id && s.day === day && covers({ start: s.d_start, end: s.d_end }, svc, services)));
    // Hôtel : le calcul des chambres vise le service où sont prévues la plupart des personnes des étages (le matin sinon).
    const room = roomDays.find((d) => d.day === day);
    const hkSvc = hkPoste && room && room.minutes
      ? ([...services].map((v) => ({ v, n: whoOf(v, hkPoste).length })).sort((x, y) => y.n - x.n).find((x) => x.n > 0)?.v
        || services.find((v) => covers({ start: '10:00', end: '11:00' }, v)) || services[0])
      : null;
    const svcs = services.map((svc) => {
      const rows = postes.map((p) => {
        const isHk = !!(hkSvc && hkSvc.id === svc.id && p === hkPoste);
        const who = whoOf(svc, p);
        const cv = coverInfo?.byDay[day]?.[svc.id];
        const suggest = isHk ? room!.need : cv != null ? stepFor(ruleOf(p), cv) : null;
        const min = mins.find((m) => m.service === svc.id && same(m.poste, p))?.n ?? 0;
        const want = Math.max(min, suggest ?? 0);
        const reason = !want ? null : suggest != null && suggest >= min
          ? (isHk ? `les chambres en demandent ${suggest}` : `${cv} ${unit} : il en faut ${suggest}`)
          : `votre minimum : ${min}`;
        const gap = Math.max(0, want - who.length);
        const free = gap ? present.filter((e: any) => same(e.poste || '', p) && restedFor(e, day, svc)).map((e: any) => first(e.name)) : [];
        if (isHk) hkByDay[day] = { planned: who.length, names: who.map((e: any) => first(e.name)), service: svc.label, free, need: suggest ?? 0 };
        return { poste: p, postes: postesOf(p), planned: who.length, names: who.map((e: any) => first(e.name)), suggest, min, want, reason, gap, svcId: svc.id, free };
      }).filter((r) => r.planned > 0 || r.want > 0);
      return { ...svc, rows, gap: rows.reduce((a, r) => a + r.gap, 0), staff: rows.reduce((a, r) => a + r.planned, 0) };
    });
    return { day, services: svcs, gap: svcs.reduce((a, s) => a + s.gap, 0) };
  });
  // Le récapitulatif : combien de personnes de chaque poste sont au planning chaque jour (quel que soit le service).
  const onDay = new Set(shifts.map((x) => `${x.user_id}|${x.day}`));
  const daily = postes.map((p) => ({
    poste: p, postes: postesOf(p),
    days: weekDays(start).map((day) => people.filter((e: any) => same(e.poste || '', p) && onDay.has(`${e.id}|${day}`)).length),
  })).filter((r) => r.days.some((n) => n > 0) || days.some((d) => d.services.some((v) => v.rows.some((x) => x.poste === r.poste && x.want > 0))));
  return {
    services, servicesCustom: Array.isArray(org.services) && org.services.length > 0, postes,
    days, gap: days.reduce((a, d) => a + d.gap, 0), daily,
    canEditServices: c.owner, allPostes: c.all,
    mins: mins.filter((m) => mine(m.poste)), canEditMins: c.all,
    housekeeping: hkPoste ? { poste: hkPoste, postes: hkList, byDay: hkByDay } : null,
  };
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
  // Heures validées par le responsable ; retards, oublis de badge et pointages sans horaire, d'après le planning publié.
  const vals = new Map((await q<any>(
    `select v.user_id, v.worked_min, v.validated_at, u.name as by_name from hours_validations v left join users u on u.id = v.validated_by
      where v.org_id = $1 and v.week_start = $2`, [orgId, start])).map((v) => [v.user_id, v]));
  const pub = await q<{ user_id: string; day: string; p_start: string; p_end: string }>(
    'select user_id, day, p_start, p_end from shifts where org_id = $1 and day between $2 and $3 and p_on order by p_start', [orgId, start, end]);
  const absent = new Set((await q<{ user_id: string; day: string }>('select user_id, day from absences where org_id = $1 and day between $2 and $3', [orgId, start, end])).map((r) => `${r.user_id}|${r.day}`));
  const nowT = toMin(parisParts().time);
  const issues: { userId: string; name: string; day: string; kind: string; text: string }[] = [];
  for (const e of employees as any[]) {
    const first = e.name.split(' ')[0];
    const list = sessions.get(e.id) || [];
    for (const day of weekDays(start).filter((x) => x <= t)) {
      if (absent.has(`${e.id}|${day}`)) continue;
      const planned = pub.filter((x) => x.user_id === e.id && x.day === day);
      const came = list.filter((x) => x.day === day);
      // Un horaire passé (fini depuis plus d'une heure) sans aucun pointage ce jour-là.
      const over = (x: { p_start: string; p_end: string }) => day < t || (toMin(x.p_end) > toMin(x.p_start) && toMin(x.p_end) + 60 <= nowT);
      if (planned.length && !came.length && planned.some(over))
        issues.push({ userId: e.id, name: e.name, day, kind: 'absent', text: `${first} : aucun pointage pour ${planned.map((x) => `${x.p_start}–${x.p_end}`).join(', ')}` });
      // Arrivée badgée plus de 5 minutes après le début prévu.
      if (planned.length && came.length) {
        const late = toMin(came[0].start) - toMin(planned[0].p_start);
        if (late > 5 && late < 240) issues.push({ userId: e.id, name: e.name, day, kind: 'late', text: `${first} : arrivée à ${came[0].start} pour ${planned[0].p_start} (${late} min de retard)` });
      }
      for (const x of came.filter((x) => x.missingEnd)) issues.push({ userId: e.id, name: e.name, day, kind: 'noend', text: `${first} : départ non badgé (arrivée à ${x.start})` });
      if (!planned.length && came.length) issues.push({ userId: e.id, name: e.name, day, kind: 'extra', text: `${first} : badgé sans horaire prévu (${came.map((x) => `${x.start}–${x.end || '…'}`).join(', ')})` });
    }
  }
  return {
    issues: issues.sort((a, b) => a.day.localeCompare(b.day)),
    canValidate: start <= t && c.access !== 'rh',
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
        validated: (() => { const v = vals.get(e.id); return v ? { at: v.validated_at, by: v.by_name, changed: v.worked_min !== workedMin } : null; })(),
      };
    }),
  };
}

// ——— Clôture du mois ———————————————————————————————————————————————————————————
const monthLabel = (m: string) => new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-15T12:00:00Z`));
const lastDayOf = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

/** Un mois clôturé ne change plus : horaires, absences, validations. Pour corriger, on le rouvre (avec un motif). */
async function assertOpen(c: Ctx, ...days: string[]) {
  const ms = [...new Set(days.filter(isDate).map((d) => d.slice(0, 7)))];
  if (!ms.length) return;
  const r = await one<{ month: string }>(`select month from month_closures where org_id = $1 and status = 'closed' and month = any($2::text[]) order by month limit 1`, [c.org, ms]);
  if (r) throw new UserError(`Le mois de ${monthLabel(r.month)} est clôturé : plus rien n’y change. Pour corriger, rouvrez-le dans Heures (avec un motif).`);
}

async function closureView(c: Ctx, month: string) {
  const first = `${month}-01`, last = lastDayOf(month), t = today();
  const days = daysBetween(first, last).length;
  const [st, people] = await Promise.all([
    one<any>(`select m.status, m.closed_at, m.reopened_at, m.reason, a.name as closed_by, b.name as reopened_by
                from month_closures m left join users a on a.id = m.closed_by left join users b on b.id = m.reopened_by
               where m.org_id = $1 and m.month = $2`, [c.org, month]),
    q<any>(`select id, name, poste, contract, weekly_hours, mission_start, mission_end from users where org_id = $1 and role = 'employee' and active order by name`, [c.org]),
  ]);
  const mine = people.filter((p) => sees(c, p));
  const ids = mine.map((p) => p.id);
  const byId = new Map(mine.map((p) => [p.id, p]));
  const first2 = (id: string) => (byId.get(id)?.name || '').split(' ')[0] || byId.get(id)?.name || '';
  const [sessions, pub, abs, pending, vals, dirty] = await Promise.all([
    sessionsFor(c.org, ids, first, days),
    q<{ user_id: string; day: string; p_start: string; p_end: string }>('select user_id, day, p_start, p_end from shifts where org_id = $1 and day between $2 and $3 and p_on and user_id = any($4::uuid[])', [c.org, first, last, ids]),
    q<{ user_id: string; day: string; code: string }>('select user_id, day, code from absences where org_id = $1 and day between $2 and $3 and user_id = any($4::uuid[])', [c.org, first, last, ids]),
    q<any>(`select r.user_id, r.code, r.day_from, r.day_to from absence_requests r where r.org_id = $1 and r.status = 'pending' and r.day_from <= $3 and r.day_to >= $2 and r.user_id = any($4::uuid[])`, [c.org, first, last, ids]),
    q<{ user_id: string; week_start: string }>('select user_id, week_start from hours_validations where org_id = $1 and week_start between $2 and $3', [c.org, addDays(mondayOf(first), 0), last]),
    q<{ user_id: string; day: string }>(`select user_id, day from shifts where org_id = $1 and day between $2 and $3 and user_id = any($4::uuid[])
        and (d_on is distinct from p_on or (d_on and (d_start is distinct from p_start or d_end is distinct from p_end)))`, [c.org, first, last, ids]),
  ]);
  const absent = new Set(abs.map((a) => `${a.user_id}|${a.day}`));
  const missingEnd: string[] = [], noClock: string[] = [], odd: string[] = [];
  for (const id of ids) {
    const list = (sessions.get(id) || []).filter((x) => x.day >= first && x.day <= last);
    for (const x of list) {
      if (x.missingEnd) missingEnd.push(`${shortDay(x.day)} · ${first2(id)} : départ non badgé (arrivée à ${x.start})`);
      else if (x.workMin > 12 * 60) odd.push(`${shortDay(x.day)} · ${first2(id)} : ${fmtMin(x.workMin)} badgées d’affilée`);
    }
    for (const sh of pub.filter((x) => x.user_id === id && x.day < t)) {
      if (absent.has(`${id}|${sh.day}`)) continue;
      if (!list.some((x) => x.day === sh.day)) noClock.push(`${shortDay(sh.day)} · ${first2(id)} : aucun pointage pour ${sh.p_start}–${sh.p_end}`);
    }
    for (const x of list) if (!pub.some((p) => p.user_id === id && p.day === x.day) && !x.missingEnd) odd.push(`${shortDay(x.day)} · ${first2(id)} : badgé sans horaire prévu (${x.start}–${x.end || '…'})`);
  }
  // Semaines à valider : celles qui se terminent dans le mois (comme l'export paie), pour les personnes qui ont badgé.
  const weeks: string[] = [];
  for (let w = mondayOf(first); addDays(w, 6) <= last; w = addDays(w, 7)) if (addDays(w, 6) >= first) weeks.push(w);
  const toValidate: string[] = [];
  let over = 0;
  for (const w of weeks) {
    const ws = await sessionsFor(c.org, ids, w);
    for (const id of ids) {
      const worked = (ws.get(id) || []).reduce((a, x) => a + x.workMin, 0);
      if (!worked) continue;
      const p = byId.get(id);
      over += Math.max(0, worked - contractMinutes(Number(p.weekly_hours), w, p.contract === 'interim' ? p.mission_start : null, p.contract === 'interim' ? p.mission_end : null));
      if (!vals.some((v) => v.user_id === id && v.week_start === w)) toValidate.push(`Semaine ${weekLabel(w)} · ${first2(id)}`);
    }
  }
  const absDays = new Map<string, number>();
  for (const a of abs) absDays.set(a.code, (absDays.get(a.code) || 0) + 1);
  const checks = [
    { key: 'noend', label: 'Départs non badgés', items: missingEnd, help: 'Fixez l’heure de départ avec la personne : sans elle, ces heures ne comptent pas.' },
    { key: 'noclock', label: 'Horaires prévus sans aucun pointage', items: noClock, help: 'Oubli de badge ou absence à marquer au planning (un jour d’absence marqué ne compte pas).' },
    { key: 'odd', label: 'Heures anormales', items: odd, help: 'Plus de 12 h d’affilée, ou badgé un jour sans horaire prévu.' },
    { key: 'pending', label: 'Demandes d’absence sans réponse', items: pending.map((r) => `${first2(r.user_id)} : ${absLabel(r.code)} ${rangeText(r.day_from, r.day_to)}`), help: 'Acceptez ou refusez-les dans le Planning.' },
    { key: 'validate', label: 'Heures pas encore validées', items: toValidate, help: 'Validez les semaines dans le tableau des heures.' },
    { key: 'dirty', label: 'Changements de planning pas publiés', items: [...new Set(dirty.map((x) => `${shortDay(x.day)} · ${first2(x.user_id)}`))], help: 'Publiez-les ou annulez-les dans le Planning.' },
  ].map((x) => ({ ...x, count: x.items.length, items: x.items.slice(0, 12) }));
  const history = await q<any>(`select a.event_type, a.summary, a.after_value, a.created_at, u.name as by from planning_audit a left join users u on u.id = a.actor_id
                                 where a.org_id = $1 and a.event_type in ('month-closed', 'month-reopened') and a.event_day = $2 order by a.created_at desc limit 20`, [c.org, first]);
  return {
    month, label: monthLabel(month), first, last,
    closed: st?.status === 'closed', closedAt: st?.closed_at || null, closedBy: st?.closed_by || null, reopenedAt: st?.reopened_at || null, reopenedBy: st?.reopened_by || null, reason: st?.reason || '',
    over: fmtMin(over), absences: [...absDays].map(([code, n]) => `${absLabel(code)} : ${n} jour${n > 1 ? 's' : ''}`),
    checks, issues: checks.reduce((a, x) => a + x.count, 0),
    canClose: c.u.role === 'manager' && can.close(c.access) && month < t.slice(0, 7), canReopen: can.reopen(c.access), ended: month < t.slice(0, 7),
    history: history.map((h) => ({ type: h.event_type, at: h.created_at, by: h.by, text: h.after_value })),
  };
}

// ——— Remplacement d'urgence ——————————————————————————————————————————————————————
async function shiftForReplace(c: Ctx, id: unknown) {
  const sh = await one<any>(`select s.id, s.user_id, s.day, s.d_on, s.d_start, s.d_end, s.d_label, s.p_on, s.p_start, s.p_end, s.p_label, u.name, u.poste, u.is_lead
                               from shifts s join users u on u.id = s.user_id where s.id::text = $1 and s.org_id = $2`, [String(id || ''), c.org]);
  if (!sh || !sees(c, { id: sh.user_id, poste: sh.poste })) throw new UserError('Horaire introuvable.');
  const start = sh.d_on ? sh.d_start : sh.p_start, end = sh.d_on ? sh.d_end : sh.p_end;
  if (!start || !end) throw new UserError('Horaire introuvable.');
  return { ...sh, start, end, label: (sh.d_on ? sh.d_label : sh.p_label) || '' };
}

async function replaceView(c: Ctx, sh: any) {
  const people = (await activeEmployees(c.org, sh.day, sh.day)).filter((e: any) => sees(c, e) && e.id !== sh.user_id);
  const chk = await checkerFor(c, sh.day, sh.day);
  const m = await one<any>(`select id, status, invited from missions where replaces_shift = $1 and status = 'open' order by created_at desc limit 1`, [sh.id]);
  const apps = m ? await q<{ user_id: string; status: string }>(`select user_id, status from mission_applicants where mission_id = $1`, [m.id]) : [];
  const rows = people.map((e: any) => {
    const no = chk.why(e, sh.day, sh.start, sh.end, { hours: false });
    const l = chk.left(e, sh.day) - shiftMinutes(sh.start, sh.end);
    const extra = Number(e.weekly_hours) === 0;
    const skill = !mainPoste(e, sh.poste) ? (e.skills || []).find((k: string) => samePoste(k, sh.poste)) || null : null;
    return {
      id: e.id, name: e.name, poste: e.poste, extra, match: mainPoste(e, sh.poste) ? 'poste' : skill ? 'skill' : 'other', skill,
      ok: !no, why: no?.text || '',
      warn: !no && !extra && l < 0 ? `dépasserait son contrat de ${fmtMin(-l)} cette semaine (heures en plus)` : '',
      asked: !!m && (m.invited || []).includes(e.id), answer: apps.find((x) => x.user_id === e.id)?.status || null,
      left: l,
    };
  }).sort((a: any, b: any) => Number(b.ok) - Number(a.ok) || (a.match === 'poste' ? 0 : a.match === 'skill' ? 1 : 2) - (b.match === 'poste' ? 0 : b.match === 'skill' ? 1 : 2) || b.left - a.left);
  return {
    shift: { id: sh.id, userId: sh.user_id, name: sh.name, poste: sh.poste, day: sh.day, start: sh.start, end: sh.end, label: sh.label, removed: !sh.d_on, published: sh.p_on },
    mission: m ? { id: m.id } : null,
    eligible: rows.filter((r: any) => r.match !== 'other'),
    others: rows.filter((r: any) => r.match === 'other' && r.ok),
  };
}

/** Le remplaçant prend l'horaire (publié tout de suite) ; l'horaire de la personne remplacée disparaît. Les deux sont prévenus. */
async function doReplace(c: Ctx, sh: any, e: any, origin: string) {
  await assertOpen(c, sh.day);
  if (await one('select 1 from shifts where user_id = $1 and day = $2 and (d_on or p_on)', [e.id, sh.day])) throw new UserError(`${e.name} travaille déjà ce jour-là.`);
  if (await one('select 1 from absences where user_id = $1 and day = $2', [e.id, sh.day])) throw new UserError(`${e.name} est absent ce jour-là.`);
  const when = `${rangeText(sh.day, sh.day)}, ${sh.start}–${sh.end}`;
  await tx(async (k) => {
    // Les demandes de remplacement envoyées pour cet horaire (avant qu'il disparaisse).
    const ms = (await k.query(`select id from missions where replaces_shift = $1 and status = 'open'`, [sh.id])).rows.map((r: any) => r.id);
    await k.query(`insert into shifts(org_id, user_id, day, d_start, d_end, d_label, p_on, p_start, p_end, p_label) values ($1, $2, $3, $4, $5, 'Remplacement', true, $4, $5, 'Remplacement')`,
      [c.org, e.id, sh.day, sh.start, sh.end]);
    await k.query('delete from shifts where id = $1', [sh.id]);
    for (const id of ms) {
      await k.query(`update missions set status = 'filled' where id = $1`, [id]);
      await k.query(`insert into mission_applicants(mission_id, user_id, status) values ($1, $2, 'chosen') on conflict (mission_id, user_id) do update set status = 'chosen'`, [id, e.id]);
      await k.query(`update mission_applicants set status = 'not_chosen' where mission_id = $1 and user_id <> $2 and status = 'applied'`, [id, e.id]);
    }
    await k.query('insert into notifications(org_id, user_id, week_start, title, body) values ($1, $2, null, $3, $4), ($1, $5, null, $6, $7)',
      [c.org, e.id, 'Remplacement confirmé', `Vous remplacez ${sh.name} ${when}. L’horaire est dans votre planning.`,
        sh.user_id, 'Vous êtes remplacé', `${e.name} vous remplace ${when}. Cet horaire n’est plus dans votre planning.`]);
  });
  await sendPush([e.id], { title: 'Remplacement confirmé', body: `Vous remplacez ${sh.name.split(' ')[0]} ${when}.`, url: '/espace#planning' }, origin).catch(() => 0);
  await sendPush([sh.user_id], { title: 'Vous êtes remplacé', body: `${e.name.split(' ')[0]} vous remplace ${when}.`, url: '/espace#planning' }, origin).catch(() => 0);
  await audit(c, { type: 'replaced', target: e.id, day: sh.day, summary: `Remplacement · ${e.name} à la place de ${sh.name}`, before: `${sh.name} ${sh.start}–${sh.end}`, after: `${e.name} ${sh.start}–${sh.end}` });
  return { when };
}

// ——— Vue du groupe et rapports ——————————————————————————————————————————————————
function periodOf(p: URLSearchParams) {
  let from = p.get('from') || '', to = p.get('to') || '';
  if (!isDate(from) || !isDate(to)) { to = today(); from = `${to.slice(0, 7)}-01`; }
  if (to < from) [from, to] = [to, from];
  if (daysBetween(from, to).length > 372) throw new UserError('Une période d’un an au plus.');
  return { from, to, days: daysBetween(from, to).length };
}

async function orgFigures(orgId: string, from: string, to: string) {
  const days = daysBetween(from, to).length;
  const [org, people, shifts, abs, occ, rev] = await Promise.all([
    one<any>('select id, name, kind, city from orgs where id = $1', [orgId]),
    q<any>(`select id, poste, weekly_hours, contract, mission_start, mission_end, hourly_cost, hire_date, created_at::date as created from users where org_id = $1 and role = 'employee' and active`, [orgId]),
    q<{ user_id: string; d_start: string; d_end: string }>('select user_id, d_start, d_end from shifts where org_id = $1 and day between $2 and $3 and d_on', [orgId, from, to]),
    q<{ n: number }>('select count(*)::int as n from absences where org_id = $1 and day between $2 and $3', [orgId, from, to]),
    one<{ rooms: number }>('select coalesce(sum(departs + recouches), 0)::int as rooms from occupancy where org_id = $1 and day between $2 and $3', [orgId, from, to]),
    one<{ ca: number; n: number }>('select coalesce(sum(coalesce(actual, forecast)), 0)::float as ca, count(coalesce(actual, forecast))::int as n from revenue where org_id = $1 and day between $2 and $3', [orgId, from, to]),
  ]);
  const cost = new Map(people.map((p) => [p.id, p.hourly_cost == null ? null : Number(p.hourly_cost)]));
  let plannedMin = 0, plannedCost = 0, costKnown = true;
  for (const s of shifts) {
    const m = shiftMinutes(s.d_start, s.d_end); plannedMin += m;
    const k = cost.get(s.user_id); if (k == null) costKnown = false; else plannedCost += (m / 60) * k;
  }
  const sessions = await sessionsFor(orgId, null, from, days);
  let badgedMin = 0, badgedCost = 0, over = 0;
  for (const [uid, list] of sessions) {
    const inRange = list.filter((x) => x.day >= from && x.day <= to);
    const w = inRange.reduce((a, x) => a + x.workMin, 0); badgedMin += w;
    const k = cost.get(uid); if (k != null) badgedCost += (w / 60) * k;
  }
  // Heures sup : semaines entières de la période (badgé au-delà du contrat).
  for (let wk = mondayOf(from); addDays(wk, 6) <= to; wk = addDays(wk, 7)) {
    if (wk < from) continue;
    for (const p of people) {
      const worked = (sessions.get(p.id) || []).filter((x) => x.day >= wk && x.day <= addDays(wk, 6)).reduce((a, x) => a + x.workMin, 0);
      if (worked) over += Math.max(0, worked - contractMinutes(Number(p.weekly_hours), wk, p.contract === 'interim' ? p.mission_start : null, p.contract === 'interim' ? p.mission_end : null));
    }
  }
  const mass = badgedMin > 0 ? badgedCost : plannedCost;
  return {
    id: orgId, name: org?.name || '', kind: org?.kind || '', city: org?.city || '',
    people: people.length, plannedMin, badgedMin, overMin: over,
    plannedCost: money(plannedCost), badgedCost: money(badgedCost), costKnown,
    absenceDays: abs[0]?.n || 0, absenceRate: people.length ? Math.round(((abs[0]?.n || 0) / (people.length * days)) * 1000) / 10 : 0,
    rooms: occ?.rooms || 0, costPerRoom: occ?.rooms ? money(mass / occ.rooms) : null,
    revenue: rev?.n ? money(rev.ca) : null, ratio: rev?.n && rev.ca > 0 ? Math.round((mass / rev.ca) * 1000) / 10 : null,
  };
}

const h2 = (min: number) => Math.round((min / 60) * 100) / 100;
type Report = { title: string; columns: string[]; rows: (string | number | null)[][]; note?: string };
const REPORTS: { id: string; label: string; costs?: boolean; owner?: boolean }[] = [
  { id: 'hours', label: 'Heures par salarié' },
  { id: 'postes', label: 'Heures et coûts par poste' },
  { id: 'overtime', label: 'Heures supplémentaires par semaine' },
  { id: 'absences', label: 'Absences' },
  { id: 'headcount', label: 'Évolution des effectifs' },
  { id: 'rooms', label: 'Productivité des étages (hôtel)' },
  { id: 'changes', label: 'Historique des changements' },
  { id: 'access', label: 'Consultations des dossiers salariés', owner: true },
];

async function reportFor(c: Ctx, orgId: string, kind: string, from: string, to: string): Promise<Report> {
  const days = daysBetween(from, to).length;
  const allPeople = await q<any>(`select id, name, poste, contract, weekly_hours, mission_start, mission_end, hourly_cost, hire_date, created_at::date as created, active, left_at
                                    from users where org_id = $1 and role = 'employee' order by name`, [orgId]);
  // Un manager d'équipe ne voit que les personnes de ses postes (dans son établissement).
  const people = allPeople.filter((p) => p.active && (orgId !== c.org || sees(c, p)));
  const ids = people.map((p) => p.id);
  const costs = can.costs(c.access);
  const contractOf = (p: any, wk: string) => contractMinutes(Number(p.weekly_hours), wk, p.contract === 'interim' ? p.mission_start : null, p.contract === 'interim' ? p.mission_end : null);
  if (kind === 'hours' || kind === 'postes' || kind === 'overtime') {
    const [shifts, abs] = await Promise.all([
      q<{ user_id: string; day: string; d_start: string; d_end: string }>('select user_id, day, d_start, d_end from shifts where org_id = $1 and day between $2 and $3 and d_on and user_id = any($4::uuid[])', [orgId, from, to, ids]),
      q<{ user_id: string }>('select user_id from absences where org_id = $1 and day between $2 and $3 and user_id = any($4::uuid[])', [orgId, from, to, ids]),
    ]);
    const sessions = await sessionsFor(orgId, ids, from, days);
    const worked = (id: string, a = from, b = to) => (sessions.get(id) || []).filter((x) => x.day >= a && x.day <= b).reduce((t, x) => t + x.workMin, 0);
    const planned = (id: string) => shifts.filter((s) => s.user_id === id).reduce((t, s) => t + shiftMinutes(s.d_start, s.d_end), 0);
    const weeks: string[] = [];
    for (let wk = mondayOf(from); addDays(wk, 6) <= to; wk = addDays(wk, 7)) if (wk >= from) weeks.push(wk);
    const overOf = (p: any) => weeks.reduce((t, wk) => { const w = worked(p.id, wk, addDays(wk, 6)); return t + (w ? Math.max(0, w - contractOf(p, wk)) : 0); }, 0);
    if (kind === 'hours') {
      return {
        title: 'Heures par salarié', columns: ['Nom', 'Poste', 'Contrat (h/sem.)', 'Heures prévues', 'Heures badgées', 'Écart badgé − prévu', 'Heures sup (semaines entières)', 'Jours travaillés', 'Jours d’absence'],
        rows: people.map((p) => {
          const pl = planned(p.id), w = worked(p.id);
          return [p.name, p.poste || '', Number(p.weekly_hours), h2(pl), h2(w), h2(w - pl), h2(overOf(p)),
            new Set((sessions.get(p.id) || []).filter((x) => x.day >= from && x.day <= to).map((x) => x.day)).size, abs.filter((a) => a.user_id === p.id).length];
        }),
        note: 'Heures en décimal (7,5 = 7 h 30). Heures prévues : planning en cours (publié ou non).',
      };
    }
    if (kind === 'overtime') {
      const rows: (string | number)[][] = [];
      for (const wk of weeks) for (const p of people) {
        const w = worked(p.id, wk, addDays(wk, 6));
        if (!w) continue;
        const k = contractOf(p, wk);
        if (w > k) rows.push([weekLabel(wk), p.name, p.poste || '', h2(k), h2(w), h2(w - k)]);
      }
      return { title: 'Heures supplémentaires par semaine', columns: ['Semaine', 'Nom', 'Poste', 'Contrat (h)', 'Badgé (h)', 'En plus (h)'], rows, note: weeks.length ? 'Seulement les semaines entières de la période.' : 'Choisissez une période d’au moins une semaine entière (lundi au dimanche).' };
    }
    const groups = new Map<string, any[]>();
    for (const p of people) { const k = (p.poste || 'Sans poste').trim(); const g = [...groups.keys()].find((x) => samePoste(x, k)); groups.set(g || k, [...(groups.get(g || k) || []), p]); }
    return {
      title: 'Heures et coûts par poste', columns: ['Poste', 'Personnes', 'Heures prévues', 'Heures badgées', 'Heures sup', ...(costs ? ['Coût prévu (€)', 'Coût badgé (€)'] : [])],
      rows: sortPostes([...groups.keys()]).map((k) => {
        const g = groups.get(k)!;
        const pl = g.reduce((t, p) => t + planned(p.id), 0), w = g.reduce((t, p) => t + worked(p.id), 0);
        const cost = (min: (p: any) => number) => g.some((p) => p.hourly_cost == null) ? null : money(g.reduce((t, p) => t + (min(p) / 60) * Number(p.hourly_cost), 0));
        return [k, g.length, h2(pl), h2(w), h2(g.reduce((t, p) => t + overOf(p), 0)), ...(costs ? [cost((p) => planned(p.id)), cost((p) => worked(p.id))] : [])];
      }),
      note: costs ? 'Coût vide : au moins une personne du poste n’a pas de coût horaire (fiche, dans Équipe).' : undefined,
    };
  }
  if (kind === 'absences') {
    const rows = await q<any>(`select a.user_id, a.day, a.code from absences a where a.org_id = $1 and a.day between $2 and $3 and a.user_id = any($4::uuid[]) order by a.user_id, a.day`, [orgId, from, to, ids]);
    const name = new Map(people.map((p) => [p.id, p]));
    const out: (string | number)[][] = [];
    let cur: any = null;
    for (const r of rows) {
      if (cur && cur.user_id === r.user_id && cur.code === r.code && addDays(cur.to, 1) === r.day) { cur.to = r.day; cur.n++; continue; }
      if (cur) out.push([name.get(cur.user_id)?.name, name.get(cur.user_id)?.poste || '', absLabel(cur.code), cur.from, cur.to, cur.n]);
      cur = { user_id: r.user_id, code: r.code, from: r.day, to: r.day, n: 1 };
    }
    if (cur) out.push([name.get(cur.user_id)?.name, name.get(cur.user_id)?.poste || '', absLabel(cur.code), cur.from, cur.to, cur.n]);
    return { title: 'Absences', columns: ['Nom', 'Poste', 'Type', 'Du', 'Au', 'Jours'], rows: out };
  }
  if (kind === 'headcount') {
    const rows: (string | number)[][] = [];
    const startOfP = (p: any) => p.hire_date || p.created;
    for (let wk = mondayOf(from); wk <= to; wk = addDays(wk, 7)) {
      const end = addDays(wk, 6);
      const here = allPeople.filter((p) => (p.active || (p.left_at && p.left_at >= wk)) && startOfP(p) <= end && (p.contract !== 'interim' || (p.mission_start <= end && p.mission_end >= wk)));
      rows.push([weekLabel(wk), here.filter((p) => p.contract !== 'interim').length, here.filter((p) => p.contract === 'interim').length, here.length,
        allPeople.filter((p) => startOfP(p) >= wk && startOfP(p) <= end).length, allPeople.filter((p) => p.left_at && p.left_at >= wk && p.left_at <= end).length]);
    }
    return { title: 'Évolution des effectifs', columns: ['Semaine', 'Salariés', 'Intérimaires', 'Total', 'Arrivées', 'Départs'], rows, note: 'Départs : comptés depuis que Relève note la date de départ (personne retirée de l’équipe).' };
  }
  if (kind === 'rooms') {
    const o = await one<any>('select kind, housekeeping_poste from orgs where id = $1', [orgId]);
    const hk = splitPostes(o?.housekeeping_poste);
    const [occ, shifts] = await Promise.all([
      q<any>('select day, departs, recouches from occupancy where org_id = $1 and day between $2 and $3 order by day', [orgId, from, to]),
      q<any>('select s.day, s.d_start, s.d_end, u.poste from shifts s join users u on u.id = s.user_id where s.org_id = $1 and s.day between $2 and $3 and s.d_on', [orgId, from, to]),
    ]);
    return {
      title: 'Productivité des étages', columns: ['Jour', 'Départs', 'Recouches', 'Chambres', 'Personnes aux étages', 'Chambres par personne', 'Heures aux étages'],
      rows: daysBetween(from, to).map((day) => {
        const x = occ.find((r) => r.day === day);
        const mine = shifts.filter((s) => s.day === day && hk.some((p) => samePoste(p, s.poste || '')));
        const rooms = x ? x.departs + x.recouches : 0;
        return [day, x?.departs ?? 0, x?.recouches ?? 0, rooms, mine.length, mine.length ? Math.round((rooms / mine.length) * 10) / 10 : null, h2(mine.reduce((t, s) => t + shiftMinutes(s.d_start, s.d_end), 0))];
      }).filter((r) => r[3] || r[4]),
      note: activityOf(o?.kind).mode !== 'rooms' ? 'Rapport prévu pour un hôtel (chambres à faire).' : `Postes comptés aux étages : ${hk.join(', ') || '—'}.`,
    };
  }
  if (kind === 'changes') {
    const rows = await q<any>(`select a.created_at, a.summary, a.before_value, a.after_value, actor.name as actor, target.name as target
                                 from planning_audit a left join users actor on actor.id = a.actor_id left join users target on target.id = a.target_user_id
                                where a.org_id = $1 and a.created_at >= $2::date and a.created_at < $3::date + 1 and ($4::boolean or a.target_user_id = any($5::uuid[]))
                                order by a.created_at desc limit 5000`, [orgId, from, to, c.all, ids]);
    return { title: 'Historique des changements', columns: ['Date', 'Par', 'Pour', 'Changement', 'Avant', 'Après'],
      rows: rows.map((r) => [new Date(r.created_at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }), r.actor || '', r.target || '', r.summary, r.before_value, r.after_value]) };
  }
  if (kind === 'access') {
    if (!c.owner) throw new UserError('Réservé à la direction.');
    const rows = await q<any>(`select l.at, l.kind, l.detail, a.name as actor, t.name as target from access_log l left join users a on a.id = l.actor_id left join users t on t.id = l.target_user_id
                                where l.org_id = $1 and l.at >= $2::date and l.at < $3::date + 1 order by l.at desc limit 5000`, [orgId, from, to]);
    const KIND: Record<string, string> = { dossier: 'Dossier ouvert', document: 'Document ouvert', contrat: 'Contrat ouvert', export: 'Export de toutes les données' };
    return { title: 'Consultations des dossiers salariés', columns: ['Date', 'Par', 'Dossier de', 'Quoi', 'Détail'],
      rows: rows.map((r) => [new Date(r.at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }), r.actor || '', r.target || '', KIND[r.kind] || r.kind, r.detail]) };
  }
  throw new UserError('Rapport inconnu.');
}

// ——— Accès de la direction ————————————————————————————————————————————————————————
async function directionOf(c: Ctx) {
  const rows = await q<any>(
    `select u.id, u.name, u.access, u.org_id, (u.password_hash is not null) as activated, u.invite_token, u.invite_expires, u.totp_on,
            (select count(*)::int from org_access a where a.user_id = u.id) as orgs
       from users u where u.active and u.role = 'manager' and (u.org_id = $1 or u.id in (select user_id from org_access where org_id = $1))
      order by u.created_at`, [c.org]);
  return rows.map((r) => ({ id: r.id, name: r.name, access: asAccess(r.access), label: ACCESS_LABEL[asAccess(r.access)], activated: r.activated,
    invite: c.owner && !r.activated && r.invite_token && !(r.invite_expires && new Date(r.invite_expires) < new Date()) ? r.invite_token : null,
    expires: !r.activated ? r.invite_expires : null, expired: !r.activated && !!r.invite_expires && new Date(r.invite_expires) < new Date(),
    orgs: Math.max(1, r.orgs), totp: r.totp_on, me: r.id === c.u.id, here: r.org_id === c.org }));
}

/** Pour un geste sensible sur le compte d'un autre (nouveau lien, double authentification) : on retape son propre mot de passe. */
async function confirmSelf(c: Ctx, password: unknown) {
  const me = await one<{ password_hash: string | null }>('select password_hash from users where id = $1', [c.u.id]);
  if (!me?.password_hash) return; // compte de démo, sans mot de passe
  if (!checkPassword(String(password || ''), me.password_hash)) throw new UserError('Tapez votre propre mot de passe pour confirmer (il est incorrect).');
}

/** Prévenir la personne concernée d'un changement sur son compte (dans l'appli et sur son téléphone). */
async function tellUser(c: Ctx, userId: string, title: string, body: string, origin: string) {
  await q('insert into notifications(org_id, user_id, week_start, title, body) select org_id, id, null, $2, $3 from users where id = $1', [userId, title, body]).catch(() => 0);
  await sendPush([userId], { title, body, url: '/gestion' }, origin).catch(() => 0);
}

async function directionTarget(c: Ctx, id: unknown) {
  if (!c.owner) throw new UserError('Réservé à la direction.');
  const t = await one<any>(`select id, name, access, org_id from users where id::text = $1 and active and role = 'manager'
                              and (org_id = $2 or id in (select user_id from org_access where org_id = $2))`, [String(id || ''), c.org]);
  if (!t) throw new UserError('Accès introuvable.');
  if (t.id === c.u.id) throw new UserError('Vous ne pouvez pas changer votre propre accès.');
  if (asAccess(t.access) === 'admin' && c.access !== 'admin') throw new UserError("Seul un administrateur du groupe modifie l'accès d'un autre administrateur.");
  return t;
}

export const GET = guard(async (req) => {
  const c = await manager();
  const p = new URL(req.url).searchParams;
  const start = startOf(p.get('start'));
  gate(c, 'views', p.get('view') || '');
  switch (p.get('view')) {
    case 'week': return ok(await weekView(c, start));
    case 'orgs': {
      // Plusieurs établissements : ceux que ce compte de direction peut ouvrir, avec l'essentiel de la semaine pour chacun.
      direction(c);
      const ids = await orgIdsOf(c);
      const end = addDays(start, 6);
      const rows = await q<any>(
        `select o.id, o.name, o.kind, o.city,
                (select count(*)::int from users u where u.org_id = o.id and u.role = 'employee' and u.active) as people,
                (select coalesce(sum(extract(epoch from ((s.d_end::time - s.d_start::time) + case when s.d_end::time <= s.d_start::time then interval '24 hours' else interval '0' end)) / 60), 0)::int
                   from shifts s where s.org_id = o.id and s.day between $2 and $3 and s.d_on) as planned_min,
                (select count(*)::int from shifts s where s.org_id = o.id and s.day between $2 and $3
                   and (s.d_on is distinct from s.p_on or (s.d_on and (s.d_start is distinct from s.p_start or s.d_end is distinct from s.p_end)))) as dirty,
                (select count(*)::int from absence_requests r where r.org_id = o.id and r.status = 'pending') as absences,
                (select count(*)::int from shift_swaps w where w.org_id = o.id and w.status = 'taken') as swaps,
                (select count(*)::int from missions m where m.org_id = o.id and m.status = 'open' and m.day >= $4) as missions
           from orgs o where o.id = any($1::uuid[]) order by o.name`, [ids, start, end, today()]);
      return ok({ current: c.org, start, label: weekLabel(start), orgs: rows });
    }
    case 'month': {
      // Le planning du mois : qui travaille quel jour (horaires en cours, publiés ou non), et les absences.
      const m = /^\d{4}-\d{2}$/.test(p.get('month') || '') ? p.get('month')! : today().slice(0, 7);
      const from = `${m}-01`, to = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
      const employees = (await activeEmployees(c.org, from, to)).filter((e: any) => sees(c, e));
      const ids = employees.map((e: any) => e.id);
      const [shifts, absences] = await Promise.all([
        q('select id, user_id, day, d_start, d_end, d_label, (not p_on or p_start is distinct from d_start or p_end is distinct from d_end) as dirty from shifts where org_id = $1 and day between $2 and $3 and d_on and user_id = any($4::uuid[]) order by d_start', [c.org, from, to, ids]),
        q('select user_id, day, code from absences where org_id = $1 and day between $2 and $3 and user_id = any($4::uuid[])', [c.org, from, to, ids]),
      ]);
      const days = daysBetween(from, to);
      return ok({ month: m, days, holidays: days.map((x) => holidayOf(x)), employees: employees.map((e: any) => ({ id: e.id, name: e.name, poste: e.poste, contract: e.contract, hire_date: e.hire_date, mission_start: e.mission_start, mission_end: e.mission_end })), shifts, absences });
    }
    case 'team': return ok({
      team: await team(c), requests: await requests(c.org),
      direction: await directionOf(c),
      me: { id: c.u.id, owner: c.owner, all: c.all, postes: c.u.lead_postes || [], access: c.access, admin: c.access === 'admin', dossiers: can.dossiers(c.access), cost: c.owner || c.access === 'rh',
        orgs: c.owner ? await q<{ id: string; name: string }>('select id, name from orgs where id = any($1::uuid[]) order by name', [await orgIdsOf(c)]) : [] },
      // Le lien d'inscription de l'équipe : seule la direction le voit et le gère.
      teamToken: c.owner ? (await one<{ team_token: string | null }>('select team_token from orgs where id = $1', [c.org]))?.team_token ?? null : undefined,
    });
    case 'pending': {
      const fresh = (await q<any>("select id, poste from users where org_id = $1 and role = 'employee' and active and not checked", [c.org])).filter((r) => sees(c, r)).length;
      return ok({ pending: (await requests(c.org)).length + fresh, absences: (await absRequestsOf(c)).length + (await swapsOf(c)).length });
    }
    case 'effectif': return ok(await effectifView(c, start));
    case 'replace': {
      if (!can.plan(c.access)) throw new UserError('Réservé à la direction et aux managers.');
      return ok(await replaceView(c, await shiftForReplace(c, p.get('shiftId'))));
    }
    case 'closure': {
      const m = isMonth(p.get('month')) ? p.get('month')! : (() => { const d = new Date(Date.UTC(+today().slice(0, 4), +today().slice(5, 7) - 2, 15)); return d.toISOString().slice(0, 7); })();
      return ok(await closureView(c, m));
    }
    case 'group': {
      // Comparer les établissements du groupe sur une même période.
      if (!can.costs(c.access)) throw new UserError('Réservé à la direction et à la comptabilité.');
      const { from, to } = periodOf(p);
      const ids = c.u.role === 'manager' ? await orgIdsOf(c) : [c.org];
      const rows = [];
      for (const id of ids) rows.push(await orgFigures(id, from, to));
      return ok({ from, to, current: c.org, rows: rows.sort((a, b) => a.name.localeCompare(b.name, 'fr')) });
    }
    case 'report': {
      const { from, to } = periodOf(p);
      const kind = p.get('kind') || 'hours';
      const def = REPORTS.find((r) => r.id === kind);
      if (!def || (def.owner && !c.owner)) throw new UserError('Rapport inconnu.');
      const ids = p.get('scope') === 'group' && c.u.role === 'manager' ? await orgIdsOf(c) : [c.org];
      const names = new Map((await q<{ id: string; name: string }>('select id, name from orgs where id = any($1::uuid[])', [ids])).map((o) => [o.id, o.name]));
      let out: Report | null = null;
      for (const id of ids) {
        const r = await reportFor(c, id, kind, from, to);
        if (ids.length === 1) { out = r; break; }
        out = out ? { ...out, rows: [...out.rows, ...r.rows.map((x) => [names.get(id) || '', ...x])] } : { ...r, columns: ['Établissement', ...r.columns], rows: r.rows.map((x) => [names.get(id) || '', ...x]) };
      }
      return ok({ ...out, from, to, kinds: REPORTS.filter((r) => !r.owner || c.owner).map((r) => ({ id: r.id, label: r.label })), group: ids.length > 1 });
    }
    case 'payroll': {
      // Export vers la paie (Silae) : codes du dossier, matricules, et ce qui manque pour le mois choisi.
      direction(c);
      const month = isPayMonth(p.get('month')) ? p.get('month')! : new Date(Date.UTC(+today().slice(0, 4), +today().slice(5, 7) - 2, 15)).toISOString().slice(0, 7);
      const o = await one<{ payroll: any; convention: string }>('select payroll, convention from orgs where id = $1', [c.org]);
      const codes = cleanSilae(o?.payroll?.silae);
      const used = (await q<{ code: string }>('select distinct code from absences where org_id = $1', [c.org])).map((r) => r.code);
      const pay = await payrollFor(c.org, month);
      const f = silaeFile(pay, codes);
      return ok({
        month, codes, convention: asConvention(o?.convention),
        hours: SILAE_HOURS.filter(([k]) => asConvention(o?.convention) === 'hcr' ? !['over25'].includes(k) : !['over10', 'over20'].includes(k)).map(([k, label]) => ({ key: k, label })),
        vars: SILAE_VARS.filter(([k]) => k !== 'nightComp' || asConvention(o?.convention) === 'hcr').map(([k, label]) => ({ key: k, label })),
        absences: [...new Set([...ABSENCES.map(([k]) => k), ...used])].map((code) => ({ code, label: absLabel(code), used: used.includes(code) })),
        people: (await q<any>(`select id, name, poste, payroll_id from users where org_id = $1 and role = 'employee' and active order by name`, [c.org])).filter((x) => sees(c, x)),
        preview: { lines: f.count, missing: f.missing, unmapped: f.unmapped },
        canCodes: c.owner || c.access === 'accountant',
      });
    }
    case 'api-keys': {
      // Les clés de l'API Relève de cet établissement (jamais la clé elle-même : seulement son début).
      if (!c.owner) throw new UserError('Réservé à la direction.');
      const rows = await q<any>(`select k.id, k.name, k.prefix, k.scopes, k.org_ids, k.created_at, k.expires_at, k.last_used_at, k.revoked_at, u.name as by,
                                        (select count(*)::int from api_calls a where a.key_id = k.id and a.at > now() - interval '1 day') as calls
                                   from api_keys k left join users u on u.id = k.created_by where k.org_id = $1 order by k.revoked_at nulls first, k.created_at desc limit 50`, [c.org]);
      const names = new Map((await q<{ id: string; name: string }>('select id, name from orgs where id = any($1::uuid[])', [await orgIdsOf(c)])).map((o) => [o.id, o.name]));
      return ok({
        scopes: API_SCOPES.map(([id, label]) => ({ id, label })), admin: c.access === 'admin',
        orgs: [...names].map(([id, name]) => ({ id, name })),
        keys: rows.map((k) => ({ ...k, orgs: [...new Set([c.org, ...(k.org_ids || [])])].map((id) => names.get(id) || 'autre établissement'), expired: !!k.expires_at && new Date(k.expires_at) < new Date() })),
      });
    }
    case 'reports': {
      const groups = c.u.role === 'manager' ? (await orgIdsOf(c)).length : 1;
      return ok({ kinds: REPORTS.filter((r) => !r.owner || c.owner).map((r) => ({ id: r.id, label: r.label })), group: groups > 1, costs: can.costs(c.access) });
    }
    case 'hours': return ok(await hoursView(c, start));
    case 'pilotage': return ok(await pilotageView(c, start));
    case 'activity': {
      const ids = await allowedIds(c);
      const events = await q<any>(
        `select a.id, a.event_type, a.event_day, a.summary, a.before_value, a.after_value, a.created_at,
                actor.name as actor_name, target.name as target_name, target.poste as target_poste
           from planning_audit a
           left join users actor on actor.id = a.actor_id
           left join users target on target.id = a.target_user_id
          where a.org_id = $1 and a.created_at >= now() - interval '30 days'
            and ($2::boolean or a.target_user_id = any($3::uuid[]))
          order by a.created_at desc limit 60`, [c.org, c.owner, ids]);
      return ok({ events });
    }
    case 'settings':
      ownerOnly(c);
      return ok({
        org: await one('select name, kind, city, kiosk_token, min_depart, min_recouche, work_minutes, housekeeping_poste, presets, created_at, is_demo, convention, ratio_target, legal, plan, address, postcode from orgs where id = $1', [c.org]),
        conventions: CONVENTIONS,
        people: await peopleCount(c.org),
        me: { access: c.access, admin: c.access === 'admin', totp: c.u.totp_on, name: c.u.name,
          recovery: (await one<{ n: number }>('select coalesce(cardinality(totp_recovery), 0) as n from users where id = $1', [c.u.id]))?.n ?? 0 },
      });
    default: return fail('Vue inconnue.');
  }
});

async function employeeOf(c: Ctx, id: unknown) {
  const e = await one<any>(
    `select id, name, poste, contract, mission_start, mission_end, is_lead, hire_date from users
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

// Compétences : d'autres postes que la personne sait tenir (8 au plus, sans son poste principal).
function skillsFrom(v: unknown, poste: string) {
  const raw: string[] = Array.isArray(v) ? v.map((x) => str(x, 40)).filter(Boolean) : [];
  const out: string[] = [];
  for (const x of raw) if (!samePoste(x, poste) && !out.some((y) => samePoste(y, x))) out.push(x);
  return out.slice(0, 8);
}
/** Le matricule de paie d'une personne (unique dans l'établissement). */
async function setPayrollId(orgId: string, userId: string, raw: unknown) {
  const v = str(raw, 30).replace(/[;"\r\n]/g, '');
  if (v) {
    const other = await one<{ name: string }>(`select name from users where org_id = $1 and role = 'employee' and active and payroll_id = $2 and id <> $3`, [orgId, v, userId]);
    if (other) throw new UserError(`Le matricule ${v} est déjà celui de ${other.name}.`);
  }
  await q('update users set payroll_id = $1 where id = $2', [v || null, userId]);
}

/** La personne peut tenir ce poste : c'est le sien, ou une de ses compétences. */
const canDo = (e: { poste?: string; skills?: string[] | null }, poste: string) =>
  samePoste(e.poste || '', poste) || (e.skills || []).some((k) => samePoste(k, poste));
const mainPoste = (e: { poste?: string }, poste: string) => samePoste(e.poste || '', poste);

export const POST = guard(async (req) => {
  const c = await manager();
  const org = c.org;
  const b = await readBody(req);
  gate(c, 'actions', String(b.action || ''));

  switch (b.action) {
    case 'shift-save': {
      const e = await employeeOf(c, b.userId);
      if (!isDate(b.day)) throw new UserError('Jour invalide.');
      if (!isTime(b.start) || !isTime(b.end)) throw new UserError('Horaires invalides (format 07:00).');
      if (e.contract === 'interim' && (b.day < e.mission_start || b.day > e.mission_end))
        throw new UserError(`${e.name} n'est pas en mission ce jour-là.`);
      if ((e as any).hire_date && b.day < (e as any).hire_date)
        throw new UserError(`${e.name} débute le ${dayMonth((e as any).hire_date)} : pas d'horaire avant cette date. Pour un début plus tôt, changez la date d'embauche dans sa fiche (Équipe).`);
      await assertOpen(c, b.day);
      const label = str(b.label, 30);
      const previous = b.id ? await one<any>(
        'select d_on, d_start, d_end, d_label from shifts where id::text = $1 and org_id = $2 and user_id = $3',
        [String(b.id), org, e.id]) : null;
      await q('delete from absences where user_id = $1 and day = $2', [e.id, b.day]);
      let savedId: string | null = null;
      if (b.id) {
        const r = await one<{ id: string }>(
          `update shifts set d_on = true, d_start = $1, d_end = $2, d_label = $3, updated_at = now()
            where id::text = $4 and org_id = $5 and user_id = $6 returning id`, [b.start, b.end, label, String(b.id), org, e.id]);
        if (!r) throw new UserError('Horaire introuvable.');
        savedId = r.id;
      } else {
        // Un horaire publié puis retiré ce jour-là : on le remet au lieu d'en créer un second.
        const back = await one<{ id: string }>(
          `update shifts set d_on = true, d_start = $1, d_end = $2, d_label = $3, updated_at = now()
            where id = (select id from shifts where org_id = $4 and user_id = $5 and day = $6 and not d_on and p_on
                         order by (p_start = $1 and p_end = $2) desc, p_start limit 1)
            returning id`, [b.start, b.end, label, org, e.id, b.day]);
        if (back) savedId = back.id;
        else {
          const created = await one<{ id: string }>(
            `insert into shifts(org_id, user_id, day, d_start, d_end, d_label) values ($1, $2, $3, $4, $5, $6) returning id`,
            [org, e.id, b.day, b.start, b.end, label]);
          savedId = created!.id;
        }
      }
      const beforeValue = previous?.d_on ? `${previous.d_start}–${previous.d_end}${previous.d_label ? ` · ${previous.d_label}` : ''}` : '';
      const afterValue = `${b.start}–${b.end}${label ? ` · ${label}` : ''}`;
      if (!previous || !previous.d_on || beforeValue !== afterValue) {
        await q(
          `insert into planning_audit(org_id, actor_id, target_user_id, event_type, event_day, summary, before_value, after_value)
           values ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [org, c.u.id, e.id, previous?.d_on ? 'shift-updated' : 'shift-created', b.day,
            `${previous?.d_on ? 'Horaire modifié' : 'Horaire ajouté'} · ${e.name}`, beforeValue, afterValue]);
      }
      const un = clashOf(await q<Unavail>('select id, user_id, weekday, day, t_start, t_end, note from unavailability where user_id = $1', [e.id]), e.id, b.day, b.start, b.end);
      return ok({ id: savedId, warning: un ? `${e.name.split(' ')[0]} a indiqué ne pas être disponible ${unavailText(un)}.` : null });
    }

    case 'shift-move': {
      // Glisser-déposer : déplacer ou copier un horaire vers une autre case (autre jour, autre personne). Reste à publier.
      const src = await one<any>(`select s.id, s.user_id, s.day, s.d_start, s.d_end, s.d_label, s.p_on, u.poste from shifts s join users u on u.id = s.user_id
                                   where s.id::text = $1 and s.org_id = $2 and s.d_on`, [String(b.id || ''), org]);
      if (!src || !sees(c, { id: src.user_id, poste: src.poste })) throw new UserError('Horaire introuvable.');
      const e = await employeeOf(c, b.userId);
      if (!isDate(b.day)) throw new UserError('Jour invalide.');
      if (e.contract === 'interim' && ((e as any).mission_start > b.day || (e as any).mission_end < b.day)) throw new UserError(`${e.name} n'est pas en mission ce jour-là.`);
      if ((e as any).hire_date && b.day < (e as any).hire_date) throw new UserError(`${e.name} débute le ${dayMonth((e as any).hire_date)}.`);
      if (await one('select 1 from absences where user_id = $1 and day = $2', [e.id, b.day])) throw new UserError(`${e.name} est absent ce jour-là.`);
      if (src.user_id === e.id && src.day === b.day && !b.copy) return ok({ moved: false });
      await assertOpen(c, src.day, b.day);
      const who = await one<{ name: string }>('select name from users where id = $1', [src.user_id]);
      await tx(async (k) => {
        await k.query('insert into shifts(org_id, user_id, day, d_start, d_end, d_label) values ($1, $2, $3, $4, $5, $6)', [org, e.id, b.day, src.d_start, src.d_end, src.d_label]);
        if (!b.copy) {
          if (src.p_on) await k.query('update shifts set d_on = false, updated_at = now() where id = $1', [src.id]);
          else await k.query('delete from shifts where id = $1', [src.id]);
        }
      });
      await audit(c, { type: b.copy ? 'shift-copied' : 'shift-moved', target: e.id, day: b.day, summary: `Horaire ${b.copy ? 'copié' : 'déplacé'} · ${who?.name} → ${e.name}`,
        before: `${shortDay(src.day)} ${src.d_start}–${src.d_end}`, after: `${shortDay(b.day)} ${src.d_start}–${src.d_end}` });
      const un = clashOf(await q<Unavail>('select id, user_id, weekday, day, t_start, t_end, note from unavailability where user_id = $1', [e.id]), e.id, b.day, src.d_start, src.d_end);
      return ok({ moved: true, warning: un ? `${e.name.split(' ')[0]} a indiqué ne pas être disponible ${unavailText(un)}.` : null });
    }

    case 'shift-delete': {
      const id = String(b.id || '');
      const owner = await one<any>(
        `select u.id, u.name, u.poste, s.day, s.d_start, s.d_end
           from shifts s join users u on u.id = s.user_id
          where s.id::text = $1 and s.org_id = $2`, [id, org]);
      if (!owner || !sees(c, owner)) throw new UserError('Horaire introuvable.');
      await assertOpen(c, owner.day);
      const beforeValue = owner.d_start && owner.d_end ? `${owner.d_start}–${owner.d_end}` : '';
      const gone = await q('delete from shifts where id::text = $1 and org_id = $2 and p_on = false returning id', [id, org]);
      if (!gone.length) await q('update shifts set d_on = false, updated_at = now() where id::text = $1 and org_id = $2', [id, org]);
      await q(
        `insert into planning_audit(org_id, actor_id, target_user_id, event_type, event_day, summary, before_value)
         values ($1, $2, $3, 'shift-removed', $4, $5, $6)`,
        [org, c.u.id, owner.id, owner.day, `Horaire retiré · ${owner.name}`, beforeValue]);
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
        const absOn = new Map((await db.query<{ user_id: string; day: string; code: string }>(
          'select user_id, day, code from absences where org_id = $1 and day between $2 and $3', [org, start, end])).rows.map((x) => [`${x.user_id}|${x.day}`, absLabel(x.code)]));
        const fmt = (list: Shift[], pre: 'd' | 'p') =>
          list.filter((r) => r[`${pre}_on`]).map((r) => `${r[`${pre}_start`]}–${r[`${pre}_end`]}`).sort();
        const notes: { userId: string; title: string; body: string }[] = [];
        for (const userId of users) {
          const mine = rows.filter((r) => r.user_id === userId);
          const lines: string[] = [];
          for (const day of weekDays(start)) {
            const d = mine.filter((r) => r.day === day);
            const a = fmt(d, 'd'), p = fmt(d, 'p');
            if (a.join() !== p.join()) lines.push(`${shortDay(day)} : ${a.join(', ') || absOn.get(`${userId}|${day}`) || 'repos'}${before ? ` (avant : ${p.join(', ') || 'repos'})` : ''}`);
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
      for (const n of res) {
        await q(
          `insert into planning_audit(org_id, actor_id, target_user_id, event_type, event_day, summary, after_value)
           values ($1, $2, $3, 'planning-published', $4, $5, $6)`,
          [org, c.u.id, n.userId, start, `Planning publié · semaine ${weekLabel(start)}`, n.body]);
      }
      const origin = originOf(req);
      await Promise.all(res.map((n) => sendPush([n.userId], { title: n.title, body: n.body, url: '/espace' }, origin)));
      return ok({ notified: res.length });
    }

    case 'copy-week': {
      const start = startOf(b.start), end = addDays(start, 6);
      await assertOpen(c, ...weekDays(addDays(start, 7)));
      const r = await q(
        `insert into shifts(org_id, user_id, day, d_start, d_end, d_label)
         select s.org_id, s.user_id, s.day + 7, s.d_start, s.d_end, s.d_label
           from shifts s join users u on u.id = s.user_id
          where s.org_id = $1 and s.day between $2 and $3 and s.d_on and u.active and s.user_id = any($4::uuid[])
            and not exists (select 1 from shifts t where t.user_id = s.user_id and t.day = s.day + 7 and t.d_on)
            and not (u.contract = 'interim' and (s.day + 7 > u.mission_end or s.day + 7 < u.mission_start))
            and not (u.hire_date is not null and s.day + 7 < u.hire_date)
         returning id`, [org, start, end, await allowedIds(c)]);
      if (r.length) await audit(c, { type: 'week-copied', day: addDays(start, 7), summary: `Semaine copiée · ${r.length} horaires vers la semaine ${weekLabel(addDays(start, 7))}` });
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
      if ((c.owner || c.access === 'rh') && 'hourlyCost' in b) await q('update users set hourly_cost = $1 where id = $2', [costOf(b.hourlyCost), (e as any).id]);
      await q('update users set minor = $1, hire_date = $2, skills = $3 where id = $4', [b.minor === true, isDate(b.hireDate) ? b.hireDate : null, skillsFrom(b.skills, f.poste), (e as any).id]);
      if ('payrollId' in b && c.u.role === 'manager') await setPayrollId(org, (e as any).id, b.payrollId);
      return ok({ id: (e as any).id });
    }

    case 'team-link': {
      if (!c.owner && c.access !== 'rh') throw new UserError("Seule la direction ou la RH gère le lien d'équipe.");
      if (b.op === 'off') await q('update orgs set team_token = null where id = $1', [org]);
      else if (b.op === 'renew' || b.op === 'create') await q('update orgs set team_token = $1 where id = $2', [newToken(), org]);
      else throw new UserError('Action inconnue.');
      return ok({ teamToken: (await one<{ team_token: string | null }>('select team_token from orgs where id = $1', [org]))?.team_token ?? null });
    }

    case 'employee-checked': {
      const e = await employeeOf(c, b.id);
      notOtherLead(c, e);
      await q('update users set checked = true where id = $1', [e.id]);
      return ok();
    }

    case 'employee-update': {
      const e = await employeeOf(c, b.id);
      notOtherLead(c, e);
      await q('update users set checked = true where id = $1', [e.id]);
      const f = employeeFields(b);
      if (normPoste(f.poste) !== normPoste(e.poste)) checkPoste(c, f.poste);
      if (c.owner && 'lead' in b) {
        const l = leadFields(b);
        await q('update users set is_lead = $1, lead_postes = $2 where id = $3', [l.lead, l.postes, e.id]);
      }
      if ((c.owner || c.access === 'rh') && 'hourlyCost' in b) await q('update users set hourly_cost = $1 where id = $2', [costOf(b.hourlyCost), e.id]);
      if ('skills' in b) await q('update users set skills = $1 where id = $2', [skillsFrom(b.skills, f.poste), e.id]);
      if ('payrollId' in b && c.u.role === 'manager') await setPayrollId(org, e.id, b.payrollId);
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
      await q('update users set active = false, invite_token = null, badge_pin = null, identifier = null, is_lead = false, left_at = $2 where id = $1', [e.id, today()]);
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
      if (!can.costs(c.access)) throw new UserError('Réservé à la direction et à la comptabilité.');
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
      const name = str(b.name, 80), kind = str(b.kind, 30) || 'Hôtel', hk = splitPostes(str(b.housekeepingPoste, 120)).join(', ') || 'Étages';
      const cur = await one<{ city: string; address: string | null; postcode: string | null; lat: number | null; lon: number | null }>('select city, address, postcode, lat, lon from orgs where id = $1', [org]);
      let where = { city: cur!.city, address: cur!.address, postcode: cur!.postcode, lat: cur!.lat, lon: cur!.lon };
      if (b.place || b.address != null) {
        const p = cleanPlace(b.place) || (await placeFromText(str(b.address, 200)));
        if (!p) throw new UserError("Choisissez l'adresse dans la liste, ou tapez-la avec le code postal et la ville.");
        where = { city: p.city, address: p.label, postcode: p.postcode || null, lat: p.lat, lon: p.lon };
      } else if (str(b.city, 60)) where.city = str(b.city, 60);
      const city = where.city;
      const md = Math.round(Number(b.minDepart)), mr = Math.round(Number(b.minRecouche)), wm = Math.round(Number(b.workMinutes));
      if (!name) throw new UserError("Indiquez le nom de l'établissement.");
      if (!(md >= 5 && md <= 180 && mr >= 5 && mr <= 180)) throw new UserError('Les minutes par chambre doivent être entre 5 et 180.');
      if (!(wm >= 60 && wm <= 720)) throw new UserError('La journée de travail doit être entre 1 h et 12 h.');
      const presets: Preset[] = (Array.isArray(b.presets) ? b.presets : []).slice(0, 8)
        .map((p: any) => ({ label: str(p?.label, 20), start: String(p?.start || ''), end: String(p?.end || '') }))
        .filter((p: Preset) => p.label && isTime(p.start) && isTime(p.end));
      await q(
        `update orgs set name = $1, kind = $2, housekeeping_poste = $3, min_depart = $4, min_recouche = $5, work_minutes = $6, presets = $7, city = $8, search_key = $9,
            address = $10, postcode = $11, lat = $12, lon = $13
          where id = $14`, [name, kind, hk, md, mr, wm, JSON.stringify(presets), city, orgSearchKey(name, `${city} ${where.postcode || ''}`, kind),
          where.address, where.postcode, where.lat, where.lon, org]);
      return ok();
    }

    case 'services-save': {
      ownerOnly(c);
      const list = Array.isArray(b.services) ? b.services : [];
      if (!list.length) throw new UserError('Gardez au moins un service.');
      if (list.length > MAX_SERVICES) throw new UserError(`${MAX_SERVICES} services au maximum.`);
      const cur = await one<{ services: Service[] | null }>('select services from orgs where id = $1', [org]);
      const known = new Set((cur?.services || []).map((x) => x.id));
      const used = new Set<string>();
      const out: Service[] = list.map((x: any) => {
        const label = str(x.label, 20);
        if (!label) throw new UserError('Donnez un nom à chaque service (Midi, Soir…).');
        if (!isTime(x.start) || !isTime(x.end) || x.start === x.end) throw new UserError(`Vérifiez les horaires du service « ${label} ».`);
        let id = typeof x.id === 'string' && /^[a-z0-9-]{1,24}$/.test(x.id) && (known.has(x.id) || !cur?.services) ? x.id : '';
        if (!id || used.has(id)) id = `s${Math.random().toString(36).slice(2, 8)}`;
        used.add(id);
        return { id, label, start: x.start, end: x.end };
      });
      await q('update orgs set services = $1 where id = $2', [JSON.stringify(out), org]);
      return ok();
    }

    case 'mins-save': {
      // Minimum par poste et par service, tous les jours. Réglé par la direction.
      if (!c.all) throw new UserError('Seule la direction règle les minimums.');
      const o = await one<any>('select kind, services from orgs where id = $1', [org]);
      const act = activityOf(o.kind);
      const services: Service[] = Array.isArray(o.services) && o.services.length ? o.services : defaultServices(act.mode, act.unit);
      // Les minimums sont rattachés aux services : on fige les services proposés par défaut dès le premier enregistrement.
      if (!o.services) await q('update orgs set services = $1 where id = $2 and services is null', [JSON.stringify(services), org]);
      const mins = cleanMins(b.mins, services.map((v) => v.id));
      await q('update orgs set min_rules = $1 where id = $2', [JSON.stringify(mins), org]);
      return ok({ mins });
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

    case 'learn-from-planning': {
      // Depuis Effectif : reprendre les services d'après le planning (9 semaines autour de la semaine vue).
      ownerOnly(c);
      if (!isDate(b.start)) throw new UserError('Semaine invalide.');
      const r = await learnFromPlanning(org, addDays(b.start, -28), addDays(b.start, 34), { services: true });
      if (!r.services) throw new UserError('Rien au planning autour de cette semaine.');
      return ok(r);
    }

    case 'absence-set': {
      // Un code d'absence sur un jour (vide = on l'enlève). Les horaires de ce jour-là sont retirés.
      const e = await employeeOf(c, b.userId);
      notOtherLead(c, e);
      if (!isDate(b.day)) throw new UserError('Jour invalide.');
      await assertOpen(c, b.day);
      const code = str(b.code, 12).toUpperCase();
      if (!code) {
        const was = await one<{ code: string }>('delete from absences where user_id = $1 and day = $2 returning code', [e.id, b.day]);
        if (was) await audit(c, { type: 'absence-removed', target: e.id, day: b.day, summary: `Absence retirée · ${e.name}`, before: `${shortDay(b.day)} : ${absLabel(was.code)}` });
        return ok();
      }
      if (!/^[\p{L}]{1,12}$/u.test(code)) throw new UserError('Un code en lettres, 12 au plus (ex. CP).');
      await tx(async (k) => {
        await k.query('delete from shifts where user_id = $1 and day = $2 and not p_on', [e.id, b.day]);
        await k.query('update shifts set d_on = false, updated_at = now() where user_id = $1 and day = $2 and p_on', [e.id, b.day]);
        await k.query(`insert into absences(org_id, user_id, day, code) values ($1, $2, $3, $4)
                       on conflict (user_id, day) do update set code = excluded.code`, [org, e.id, b.day, code]);
      });
      await audit(c, { type: 'absence-set', target: e.id, day: b.day, summary: `Absence marquée · ${e.name}`, after: `${shortDay(b.day)} : ${absLabel(code)}` });
      return ok();
    }

    case 'postes-bulk': {
      // Changer le poste de plusieurs personnes. Ce qui dépend des postes suit : chambres suivies, salle et cuisine,
      // managers de ces postes, minimums et paliers.
      if (!c.all) throw new UserError('Seule la direction change le poste de plusieurs personnes à la fois.');
      const poste = str(b.poste, 40);
      if (!poste) throw new UserError('Indiquez le nouveau poste.');
      const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(String))].slice(0, 500);
      if (!ids.length) throw new UserError('Cochez au moins une personne.');
      const people = await q<{ id: string; poste: string }>(
        `select id, poste from users where org_id = $1 and role = 'employee' and active and id::text = any($2::text[])`, [org, ids]);
      if (people.length !== ids.length) throw new UserError("Une des personnes cochées n'est plus dans l'équipe.");
      // Même métier, autre nom (coché) : le nouveau poste prend la place de l'ancien partout. Décoché : un changement de métier.
      const track = b.track !== false;
      const olds = sortPostes(people.map((p) => p.poste || '').filter((p) => p && !samePoste(p, poste)));
      const has = (l: string[], p: string) => l.some((x) => samePoste(x, p));
      const out = await tx(async (k) => {
        await k.query('update users set poste = $1 where id = any($2::uuid[])', [poste, people.map((p) => p.id)]);
        const still = (await k.query<{ poste: string }>(`select distinct poste from users where org_id = $1 and role = 'employee' and active`, [org])).rows.map((r) => r.poste || '');
        const gone = olds.filter((o) => !has(still, o));
        // Une liste de postes qui contenait un ancien poste : le nouveau y entre, les postes que plus personne n'occupe en sortent.
        const relist = (l: string[], add: boolean) => {
          if (!l.some((x) => has(olds, x))) return null;
          const next = [...l.filter((x) => !has(gone, x)), ...(add && !has(l, poste) ? [poste] : [])];
          return next.length ? next : l;
        };
        const o = (await k.query('select housekeeping_poste, floor_postes, kitchen_postes, min_rules, cover_rules from orgs where id = $1', [org])).rows[0];
        const hk = relist(splitPostes(o.housekeeping_poste), track);
        const floor = relist(splitPostes(o.floor_postes), track), kitchen = relist(splitPostes(o.kitchen_postes), track);
        if (hk) await k.query('update orgs set housekeeping_poste = $1 where id = $2', [hk.join(', '), org]);
        if (floor) await k.query('update orgs set floor_postes = $1 where id = $2', [floor.join(', '), org]);
        if (kitchen) await k.query('update orgs set kitchen_postes = $1 where id = $2', [kitchen.join(', '), org]);
        // Même métier sous un autre nom : le manager de l'ancien poste garde la main sur les mêmes personnes.
        for (const l of (await k.query<{ id: string; lead_postes: string[] | null }>('select id, lead_postes from users where org_id = $1 and is_lead', [org])).rows) {
          const next = relist(l.lead_postes || [], track);
          if (next) await k.query('update users set lead_postes = $1 where id = $2', [next, l.id]);
        }
        // Minimums et paliers d'un poste que plus personne n'occupe : ils passent au nouveau poste.
        const move = (list: any[]) => {
          if (!Array.isArray(list) || !gone.length) return null;
          let moved = false;
          const res = list.flatMap((r) => {
            if (!has(gone, r.poste)) return [r];
            moved = true;
            return list.some((x) => samePoste(x.poste, poste) && (x.service === undefined || x.service === r.service)) ? [] : [{ ...r, poste }];
          });
          return moved ? res : null;
        };
        const mins = move(o.min_rules), rules = move(o.cover_rules);
        if (mins) await k.query('update orgs set min_rules = $1 where id = $2', [JSON.stringify(mins), org]);
        if (rules) await k.query('update orgs set cover_rules = $1 where id = $2', [JSON.stringify(rules), org]);
        return { gone, housekeeping: (hk || splitPostes(o.housekeeping_poste)).join(', ') };
      });
      await audit(c, { type: 'postes-changed', summary: `Poste changé · ${people.length} ${people.length > 1 ? 'personnes' : 'personne'}`, before: olds.join(', '), after: poste });
      return ok({ changed: people.length, poste, ...out });
    }

    case 'cp-base-set': {
      // Le solde de congés payés à une date, repris de la paie (par exemple le « reste à prendre » du dernier bulletin).
      const e = await employeeOf(c, b.id);
      notOtherLead(c, e);
      const base = Number(String(b.base ?? '').replace(',', '.'));
      if (!Number.isFinite(base) || base < -60 || base > 200) throw new UserError('Un nombre de jours entre -60 et 200.');
      if (!isDate(b.at) || b.at > today()) throw new UserError('Une date passée ou aujourd’hui.');
      await q('update users set cp_base = $1, cp_base_at = $2 where id = $3', [Math.round(base * 10) / 10, b.at, e.id]);
      await audit(c, { type: 'cp-base', target: e.id, summary: `Solde de congés repris · ${e.name}`, after: `${String(base).replace('.', ',')} jours au ${dayMonth(b.at)}` });
      return ok({ leave: (await leavesOf(org, [e.id])).get(e.id) || null });
    }

    case 'hours-validate': {
      // Valider les heures badgées d'une semaine (une personne ou plusieurs) ; « undo » retire la validation.
      const start = startOf(b.start);
      if (start > today()) throw new UserError('Cette semaine n’a pas commencé.');
      await assertOpen(c, addDays(start, 6));
      const ids: string[] = [...new Set<string>((Array.isArray(b.ids) ? b.ids : []).map(String))].slice(0, 500);
      const allowed = new Set(await allowedIds(c));
      const people = ids.filter((id) => allowed.has(id) && id !== c.u.id);
      if (!people.length) throw new UserError('Personne à valider.');
      if (b.undo) { await q('delete from hours_validations where week_start = $1 and user_id = any($2::uuid[])', [start, people]); return ok({ count: people.length }); }
      const sessions = await sessionsFor(org, people, start);
      for (const id of people) {
        const worked = (sessions.get(id) || []).reduce((t, x) => t + x.workMin, 0);
        await q(`insert into hours_validations(org_id, user_id, week_start, worked_min, validated_by) values ($1, $2, $3, $4, $5)
                 on conflict (user_id, week_start) do update set worked_min = excluded.worked_min, validated_by = excluded.validated_by, validated_at = now()`,
          [org, id, start, worked, c.u.id]);
      }
      await audit(c, { type: 'hours-validated', day: start, summary: `Heures validées · ${people.length} ${people.length > 1 ? 'personnes' : 'personne'}, semaine ${weekLabel(start)}` });
      return ok({ count: people.length });
    }

    case 'org-add': {
      // Ajouter un établissement au groupe : même compte de direction, équipe et planning à part.
      if (c.access !== 'admin') throw new UserError("Seul l'administrateur du groupe ajoute un établissement.");
      const name = str(b.name, 80), kind = str(b.kind, 30) || 'Hôtel', city = str(b.city, 60);
      if (!name || city.length < 2) throw new UserError("Indiquez le nom et la ville de l'établissement.");
      const ids = await orgIdsOf(c);
      if (ids.length >= 30) throw new UserError('30 établissements au plus pour un compte.');
      const id = await tx(async (k) => {
        // Un établissement ajouté depuis la démo est effacé avec elle.
        const o = await k.query(`insert into orgs(name, kind, city, search_key, kiosk_token, presets, is_demo)
                                 select $1, $2, $3, $4, $5, $6, is_demo from orgs where id = $7 returning id`,
          [name, kind, city, orgSearchKey(name, city, kind), newToken(18), JSON.stringify(DEFAULT_PRESETS), org]);
        await k.query(`insert into org_access(user_id, org_id) values ($1, $2), ($1, $3) on conflict do nothing`, [c.u.id, org, o.rows[0].id]);
        return o.rows[0].id as string;
      });
      await audit(c, { type: 'org-added', summary: `Établissement ajouté · ${name}`, after: `${kind}, ${city}` });
      return ok({ id });
    }

    case 'org-switch': {
      // Ouvrir un autre établissement du groupe : tout l'espace responsable passe sur lui.
      direction(c);
      const target = String(b.orgId || '');
      if (!(await orgIdsOf(c)).includes(target)) throw new UserError('Établissement introuvable.');
      await q(`insert into org_access(user_id, org_id) values ($1, $2) on conflict do nothing`, [c.u.id, org]);
      await q('update users set org_id = $1 where id = $2', [target, c.u.id]);
      return ok();
    }

    case 'autoplan': {
      // Compléter le planning de la semaine : aperçu d'abord ; « apply » ajoute les horaires proposés, à publier ensuite.
      const start = startOf(b.start);
      const res = await autoPlan(c, start);
      if (!b.apply) return ok(res);
      await assertOpen(c, ...new Set(res.proposals.map((x) => x.day)));
      if (!res.proposals.length) return ok({ ...res, added: 0 });
      await tx(async (k) => {
        for (const x of res.proposals) await k.query('insert into shifts(org_id, user_id, day, d_start, d_end, d_label) values ($1, $2, $3, $4, $5, $6)', [org, x.userId, x.day, x.start, x.end, x.label]);
      });
      await audit(c, { type: 'autoplan', day: start, summary: `Planning complété automatiquement · ${res.proposals.length} horaires, semaine ${weekLabel(start)}`,
        after: res.proposals.map((x) => `${shortDay(x.day)} ${x.name.split(' ')[0]} ${x.start}–${x.end}`).join(', ').slice(0, 1900) });
      return ok({ ...res, added: res.proposals.length });
    }

    case 'mission-create': {
      // Publier une mission : un horaire à pourvoir, envoyé aux personnes du poste (ou à toute l'équipe) libres ce jour-là.
      if (!isDate(b.day) || b.day < today()) throw new UserError('Choisissez un jour à venir.');
      if (!isTime(b.start) || !isTime(b.end) || b.start === b.end) throw new UserError('Indiquez l’horaire de la mission.');
      const everyone = b.to === 'all';
      const poste = everyone ? '*' : str(b.poste, 40);
      if (!poste) throw new UserError('Indiquez le poste.');
      if (!everyone && !c.all && !c.postes.includes(normPoste(poste))) throw new UserError('Ce poste n’est pas dans votre équipe.');
      const places = Math.round(Number(b.places) || 1);
      if (!(places >= 1 && places <= 20)) throw new UserError('De 1 à 20 places.');
      const open = await one<{ n: number }>(`select count(*)::int as n from missions where org_id = $1 and status = 'open' and day >= $2`, [org, today()]);
      if ((open?.n ?? 0) >= 30) throw new UserError('30 missions ouvertes au plus.');
      const m = await one<{ id: string }>(`insert into missions(org_id, day, t_start, t_end, poste, places, note, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [org, b.day, b.start, b.end, poste, places, str(b.note, 200), c.u.id]);
      const who = (await q<{ id: string; poste: string; skills: string[] }>(
        `select u.id, u.poste, u.skills from users u where u.org_id = $1 and u.role = 'employee' and u.active and u.id <> $2
            and not exists (select 1 from shifts s where s.user_id = u.id and s.day = $3 and (s.d_on or s.p_on))
            and not exists (select 1 from absences x where x.user_id = u.id and x.day = $3)
            and (u.contract <> 'interim' or (u.mission_start <= $3 and u.mission_end >= $3))`, [org, c.u.id, b.day]))
        .filter((u) => everyone || canDo(u, poste));
      await sendPush(who.map((u) => u.id), { title: 'Mission à pourvoir', body: `${cap(rangeText(b.day, b.day))}, ${b.start}–${b.end}${everyone ? '' : ` · ${poste}`}. Dites si vous êtes disponible.`, url: '/espace#planning' }, originOf(req)).catch(() => 0);
      await audit(c, { type: 'mission-created', day: b.day, summary: `Mission publiée · ${everyone ? 'toute l’équipe' : poste}`, after: `${shortDay(b.day)} ${b.start}–${b.end}, ${places} place${places > 1 ? 's' : ''}` });
      return ok({ id: m!.id, sent: who.length });
    }

    case 'mission-choose': {
      // Choisir parmi les personnes qui se sont proposées : l'horaire est ajouté et publié dans leur planning, elles sont prévenues.
      const m = await one<any>('select * from missions where id::text = $1 and org_id = $2', [String(b.id || ''), org]);
      if (!m || m.status === 'cancelled') throw new UserError('Mission introuvable.');
      const ids: string[] = [...new Set<string>((Array.isArray(b.userIds) ? b.userIds : []).map(String))];
      if (!ids.length) throw new UserError('Choisissez au moins une personne.');
      await assertOpen(c, m.day);
      if (m.replaces_shift) {
        // Un remplacement d'urgence : une seule personne, qui prend l'horaire de la personne absente.
        if (ids.length !== 1) throw new UserError('Choisissez une seule personne pour ce remplacement.');
        const sh = await shiftForReplace(c, m.replaces_shift);
        const e = await employeeOf(c, ids[0]);
        const r = await doReplace(c, sh, e, originOf(req));
        return ok({ chosen: 1, filled: true, replaced: true, when: r.when });
      }
      const chosen = (await q<{ user_id: string }>(`select user_id from mission_applicants where mission_id = $1 and status = 'chosen'`, [m.id])).length;
      if (chosen + ids.length > m.places) throw new UserError(`${m.places} place${m.places > 1 ? 's' : ''} pour cette mission.`);
      const people = [];
      for (const id of ids) {
        const e = await employeeOf(c, id);
        if (!(await one(`select 1 from mission_applicants where mission_id = $1 and user_id = $2 and status = 'applied'`, [m.id, e.id]))) throw new UserError(`${e.name} ne s'est pas proposé.`);
        if (await one('select 1 from shifts where user_id = $1 and day = $2 and (d_on or p_on)', [e.id, m.day])) throw new UserError(`${e.name} travaille déjà ce jour-là.`);
        people.push(e);
      }
      const when = `${rangeText(m.day, m.day)}, ${m.t_start}–${m.t_end}`;
      await tx(async (k) => {
        for (const e of people) {
          await k.query(`insert into shifts(org_id, user_id, day, d_start, d_end, d_label, p_on, p_start, p_end, p_label) values ($1, $2, $3, $4, $5, 'Mission', true, $4, $5, 'Mission')`, [org, e.id, m.day, m.t_start, m.t_end]);
          await k.query(`update mission_applicants set status = 'chosen' where mission_id = $1 and user_id = $2`, [m.id, e.id]);
          await k.query('insert into notifications(org_id, user_id, week_start, title, body) values ($1, $2, null, $3, $4)', [org, e.id, 'Mission confirmée', `Vous êtes choisi ${when}. L’horaire est dans votre planning.`]);
        }
        if (chosen + people.length >= m.places) {
          await k.query(`update missions set status = 'filled' where id = $1`, [m.id]);
          await k.query(`update mission_applicants set status = 'not_chosen' where mission_id = $1 and status = 'applied'`, [m.id]);
        }
      });
      await sendPush(people.map((e) => e.id), { title: 'Mission confirmée', body: when, url: '/espace#planning' }, originOf(req)).catch(() => 0);
      await audit(c, { type: 'mission-filled', day: m.day, summary: `Mission attribuée · ${people.map((e) => e.name).join(', ')}`, after: when });
      return ok({ chosen: people.length, filled: chosen + people.length >= m.places });
    }

    case 'mission-cancel': {
      const m = await one<any>(`update missions set status = 'cancelled' where id::text = $1 and org_id = $2 and status = 'open' returning id, day, t_start, t_end`, [String(b.id || ''), org]);
      if (!m) throw new UserError('Cette mission n’est plus ouverte.');
      const apps = await q<{ user_id: string }>(`select user_id from mission_applicants where mission_id = $1 and status = 'applied'`, [m.id]);
      await sendPush(apps.map((x) => x.user_id), { title: 'Mission annulée', body: `${cap(rangeText(m.day, m.day))}, ${m.t_start}–${m.t_end}.`, url: '/espace#planning' }, originOf(req)).catch(() => 0);
      return ok();
    }

    case 'swap-decide': {
      // Valider un échange : l'horaire publié passe au collègue, tel quel (pas besoin de republier). Refuser : rien ne change.
      const w = await one<any>('select * from shift_swaps where id::text = $1 and org_id = $2', [String(b.id || ''), org]);
      if (!w || w.status !== 'taken') throw new UserError('Cet échange n’est plus à valider.');
      const from = await employeeOf(c, w.from_user), to = await employeeOf(c, w.to_user);
      if (from.id === c.u.id || to.id === c.u.id) throw new UserError('Un échange qui vous concerne est validé par la direction.');
      notOtherLead(c, from); notOtherLead(c, to);
      const approve = b.approve === true;
      if (approve) await assertOpen(c, w.day);
      const when = `${rangeText(w.day, w.day)}, ${w.t_start}–${w.t_end}`;
      await tx(async (k) => {
        if (approve) {
          const sh = (await k.query(`select id from shifts where id = $1 and user_id = $2 and p_on and d_on and p_start = $3 and p_end = $4 and day = $5`,
            [w.shift_id, from.id, w.t_start, w.t_end, w.day])).rows[0];
          if (!sh) throw new UserError('L’horaire a changé depuis la proposition : refusez l’échange et refaites-le si besoin.');
          if ((await k.query('select 1 from absences where user_id = $1 and day = $2', [to.id, w.day])).rowCount) throw new UserError(`${to.name} est absent ce jour-là.`);
          await k.query('update shifts set user_id = $1, updated_at = now() where id = $2', [to.id, w.shift_id]);
        }
        await k.query(`update shift_swaps set status = $1, decided_by = $2, decided_at = now() where id = $3`, [approve ? 'approved' : 'refused', c.u.id, w.id]);
        const title = approve ? "Échange d'horaire validé" : "Échange d'horaire refusé";
        await k.query('insert into notifications(org_id, user_id, week_start, title, body) values ($1, $2, null, $3, $4), ($1, $5, null, $3, $6)',
          [org, from.id, title, approve ? `Votre horaire ${when} est maintenant celui de ${to.name}.` : `Vous gardez votre horaire ${when}.`,
            to.id, approve ? `Vous travaillez ${when} à la place de ${from.name}.` : `L’horaire ${when} reste à ${from.name}.`]);
      });
      await sendPush([from.id, to.id], { title: approve ? "Échange d'horaire validé" : "Échange d'horaire refusé", body: when, url: '/espace#planning' }, originOf(req)).catch(() => 0);
      await audit(c, { type: approve ? 'swap-approved' : 'swap-refused', target: to.id, day: w.day, summary: `Échange ${approve ? 'validé' : 'refusé'} · ${from.name} → ${to.name}`, after: when });
      return ok({ approved: approve });
    }

    case 'absence-decide': {
      // Répondre à une demande d'absence. Acceptée : chaque jour est marqué au planning, ses horaires de ces jours-là sont retirés.
      const r = await one<any>('select * from absence_requests where id::text = $1 and org_id = $2', [String(b.id || ''), org]);
      if (!r) throw new UserError('Demande introuvable.');
      if (r.status === 'cancelled') throw new UserError('La personne a annulé sa demande.');
      if (r.status !== 'pending') throw new UserError('Cette demande a déjà reçu une réponse.');
      const e = await employeeOf(c, r.user_id);
      if (e.id === c.u.id) throw new UserError('Votre propre demande est validée par la direction.');
      notOtherLead(c, e);
      const approve = b.approve === true;
      const answer = str(b.answer, 300);
      const days = daysBetween(r.day_from, r.day_to);
      if (approve) await assertOpen(c, ...days);
      const label = absLabel(r.code);
      const title = approve ? `${label} : demande acceptée` : `${label} : demande refusée`;
      const body = `${cap(rangeText(r.day_from, r.day_to))}.${answer ? `\n${answer}` : ''}`;
      const removed = await tx(async (k) => {
        const upd = await k.query(`update absence_requests set status = $1, answer = $2, decided_by = $3, decided_at = now() where id = $4 and status = 'pending'`,
          [approve ? 'approved' : 'refused', answer, c.u.id, r.id]);
        if (!upd.rowCount) throw new UserError('Cette demande a déjà reçu une réponse.');
        let n = 0;
        if (approve) {
          n += (await k.query('delete from shifts where user_id = $1 and day = any($2::date[]) and not p_on', [e.id, days])).rowCount || 0;
          n += (await k.query('update shifts set d_on = false, updated_at = now() where user_id = $1 and day = any($2::date[]) and p_on and d_on', [e.id, days])).rowCount || 0;
          await k.query(`insert into absences(org_id, user_id, day, code) select $1, $2, d, $3 from unnest($4::date[]) as d
                         on conflict (user_id, day) do update set code = excluded.code`, [org, e.id, r.code, days]);
        }
        await k.query('insert into notifications(org_id, user_id, week_start, title, body) values ($1, $2, null, $3, $4)', [org, e.id, title, body]);
        return n;
      });
      await sendPush([e.id], { title, body, url: '/espace#planning' }, originOf(req)).catch(() => 0);
      await audit(c, { type: approve ? 'absence-approved' : 'absence-refused', target: e.id, day: r.day_from,
        summary: `Demande d'absence ${approve ? 'acceptée' : 'refusée'} · ${e.name}`, after: `${label} ${rangeText(r.day_from, r.day_to)}${answer ? ` — « ${answer} »` : ''}` });
      return ok({ approved: approve, days: days.length, removed });
    }

    case 'api-key-create': {
      // Nouvelle clé d'API : affichée une seule fois ; on ne garde que son empreinte. Geste sensible : son propre mot de passe.
      if (!c.owner) throw new UserError('Réservé à la direction.');
      await confirmSelf(c, b.password);
      const name = str(b.name, 60);
      if (!name) throw new UserError('Donnez un nom à la clé (ex. « Logiciel de paie du groupe »).');
      const scopes = [...new Set<string>((Array.isArray(b.scopes) ? b.scopes : []).filter(isScope))];
      if (!scopes.length) throw new UserError('Cochez au moins un droit.');
      const mine = await orgIdsOf(c);
      const orgIds = c.access === 'admin' && Array.isArray(b.orgIds) ? [...new Set<string>(b.orgIds.map(String))].filter((id) => mine.includes(id) && id !== org) : [];
      const days = b.expires === '90' ? 90 : b.expires === '365' ? 365 : null;
      const active = await one<{ n: number }>(`select count(*)::int as n from api_keys where org_id = $1 and revoked_at is null`, [org]);
      if ((active?.n ?? 0) >= 10) throw new UserError('10 clés actives au plus : révoquez-en une.');
      const k = newApiKey();
      const r = await one<{ id: string }>(`insert into api_keys(org_id, name, prefix, key_hash, scopes, org_ids, created_by, expires_at)
                                           values ($1, $2, $3, $4, $5, $6, $7, case when $8::int is null then null else now() + make_interval(days => $8::int) end) returning id`,
        [org, name, k.prefix, k.hash, scopes, orgIds, c.u.id, days]);
      await audit(c, { type: 'api-key-created', summary: `Clé d’API créée · ${name}`, after: `${scopes.join(', ')}${orgIds.length ? `, ${orgIds.length + 1} établissements` : ''}${days ? `, ${days} jours` : ''}` });
      return ok({ id: r!.id, key: k.key, prefix: k.prefix });
    }

    case 'api-key-revoke': {
      if (!c.owner) throw new UserError('Réservé à la direction.');
      const r = await one<{ name: string }>('update api_keys set revoked_at = now() where id::text = $1 and org_id = $2 and revoked_at is null returning name', [String(b.id || ''), org]);
      if (!r) throw new UserError('Clé introuvable ou déjà révoquée.');
      await audit(c, { type: 'api-key-revoked', summary: `Clé d’API révoquée · ${r.name}` });
      return ok();
    }

    case 'payroll-codes-save': {
      // Les codes du dossier Silae de l'entreprise (donnés par le gestionnaire de paie).
      direction(c);
      if (!c.owner && c.access !== 'accountant') throw new UserError('Réservé à la direction et à la comptabilité.');
      const silae = cleanSilae(b.silae);
      await q(`update orgs set payroll = coalesce(payroll, '{}'::jsonb) || jsonb_build_object('silae', $2::jsonb) where id = $1`, [org, JSON.stringify(silae)]);
      await audit(c, { type: 'payroll-codes', summary: 'Codes de paie (Silae) enregistrés', after: [...Object.entries(silae.hs).map(([k, v]) => `${k}=HS-${v}`), ...Object.entries(silae.abs).map(([k, v]) => `${k}=AB-${v}`), ...Object.entries(silae.ev).map(([k, v]) => `${k}=EV-${v}`)].join(', ').slice(0, 1900) });
      return ok({ codes: silae });
    }

    case 'payroll-ids-save': {
      // Les matricules de paie (tels qu'ils sont dans le logiciel de paie).
      direction(c);
      const ids = b.ids && typeof b.ids === 'object' ? b.ids : {};
      const team = new Map((await q<any>(`select id, name, poste from users where org_id = $1 and role = 'employee' and active`, [org])).filter((x) => sees(c, x)).map((x) => [x.id, x]));
      const seen = new Map<string, string>();
      let n = 0;
      for (const [id, raw] of Object.entries(ids).slice(0, 1000)) {
        if (!team.has(id)) continue;
        const v = str(raw, 30).replace(/[;"\r\n]/g, '');
        if (v && seen.has(v)) throw new UserError(`Le matricule ${v} est donné à deux personnes (${seen.get(v)} et ${team.get(id).name}).`);
        if (v) seen.set(v, team.get(id).name);
        await q('update users set payroll_id = $1 where id = $2', [v || null, id]);
        n++;
      }
      // Un matricule déjà pris par quelqu'un d'autre de l'établissement (pas dans cet envoi).
      const dup = await one<{ payroll_id: string }>(`select payroll_id from users where org_id = $1 and role = 'employee' and active and payroll_id is not null group by payroll_id having count(*) > 1 limit 1`, [org]);
      if (dup) throw new UserError(`Le matricule ${dup.payroll_id} est donné à deux personnes : corrigez-le.`);
      if (n) await audit(c, { type: 'payroll-ids', summary: `Matricules de paie enregistrés · ${n} personne${n > 1 ? 's' : ''}` });
      return ok({ saved: n });
    }

    case 'replace-ask': {
      // Remplacement d'urgence : prévenir les personnes choisies ; celles qui peuvent venir répondent dans leur appli.
      if (!can.plan(c.access)) throw new UserError('Réservé à la direction et aux managers.');
      const sh = await shiftForReplace(c, b.shiftId);
      if (sh.day < today()) throw new UserError('Cet horaire est passé.');
      await assertOpen(c, sh.day);
      const view = await replaceView(c, sh);
      const pool = [...view.eligible, ...view.others];
      const ids: string[] = [...new Set<string>((Array.isArray(b.userIds) ? b.userIds : []).map(String))].filter((id) => pool.some((x: any) => x.id === id && x.ok));
      if (!ids.length) throw new UserError('Cochez au moins une personne libre ce jour-là.');
      let m = view.mission ? await one<any>('select id, invited from missions where id = $1', [view.mission.id]) : null;
      if (m) await q('update missions set invited = (select array(select distinct unnest(coalesce(invited, $2::uuid[]) || $2::uuid[]))) where id = $1', [m.id, ids]);
      else m = await one<any>(`insert into missions(org_id, day, t_start, t_end, poste, places, note, created_by, urgent, replaces_shift, replaces_user, invited)
                               values ($1, $2, $3, $4, $5, 1, $6, $7, true, $8, $9, $10) returning id`,
        [org, sh.day, sh.start, sh.end, sh.poste || '*', str(b.note, 200), c.u.id, sh.id, sh.user_id, ids]);
      const when = `${cap(rangeText(sh.day, sh.day))}, ${sh.start}–${sh.end}`;
      await q(`insert into notifications(org_id, user_id, week_start, title, body) select $1, x, null, $2, $3 from unnest($4::uuid[]) as x`,
        [org, 'Remplacement urgent', `${when}${sh.poste ? ` · ${sh.poste}` : ''}. Pouvez-vous venir ? Répondez dans Planning.`, ids]);
      await sendPush(ids, { title: 'Remplacement urgent', body: `${when}${sh.poste ? ` · ${sh.poste}` : ''}. Pouvez-vous venir ?`, url: '/espace#planning' }, originOf(req)).catch(() => 0);
      await audit(c, { type: 'replace-asked', target: sh.user_id, day: sh.day, summary: `Remplacement demandé · ${sh.name}`, after: `${ids.length} personne${ids.length > 1 ? 's' : ''} prévenue${ids.length > 1 ? 's' : ''}, ${sh.start}–${sh.end}` });
      return ok({ id: m!.id, sent: ids.length });
    }

    case 'replace-assign': {
      // Mettre directement quelqu'un à la place (après un appel, ou parmi ceux qui ont dit oui).
      if (!can.plan(c.access)) throw new UserError('Réservé à la direction et aux managers.');
      const sh = await shiftForReplace(c, b.shiftId);
      const e = await employeeOf(c, b.userId);
      if (e.id === sh.user_id) throw new UserError('Choisissez une autre personne.');
      const r = await doReplace(c, sh, e, originOf(req));
      return ok({ ...r, name: e.name });
    }

    case 'month-close': {
      // Clôturer un mois terminé : après vérification, il est verrouillé (horaires, absences, validations).
      direction(c);
      if (!can.close(c.access)) throw new UserError('Réservé à la direction et à la comptabilité.');
      if (!isMonth(b.month)) throw new UserError('Mois invalide.');
      if (b.month >= today().slice(0, 7)) throw new UserError('On clôture un mois terminé.');
      const v = await closureView(c, b.month);
      if (v.closed) throw new UserError('Ce mois est déjà clôturé.');
      if (v.issues && b.force !== true) return ok({ closed: false, issues: v.issues });
      await q(`insert into month_closures(org_id, month, status, closed_by, closed_at) values ($1, $2, 'closed', $3, now())
               on conflict (org_id, month) do update set status = 'closed', closed_by = excluded.closed_by, closed_at = now()`, [org, b.month, c.u.id]);
      await audit(c, { type: 'month-closed', day: `${b.month}-01`, summary: `Mois clôturé · ${v.label}`,
        after: v.issues ? `Clôturé avec ${v.issues} point${v.issues > 1 ? 's' : ''} encore à vérifier : ${v.checks.filter((x) => x.count).map((x) => `${x.label.toLowerCase()} (${x.count})`).join(', ')}` : 'Tout était vérifié.' });
      return ok({ closed: true });
    }

    case 'month-reopen': {
      // Rouvrir exceptionnellement un mois clôturé : la direction seulement, avec un motif gardé dans l'historique.
      direction(c);
      if (!can.reopen(c.access)) throw new UserError('Seule la direction rouvre un mois clôturé.');
      if (!isMonth(b.month)) throw new UserError('Mois invalide.');
      const reason = str(b.reason, 300);
      if (reason.length < 5) throw new UserError('Indiquez pourquoi vous rouvrez ce mois (il reste dans l’historique).');
      const r = await one(`update month_closures set status = 'open', reopened_by = $3, reopened_at = now(), reason = $4 where org_id = $1 and month = $2 and status = 'closed' returning month`,
        [org, b.month, c.u.id, reason]);
      if (!r) throw new UserError('Ce mois n’est pas clôturé.');
      await audit(c, { type: 'month-reopened', day: `${b.month}-01`, summary: `Mois rouvert · ${monthLabel(b.month)}`, after: `Motif : ${reason}` });
      return ok({ reopened: true });
    }

    case 'access-invite': {
      // Donner un accès à la direction, à la RH ou à la comptabilité : un lien personnel pour créer son mot de passe.
      if (!c.owner) throw new UserError('Réservé à la direction.');
      const access = asAccess(b.access);
      if (!ACCESSES.includes(b.access)) throw new UserError("Choisissez le type d'accès.");
      if (access === 'admin' && c.access !== 'admin') throw new UserError('Seul un administrateur du groupe nomme un autre administrateur.');
      const name = str(b.name, 80);
      if (!name) throw new UserError('Indiquez le nom de la personne.');
      const mine = await orgIdsOf(c);
      const wanted: string[] = c.access === 'admin' && Array.isArray(b.orgIds) ? [...new Set<string>(b.orgIds.map(String))].filter((id) => mine.includes(id)) : [];
      const orgs = [...new Set([org, ...wanted])];
      const n = await one<{ n: number }>(`select count(*)::int as n from users where active and role = 'manager' and org_id = $1`, [org]);
      if ((n?.n ?? 0) >= 30) throw new UserError('30 accès de direction au plus par établissement.');
      const token = newToken();
      const u = await one<{ id: string }>(`insert into users(org_id, role, name, access, invite_token, invite_expires) values ($1, 'manager', $2, $3, $4, now() + interval '7 days') returning id`, [org, name, access, token]);
      if (orgs.length > 1) await q(`insert into org_access(user_id, org_id) select $1, x from unnest($2::uuid[]) as x on conflict do nothing`, [u!.id, orgs]);
      await audit(c, { type: 'access-added', summary: `Accès donné · ${name}`, after: `${ACCESS_LABEL[access]}${orgs.length > 1 ? `, ${orgs.length} établissements` : ''}` });
      return ok({ id: u!.id, token });
    }

    case 'access-update': {
      const t = await directionTarget(c, b.id);
      if (!ACCESSES.includes(b.access)) throw new UserError("Choisissez le type d'accès.");
      const access = asAccess(b.access);
      if (access === 'admin' && c.access !== 'admin') throw new UserError('Seul un administrateur du groupe nomme un autre administrateur.');
      await q('update users set access = $1 where id = $2', [access, t.id]);
      await audit(c, { type: 'access-changed', summary: `Accès modifié · ${t.name}`, before: ACCESS_LABEL[asAccess(t.access)], after: ACCESS_LABEL[access] });
      return ok();
    }

    case 'access-link': {
      // Nouveau lien personnel (mot de passe oublié, ou lien perdu) : l'ancien mot de passe ne marche plus.
      const t = await directionTarget(c, b.id);
      await confirmSelf(c, b.password);
      const token = newToken();
      await q(`update users set invite_token = $1, invite_expires = now() + interval '7 days', password_hash = null, totp_on = false, totp_secret = null, totp_recovery = '{}' where id = $2`, [token, t.id]);
      await q('delete from push_subs where user_id = $1', [t.id]);
      await audit(c, { type: 'access-reset', summary: `Nouveau lien d'accès · ${t.name}`, after: 'Valable 7 jours, un seul usage' });
      return ok({ token });
    }

    case 'access-2fa-off': {
      // Téléphone perdu : la direction désactive la double authentification d'un autre compte.
      const t = await directionTarget(c, b.id);
      await confirmSelf(c, b.password);
      await q(`update users set totp_on = false, totp_secret = null, totp_recovery = '{}' where id = $1`, [t.id]);
      await audit(c, { type: 'access-2fa-off', summary: `Double authentification désactivée · ${t.name}` });
      await tellUser(c, t.id, 'Double authentification désactivée', `${c.u.name} a désactivé la double authentification de votre compte (téléphone perdu). Réactivez-la dans Réglages → Sécurité. Si vous n’avez rien demandé, prévenez tout de suite la direction.`, originOf(req));
      return ok();
    }

    case 'access-remove': {
      const t = await directionTarget(c, b.id);
      const theirs = [...new Set([t.org_id, ...(await q<{ org_id: string }>('select org_id from org_access where user_id = $1', [t.id])).map((r) => r.org_id)])];
      const mine = await orgIdsOf(c);
      if (theirs.some((id) => !mine.includes(id))) {
        // Elle a aussi accès à d'autres établissements : on retire seulement celui-ci.
        if (t.org_id === org) throw new UserError('Cette personne travaille en ce moment dans cet établissement et a accès à d’autres : demandez à son administrateur.');
        await q('delete from org_access where user_id = $1 and org_id = $2', [t.id, org]);
      } else {
        if (asAccess(t.access) === 'admin') {
          const admins = await one<{ n: number }>(`select count(*)::int as n from users where active and role = 'manager' and (access is null or access = 'admin') and id <> $1
                                                      and (org_id = any($2::uuid[]) or id in (select user_id from org_access where org_id = any($2::uuid[])))`, [t.id, theirs]);
          if (!admins?.n) throw new UserError('Il faut garder au moins un administrateur du groupe.');
        }
        await q('update users set active = false, invite_token = null, identifier = null, password_hash = null where id = $1', [t.id]);
        await q('delete from push_subs where user_id = $1', [t.id]);
      }
      await audit(c, { type: 'access-removed', summary: `Accès retiré · ${t.name}`, before: ACCESS_LABEL[asAccess(t.access)] });
      return ok();
    }

    case 'import-planning': {
      // Un planning venu d'Excel ou d'un CSV : les personnes manquantes sont créées, leurs jours du fichier sont remplacés.
      if (!c.all) throw new UserError('Seule la direction importe un planning.');
      const people = Array.isArray(b.people) ? b.people : [];
      const dates: string[] = (Array.isArray(b.dates) ? b.dates : []).filter(isDate);
      if (!people.length || !dates.length) throw new UserError('Rien à importer.');
      if (people.length > 400) throw new UserError('400 personnes au plus par import.');
      const span = (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 864e5;
      if (span < 0 || span > 92) throw new UserError('Trois mois au plus par import.');
      await assertOpen(c, ...dates);
      const inRange = new Set(dates);
      const o = await one<{ presets: Preset[]; housekeeping_poste: string | null }>('select presets, housekeeping_poste from orgs where id = $1', [org]);
      const defPoste = str(b.poste, 40);
      const publish = b.publish !== false;
      const existing = await q<{ id: string; name: string; poste: string }>(`select id, name, poste from users where org_id = $1 and role = 'employee' and active`, [org]);
      const byKey = new Map(existing.map((u) => [nameKey(u.name), u]));
      const rows: { name: string; poste: string; cells: Record<string, { shifts: [string, string][]; code?: string }> }[] = [];
      let shiftCount = 0;
      for (const p of people) {
        const name = str(p?.name, 80);
        if (!name) continue;
        const cells: Record<string, { shifts: [string, string][]; code?: string }> = {};
        for (const [day, cell] of Object.entries(p?.cells && typeof p.cells === 'object' ? p.cells : {})) {
          if (!inRange.has(day)) throw new UserError(`Jour en dehors de l'import pour ${name}.`);
          const shifts: [string, string][] = [];
          for (const sh of Array.isArray((cell as any)?.shifts) ? (cell as any).shifts.slice(0, 4) : []) {
            const ok2 = parseShifts(`${sh?.[0]}-${sh?.[1]}`);
            if (!ok2) throw new UserError(`Horaire invalide pour ${name} le ${dayMonth(day)}.`);
            shifts.push(ok2[0]);
          }
          const code = str((cell as any)?.code, 12).toUpperCase();
          if (code && !/^[\p{L}]{1,12}$/u.test(code)) throw new UserError(`Code d'absence invalide pour ${name}.`);
          shiftCount += shifts.length;
          cells[day] = code && !shifts.length ? { shifts, code } : { shifts };
        }
        rows.push({ name, poste: str(p?.poste, 40) || defPoste, cells });
      }
      if (shiftCount > 20000) throw new UserError('20 000 horaires au plus par import.');
      const res = await tx(async (k) => {
        let created = 0, matched = 0, shiftsIn = 0, absIn = 0;
        const pins = new Set((await k.query('select badge_pin from users where org_id = $1 and badge_pin is not null', [org])).rows.map((r: any) => r.badge_pin));
        const pin = () => { for (;;) { const v = String(Math.floor(1000 + Math.random() * 9000)); if (!pins.has(v)) { pins.add(v); return v; } } };
        const ids: string[] = [], sUser: string[] = [], sDay: string[] = [], sStart: string[] = [], sEnd: string[] = [], sLabel: string[] = [];
        const aUser: string[] = [], aDay: string[] = [], aCode: string[] = [];
        for (const r of rows) {
          let u = byKey.get(nameKey(r.name));
          // Déjà dans l'équipe : son poste ne change pas (le poste de l'import ne sert qu'aux nouvelles personnes ;
          // pour changer le poste de plusieurs personnes, c'est « Changer des postes » dans Équipe).
          if (u) matched++;
          else {
            const ins = await k.query(
              `insert into users(org_id, role, name, poste, contract, weekly_hours, invite_token, badge_pin)
               values ($1, 'employee', $2, $3, 'salarie', 35, $4, $5) returning id, name, poste`, [org, r.name, r.poste, newToken(), pin()]);
            u = ins.rows[0]; byKey.set(nameKey(r.name), u!); created++;
          }
          ids.push(u!.id);
          for (const [day, cell] of Object.entries(r.cells)) {
            for (const [st, en] of cell.shifts) { sUser.push(u!.id); sDay.push(day); sStart.push(st); sEnd.push(en); sLabel.push(labelFor(st, o?.presets || [], en)); }
            if (cell.code) { aUser.push(u!.id); aDay.push(day); aCode.push(cell.code); }
          }
        }
        // Les jours du fichier remplacent ce qui existait pour ces personnes.
        if (publish) {
          await k.query('delete from shifts where org_id = $1 and user_id = any($2::uuid[]) and day = any($3::date[])', [org, ids, dates]);
        } else {
          await k.query('delete from shifts where org_id = $1 and user_id = any($2::uuid[]) and day = any($3::date[]) and not p_on', [org, ids, dates]);
          await k.query('update shifts set d_on = false, updated_at = now() where org_id = $1 and user_id = any($2::uuid[]) and day = any($3::date[]) and p_on', [org, ids, dates]);
        }
        await k.query('delete from absences where org_id = $1 and user_id = any($2::uuid[]) and day = any($3::date[])', [org, ids, dates]);
        if (sUser.length) {
          await k.query(
            publish
              ? `insert into shifts(org_id, user_id, day, d_on, d_start, d_end, d_label, p_on, p_start, p_end, p_label)
                 select $1, u, d, true, s, e, l, true, s, e, l from unnest($2::uuid[], $3::date[], $4::text[], $5::text[], $6::text[]) as t(u, d, s, e, l)`
              : `insert into shifts(org_id, user_id, day, d_on, d_start, d_end, d_label)
                 select $1, u, d, true, s, e, l from unnest($2::uuid[], $3::date[], $4::text[], $5::text[], $6::text[]) as t(u, d, s, e, l)`,
            [org, sUser, sDay, sStart, sEnd, sLabel]);
          shiftsIn = sUser.length;
        }
        if (aUser.length) {
          await k.query(`insert into absences(org_id, user_id, day, code) select $1, u, d, c from unnest($2::uuid[], $3::date[], $4::text[]) as t(u, d, c)
                         on conflict (user_id, day) do update set code = excluded.code`, [org, aUser, aDay, aCode]);
          absIn = aUser.length;
        }
        return { created, matched, shifts: shiftsIn, absences: absIn };
      });
      // Effectif suit le planning importé : services repris, si l'établissement ne les a pas encore réglés.
      const st = await one<{ services: Service[] | null }>('select services from orgs where id = $1', [org]);
      const learned = await learnFromPlanning(org, dates[0], dates[dates.length - 1], { services: !st?.services });
      await audit(c, { type: 'planning-imported', day: dates[0],
        summary: `Planning importé · ${rows.length} personnes, du ${dayMonth(dates[0])} au ${dayMonth(dates[dates.length - 1])}`,
        after: `${res.shifts} horaires, ${res.absences} absences${res.created ? `, ${res.created} nouvelles personnes` : ''}${publish ? ', publiés' : ', à publier'}` });
      return ok({ ...res, first: dates[0], published: publish, learned });
    }

    case 'occupancy-bulk': {
      // Départs et recouches de plusieurs jours, repris d'une photo ou d'un PDF après vérification.
      housekeepingOnly(c);
      const days = cleanRooms(b.days, today());
      if (!days.length) throw new UserError('Rien à enregistrer.');
      for (const d of days)
        await q(`insert into occupancy(org_id, day, departs, recouches) values ($1, $2, $3, $4)
                 on conflict (org_id, day) do update set departs = excluded.departs, recouches = excluded.recouches`, [org, d.day, d.departs, d.recouches]);
      return ok({ saved: days.length });
    }

    case 'covers-bulk': {
      // Couverts réservés de plusieurs services, repris d'une photo ou d'un PDF après vérification.
      const o = await one<any>('select kind, services from orgs where id = $1', [org]);
      const act = activityOf(o.kind);
      if (act.mode !== 'covers') throw new UserError('Réservé aux restaurants et commerces.');
      const svcIds = (Array.isArray(o.services) && o.services.length ? o.services : defaultServices(act.mode, act.unit)).map((x: Service) => x.id);
      const items = cleanCovers(b.items, svcIds, today());
      if (!items.length) throw new UserError('Rien à enregistrer.');
      for (const it of items)
        await q(`insert into service_covers(org_id, day, service, n) values ($1, $2, $3, $4)
                 on conflict (org_id, day, service) do update set n = excluded.n`, [org, it.day, it.service, it.n]);
      return ok({ saved: items.length });
    }

    case 'covers-save': {
      // Les couverts réservés d'un service, un jour donné (vide = on efface).
      if (!isDate(b.day)) throw new UserError('Jour invalide.');
      const o = await one<any>('select kind, services from orgs where id = $1', [org]);
      const act = activityOf(o.kind);
      if (act.mode !== 'covers') throw new UserError('Réservé aux restaurants et commerces.');
      const svcIds = (Array.isArray(o.services) && o.services.length ? o.services : defaultServices(act.mode, act.unit)).map((x: Service) => x.id);
      if (!svcIds.includes(String(b.service))) throw new UserError('Service inconnu.');
      if (b.n === null || b.n === '' || b.n === undefined) {
        await q('delete from service_covers where org_id = $1 and day = $2 and service = $3', [org, b.day, String(b.service)]);
        return ok();
      }
      const n = Math.round(Number(b.n));
      if (!(n >= 0 && n <= 5000)) throw new UserError('Un nombre entre 0 et 5000.');
      await q(`insert into service_covers(org_id, day, service, n) values ($1, $2, $3, $4)
               on conflict (org_id, day, service) do update set n = excluded.n`, [org, b.day, String(b.service), n]);
      return ok();
    }

    case 'cover-rules-save': {
      if (!c.all) throw new UserError('Seule la direction règle les paliers.');
      const r = cleanRules(b.rules);
      if (r.error) throw new UserError(r.error);
      await q('update orgs set cover_rules = $1 where id = $2', [JSON.stringify(r.rules), org]);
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
      const hk = splitPostes(str(b.housekeepingPoste, 120)).join(', ') || 'Étages';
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
