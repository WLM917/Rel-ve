import { checkPassword, clearSession, hashPassword, newToken, setSession } from '@/lib/auth';
import { one, tx } from '@/lib/db';
import { guard, ok, readBody, str, UserError } from '@/lib/http';
import { DEFAULT_PRESETS, normIdentifier } from '@/lib/util';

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
    const identifier = normIdentifier(b.identifier);
    const password = String(b.password || '');
    if (!orgName || !name) throw new UserError("Indiquez le nom de l'établissement et votre nom.");
    if (!identifier.includes('@')) throw new UserError('Indiquez une adresse e-mail valide.');
    checkNewPassword(password);
    if (await one('select 1 from users where identifier=$1', [identifier])) throw new UserError('Cette adresse e-mail a déjà un compte.');
    const userId = await tx(async (c) => {
      const org = await c.query(
        `insert into orgs(name, kind, kiosk_token, presets) values ($1, $2, $3, $4) returning id`,
        [orgName, kind, newToken(18), JSON.stringify(DEFAULT_PRESETS)]);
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
    const u = await one<any>('select id, role, password_hash from users where identifier=$1 and active', [identifier]);
    if (!u || !checkPassword(String(b.password || ''), u.password_hash)) throw new UserError('Identifiant ou mot de passe incorrect.');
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
    await setSession(u.id);
    return ok({ role: 'employee' });
  }

  throw new UserError('Action inconnue.');
});
