import { currentUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { AuthError, guard, ok, originOf, readBody, str, UserError } from '@/lib/http';
import { sendPush } from '@/lib/push';
import { isSupportAdmin, supportAdmins, TICKET_STATUS } from '@/lib/support';
import { normIdentifier } from '@/lib/util';

export const dynamic = 'force-dynamic';

// Centre d'aide : signaler un problème (connecté ou non), suivre ses signalements ; le support répond depuis /support.
const ipOf = (req: Request) => (req.headers.get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 64) || 'inconnue';

export const GET = guard(async (req) => {
  const u = await currentUser().catch(() => null);
  const view = new URL(req.url).searchParams.get('view');
  if (view === 'mine') {
    if (!u) return ok({ tickets: [] });
    const rows = await q<any>(`select id, subject, body, status, answer, created_at, answered_at from support_tickets where user_id = $1 order by created_at desc limit 20`, [u.id]);
    return ok({ tickets: rows.map((r) => ({ ...r, statusLabel: TICKET_STATUS[r.status] || r.status })) });
  }
  if (view === 'all') {
    if (!u || !(await isSupportAdmin(u.id))) throw new AuthError('Réservé au support de Relève.');
    const rows = await q<any>(`select t.*, o.name as org_name, o.kind as org_kind, u.name as user_name, u.role as user_role
                                 from support_tickets t left join orgs o on o.id = t.org_id left join users u on u.id = t.user_id
                                order by (t.status = 'done'), t.created_at desc limit 200`);
    return ok({ tickets: rows.map((r) => ({ ...r, statusLabel: TICKET_STATUS[r.status] || r.status })) });
  }
  return ok({});
});

export const POST = guard(async (req) => {
  const b = await readBody(req);
  const u = await currentUser().catch(() => null);

  if (b.action === 'report') {
    const subject = str(b.subject, 120), body = String(b.body ?? '').trim().slice(0, 4000);
    if (subject.length < 3) throw new UserError('Dites en quelques mots ce qui ne va pas (le titre).');
    if (body.length < 10) throw new UserError('Décrivez le problème : ce que vous faisiez, ce qui s’est passé.');
    const contact = u ? '' : str(b.contact, 120);
    if (!u && contact.length < 6) throw new UserError('Laissez un e-mail ou un téléphone pour qu’on puisse vous répondre.');
    const ip = ipOf(req);
    const hits = await one<{ n: number }>(`select count(*)::int as n from support_hits where ip = $1 and at > now() - interval '1 hour'`, [ip]);
    if ((hits?.n ?? 0) >= 10) throw new UserError('Beaucoup de signalements d’un coup : réessayez dans une heure.');
    await q('insert into support_hits(ip) values ($1)', [ip]);
    await q(`delete from support_hits where at < now() - interval '1 day'`).catch(() => 0);
    const r = await one<{ id: string }>(
      `insert into support_tickets(org_id, user_id, name, contact, subject, body, page, ua) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [u?.org_id || null, u?.id || null, u?.name || str(b.name, 80), contact, subject, body, str(b.page, 200), String(req.headers.get('user-agent') || '').slice(0, 300)]);
    // Le support est prévenu sur son téléphone (s'il a activé les notifications sur son compte Relève).
    const admins = supportAdmins();
    if (admins.length) {
      const ids = (await q<{ id: string; identifier: string }>('select id, identifier from users where active and identifier is not null')).filter((x) => admins.includes(normIdentifier(x.identifier))).map((x) => x.id);
      await sendPush(ids, { title: 'Problème signalé', body: `${u?.org_name ? `${u.org_name} · ` : ''}${subject}`, url: '/support' }, originOf(req)).catch(() => 0);
    }
    return ok({ id: r!.id });
  }

  if (b.action === 'answer') {
    if (!u || !(await isSupportAdmin(u.id))) throw new AuthError('Réservé au support de Relève.');
    const status = ['open', 'doing', 'done'].includes(b.status) ? b.status : 'doing';
    const answer = String(b.answer ?? '').trim().slice(0, 4000);
    const t = await one<any>(`update support_tickets set status = $1, answer = $2, answered_at = case when $2 <> '' then now() else answered_at end
                               where id::text = $3 returning id, user_id, org_id, subject`, [status, answer, String(b.id || '')]);
    if (!t) throw new UserError('Signalement introuvable.');
    if (t.user_id && answer && t.org_id) {
      await q('insert into notifications(org_id, user_id, week_start, title, body) values ($1, $2, null, $3, $4)',
        [t.org_id, t.user_id, `Réponse du support : ${t.subject}`, answer.slice(0, 900)]).catch(() => 0);
      await sendPush([t.user_id], { title: 'Réponse du support Relève', body: answer.slice(0, 140), url: '/aide' }, originOf(req)).catch(() => 0);
    }
    return ok();
  }

  throw new UserError('Action inconnue.');
});
