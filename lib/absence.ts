// Les types d'absence, les mêmes côté responsable (planning) et côté employé (demandes).
import { addDays, fmtDay } from './util';

export const ABSENCES: [string, string][] = [
  ['CP', 'Congés payés'], ['CSS', 'Congé sans solde'], ['AM', 'Arrêt maladie'], ['RTT', 'RTT'], ['FORMATION', 'Formation'],
];
export const ABS_LABEL: Record<string, string> = Object.fromEntries(ABSENCES);
export const absLabel = (code: string) => ABS_LABEL[code] || code;

/** Un code d'absence valable : des lettres, 12 au plus (CP, RTT, ou un code de l'établissement). Vide si invalide. */
export function absCode(v: unknown) {
  const code = String(v ?? '').trim().toUpperCase().slice(0, 12);
  return /^[\p{L}]{1,12}$/u.test(code) ? code : '';
}

/** Les jours d'une demande, du premier au dernier. */
export function daysBetween(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

/** « le lundi 4 janvier » ou « du lundi 4 au vendredi 8 janvier ». */
export function rangeText(from: string, to: string) {
  if (from === to) return `le ${fmtDay(from, { weekday: 'long', day: 'numeric', month: 'long' })}`;
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  return `du ${fmtDay(from, sameMonth ? { weekday: 'long', day: 'numeric' } : { weekday: 'long', day: 'numeric', month: 'long' })} au ${fmtDay(to, { weekday: 'long', day: 'numeric', month: 'long' })}`;
}
export const dayCount = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
