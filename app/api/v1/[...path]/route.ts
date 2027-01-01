import { one, q, tx } from '@/lib/db';
import { API_SCOPES, hashApiKey, type ApiScope } from '@/lib/apikeys';
import { isPayMonth, payrollFor } from '@/lib/payroll';
import { sessionsFor } from '@/lib/hours';
import { absLabel, daysBetween } from '@/lib/absence';
import { activityOf } from '@/lib/activity';
import { defaultServices, type Service } from '@/lib/staffing';
import { isDate } from '@/lib/util';

export const dynamic = 'force-dynamic';

// API Relève, version 1. Une clé (créée par la direction dans Réglages → API) dans l'en-tête « Authorization: Bearer rlv_… ».
// Lecture : établissements, équipe, planning publié, absences, pointages, variables de paie. Écriture : l'activité (chambres, couverts, CA).
// Documentation : /api-docs ; description OpenAPI : /api/v1/openapi.json.
const RATE = 120; // appels par minute et par clé
const MAX_DAYS = 93;

class ApiErr extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const json = (status: number, data: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } });

type Key = { id: string; org_id: string; org_ids: string[]; name: string; scopes: string[] };

async function keyFrom(req: Request): Promise<Key> {
  const m = /^Bearer\s+(rlv_[A-Za-z0-9_-]{20,80})$/.exec((req.headers.get('authorization') || '').trim());
  if (!m) throw new ApiErr(401, 'unauthorized', 'Clé d’API manquante : ajoutez l’en-tête « Authorization: Bearer rlv_… ».');
  const k = await one<any>('select id, org_id, org_ids, name, scopes, expires_at, revoked_at from api_keys where key_hash = $1', [hashApiKey(m[1])]);
  if (!k || k.revoked_at) throw new ApiErr(401, 'unauthorized', 'Clé d’API inconnue ou révoquée.');
  if (k.expires_at && new Date(k.expires_at) < new Date()) throw new ApiErr(401, 'expired', 'Cette clé d’API a expiré : créez-en une nouvelle dans Réglages → API.');
  const n = (await one<{ n: number }>(`select count(*)::int as n from api_calls where key_id = $1 and at > now() - interval '1 minute'`, [k.id]))?.n || 0;
  if (n >= RATE) throw new ApiErr(429, 'rate_limited', `${RATE} appels par minute au plus : réessayez dans un instant.`);
  return k;
}

function need(k: Key, scope: ApiScope) {
  if (!k.scopes.includes(scope)) throw new ApiErr(403, 'forbidden', `Cette clé n’a pas le droit « ${scope} » (${API_SCOPES.find(([s]) => s === scope)?.[1]}).`);
}

/** L'établissement demandé (paramètre « establishment ») parmi ceux de la clé ; le seul, s'il n'y en a qu'un. */
function orgOf(k: Key, p: URLSearchParams | Record<string, unknown>) {
  const all = [...new Set([k.org_id, ...(k.org_ids || [])])];
  const want = String((p instanceof URLSearchParams ? p.get('establishment') : p.establishment) || '');
  if (want) {
    if (!all.includes(want)) throw new ApiErr(404, 'not_found', 'Établissement inconnu pour cette clé.');
    return want;
  }
  if (all.length > 1) throw new ApiErr(400, 'establishment_required', 'Cette clé ouvre plusieurs établissements : précisez « establishment » (voir GET /api/v1/establishments).');
  return all[0];
}

function period(p: URLSearchParams) {
  const from = p.get('from') || '', to = p.get('to') || '';
  if (!isDate(from) || !isDate(to)) throw new ApiErr(400, 'invalid_period', 'Précisez « from » et « to » (AAAA-MM-JJ).');
  if (to < from) throw new ApiErr(400, 'invalid_period', '« to » est avant « from ».');
  if (daysBetween(from, to).length > MAX_DAYS) throw new ApiErr(400, 'invalid_period', `${MAX_DAYS} jours au plus par appel.`);
  return { from, to };
}

const hours = (min: number) => Math.round((min / 60) * 100) / 100;

