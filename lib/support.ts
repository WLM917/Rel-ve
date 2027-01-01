import { one } from './db';
import { normIdentifier } from './util';

// Le support de Relève : les comptes dont l'identifiant (e-mail ou téléphone) figure dans la variable SUPPORT_ADMINS
// (réglée dans Vercel, séparés par des virgules) voient les problèmes signalés sur la page /support.
export function supportAdmins() {
  return String(process.env.SUPPORT_ADMINS || '').split(/[,;\s]+/).map((x) => normIdentifier(x)).filter(Boolean);
}

export async function isSupportAdmin(userId: string | null | undefined) {
  if (!userId) return false;
  const list = supportAdmins();
  if (!list.length) return false;
  const u = await one<{ identifier: string | null }>('select identifier from users where id = $1 and active', [userId]);
  return !!u?.identifier && list.includes(normIdentifier(u.identifier));
}

export const TICKET_STATUS: Record<string, string> = { open: 'Reçu', doing: 'En cours', done: 'Résolu' };
