import { accessOf, currentUser, isBoss, normPoste, type User } from '@/lib/auth';
import { one, q, tx } from '@/lib/db';
import { AuthError, fail, guard, ok, originOf, readBody, str, UserError } from '@/lib/http';
import { activityOf, splitPostes } from '@/lib/activity';
import { samePoste, sortPostes } from '@/lib/staffing';
import { sendPush } from '@/lib/push';
import { byNumber, distribute, floorOf, parseRooms, roomMinutes } from '@/lib/rooms';
import { isDate, shiftMinutes, today } from '@/lib/util';

export const dynamic = 'force-dynamic';

// Le quotidien de l'hôtel : la répartition des chambres (gouvernante, femmes et valets de chambre)
// et le cahier de consignes entre les équipes (tout le monde).

async function me() {
  const u = await currentUser();
  if (!u) throw new AuthError('Connectez-vous.');
  if (u.expired) throw new UserError('Votre mission est terminée : votre accès est fermé.');
  return u;
}

const ALL = 'Toute l’équipe';
const DIRECTION = 'Direction';

async function hkOf(orgId: string) {
  const o = await one<{ kind: string; housekeeping_poste: string; min_depart: number; min_recouche: number }>(
    'select kind, housekeeping_poste, min_depart, min_recouche from orgs where id = $1', [orgId]);
  return { hotel: activityOf(o?.kind).mode === 'rooms', postes: splitPostes(o?.housekeeping_poste), cost: { depart: o?.min_depart || 35, recouche: o?.min_recouche || 20 } };
}

/** Qui gère les chambres : la direction (pas la RH ni la comptabilité), ou un manager des étages (ou de tous les services). */
async function roomsBoss(u: User) {
  const hk = await hkOf(u.org_id);
  if (!hk.hotel) throw new UserError('La répartition des chambres est prévue pour un hôtel.');
  const a = accessOf(u);
  const ok = (u.role === 'manager' && (a === 'admin' || a === 'director'))
    || (isBoss(u) && u.role === 'employee' && (!(u.lead_postes || []).length || hk.postes.some((p) => (u.lead_postes || []).map(normPoste).includes(normPoste(p)))));
  if (!ok) throw new UserError('La répartition des chambres est faite par la direction ou la gouvernante (manager des étages).');
  return hk;
}

const dayOf = (v: unknown) => (isDate(v) ? v : today());