async function read(k: Key, path: string, p: URLSearchParams) {
  switch (path) {
    case 'establishments': {
      const ids = [...new Set([k.org_id, ...(k.org_ids || [])])];
      const rows = await q<any>('select id, name, kind, city, postcode from orgs where id = any($1::uuid[]) order by name', [ids]);
      return { data: rows.map((o) => ({ id: o.id, name: o.name, kind: o.kind, city: o.city, postcode: o.postcode || null })) };
    }
    case 'employees': {
      need(k, 'planning:read');
      const org = orgOf(k, p);
      const rows = await q<any>(
        `select id, name, poste, skills, contract, weekly_hours, hire_date, mission_start, mission_end, payroll_id, is_lead
           from users where org_id = $1 and role = 'employee' and active order by name`, [org]);
      return { establishment: org, data: rows.map((e) => ({
        id: e.id, name: e.name, job: e.poste || null, skills: e.skills || [], contract: e.contract === 'interim' ? 'temporary' : 'employee',
        weekly_hours: Number(e.weekly_hours), hire_date: e.hire_date, mission_start: e.mission_start, mission_end: e.mission_end,
        payroll_id: e.payroll_id || null, team_manager: !!e.is_lead,
      })) };
    }
    case 'shifts': {
      need(k, 'planning:read');
      const org = orgOf(k, p);
      const { from, to } = period(p);
      const planned = p.get('status') === 'planned';
      const rows = planned
        ? await q<any>(`select id, user_id, day, d_start as start, d_end as "end", d_label as label, (p_on and p_start = d_start and p_end = d_end) as published
                          from shifts where org_id = $1 and day between $2 and $3 and d_on order by day, d_start`, [org, from, to])
        : await q<any>(`select id, user_id, day, p_start as start, p_end as "end", p_label as label, true as published
                          from shifts where org_id = $1 and day between $2 and $3 and p_on order by day, p_start`, [org, from, to]);
      return { establishment: org, from, to, status: planned ? 'planned' : 'published',
        data: rows.map((s) => ({ id: s.id, employee_id: s.user_id, date: s.day, start: s.start, end: s.end, label: s.label || null, published: !!s.published })) };
    }
    case 'absences': {
      need(k, 'planning:read');
      const org = orgOf(k, p);
      const { from, to } = period(p);
      const rows = await q<any>('select user_id, day, code from absences where org_id = $1 and day between $2 and $3 order by day, user_id', [org, from, to]);
      return { establishment: org, from, to, data: rows.map((a) => ({ employee_id: a.user_id, date: a.day, code: a.code, label: absLabel(a.code) })) };
    }
    case 'timeclock': {
      need(k, 'hours:read');
      const org = orgOf(k, p);
      const { from, to } = period(p);
      const sessions = await sessionsFor(org, null, from, daysBetween(from, to).length);
      const data: any[] = [];
      for (const [uid, list] of sessions) for (const x of list.filter((s) => s.day >= from && s.day <= to)) {
        data.push({ employee_id: uid, date: x.day, start: x.start, end: x.end, pause_minutes: x.pauseMin, worked_minutes: x.workMin, in_progress: x.ongoing, missing_end: x.missingEnd });
      }
      data.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
      return { establishment: org, from, to, data };
    }
    case 'payroll': {
      need(k, 'hours:read');
      const org = orgOf(k, p);
      const month = p.get('month') || '';
      if (!isPayMonth(month)) throw new ApiErr(400, 'invalid_month', 'Précisez « month » (AAAA-MM).');
      const pay = await payrollFor(org, month);
      return {
        establishment: org, month, convention: pay.conv, weeks: pay.weeks,
        note: 'Heures sup calculées par semaine ; une semaine compte dans le mois où elle se termine (le dimanche). Minutes et heures décimales.',
        data: pay.rows.map((r) => ({
          employee_id: r.id, payroll_id: r.payrollId || null, name: r.name, job: r.poste || null, weekly_hours: r.weeklyHours,
          planned_hours: hours(r.plannedMin), worked_hours: hours(r.workedMin), worked_days: r.daysWorked,
          overtime: r.over.map((o) => ({ rate: o.rate, hours: hours(o.min) })), complementary_hours: hours(r.complementaryMin), owed_hours: hours(r.owedMin),
          night_hours: hours(r.nightMin), holiday_hours: hours(r.holidayMin), may_day_hours: hours(r.mayDayMin),
          weeks_without_clocking: r.skippedWeeks, missing_clock_out: r.missingEnds,
          absences: r.absences.map((a) => ({ code: a.code, label: absLabel(a.code), from: a.from, to: a.to, days: a.days })),
        })),
      };
    }
    default:
      throw new ApiErr(404, 'not_found', `Point d’accès inconnu : GET /api/v1/${path}. Voir /api-docs.`);
  }
}

