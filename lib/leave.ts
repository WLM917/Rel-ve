// Congés payés : solde indicatif, d'après le Code du travail.
// 2,5 jours ouvrables par mois de travail effectif (30 par période) ; 2 par mois d'arrêt maladie non professionnel (24 au plus) ;
// rien pendant un congé sans solde. Période de référence : du 1er juin au 31 mai (sauf accord). Les CP posés comptent
// en jours ouvrables (pas le dimanche ni un jour férié). À vérifier avec la paie, qui fait foi.
import { addDays, today } from './util';
import { holidayOf } from './rules';

export type Leave = { base: number; baseAt: string; acquired: number; taken: number; planned: number; balance: number };

const daysIn = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).getUTCDate();
export const periodStartOf = (d: string) => `${+d.slice(5, 7) >= 6 ? +d.slice(0, 4) : +d.slice(0, 4) - 1}-06-01`;
export const ouvrable = (d: string) => new Date(d + 'T12:00:00Z').getUTCDay() !== 0 && !holidayOf(d);
const round = (n: number) => Math.round(n * 10) / 10;

/** Le solde de congés payés d'une personne : un solde de départ à une date (0 à l'embauche sinon), plus l'acquis, moins le pris. */
export function leaveOf(p: { base: number | null; baseAt: string | null; start: string }, abs: { day: string; code: string }[], t = today()): Leave {
  const baseAt = p.baseAt || p.start;
  const base = Number(p.base ?? 0);
  const codes = new Map(abs.map((a) => [a.day, a.code]));
  let acquired = 0, inPeriod = 0, sickPart = 0, period = periodStartOf(baseAt);
  for (let d = baseAt, n = 0; d < t && n < 3700; d = addDays(d, 1), n++) {
    const ps = periodStartOf(d);
    if (ps !== period) { period = ps; inPeriod = 0; sickPart = 0; }
    const code = codes.get(d);
    let add = code === 'CSS' ? 0 : (code === 'AM' ? 2 : 2.5) / daysIn(d);
    if (code === 'AM') { add = Math.min(add, Math.max(0, 24 - sickPart)); sickPart += add; }
    add = Math.min(add, Math.max(0, 30 - inPeriod));
    inPeriod += add; acquired += add;
  }
  const cp = abs.filter((a) => a.code === 'CP' && a.day >= baseAt && ouvrable(a.day));
  const taken = cp.filter((a) => a.day < t).length, planned = cp.filter((a) => a.day >= t).length;
  return { base, baseAt, acquired: round(acquired), taken, planned, balance: round(base + acquired - taken) };
}

export const daysText = (n: number) => `${String(n).replace('.', ',')} jour${Math.abs(n) >= 2 ? 's' : ''}`;