async function roomsView(u: User, day: string) {
  const hk = await roomsBoss(u);
  const [rooms, items, shifts] = await Promise.all([
    q<any>('select id, number, floor, weight from rooms where org_id = $1 and active', [u.org_id]),
    q<any>(`select d.room_id, d.kind, d.assignee, d.status, d.note, d.started_at, d.done_at, d.checked_at, c.name as checked_by
              from room_days d left join users c on c.id = d.checked_by where d.org_id = $1 and d.day = $2`, [u.org_id, day]),
    q<any>(`select s.user_id, s.d_start, s.d_end, u.name, u.poste, u.skills from shifts s join users u on u.id = s.user_id
             where s.org_id = $1 and s.day = $2 and s.d_on and u.active order by s.d_start`, [u.org_id, day]),
  ]);
  rooms.sort((a, b) => byNumber(a.floor || '', b.floor || '') || byNumber(a.number, b.number));
  const isHk = (x: any) => hk.postes.some((p) => samePoste(p, x.poste || '') || (x.skills || []).some((k: string) => samePoste(k, p)));
  const people = new Map<string, any>();
  for (const s of shifts) {
    const m = shiftMinutes(s.d_start, s.d_end);
    const cur = people.get(s.user_id);
    if (cur) { cur.minutes += m; cur.end = s.d_end; continue; }
    people.set(s.user_id, { id: s.user_id, name: s.name, poste: s.poste, start: s.d_start, end: s.d_end, minutes: m, hk: isHk(s) });
  }
  // Temps pour faire les chambres : le service, moins 30 min de pause au-delà de 6 h.
  const staff = [...people.values()].map((p) => ({ ...p, available: p.minutes - (p.minutes >= 360 ? 30 : 0) }))
    .sort((a, b) => Number(b.hk) - Number(a.hk) || a.name.localeCompare(b.name, 'fr'));
  const byRoom = new Map(rooms.map((r) => [r.id, r]));
  const list = items.filter((i) => byRoom.has(i.room_id)).map((i) => ({ ...i, number: byRoom.get(i.room_id).number, floor: byRoom.get(i.room_id).floor, weight: Number(byRoom.get(i.room_id).weight),
    minutes: Math.round(roomMinutes({ kind: i.kind, weight: Number(byRoom.get(i.room_id).weight) }, hk.cost)) }));
  const assignees = [...new Set(list.map((i) => i.assignee).filter(Boolean))];
  const extra = assignees.filter((id) => !people.has(id));
  const names = extra.length ? new Map((await q<any>('select id, name, poste from users where id = any($1::uuid[])', [extra])).map((x) => [x.id, x])) : new Map();
  return {
    day, cost: hk.cost, hkPostes: hk.postes,
    rooms: rooms.map((r) => ({ id: r.id, number: r.number, floor: r.floor, weight: Number(r.weight) })),
    items: list,
    staff: [...staff, ...extra.map((id) => ({ id, name: names.get(id)?.name || '—', poste: names.get(id)?.poste || '', start: null, end: null, minutes: 0, available: 0, hk: false, off: true }))],
    summary: {
      total: list.length, departs: list.filter((i) => i.kind === 'depart').length, recouches: list.filter((i) => i.kind === 'recouche').length,
      done: list.filter((i) => i.status === 'done').length, checked: list.filter((i) => i.checked_at).length, blocked: list.filter((i) => i.status === 'blocked').length,
      unassigned: list.filter((i) => !i.assignee).length,
    },
  };
}

/** Les chiffres du jour vont aussi dans Effectif (départs et recouches), pour ne rien saisir deux fois. */
async function syncOccupancy(orgId: string, day: string) {
  const r = await one<{ d: number; r: number }>(`select count(*) filter (where kind = 'depart')::int as d, count(*) filter (where kind = 'recouche')::int as r
                                                  from room_days where org_id = $1 and day = $2`, [orgId, day]);
  await q(`insert into occupancy(org_id, day, departs, recouches) values ($1, $2, $3, $4)
           on conflict (org_id, day) do update set departs = excluded.departs, recouches = excluded.recouches`, [orgId, day, r?.d || 0, r?.r || 0]);
}

/** Prévenir : un message dans l'appli (la cloche) et, s'il l'a activé, sur le téléphone. */
async function tell(orgId: string, ids: string[], title: string, body: string, url: string, origin: string) {
  const to = [...new Set(ids.filter(Boolean))];
  if (!to.length) return;
  await q(`insert into notifications(org_id, user_id, week_start, title, body) select $1, x, null, $2, $3 from unnest($4::uuid[]) as x`, [orgId, title, body, to]).catch(() => 0);
  await sendPush(to, { title, body, url }, origin).catch(() => 0);
}

async function tellHk(u: User, title: string, body: string, origin: string) {
  const hk = await hkOf(u.org_id);
  const bosses = await q<{ id: string; role: string; access: string | null; lead_postes: string[] }>(
    `select id, role, access, lead_postes from users where active and id <> $2 and ((org_id = $1 and (role = 'manager' or is_lead)))`, [u.org_id, u.id]);
  const to = bosses.filter((b) => (b.role === 'manager' && (!b.access || b.access === 'admin' || b.access === 'director'))
    || (b.role !== 'manager' && (!(b.lead_postes || []).length || hk.postes.some((p) => (b.lead_postes || []).map(normPoste).includes(normPoste(p))))));
  await tell(u.org_id, to.map((b) => b.id), title, body, '/gestion#chambres', origin);
}

