// Chambres : lire une liste de numéros, trouver l'étage, répartir le travail entre les femmes et valets de chambre.

/** « 101-120, 201 202 ; S1 » → ['101', …, '120', '201', '202', 'S1'] (500 au plus). */
export function parseRooms(text: string) {
  const out: string[] = [];
  for (const part of String(text || '').split(/[\s,;]+/).filter(Boolean)) {
    const m = /^(\d{1,5})\s*[-–]\s*(\d{1,5})$/.exec(part);
    if (m && m[1].length === m[2].length && +m[2] >= +m[1] && +m[2] - +m[1] <= 300) {
      for (let n = +m[1]; n <= +m[2]; n++) out.push(String(n).padStart(m[1].length, '0'));
    } else if (/^[\p{L}\d][\p{L}\d.-]{0,9}$/u.test(part)) out.push(part.toUpperCase());
    if (out.length >= 500) break;
  }
  return [...new Set(out)].slice(0, 500);
}

/** L'étage d'après le numéro : 204 → 2, 1204 → 12 ; sinon vide (à régler à la main). */
export const floorOf = (n: string) => (/^\d{3,5}$/.test(n) ? String(Number(n.slice(0, -2))) : '');

export const byNumber = (a: string, b: string) => a.localeCompare(b, 'fr', { numeric: true });

export type RoomLoad = { id: string; number: string; floor: string; kind: 'depart' | 'recouche'; weight: number };
export type Attendant = { id: string; minutes: number };

/** Minutes estimées pour une chambre : départ ou recouche (réglés dans Effectif), multipliées par sa difficulté. */
export const roomMinutes = (r: Pick<RoomLoad, 'kind' | 'weight'>, cost: { depart: number; recouche: number }) =>
  (r.kind === 'depart' ? cost.depart : cost.recouche) * (Number(r.weight) || 1);

/**
 * Répartir les chambres : chacun reçoit une part du travail proportionnelle à son temps de service,
 * en gardant les chambres d'un même étage ensemble (dans l'ordre des numéros).
 */
export function distribute(rooms: RoomLoad[], staff: Attendant[], cost: { depart: number; recouche: number }) {
  const out = new Map<string, string>();
  if (!rooms.length || !staff.length) return out;
  const sorted = [...rooms].sort((a, b) => byNumber(a.floor || '', b.floor || '') || byNumber(a.number, b.number));
  const total = sorted.reduce((t, r) => t + roomMinutes(r, cost), 0);
  const cap = staff.reduce((t, s) => t + Math.max(60, s.minutes), 0);
  let i = 0, acc = 0, used = 0;
  for (const r of sorted) {
    const load = roomMinutes(r, cost);
    const target = (total * Math.max(60, staff[i].minutes)) / cap;
    // On passe à la personne suivante quand la part de celle-ci est atteinte (à une demi-chambre près).
    if (i < staff.length - 1 && acc > 0 && acc + load / 2 > target) { used += acc; i++; acc = 0; }
    out.set(r.id, staff[i].id);
    acc += load;
  }
  void used;
  return out;
}
