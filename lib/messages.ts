import type { PoolClient } from 'pg';
import type { User } from './auth';
import { one, q } from './db';
import { UserError } from './http';
import { today } from './util';

export type Conv = { id: string; org_id: string; kind: 'group' | 'direct'; name: string; announce: boolean; all_members: boolean };

/** Chaque établissement a d'office « Annonces » et « Toute l'équipe ». */
export async function ensureDefaults(orgId: string, c?: PoolClient) {
  const run = (text: string, p: any[]) => (c ? c.query(text, p).then((r) => r.rows) : q(text, p));
  const has = await run('select 1 from convs where org_id = $1 and all_members limit 1', [orgId]);
  if (has.length) return;
  await run(
    `insert into convs(org_id, kind, name, announce, all_members, last_at)
     values ($1, 'group', 'Annonces', true, true, now() - interval '1 second'), ($1, 'group', 'Toute l''équipe', false, true, now() - interval '2 seconds')`,
    [orgId]);
}

export async function convFor(u: User, id: unknown): Promise<Conv> {
  const c = await one<Conv>(
    `select c.id, c.org_id, c.kind, c.name, c.announce, c.all_members from convs c
      where c.id::text = $1 and c.org_id = $2
        and (c.all_members or exists (select 1 from conv_members m where m.conv_id = c.id and m.user_id = $3))`,
    [String(id || ''), u.org_id, u.id]);
  if (!c) throw new UserError('Discussion introuvable.');
  return c;
}

/** Les personnes actives d'une discussion (un intérimaire dont la mission est finie n'en fait plus partie). */
export async function memberIds(conv: Conv): Promise<{ id: string; role: string }[]> {
  const t = today();
  const alive = `u.active and not (u.contract = 'interim' and u.mission_end < '${t}')`;
  if (conv.all_members) return q(`select u.id, u.role from users u where u.org_id = $1 and ${alive}`, [conv.org_id]);
  return q(`select u.id, u.role from conv_members m join users u on u.id = m.user_id where m.conv_id = $1 and ${alive}`, [conv.id]);
}

export async function listFor(u: User) {
  await ensureDefaults(u.org_id);
  return q(
    `select c.id, c.kind, c.name, c.announce, c.all_members, c.last_at,
            (select row_to_json(x) from (
               select m.body, (m.file_id is not null) as photo, m.created_at, m.deleted, au.name as author, m.user_id
                 from messages m left join users au on au.id = m.user_id
                where m.conv_id = c.id order by m.created_at desc limit 1) x) as last,
            (select count(*)::int from messages m
              where m.conv_id = c.id and not m.deleted and m.user_id is distinct from $2
                and m.created_at > coalesce((select r.last_read from conv_reads r where r.conv_id = c.id and r.user_id = $2), $3::timestamptz)) as unread,
            case when c.kind = 'direct' then (
              select ou.name from conv_members cm join users ou on ou.id = cm.user_id where cm.conv_id = c.id and cm.user_id <> $2 limit 1) end as other,
            case when c.all_members then null else (select count(*)::int from conv_members cm where cm.conv_id = c.id) end as size
       from convs c
      where c.org_id = $1 and (c.all_members or exists (select 1 from conv_members cm where cm.conv_id = c.id and cm.user_id = $2))
      order by c.announce desc, c.last_at desc`,
    [u.org_id, u.id, u.created_at]);
}