// ——— Consignes ————————————————————————————————————————————————————————————————
/** Les services qu'une personne voit : la direction voit tout ; un manager, ses postes ; un salarié, son poste ; tout le monde, « Toute l'équipe ». */
function noteScope(u: User) {
  if (u.role === 'manager') return null; // tout
  if (u.is_lead && !(u.lead_postes || []).length) return null;
  return [...(u.lead_postes || []), u.poste || ''].filter(Boolean);
}
const visible = (u: User, n: { service: string; author_id: string | null; assignee_id: string | null }) => {
  const sc = noteScope(u);
  return !sc || n.service === ALL || n.author_id === u.id || n.assignee_id === u.id || sc.some((p) => samePoste(p, n.service));
};

async function servicesOf(orgId: string) {
  const postes = (await q<{ poste: string }>(`select distinct poste from users where org_id = $1 and role = 'employee' and active and poste <> ''`, [orgId])).map((r) => r.poste);
  return [ALL, DIRECTION, ...sortPostes(postes).filter((p) => !samePoste(p, DIRECTION))];
}

async function notesView(u: User, p: URLSearchParams) {
  const done = p.get('status') === 'done';
  const rows = await q<any>(
    `select n.*, a.name as author, s.name as assignee, d.name as done_name,
            (select count(*)::int from note_reads r where r.note_id = n.id) as readers,
            exists (select 1 from note_reads r where r.note_id = n.id and r.user_id = $2) as read,
            (select count(*)::int from note_comments c where c.note_id = n.id) as comments
       from notes n left join users a on a.id = n.author_id left join users s on s.id = n.assignee_id left join users d on d.id = n.done_by
      where n.org_id = $1 and ${done ? `n.status = 'done' and n.done_at > now() - interval '30 days'` : `n.status <> 'done'`}
      order by ${done ? 'n.done_at desc' : 'n.urgent desc, n.due_day nulls last, n.created_at desc'} limit 200`, [u.org_id, u.id]);
  const list = rows.filter((n) => visible(u, n));
  const ids = list.map((n) => n.id);
  const comments = ids.length ? await q<any>(`select c.id, c.note_id, c.body, c.created_at, u.name from note_comments c left join users u on u.id = c.user_id
                                               where c.note_id = any($1::uuid[]) order by c.created_at`, [ids]) : [];
  return {
    today: today(), services: await servicesOf(u.org_id), me: u.id,
    people: (await q<any>(`select id, name, poste from users where org_id = $1 and active and (role = 'employee' or role = 'manager') order by name`, [u.org_id])),
    notes: list.map((n) => ({
      id: n.id, service: n.service, title: n.title, body: n.body, author: n.author, authorId: n.author_id, assignee: n.assignee, assigneeId: n.assignee_id,
      due: n.due_day, urgent: n.urgent, status: n.status, doneBy: n.done_name, doneAt: n.done_at, createdAt: n.created_at,
      readers: n.readers, read: n.read, late: !!n.due_day && n.due_day < today() && n.status !== 'done',
      comments: comments.filter((c) => c.note_id === n.id).map((c) => ({ id: c.id, body: c.body, at: c.created_at, name: c.name })),
      mine: n.author_id === u.id, canDelete: n.author_id === u.id || u.role === 'manager',
    })),
  };
}

async function noteFor(u: User, id: unknown) {
  const n = await one<any>('select * from notes where id::text = $1 and org_id = $2', [String(id || ''), u.org_id]);
  if (!n || !visible(u, n)) throw new UserError('Consigne introuvable.');
  return n;
}

/** Les personnes d'un service (pour les prévenir) : celles du poste et leurs managers ; « Toute l'équipe » : tout le monde. */
async function serviceMembers(orgId: string, service: string, except: string) {
  const rows = await q<{ id: string; poste: string; role: string; is_lead: boolean; lead_postes: string[] }>(
    `select id, poste, role, is_lead, lead_postes from users where org_id = $1 and active and id <> $2`, [orgId, except]);
  if (service === ALL) return rows.map((r) => r.id);
  if (service === DIRECTION) return rows.filter((r) => r.role === 'manager').map((r) => r.id);
  return rows.filter((r) => samePoste(r.poste || '', service) || (r.is_lead && (!(r.lead_postes || []).length || (r.lead_postes || []).some((p) => samePoste(p, service))))).map((r) => r.id);
}

