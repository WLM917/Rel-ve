import { checkPassword, clearSession, hashPassword, newToken, setSession } from '@/lib/auth';
import { one, q, tx } from '@/lib/db';
import { guard, ok, readBody, str, UserError } from '@/lib/http';
import { cleanPlace, placeFromText } from '@/lib/address';
import { planById } from '@/lib/plans';
import { DEFAULT_PRESETS, normIdentifier, orgSearchKey } from '@/lib/util';

export const dynamic = 'force-dynamic';

function checkNewPassword(p: string) {
  if (p.length < 8) throw new UserError('Le mot de passe doit faire au moins 8 caractères.');
  if (p.length > 200) throw new UserError('Mot de passe trop long.');
}

export const POST = guard(async (req) => {
  const b = await readBody(req);
  const action = b.action;

  if (action === 'signup') {
    const orgName = str(b.orgName, 80), name = str(b.name, 80), kind = str(b.kind, 30) || 'Hôtel';
    // L'adresse choisie dans la liste ; sinon celle tapée telle quelle (ou, ancien formulaire, la ville seule).
    const place = cleanPlace(b.place) || (str(b.address, 200) ? await placeFromText(str(b.address, 200)) : null)
      || (str(b.city, 60) ? { label: '', street: '', postcode: '', city: str(b.city, 60), citycode: '', lat: null, lon: null } : null);
    if (!place) throw new UserError("Indiquez l'adresse de l'établissement, avec le code postal et la ville.");
    const city = place.city;
    const identifier = normIdentifier(b.identifier);
    const password = String(b.password || '');
    if (!orgName || !name) throw new UserError("Indiquez le nom de l'établissement et votre nom.");
    if (city.length < 2) throw new UserError("Indiquez la ville de l'établissement : vos employés le trouveront plus facilement.");
    if (!identifier.includes('@')) throw new UserError('Indiquez une adresse e-mail valide.');
    checkNewPassword(password);
    if (await one('select 1 from users where identifier=$1', [identifier])) throw new UserError('Cette adresse e-mail a déjà un compte.');
    const userId = await tx(async (c) => {
      const org = await c.query(
        `insert into orgs(name, kind, city, search_key, kiosk_token, presets, plan, address, postcode, lat, lon) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
        [orgName, kind, city, orgSearchKey(orgName, `${city} ${place.postcode}`, kind), newToken(18), JSON.stringify(DEFAULT_PRESETS), planById(b.plan)?.id || null,
          place.label || null, place.postcode || null, place.lat, place.lon]);
      const u = await c.query(
        `insert into users(org_id, role, name, identifier, password_hash) values ($1, 'manager', $2, $3, $4) returning id`,
        [org.rows[0].id, name, identifier, hashPassword(password)]);
      return u.rows[0].id as string;
    });
    await setSession(userId);
    return ok({ role: 'manager' });
  }

  if (action === 'login') {
    const identifier = normIdentifier(b.identifier);
    const password = String(b.password || '');
    const u = await one<any>('select id, role, password_hash from users where identifier=$1 and active', [identifier]);
    if (!u || !checkPassword(password, u.password_hash)) {
      // Pas encore de compte : peut-être une demande pour rejoindre un établissement qui attend.
      const r = !u && await one<any>(
        `select r.status, r.password_hash, o.name as org from join_requests r join orgs o on o.id = r.org_id
          where r.identifier = $1 order by r.created_at desc limit 1`, [identifier]);
      if (r && checkPassword(password, r.password_hash)) {
        throw new UserError(r.status === 'pending'
          ? `Ta demande pour rejoindre ${r.org} est bien arrivée. Ton responsable doit l'accepter, ensuite tu pourras te connecter ici.`
          : `${r.org} n'a pas accepté ta demande. Parles-en à ton responsable.`);
      }
      throw new UserError('Identifiant ou mot de passe incorrect.');
    }
    await setSession(u.id);
    return ok({ role: u.role });
  }

  if (action === 'logout') {
    await clearSession();
    return ok();
  }

  if (action === 'accept-invite') {
    const token = str(b.token, 64);
    const identifier = normIdentifier(b.identifier);
    const password = String(b.password || '');
    if (!token) throw new UserError('Lien invalide.');
    if (identifier.length < 6) throw new UserError('Indiquez votre numéro de téléphone ou votre e-mail.');
    checkNewPassword(password);
    const u = await one<any>('select id from users where invite_token=$1 and active', [token]);
    if (!u) throw new UserError('Ce lien a déjà servi ou a été remplacé. Demandez un nouveau lien à votre responsable.');
    if (await one('select 1 from users where identifier=$1 and id<>$2', [identifier, u.id]))
      throw new UserError('Cet identifiant est déjà utilisé par un autre compte.');
    await one('update users set identifier=$1, password_hash=$2, invite_token=null where id=$3 returning id',
      [identifier, hashPassword(password), u.id]);
    await q('delete from join_requests where identifier = $1', [identifier]);
    await setSession(u.id);
    return ok({ role: 'employee' });
  }

  throw new UserError('Action inconnue.');
});
