import QRCode from 'qrcode';
import { checkPassword, clearSession, currentUser, hashPassword, newToken, setSession } from '@/lib/auth';
import { checkCode, hashRecovery, newRecoveryCodes, newSecret, normRecovery, otpauthUrl } from '@/lib/totp';
import { sendPush } from '@/lib/push';
import { one, q, tx } from '@/lib/db';
import { guard, ok, originOf, readBody, str, UserError } from '@/lib/http';
import { cleanPlace, placeFromText } from '@/lib/address';
import { planById } from '@/lib/plans';
import { DEFAULT_PRESETS, normIdentifier, orgSearchKey } from '@/lib/util';

export const dynamic = 'force-dynamic';

function checkNewPassword(p: string) {
  if (p.length < 8) throw new UserError('Le mot de passe doit faire au moins 8 caractères.');
  if (p.length > 200) throw new UserError('Mot de passe trop long.');
}

// Trop d'essais ratés : on fait attendre, de plus en plus longtemps, sans jamais bloquer le compte pour de bon.
// Par identifiant : 5 échecs en 1 h → 30 s, 6 → 1 min, 7 → 5 min, 8 et plus → 15 min (compté depuis le dernier échec).
// Par adresse IP (robot qui essaie beaucoup de comptes) : 30 échecs en 15 min → 15 min.
const WAIT = [0, 0, 0, 0, 0, 30, 60, 300];
const waitFor = (n: number) => (n < WAIT.length ? WAIT[n] : 900);
const inWords = (s: number) => (s < 60 ? `${s} secondes` : `${Math.ceil(s / 60)} minute${Math.ceil(s / 60) > 1 ? 's' : ''}`);
// Adresse IP du visiteur (donnée par Vercel) ; sans elle, on compte seulement par identifiant.
const ipOf = (req: Request) => (req.headers.get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 64);

async function throttle(identifier: string, ip: string) {
  const [acc, net] = await Promise.all([
    one<{ n: number; last: string | null }>(`select count(*)::int as n, max(at) as last from login_fails where key = $1 and at > now() - interval '1 hour'`, [`id:${identifier}`]),
    one<{ n: number; last: string | null }>(`select count(*)::int as n, max(at) as last from login_fails where key = $1 and at > now() - interval '15 minutes'`, [`ip:${ip}`]),
  ]);
  const left = (n: number, last: string | null, wait: number) => (last && wait ? Math.ceil(wait - (Date.now() - new Date(last).getTime()) / 1000) : 0);
  const s = Math.max(left(acc?.n || 0, acc?.last || null, waitFor(acc?.n || 0)), left(net?.n || 0, net?.last || null, (net?.n || 0) >= 30 ? 900 : 0));
  if (s > 0) throw new UserError(`Trop d’essais ratés. Par sécurité, attendez ${inWords(s)} avant de réessayer.`);
}

async function failed(identifier: string, ip: string, u: { id: string; org_id: string } | null, origin: string) {
  await q('insert into login_fails(key) select unnest($1::text[])', [[`id:${identifier}`, ...(ip ? [`ip:${ip}`] : [])]]);
  await q(`delete from login_fails where at < now() - interval '1 day'`).catch(() => 0);
  const n = (await one<{ n: number }>(`select count(*)::int as n from login_fails where key = $1 and at > now() - interval '1 hour'`, [`id:${identifier}`]))?.n || 0;
  // Au 5e échec (puis au 10e) : la personne est prévenue, au cas où quelqu'un essaierait d'entrer sur son compte.
  if (u && (n === 5 || n === 10)) {
    const body = `${n} essais de connexion ratés sur votre compte en moins d’une heure. Si ce n’était pas vous, changez votre mot de passe (ou demandez un nouveau lien à la direction).`;
    await q('insert into notifications(org_id, user_id, week_start, title, body) values ($1, $2, null, $3, $4)', [u.org_id, u.id, 'Essais de connexion ratés', body]).catch(() => 0);
    await sendPush([u.id], { title: 'Essais de connexion ratés', body, url: '/connexion' }, origin).catch(() => 0);
  }
  const wait = waitFor(n);
  return wait ? ` Trop d’essais ratés : attendez ${inWords(wait)} avant de réessayer.` : '';
}