const int = (v: unknown, max: number) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= max ? n : null; };
const money = (v: unknown) => { if (v === undefined || v === null || v === '') return null; const n = Number(v); if (!(n >= 0 && n <= 10_000_000)) throw new ApiErr(400, 'invalid_body', 'Montant invalide (0 à 10 000 000).'); return Math.round(n * 100) / 100; };

async function write(k: Key, path: string, body: any) {
  need(k, 'activity:write');
  const org = orgOf(k, body || {});
  const days: any[] = Array.isArray(body?.days) ? body.days : [];
  if (!days.length) throw new ApiErr(400, 'invalid_body', 'Envoyez { "days": [ … ] }.');
  if (days.length > 400) throw new ApiErr(400, 'invalid_body', '400 jours au plus par appel.');
  const bad = (i: number, msg: string) => new ApiErr(400, 'invalid_body', `days[${i}] : ${msg}`);
  let n = 0;
  if (path === 'occupancy') {
    const rows = days.map((d, i) => {
      const dep = int(d?.departures, 5000), stay = int(d?.stayovers, 5000);
      if (!isDate(d?.date)) throw bad(i, '« date » attendue (AAAA-MM-JJ).');
      if (dep === null || stay === null) throw bad(i, '« departures » et « stayovers » : des nombres entiers de 0 à 5000.');
      return [d.date, dep, stay];
    });
    await tx(async (c) => {
      for (const [day, dep, stay] of rows) await c.query(
        `insert into occupancy(org_id, day, departs, recouches) values ($1, $2, $3, $4)
         on conflict (org_id, day) do update set departs = excluded.departs, recouches = excluded.recouches`, [org, day, dep, stay]);
    });
    n = rows.length;
  } else if (path === 'covers') {
    const o = await one<any>('select kind, services from orgs where id = $1', [org]);
    const act = activityOf(o?.kind);
    const services: Service[] = Array.isArray(o?.services) && o.services.length ? o.services : defaultServices(act.mode, act.unit);
    const rows = days.map((d, i) => {
      if (!isDate(d?.date)) throw bad(i, '« date » attendue (AAAA-MM-JJ).');
      const s = services.find((x) => x.id === d?.service || x.label.toLowerCase() === String(d?.service || '').toLowerCase());
      if (!s) throw bad(i, `« service » inconnu. Services de cet établissement : ${services.map((x) => x.id).join(', ')}.`);
      const c = int(d?.covers, 20000);
      if (c === null) throw bad(i, '« covers » : un nombre entier de 0 à 20000.');
      return [d.date, s.id, c];
    });
    await tx(async (c) => {
      for (const [day, svc, v] of rows) await c.query(
        `insert into service_covers(org_id, day, service, n) values ($1, $2, $3, $4) on conflict (org_id, day, service) do update set n = excluded.n`, [org, day, svc, v]);
    });
    n = rows.length;
  } else if (path === 'revenue') {
    const rows = days.map((d, i) => {
      if (!isDate(d?.date)) throw bad(i, '« date » attendue (AAAA-MM-JJ).');
      const f = money(d?.forecast), a = money(d?.actual);
      if (f === null && a === null) throw bad(i, '« forecast » ou « actual » (en euros HT).');
      return [d.date, f, a];
    });
    await tx(async (c) => {
      for (const [day, f, a] of rows) await c.query(
        `insert into revenue(org_id, day, forecast, actual) values ($1, $2, $3, $4)
         on conflict (org_id, day) do update set forecast = coalesce(excluded.forecast, revenue.forecast), actual = coalesce(excluded.actual, revenue.actual)`, [org, day, f, a]);
    });
    n = rows.length;
  } else {
    throw new ApiErr(404, 'not_found', `Point d’accès inconnu : POST /api/v1/${path}. Voir /api-docs.`);
  }
  const what: Record<string, string> = { occupancy: 'chambres (départs, recouches)', covers: 'couverts', revenue: 'chiffre d’affaires' };
  await q(`insert into planning_audit(org_id, event_type, summary, after_value) values ($1, 'api-write', $2, $3)`,
    [org, `API (${k.name}) · ${what[path]}`, `${n} jour${n > 1 ? 's' : ''}`]).catch(() => 0);
  return { establishment: org, saved: n };
}