export const GET = guard(async (req) => {
  const u = await me();
  const p = new URL(req.url).searchParams;
  const view = p.get('view');
  if (view === 'rooms') return ok(await roomsView(u, dayOf(p.get('day'))));
  if (view === 'my-rooms') {
    const day = dayOf(p.get('day'));
    const hk = await hkOf(u.org_id);
    const rows = hk.hotel ? await q<any>(`select d.room_id, d.kind, d.status, d.note, d.done_at, d.checked_at, r.number, r.floor, r.weight
                                             from room_days d join rooms r on r.id = d.room_id where d.assignee = $1 and d.day = $2 and r.active`, [u.id, day]) : [];
    rows.sort((a, b) => byNumber(a.floor || '', b.floor || '') || byNumber(a.number, b.number));
    return ok({ day, rooms: rows.map((r) => ({ ...r, weight: Number(r.weight), minutes: Math.round(roomMinutes({ kind: r.kind, weight: Number(r.weight) }, hk.cost)) })) });
  }
  if (view === 'notes') return ok(await notesView(u, p));
  return fail('Vue inconnue.');
});

export const POST = guard(async (req) => {
  const u = await me();
  const b = await readBody(req);
  const origin = originOf(req);
  switch (b.action) {
    // ——— Chambres (direction, gouvernante) ———
    case 'rooms-setup': {
      await roomsBoss(u);
      const list = parseRooms(b.text);
      if (!list.length) throw new UserError('Tapez les numéros des chambres, par exemple : 101-120, 201-220.');
      const have = new Set((await q<{ number: string }>('select number from rooms where org_id = $1 and active', [u.org_id])).map((r) => r.number));
      if (have.size + list.filter((n) => !have.has(n)).length > 600) throw new UserError('600 chambres au plus.');
      let added = 0;
      for (const n of list) if (!have.has(n)) { await q('insert into rooms(org_id, number, floor) values ($1, $2, $3)', [u.org_id, n, floorOf(n)]); added++; }
      return ok({ added, total: have.size + added });
    }
    case 'room-update': {
      await roomsBoss(u);
      const w = Number(String(b.weight ?? 1).replace(',', '.'));
      if (!(w >= 0.5 && w <= 4)) throw new UserError('Difficulté : entre 0,5 et 4 (1 = chambre normale, 2 = suite).');
      const r = await one('update rooms set weight = $1, floor = $2 where id::text = $3 and org_id = $4 and active returning id', [Math.round(w * 10) / 10, str(b.floor, 10), String(b.id || ''), u.org_id]);
      if (!r) throw new UserError('Chambre introuvable.');
      return ok();
    }
    case 'room-delete': {
      await roomsBoss(u);
      await q('update rooms set active = false where id::text = $1 and org_id = $2', [String(b.id || ''), u.org_id]);
      return ok();
    }
    case 'room-day-set': {
      // Les départs et recouches du jour (copiés du rapport du logiciel hôtelier, ou touchés un par un).
      await roomsBoss(u);
      const day = dayOf(b.day);
      const rooms = await q<{ id: string; number: string }>('select id, number from rooms where org_id = $1 and active', [u.org_id]);
      const byNum = new Map(rooms.map((r) => [r.number, r.id]));
      // Un rapport copié contient aussi des noms, des dates… : on garde seulement les numéros de chambres connus.
      // Une chambre dans les deux listes compte en départ (c'est elle qui demande le plus de travail).
      const all = [...parseRooms(b.departs), ...parseRooms(b.recouches)];
      const ignored = [...new Set(all.filter((n) => !byNum.has(n) && /\d/.test(n)))];
      const dep = parseRooms(b.departs).filter((n) => byNum.has(n));
      const rec = parseRooms(b.recouches).filter((n) => byNum.has(n) && !dep.includes(n));
      const want = new Map<string, 'depart' | 'recouche'>([...dep.map((n) => [byNum.get(n)!, 'depart'] as const), ...rec.map((n) => [byNum.get(n)!, 'recouche'] as const)]);
      await tx(async (c) => {
        // Les chambres retirées de la liste disparaissent (sauf celles déjà commencées ou faites).
        const cur = (await c.query(`select room_id, status from room_days where org_id = $1 and day = $2`, [u.org_id, day])).rows;
        for (const r of cur) if (!want.has(r.room_id) && r.status === 'todo') await c.query('delete from room_days where room_id = $1 and day = $2', [r.room_id, day]);
        for (const [id, kind] of want) await c.query(
          `insert into room_days(org_id, room_id, day, kind) values ($1, $2, $3, $4) on conflict (room_id, day) do update set kind = excluded.kind, updated_at = now()`, [u.org_id, id, day, kind]);
      });
      await syncOccupancy(u.org_id, day);
      return ok({ departs: dep.length, recouches: rec.length, ignored: ignored.slice(0, 20), ignoredCount: ignored.length });
    }
    case 'room-kind': {
      // Toucher une chambre : libre → départ → recouche → libre.
      await roomsBoss(u);
      const day = dayOf(b.day);
      const room = await one<{ id: string }>('select id from rooms where id::text = $1 and org_id = $2 and active', [String(b.roomId || ''), u.org_id]);
      if (!room) throw new UserError('Chambre introuvable.');
      if (b.kind === 'depart' || b.kind === 'recouche')
        await q(`insert into room_days(org_id, room_id, day, kind) values ($1, $2, $3, $4) on conflict (room_id, day) do update set kind = excluded.kind, updated_at = now()`, [u.org_id, room.id, day, b.kind]);
      else {
        const r = await one<{ status: string }>('select status from room_days where room_id = $1 and day = $2', [room.id, day]);
        if (r && r.status !== 'todo') throw new UserError('Cette chambre est déjà commencée ou faite : elle reste dans la liste.');
        await q('delete from room_days where room_id = $1 and day = $2', [room.id, day]);
      }
      await syncOccupancy(u.org_id, day);
      return ok();
    }
    case 'rooms-distribute': {
      // Répartir automatiquement entre les personnes choisies (au planning ce jour-là) ; « all » refait tout ce qui n'est pas commencé.
      const hk = await roomsBoss(u);
      const day = dayOf(b.day);
      const view = await roomsView(u, day);
      const ids: string[] = Array.isArray(b.userIds) ? b.userIds.map(String) : view.staff.filter((s: any) => s.hk && !s.off).map((s: any) => s.id);
      const staff = view.staff.filter((s: any) => ids.includes(s.id) && !s.off);
      if (!staff.length) throw new UserError('Personne aux étages au planning ce jour-là : choisissez qui fait les chambres, ou ajoutez les horaires dans le planning.');
      const todo = view.items.filter((i: any) => i.status === 'todo' && (b.all || !i.assignee));
      if (!todo.length) throw new UserError(b.all ? 'Toutes les chambres sont déjà commencées ou faites.' : 'Toutes les chambres sont déjà attribuées. « Tout répartir à nouveau » refait la répartition.');
      // Ce que chacun a déjà (chambres commencées ou gardées) compte dans sa part.
      const kept = view.items.filter((i: any) => !todo.includes(i) && i.assignee);
      const avail = staff.map((s: any) => ({ id: s.id, minutes: Math.max(60, s.available - kept.filter((i: any) => i.assignee === s.id).reduce((t: number, i: any) => t + i.minutes, 0)) }));
      const plan = distribute(todo.map((i: any) => ({ id: i.room_id, number: i.number, floor: i.floor, kind: i.kind, weight: i.weight })), avail, hk.cost);
      await tx(async (c) => {
        for (const [roomId, userId] of plan) await c.query('update room_days set assignee = $1, updated_at = now() where room_id = $2 and day = $3', [userId, roomId, day]);
      });
      if (day === today()) await tell(u.org_id, [...new Set([...plan.values()])], 'Vos chambres du jour', 'La liste de vos chambres est prête sur votre accueil.', '/espace', origin);
      return ok({ assigned: plan.size, people: staff.length });
    }
    case 'room-assign': {
      await roomsBoss(u);
      const day = dayOf(b.day);
      let to: string | null = null;
      if (b.userId) {
        const e = await one<{ id: string; name: string; working: boolean }>(
          `select u.id, u.name, exists (select 1 from shifts s where s.user_id = u.id and s.day = $3 and s.d_on) as working
             from users u where u.id::text = $1 and u.org_id = $2 and u.active and u.role = 'employee'`, [String(b.userId), u.org_id, day]);
        if (!e) throw new UserError('Personne introuvable.');
        if (!e.working) throw new UserError(`${e.name.split(' ')[0]} ne travaille pas ce jour-là d’après le planning : ajoutez d’abord son horaire.`);
        to = e.id;
      }
      const r = await one(`update room_days set assignee = $1, updated_at = now() where room_id::text = $2 and day = $3 and org_id = $4 returning room_id`, [to, String(b.roomId || ''), day, u.org_id]);
      if (!r) throw new UserError('Cette chambre n’est pas à faire ce jour-là.');
      return ok();
    }
    case 'room-check': {
      // Contrôle de la gouvernante (ou « rouvrir » une chambre mal faite).
      await roomsBoss(u);
      const day = dayOf(b.day);
      const undo = b.reopen === true;
      const r = await one(undo
        ? `update room_days set status = 'todo', done_at = null, checked_at = null, checked_by = null, note = '', updated_at = now() where room_id::text = $1 and day = $2 and org_id = $3 returning room_id`
        : `update room_days set checked_at = now(), checked_by = $4, updated_at = now() where room_id::text = $1 and day = $2 and org_id = $3 and status = 'done' returning room_id`,
        undo ? [String(b.roomId || ''), day, u.org_id] : [String(b.roomId || ''), day, u.org_id, u.id]);
      if (!r) throw new UserError(undo ? 'Chambre introuvable.' : 'On contrôle une chambre marquée faite.');
      return ok();
    }

    // ——— Chambres (la personne qui les fait) ———
    case 'room-status': {
      const day = dayOf(b.day);
      const status = ['todo', 'doing', 'done', 'blocked'].includes(b.status) ? b.status : null;
      if (!status) throw new UserError('Statut inconnu.');
      const r = await one<any>(`select d.room_id, d.assignee, d.status, d.checked_at, r.number from room_days d join rooms r on r.id = d.room_id where d.room_id::text = $1 and d.day = $2 and d.org_id = $3`,
        [String(b.roomId || ''), day, u.org_id]);
      if (!r) throw new UserError('Chambre introuvable.');
      let boss = false;
      if (r.assignee !== u.id) { await roomsBoss(u); boss = true; }
      if (!boss && r.checked_at) throw new UserError('Cette chambre a déjà été contrôlée par la gouvernante.');
      const reason = status === 'blocked' ? str(b.reason, 120) : '';
      if (status === 'blocked' && !reason) throw new UserError('Dites pourquoi la chambre est bloquée.');
      await q(`update room_days set status = $1, note = $2, updated_at = now(),
                 started_at = case when $1 = 'doing' and started_at is null then now() else started_at end,
                 done_at = case when $1 = 'done' then now() when $1 = 'todo' then null else done_at end,
                 checked_at = case when $1 <> 'done' then null else checked_at end
               where room_id = $3 and day = $4`, [status, reason, r.room_id, day]);
      if (status === 'blocked' && !boss) await tellHk(u, `Chambre ${r.number} bloquée`, `${u.name.split(' ')[0]} : ${reason}`, origin);
      return ok();
    }

    // ——— Consignes ———
    case 'note-create': {
      const services = await servicesOf(u.org_id);
      const service = services.find((s) => s === b.service) || services.find((s) => samePoste(s, String(b.service || '')));
      if (!service) throw new UserError('Choisissez le service concerné.');
      const title = str(b.title, 120);
      if (title.length < 3) throw new UserError('Écrivez la consigne en quelques mots (le titre).');
      let assignee: string | null = null;
      if (b.assigneeId) {
        const a = await one<{ id: string }>('select id from users where id::text = $1 and org_id = $2 and active', [String(b.assigneeId), u.org_id]);
        if (!a) throw new UserError('Personne introuvable.');
        assignee = a.id;
      }
      const due = isDate(b.due) ? b.due : null;
      const n = await one<{ id: string }>(`insert into notes(org_id, service, title, body, author_id, assignee_id, due_day, urgent) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [u.org_id, service, title, String(b.body ?? '').trim().slice(0, 2000), u.id, assignee, due, b.urgent === true]);
      await q('insert into note_reads(note_id, user_id) values ($1, $2) on conflict do nothing', [n!.id, u.id]);
      // Prévenus : la personne responsable ; et, si c'est urgent, tout le service.
      const to = new Set<string>(assignee && assignee !== u.id ? [assignee] : []);
      if (b.urgent === true) for (const id of await serviceMembers(u.org_id, service, u.id)) to.add(id);
      await tell(u.org_id, [...to], `${b.urgent ? 'Consigne urgente' : 'Nouvelle consigne'} · ${service}`, title, '/espace', origin);
      return ok({ id: n!.id, notified: to.size });
    }
    case 'note-read': {
      const n = await noteFor(u, b.id);
      await q('insert into note_reads(note_id, user_id) values ($1, $2) on conflict do nothing', [n.id, u.id]);
      return ok();
    }
    case 'note-status': {
      const n = await noteFor(u, b.id);
      const status = ['todo', 'doing', 'done'].includes(b.status) ? b.status : null;
      if (!status) throw new UserError('Statut inconnu.');
      await q(`update notes set status = $1, updated_at = now(),
                 assignee_id = case when $1 = 'doing' and assignee_id is null then $2::uuid else assignee_id end,
                 done_by = case when $1 = 'done' then $2::uuid else null end, done_at = case when $1 = 'done' then now() else null end
               where id = $3`, [status, u.id, n.id]);
      await q('insert into note_reads(note_id, user_id) values ($1, $2) on conflict do nothing', [n.id, u.id]);
      if (status === 'done' && n.author_id && n.author_id !== u.id)
        await tell(u.org_id, [n.author_id], 'Consigne terminée', `${n.title} · par ${u.name.split(' ')[0]}`, '/espace', origin);
      return ok();
    }
    case 'note-comment': {
      const n = await noteFor(u, b.id);
      const body = String(b.body ?? '').trim().slice(0, 1000);
      if (!body) throw new UserError('Écrivez votre réponse.');
      await q('insert into note_comments(note_id, user_id, body) values ($1, $2, $3)', [n.id, u.id, body]);
      await q('update notes set updated_at = now() where id = $1', [n.id]);
      await q('insert into note_reads(note_id, user_id) values ($1, $2) on conflict do nothing', [n.id, u.id]);
      const to = [n.author_id, n.assignee_id].filter((x) => x && x !== u.id);
      await tell(u.org_id, to, `Réponse · ${n.title}`, `${u.name.split(' ')[0]} : ${body.slice(0, 120)}`, '/espace', origin);
      return ok();
    }
    case 'note-delete': {
      const n = await noteFor(u, b.id);
      if (n.author_id !== u.id && u.role !== 'manager') throw new UserError('Seule la personne qui l’a écrite (ou la direction) peut la supprimer.');
      await q('delete from notes where id = $1', [n.id]);
      return ok();
    }
    default: throw new UserError('Action inconnue.');
  }
});
