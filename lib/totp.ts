import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';

// Double authentification : codes à 6 chiffres qui changent toutes les 30 secondes (RFC 6238),
// lus par une application d'authentification (Google Authenticator, Microsoft Authenticator, 1Password…).
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function newSecret() {
  const bytes = randomBytes(20);
  let bits = 0, value = 0, out = '';
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function decode(secret: string) {
  const clean = secret.replace(/[\s=]/g, '').toUpperCase();
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) continue;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export function codeAt(secret: string, step: number) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

/** Le code tapé est bon pour maintenant, ou 30 secondes avant ou après (horloge du téléphone un peu décalée). */
export function checkCode(secret: string | null, code: unknown, now = Date.now()) {
  const c = String(code ?? '').replace(/\D/g, '');
  if (!secret || c.length !== 6) return false;
  const step = Math.floor(now / 30000);
  return [-1, 0, 1].some((d) => {
    const good = Buffer.from(codeAt(secret, step + d));
    return timingSafeEqual(good, Buffer.from(c));
  });
}

export const otpauthUrl = (secret: string, account: string) =>
  `otpauth://totp/${encodeURIComponent(`Relève:${account}`)}?secret=${secret}&issuer=${encodeURIComponent('Relève')}&algorithm=SHA1&digits=6&period=30`;

// Codes de secours : 10 codes à usage unique (ex. K7QF-2M9X), pour se connecter sans le téléphone.
// On ne garde que leur empreinte : même la base de données ne les contient pas en clair.
const SAFE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const normRecovery = (code: unknown) => String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const hashRecovery = (code: string) => createHash('sha256').update(`releve-secours:${normRecovery(code)}`).digest('hex');
export function newRecoveryCodes(n = 10) {
  return Array.from({ length: n }, () => {
    const b = randomBytes(8);
    const s = [...b].map((x) => SAFE[x % SAFE.length]).join('');
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}
