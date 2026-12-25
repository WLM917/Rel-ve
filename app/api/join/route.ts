import { hashPassword } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { guard, ok, originOf, readBody, str, UserError } from '@/lib/http';
import { sendPush } from '@/lib/push';
import { foldText, normIdentifier, orgSearchKey } from '@/lib/util';

export const dynamic = 'force-dynamic';

const ipOf = (req: Request) => (req.headers.get('x-forwarded-for') || 'local').split(',')[0].trim().slice(0, 64);

export const GET = guard(async (req) => {
  const raw = str(new URL(req.url).searchParams.get('q'), 60);
  const words = foldText(raw).split(/[^a-z0-9]+/).filter((w) => w.length >= 2).slice(0, 4);
  if (!words.length || foldText(raw).replace(/[^a-z0-9]/g, '').length < 3) return ok({ results: [] });
  // Établissements inscrits avant la recherche : on calcule leur clé une fois.
  const missing = await q<{ id: string; name: string; city: string; kind: string }>(
    "select id, name, city, kind from orgs where search_key = '' and not is_demo limit 200");
  for (const o of missing) await q('update orgs set search_key = $1 where id = $2', [orgSearchKey(o.name, o.city, o.kind), o.id]);
  const params = words.map((w) => `%${w}%`);
  const where = words.map((_, i) => `o.search_key like $${i + 1}`).join(' and ');
  const results = await q(
    `select o.id, o.name, o.city, o.kind, o.address from orgs o
      where not o.is_demo and ${where}
      order by o.name limit 8`, params);
  return ok({ results });
});

export const POST = guard(async (req) => {
  const b = await readBody(req);
  if (b.action !== 'request') throw new UserError('Action inconnue.');

  const ip = ipOf(req);
  await q("delete from join_hits where at < now() - interval '1 hour'");
  const hits = await one<{ n: number }>('select count(*)::int as n from join_hits where ip = $1', [ip]);
  if ((hits?.n || 0) >= 10) throw new UserError('Trop de demandes envoyées. Réessaie dans une heure.');
  await q('insert into join_hits(ip) values ($1)', [ip]);

  const org = await one<{ id: string; name: string }>(
    'select id, name from orgs where id::text = $1 and not is_demo', [String(b.orgId || '')]);
  if (!org) throw new UserError('Établissement introuvable. Refais la recherche.');
  const name = str(b.name, 80);
  const identifier = normIdentifier(b.identifier);
  const password = String(b.password || '');
  if (name.length < 2) throw new UserError('Indique ton prénom et ton nom.');
  if (identifier.length < 6) throw new UserError('Indique ton numéro de téléphone ou ton e-mail.');
  if (password.length < 8) throw new UserError('Le mot de passe doit faire au moins 8 caractères.');
  if (password.length > 200) throw new UserError('Mot de passe trop long.');
  if (await one('select 1 from users where identifier = $1', [identifier]))
    throw new UserError('Ce téléphone ou cet e-mail a déjà un compte. Connecte-toi avec.');
  const pending = await one<{ n: number }>(
    "select count(*)::int as n from join_requests where org_id = $1 and status = 'pending'", [org.id]);
  if ((pending?.n || 0) >= 50) throw new UserError('Trop de demandes en attente pour cet établissement. Préviens ton responsable.');

  // Une seule demande à la fois par personne : la nouvelle remplace les autres.
  await q("delete from join_requests where identifier = $1 and org_id <> $2", [identifier, org.id]);
  await q(
    `insert into join_requests(org_id, name, identifier, password_hash) values ($1, $2, $3, $4)
     on conflict (org_id, identifier) do update set name = excluded.name, password_hash = excluded.password_hash,
       status = 'pending', created_at = now()`,
    [org.id, name, identifier, hashPassword(password)]);

  const managers = await q<{ id: string }>("select id from users where org_id = $1 and active and (role = 'manager' or is_lead)", [org.id]);
  await sendPush(managers.map((m) => m.id),
    { title: 'Nouvelle demande', body: `${name} veut rejoindre votre équipe.`, url: '/gestion#equipe' }, originOf(req)).catch(() => 0);
  return ok({ org: org.name });
});
