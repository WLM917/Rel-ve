import { one, q } from '@/lib/db';
import { allowedKinds, sessionsFor } from '@/lib/hours';
import { guard, ok, readBody, str, UserError } from '@/lib/http';
import { fmtTime, today } from '@/lib/util';

export const dynamic = 'force-dynamic';

export const POST = guard(async (req) => {
  const b = await readBody(req);
  const token = str(b.token, 64);
  const org = await one<{ id: string }>('select id from orgs where kiosk_token = $1', [token]);
  if (!org) throw new UserError("Cette badgeuse n'est plus valide. Demandez le nouveau lien à votre responsable.");

  const fails = await one<{ n: number }>(
    "select count(*)::int as n from kiosk_fails where token = $1 and at > now() - interval '10 minutes'", [token]);
  if ((fails?.n ?? 0) >= 15) throw new UserError('Trop de codes faux. Attendez quelques minutes.');

  const pin = String(b.pin || '');
  const u = /^\d{4}$/.test(pin)
    ? await one<any>(
      `select id, name, contract, mission_start, mission_end from users
        where org_id = $1 and badge_pin = $2 and active and role = 'employee'`, [org.id, pin])
    : null;
  if (!u) {
    await q('insert into kiosk_fails(token) values ($1)', [token]);
    await q("delete from kiosk_fails where at < now() - interval '1 day'");
    throw new UserError('Code inconnu, réessayez.');
  }
  const t = today();
  if (u.contract === 'interim' && (t < u.mission_start || t > u.mission_end))
    throw new UserError(`${u.name.split(' ')[0]}, vous n'êtes pas en mission aujourd'hui.`);

  const state = await allowedKinds(u.id);
  const first = u.name.split(' ')[0];

  if (!b.kind) return ok({ name: first, allowed: state.allowed, last: state.last });

  if (!state.allowed.includes(b.kind)) throw new UserError('Ce bouton ne correspond pas à votre situation, recommencez.');
  const ev = await one<{ at: string }>('insert into clock_events(org_id, user_id, kind) values ($1, $2, $3) returning at', [org.id, u.id, b.kind]);
  const sessions = (await sessionsFor(org.id, [u.id], t, 1)).get(u.id) || [];
  return ok({ name: first, kind: b.kind, time: fmtTime(ev!.at), sessions });
});
