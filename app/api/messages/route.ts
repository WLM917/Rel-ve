import { currentUser, isBoss, type User } from '@/lib/auth';
import { one, q, tx } from '@/lib/db';
import { AuthError, fail, guard, ok, originOf, readBody, str, UserError } from '@/lib/http';
import { convFor, listFor, memberIds } from '@/lib/messages';
import { sendPush } from '@/lib/push';

export const dynamic = 'force-dynamic';

async function me() {
  const u = await currentUser();
  if (!u) throw new AuthError('Connectez-vous.');
  if (u.expired) throw new UserError('Votre mission est terminée : votre accès est fermé.');
  return u;
}

const MAX_IMAGE = 900 * 1024;

function decodeImage(dataUrl: unknown) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new UserError('Photo illisible.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > MAX_IMAGE) throw new UserError('Photo trop lourde.');
  return { mime: m[1], buf };
}

async function sameOrgPeople(u: User, ids: unknown) {
  const list = Array.isArray(ids) ? ids.map(String).slice(0, 500) : [];
  if (!list.length) return [];
  const rows = await q<{ id: string }>(
    'select id from users where org_id = $1 and active and id::text = any($2::text[])', [u.org_id, list]);
  return rows.map((r) => r.id);
}

export const GET = guard(async (req) => {
  const u = await me();
  const p = new URL(req.url).searchParams;
  const view = p.get('view');

  if (view === 'list') return ok({ convs: await listFor(u), me: u.id, role: u.role, boss: isBoss(u) });

  if (view === 'unread') {
    const convs = await listFor(u);
    return ok({ unread: convs.reduce((a: number, c: any) => a + c.unread, 0) });
  }

  if (view === 'people') {
    const people = await q(
      `select id, name, poste, role, is_lead from users
        where org_id = $1 and active and id <> $2 and not (contract = 'interim' and mission_end < current_date)
        order by role desc, name`, [u.org_id, u.id]);
    return ok({ people });
  }

  if (view === 'conv') {
    const conv = await convFor(u, p.get('id'));
    const rows = await q<any>(
      `select m.id, m.user_id, au.name as author, m.body, m.file_id, m.deleted, m.created_at
         from messages m left join users au on au.id = m.user_id
        where m.conv_id = $1 order by m.created_at desc limit 80`, [conv.id]);
    rows.reverse();
    await q(
      `insert into conv_reads(conv_id, user_id, last_read) values ($1, $2, now())
       on conflict (conv_id, user_id) do update set last_read = now()`, [conv.id, u.id]);
    const members = await memberIds(conv);
    let title = conv.name;
    if (conv.kind === 'direct') {
      const other = await one<{ name: string }>(
        'select u.name from conv_members m join users u on u.id = m.user_id where m.conv_id = $1 and m.user_id <> $2 limit 1', [conv.id, u.id]);
      title = other?.name || 'Message privé';
    }
    let reads: Record<string, { seen: number; total: number }> = {};
    if (conv.kind === 'group' && isBoss(u)) {
      const rr = await q<{ user_id: string; last_read: string }>('select user_id, last_read from conv_reads where conv_id = $1', [conv.id]);
      const ids = new Set(members.map((m) => m.id));
      for (const m of rows) {
        if (m.user_id !== u.id || m.deleted) continue;
        const others = [...ids].filter((id) => id !== m.user_id);
        const seen = rr.filter((r) => r.user_id !== m.user_id && ids.has(r.user_id) && new Date(r.last_read) >= new Date(m.created_at)).length;
        reads[m.id] = { seen, total: others.length };
      }
    }
    let memberList: any[] = [];
    if (conv.kind === 'group' && !conv.all_members)
      memberList = await q('select u.id, u.name from conv_members m join users u on u.id = m.user_id where m.conv_id = $1 and u.active order by u.name', [conv.id]);
    return ok({
      conv: { ...conv, title, size: members.length, members: memberList },
      canWrite: !conv.announce || isBoss(u),
      canManage: isBoss(u) && conv.kind === 'group' && !conv.all_members,
      messages: rows.map((m) => ({ ...m, body: m.deleted ? '' : m.body, file_id: m.deleted ? null : m.file_id, mine: m.user_id === u.id })),
      reads, me: u.id, role: u.role, boss: isBoss(u),
    });
  }

  return fail('Vue inconnue.');
});

