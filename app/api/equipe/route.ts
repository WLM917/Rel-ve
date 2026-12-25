import { newToken, uniquePin } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { guard, ok, originOf, readBody, str, UserError } from '@/lib/http';
import { sendPush } from '@/lib/push';
import { foldText, isDate } from '@/lib/util';

export const dynamic = 'force-dynamic';

const ipOf = (req: Request) => (req.headers.get('x-forwarded-for') || 'local').split(',')[0].trim().slice(0, 64);

// Lien d'inscription de l'équipe : la personne remplit sa fiche elle-même, elle apparaît tout de suite chez la direction,
// puis elle crée son accès avec son lien personnel.
export const POST = guard(async (req) => {
  const b = await readBody(req);
  const org = await one<{ id: string; name: string }>('select id, name from orgs where team_token = $1', [String(b.token || '').slice(0, 64)]);
  if (!org) throw new UserError('Ce lien n’est plus valable : demandez le nouveau lien à votre responsable.');

  const ip = ipOf(req);
  await q("delete from join_hits where at < now() - interval '1 hour'");
  const hits = await one<{ n: number }>('select count(*)::int as n from join_hits where ip = $1', [ip]);
  if ((hits?.n || 0) >= 10) throw new UserError('Trop d’inscriptions depuis cet appareil, réessayez dans une heure.');
  const today = await one<{ n: number }>("select count(*)::int as n from users where org_id = $1 and self_added_at > now() - interval '1 day'", [org.id]);
  if ((today?.n || 0) >= 40) throw new UserError('Beaucoup d’inscriptions aujourd’hui : demandez à votre responsable de vous ajouter.');

  const name = str(b.name, 80), poste = str(b.poste, 40);
  const contract = b.contract === 'interim' ? 'interim' : 'salarie';
  const weekly = Number(String(b.weeklyHours ?? 35).replace(',', '.'));
  if (name.length < 3 || !name.includes(' ')) throw new UserError('Indiquez votre prénom et votre nom.');
  if (!poste) throw new UserError('Indiquez votre poste (par exemple Serveur, Runner, Cuisinier).');
  if (!(weekly > 0 && weekly <= 60)) throw new UserError('Les heures par semaine doivent être entre 1 et 60.');
  let ms: string | null = null, me: string | null = null;
  if (contract === 'interim') {
    if (!isDate(b.missionStart) || !isDate(b.missionEnd)) throw new UserError('Indiquez les dates de début et de fin de votre mission.');
    if (b.missionEnd < b.missionStart) throw new UserError('La fin de mission doit venir après le début.');
    ms = b.missionStart; me = b.missionEnd;
  }
  const same = await q<{ name: string }>("select name from users where org_id = $1 and role = 'employee' and active", [org.id]);
  if (same.some((x) => foldText(x.name).trim() === foldText(name).trim()))
    throw new UserError('Une fiche à votre nom existe déjà : demandez votre lien personnel à votre responsable.');

  await q('insert into join_hits(ip) values ($1)', [ip]);
  const token = newToken();
  const pin = await uniquePin(org.id);
  await one(
    `insert into users(org_id, role, name, poste, contract, mission_start, mission_end, weekly_hours, invite_token, badge_pin, minor, hire_date, self_added_at, checked)
     values ($1, 'employee', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now(), false) returning id`,
    [org.id, name, poste, contract, ms, me, weekly, token, pin, b.minor === true, isDate(b.hireDate) ? b.hireDate : null]);
  const bosses = await q<{ id: string }>("select id from users where org_id = $1 and active and (role = 'manager' or (is_lead and (cardinality(lead_postes) = 0 or exists (select 1 from unnest(lead_postes) x where lower(trim(x)) = lower(trim($2))))))", [org.id, poste]);
  await sendPush(bosses.map((x) => x.id), { title: 'Nouvelle inscription', body: `${name} (${poste}) s’est inscrit avec le lien d’équipe.`, url: '/gestion#equipe' }, originOf(req)).catch(() => 0);
  return ok({ to: `/invitation/${token}` });
});
