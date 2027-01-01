import { createHash, randomBytes } from 'crypto';

// Clés de l'API Relève : « rlv_ » + 40 caractères aléatoires. On ne garde que l'empreinte (SHA-256) et le début, pour la reconnaître.
export const API_SCOPES = [
  ['planning:read', 'Lire l’équipe, le planning publié et les absences'],
  ['hours:read', 'Lire les pointages et les variables de paie'],
  ['activity:write', 'Envoyer l’activité : chambres (départs, recouches), couverts, chiffre d’affaires'],
] as const;
export type ApiScope = (typeof API_SCOPES)[number][0];
export const isScope = (s: unknown): s is ApiScope => API_SCOPES.some(([k]) => k === s);

export function newApiKey() {
  const key = `rlv_${randomBytes(30).toString('base64url')}`;
  return { key, prefix: key.slice(0, 10), hash: hashApiKey(key) };
}
export const hashApiKey = (key: string) => createHash('sha256').update(key).digest('hex');