function openapi(origin: string) {
  const period = [{ name: 'from', in: 'query', required: true, schema: { type: 'string', format: 'date' } }, { name: 'to', in: 'query', required: true, schema: { type: 'string', format: 'date' } }];
  const est = { name: 'establishment', in: 'query', required: false, description: 'Obligatoire si la clé ouvre plusieurs établissements.', schema: { type: 'string', format: 'uuid' } };
  const get = (summary: string, scope: string | null, params: any[] = []) => ({ get: { summary, ...(scope ? { 'x-scope': scope } : {}), parameters: params, responses: { 200: { description: 'OK' }, 401: { description: 'Clé absente, inconnue, révoquée ou expirée' }, 403: { description: 'Droit manquant' }, 429: { description: 'Trop d’appels' } } } });
  const post = (summary: string, item: any) => ({ post: { summary, 'x-scope': 'activity:write', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['days'], properties: { establishment: { type: 'string', format: 'uuid' }, days: { type: 'array', maxItems: 400, items: item } } } } } }, responses: { 200: { description: 'Enregistré' }, 400: { description: 'Données invalides' } } } });
  return {
    openapi: '3.0.3',
    info: { title: 'API Relève', version: '1.0.0', description: 'Planning, équipe, pointages et paie des établissements sur Relève. Documentation : /api-docs' },
    servers: [{ url: `${origin}/api/v1` }],
    components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', description: 'Clé « rlv_… » créée dans Réglages → API' } } },
    security: [{ bearer: [] }],
    paths: {
      '/establishments': get('Établissements ouverts par la clé', null),
      '/employees': get('Équipe active (sans coordonnées ni salaire)', 'planning:read', [est]),
      '/shifts': get('Horaires publiés (ou « status=planned » : planning en cours)', 'planning:read', [est, ...period, { name: 'status', in: 'query', schema: { type: 'string', enum: ['published', 'planned'] } }]),
      '/absences': get('Absences jour par jour', 'planning:read', [est, ...period]),
      '/timeclock': get('Pointages (badgeuse), par service', 'hours:read', [est, ...period]),
      '/payroll': get('Variables de paie du mois', 'hours:read', [est, { name: 'month', in: 'query', required: true, schema: { type: 'string', example: '2027-01' } }]),
      '/occupancy': post('Chambres à faire par jour (hôtel)', { type: 'object', required: ['date', 'departures', 'stayovers'], properties: { date: { type: 'string', format: 'date' }, departures: { type: 'integer' }, stayovers: { type: 'integer' } } }),
      '/covers': post('Couverts par jour et par service (restaurant)', { type: 'object', required: ['date', 'service', 'covers'], properties: { date: { type: 'string', format: 'date' }, service: { type: 'string' }, covers: { type: 'integer' } } }),
      '/revenue': post('Chiffre d’affaires HT par jour', { type: 'object', required: ['date'], properties: { date: { type: 'string', format: 'date' }, forecast: { type: 'number' }, actual: { type: 'number' } } }),
    },
  };
}

async function handle(req: Request, ctx: { params: Promise<{ path: string[] }> }, method: 'GET' | 'POST') {
  const path = ((await ctx.params).path || []).join('/');
  const url = new URL(req.url);
  if (method === 'GET' && path === 'openapi.json') return json(200, openapi(url.origin));
  let key: Key | null = null, status = 200;
  try {
    key = await keyFrom(req);
    let out: unknown;
    if (method === 'GET') out = await read(key, path, url.searchParams);
    else {
      const body = await req.json().catch(() => { throw new ApiErr(400, 'invalid_json', 'Le corps doit être du JSON.'); });
      out = await write(key, path, body);
    }
    return json(200, out, { 'x-ratelimit-limit': String(RATE) });
  } catch (e: any) {
    status = e instanceof ApiErr ? e.status : 500;
    if (!(e instanceof ApiErr)) console.error('API v1', e);
    return json(status, { error: { code: e instanceof ApiErr ? e.code : 'server_error', message: e instanceof ApiErr ? e.message : 'Erreur du serveur, réessayez.' } });
  } finally {
    if (key) {
      await q('insert into api_calls(key_id, method, path, status) values ($1, $2, $3, $4)', [key.id, method, path.slice(0, 60), status]).catch(() => 0);
      await q('update api_keys set last_used_at = now() where id = $1', [key.id]).catch(() => 0);
      if (Math.random() < 0.02) await q(`delete from api_calls where at < now() - interval '2 days'`).catch(() => 0);
    }
  }
}

export const GET = (req: Request, ctx: { params: Promise<{ path: string[] }> }) => handle(req, ctx, 'GET');
export const POST = (req: Request, ctx: { params: Promise<{ path: string[] }> }) => handle(req, ctx, 'POST');
