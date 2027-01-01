import { createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'crypto';
import { cookies, headers } from 'next/headers';
import { getSetting, one, q } from './db';
import { today } from './util';
import { asAccess, type Access } from './access';

const COOKIE = 'releve_s';
const DAYS = 180;

export const newToken = (n = 24) => randomBytes(n).toString('base64url');

export function hashPassword(p: string) {
  const salt = randomBytes(16).toString('hex');
  return `s1$${salt}$${scryptSync(p, salt, 64).toString('hex')}`;
}

export function checkPassword(p: string, stored: string | null) {
  if (!stored) return false;
  const [, salt, h] = stored.split('$');
  if (!salt || !h) return false;
  const a = scryptSync(p, salt, 64);
  const b = Buffer.from(h, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

const secret = () => getSetting('session_secret', () => newToken(32));
const sign = async (payload: string) => createHmac('sha256', await secret()).update(payload).digest('base64url');

export async function setSession(userId: string) {
  const exp = Date.now() + DAYS * 864e5;
  const payload = `${userId}.${exp}`;
  const h = await headers();
  const https = (h.get('x-forwarded-proto') || '').includes('https');
  (await cookies()).set(COOKIE, `${payload}.${await sign(payload)}`, {
    httpOnly: true, sameSite: 'lax', secure: https, path: '/', maxAge: DAYS * 86400,
  });
}

export async function clearSession() {
  (await cookies()).delete(COOKIE);
}

export type User = {
  id: string; org_id: string; role: 'manager' | 'employee'; name: string; poste: string;
  contract: 'salarie' | 'interim'; mission_start: string | null; mission_end: string | null;
  weekly_hours: string; badge_pin: string | null; org_name: string; org_kind: string; is_demo: boolean; created_at: string; expired?: boolean;
  is_lead: boolean; lead_postes: string[]; access: string | null; skills: string[]; totp_on: boolean;
};

/** L'accès d'un compte de direction (null pour un employé ou un manager d'équipe). */
export const accessOf = (u: Pick<User, 'role' | 'access'>): Access | null => (u.role === 'manager' ? asAccess(u.access) : null);

// Peut gérer une équipe : le responsable de l'établissement, ou un employé nommé manager (dont la mission n'est pas finie).
export const isBoss = (u: Pick<User, 'role' | 'is_lead' | 'expired'>) => u.role === 'manager' || (u.is_lead && !u.expired);
export const normPoste = (p: string | null | undefined) => String(p || '').trim().toLowerCase();

export async function currentUser(): Promise<User | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  const parts = raw.split('.');
  if (parts.length !== 3) return null;
  const [id, exp, sig] = parts;
  const good = await sign(`${id}.${exp}`);
  if (sig.length !== good.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  if (!(Number(exp) > Date.now())) return null;
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const u = await one<User>(
    `select u.id, u.org_id, u.created_at, u.role, u.name, u.poste, u.contract, u.mission_start, u.mission_end, u.weekly_hours, u.badge_pin,
            u.is_lead, u.lead_postes, u.access, u.skills, u.totp_on,
            o.name as org_name, o.kind as org_kind, o.is_demo
       from users u join orgs o on o.id = u.org_id where u.id = $1 and u.active`, [id]);
  if (!u) return null;
  if (u.contract === 'interim' && u.mission_end && u.mission_end < today()) u.expired = true;
  return u;
}

export async function uniquePin(orgId: string) {
  for (let i = 0; i < 60; i++) {
    const pin = String(randomInt(0, 10000)).padStart(4, '0');
    if (/^(\d)\1{3}$/.test(pin) || pin === '1234') continue;
    const taken = await one('select 1 from users where org_id=$1 and badge_pin=$2 and active', [orgId, pin]);
    if (!taken) return pin;
  }
  throw new Error('Impossible de créer un code de badge, réessayez.');
}

export async function uniqueKioskToken() {
  return newToken(18);
}

export { q };