export const POST = guard(async (req) => {
  const u = await me();
  const b = await readBody(req);

  switch (b.action) {
    case 'send': {
      const conv = await convFor(u, b.convId);
      if (conv.announce && !isBoss(u)) throw new UserError('Seuls les responsables et managers écrivent dans les annonces.');
      const body = String(b.body ?? '').trim().slice(0, 2000);
      const img = b.image ? decodeImage(b.image) : null;
      if (!body && !img) throw new UserError('Message vide.');
      const msg = await tx(async (c) => {
        let fileId: string | null = null;
        if (img) fileId = (await c.query('insert into message_files(org_id, mime, data) values ($1, $2, $3) returning id', [u.org_id, img.mime, img.buf])).rows[0].id;
        const m = (await c.query(
          'insert into messages(org_id, conv_id, user_id, body, file_id) values ($1, $2, $3, $4, $5) returning id, created_at',
          [u.org_id, conv.id, u.id, body, fileId])).rows[0];
        await c.query('update convs set last_at = now() where id = $1', [conv.id]);
        await c.query(
          `insert into conv_reads(conv_id, user_id, last_read) values ($1, $2, now())
           on conflict (conv_id, user_id) do update set last_read = now()`, [conv.id, u.id]);
        return m;
      });
      const members = (await memberIds(conv)).filter((m) => m.id !== u.id);
      const first = u.name.split(' ')[0];
      const title = conv.announce ? `Annonce · ${u.org_name}` : conv.kind === 'direct' ? u.name : `${first} · ${conv.name}`;
      const text = body ? body.slice(0, 140) : 'Photo';
      const origin = originOf(req);
      await Promise.all([
        sendPush(members.filter((m) => m.role === 'manager').map((m) => m.id), { title, body: text, url: '/gestion#messages' }, origin),
        sendPush(members.filter((m) => m.role !== 'manager').map((m) => m.id), { title, body: text, url: '/espace#messages' }, origin),
      ]);
      return ok({ id: msg.id });
    }

    case 'delete': {
      const m = await one<any>('select id, user_id, file_id, conv_id from messages where id::text = $1 and org_id = $2', [String(b.id || ''), u.org_id]);
      if (!m) throw new UserError('Message introuvable.');
      await convFor(u, m.conv_id);
      if (m.user_id !== u.id && !isBoss(u)) throw new UserError('Vous ne pouvez supprimer que vos messages.');
      await q("update messages set deleted = true, body = '', file_id = null where id = $1", [m.id]);
      if (m.file_id) await q('delete from message_files where id = $1', [m.file_id]);
      return ok();
    }

    case 'direct': {
      const [other] = await sameOrgPeople(u, [b.userId]);
      if (!other || other === u.id) throw new UserError('Personne introuvable.');
      const found = await one<{ id: string }>(
        `select c.id from convs c
          where c.org_id = $1 and c.kind = 'direct'
            and exists (select 1 from conv_members m where m.conv_id = c.id and m.user_id = $2)
            and exists (select 1 from conv_members m where m.conv_id = c.id and m.user_id = $3)
          limit 1`, [u.org_id, u.id, other]);
      if (found) return ok({ id: found.id });
      const id = await tx(async (c) => {
        const conv = (await c.query("insert into convs(org_id, kind, created_by) values ($1, 'direct', $2) returning id", [u.org_id, u.id])).rows[0].id;
        await c.query('insert into conv_members(conv_id, user_id) values ($1, $2), ($1, $3)', [conv, u.id, other]);
        return conv;
      });
      return ok({ id });
    }

    case 'group-save': {
      if (!isBoss(u)) throw new UserError('Seuls les responsables et managers créent des groupes.');
      const name = str(b.name, 40);
      if (!name) throw new UserError('Donnez un nom au groupe.');
      const ids = await sameOrgPeople(u, b.memberIds);
      if (!ids.length) throw new UserError('Choisissez au moins une personne.');
      if (!ids.includes(u.id)) ids.push(u.id);
      const id = await tx(async (c) => {
        let convId = b.id ? String(b.id) : '';
        if (convId) {
          const r = await c.query("update convs set name = $1 where id::text = $2 and org_id = $3 and kind = 'group' and not all_members returning id", [name, convId, u.org_id]);
          if (!r.rows.length) throw new UserError('Groupe introuvable.');
          await c.query('delete from conv_members where conv_id = $1', [convId]);
        } else {
          convId = (await c.query("insert into convs(org_id, kind, name, created_by) values ($1, 'group', $2, $3) returning id", [u.org_id, name, u.id])).rows[0].id;
        }
        await c.query('insert into conv_members(conv_id, user_id) select $1, unnest($2::uuid[])', [convId, ids]);
        return convId;
      });
      return ok({ id });
    }

    case 'group-delete': {
      if (!isBoss(u)) throw new UserError('Seuls les responsables et managers suppriment des groupes.');
      const r = await q("delete from convs where id::text = $1 and org_id = $2 and kind = 'group' and not all_members returning id", [String(b.id || ''), u.org_id]);
      if (!r.length) throw new UserError('Groupe introuvable.');
      return ok();
    }

    default:
      throw new UserError('Action inconnue.');
  }
});