/** Le deuxième facteur : le code de l'application (6 chiffres), ou un code de secours (utilisé une seule fois). */
async function secondFactor(u: { id: string; totp_secret: string | null; totp_recovery: string[] | null }, code: unknown): Promise<'app' | 'recovery' | null> {
  if (checkCode(u.totp_secret, code)) return 'app';
  const c = normRecovery(code);
  if (c.length !== 8) return null;
  const h = hashRecovery(c);
  if (!(u.totp_recovery || []).includes(h)) return null;
  // Retiré en une seule requête : deux connexions en même temps ne peuvent pas utiliser le même code.
  const r = await one('update users set totp_recovery = array_remove(totp_recovery, $2) where id = $1 and $2 = any(totp_recovery) returning id', [u.id, h]);
  return r ? 'recovery' : null;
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
    const ip = ipOf(req);
    await throttle(identifier, ip);
    const u = await one<any>('select id, role, org_id, name, password_hash, totp_on, totp_secret, totp_recovery from users where identifier=$1 and active', [identifier]);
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
      throw new UserError('Identifiant ou mot de passe incorrect.' + await failed(identifier, ip, u, originOf(req)));
    }
    // Double authentification : après le mot de passe, le code à 6 chiffres de l'application d'authentification.
    if (u.totp_on) {
      if (!String(b.code || '').trim()) return ok({ code: true });
      const how = await secondFactor(u, b.code);
      if (!how) throw new UserError('Code incorrect : tapez le code à 6 chiffres affiché en ce moment dans votre application d’authentification, ou un de vos codes de secours.' + await failed(identifier, ip, u, originOf(req)));
      if (how === 'recovery') {
        // Un code de secours a servi : c'est noté, et la personne est prévenue (au cas où ce ne serait pas elle).
        const left = Math.max(0, (u.totp_recovery || []).length - 1);
        await q(`insert into planning_audit(org_id, actor_id, event_type, summary, after_value) values ($1, $2, 'recovery-used', $3, $4)`,
          [u.org_id, u.id, `Connexion avec un code de secours · ${u.name}`, `${left} code${left > 1 ? 's' : ''} restant${left > 1 ? 's' : ''}`]).catch(() => 0);
        await q('insert into notifications(org_id, user_id, week_start, title, body) values ($1, $2, null, $3, $4)',
          [u.org_id, u.id, 'Connexion avec un code de secours', `Il vous reste ${left} code${left > 1 ? 's' : ''} de secours. Si ce n’est pas vous, changez votre mot de passe et prévenez la direction. Nouveaux codes : Réglages → Sécurité.`]).catch(() => 0);
        await sendPush([u.id], { title: 'Connexion avec un code de secours', body: `Il vous reste ${left} code${left > 1 ? 's' : ''}.`, url: '/gestion#reglages' }, originOf(req)).catch(() => 0);
        await q('delete from login_fails where key = $1', [`id:${identifier}`]);
        await setSession(u.id);
        return ok({ role: u.role, recoveryLeft: left });
      }
    }
    // Connexion réussie : le compteur d'échecs de ce compte repart de zéro.
    await q('delete from login_fails where key = $1', [`id:${identifier}`]);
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
    const u = await one<any>('select id, role, org_id, name, invite_expires from users where invite_token=$1 and active', [token]);
    if (!u) throw new UserError('Ce lien a déjà servi ou a été remplacé. Demandez un nouveau lien à votre responsable.');
    if (u.invite_expires && new Date(u.invite_expires) < new Date()) throw new UserError('Ce lien a expiré (valable 7 jours). Demandez un nouveau lien à la direction.');
    if (await one('select 1 from users where identifier=$1 and id<>$2', [identifier, u.id]))
      throw new UserError('Cet identifiant est déjà utilisé par un autre compte.');
    // Un seul usage : le lien est effacé dès que l'accès est créé.
    await one('update users set identifier=$1, password_hash=$2, invite_token=null, invite_expires=null where id=$3 and invite_token=$4 returning id',
      [identifier, hashPassword(password), u.id, token]);
    if (u.role === 'manager') await q(`insert into planning_audit(org_id, actor_id, event_type, summary) values ($1, $2, 'access-accepted', $3)`, [u.org_id, u.id, `Accès activé · ${u.name}`]).catch(() => 0);
    await q('delete from join_requests where identifier = $1', [identifier]);
    await setSession(u.id);
    return ok({ role: u.role });
  }

  if (action === 'totp-start' || action === 'totp-enable' || action === 'totp-disable' || action === 'totp-recovery') {
    // Double authentification du compte connecté (direction et managers) : on scanne un QR code, puis on confirme avec un code.
    const me = await currentUser();
    if (!me) throw new UserError('Connectez-vous.');
    const row = await one<{ id: string; identifier: string | null; totp_secret: string | null; totp_on: boolean; totp_recovery: string[] }>('select id, identifier, totp_secret, totp_on, totp_recovery from users where id = $1', [me.id]);
    if (action === 'totp-start') {
      if (row?.totp_on) throw new UserError('La double authentification est déjà active.');
      const secret = newSecret();
      await q('update users set totp_secret = $1 where id = $2', [secret, me.id]);
      const url = otpauthUrl(secret, row?.identifier || me.name);
      const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 200, color: { dark: '#0d0c0a', light: '#ffffff' } });
      return ok({ secret: secret.replace(/(.{4})/g, '$1 ').trim(), svg, url });
    }
    if (action === 'totp-enable') {
      if (!checkCode(row?.totp_secret || null, b.code)) throw new UserError('Code incorrect : tapez le code à 6 chiffres affiché en ce moment dans l’application.');
      const codes = newRecoveryCodes();
      await q('update users set totp_on = true, totp_recovery = $2 where id = $1', [me.id, codes.map(hashRecovery)]);
      return ok({ on: true, codes });
    }
    if (!row?.totp_on) throw new UserError('La double authentification n’est pas active.');
    // Désactiver ou refaire ses codes de secours : avec le code de l'application (ou un code de secours).
    if (!(await secondFactor(row, b.code))) throw new UserError('Code incorrect : tapez le code à 6 chiffres de l’application (ou un code de secours).');
    if (action === 'totp-recovery') {
      const codes = newRecoveryCodes();
      await q('update users set totp_recovery = $2 where id = $1', [me.id, codes.map(hashRecovery)]);
      return ok({ codes });
    }
    await q(`update users set totp_on = false, totp_secret = null, totp_recovery = '{}' where id = $1`, [me.id]);
    return ok({ on: false });
  }

  throw new UserError('Action inconnue.');
});
