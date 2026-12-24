// Besoins en personnel par service (Midi, Soir…) et par poste, fixés par la direction,
// comparés à ce qui est prévu au planning.
import { foldText, toMin } from './util';

export type Service = { id: string; label: string; start: string; end: string };
export type Needs = Record<string, Record<string, number>>; // service -> poste -> nombre

export const MAX_SERVICES = 6;

export function defaultServices(mode: 'rooms' | 'covers', unit?: string): Service[] {
  if (mode === 'rooms') return [
    { id: 'matin', label: 'Matin', start: '07:00', end: '14:30' },
    { id: 'soir', label: 'Soir', start: '14:30', end: '22:00' },
    { id: 'nuit', label: 'Nuit', start: '22:00', end: '07:00' },
  ];
  if (unit === 'clients') return [
    { id: 'matin', label: 'Matin', start: '09:00', end: '14:00' },
    { id: 'aprem', label: 'Après-midi', start: '14:00', end: '19:30' },
  ];
  return [
    { id: 'midi', label: 'Midi', start: '11:00', end: '15:00' },
    { id: 'soir', label: 'Soir', start: '18:30', end: '23:00' },
  ];
}

// Ordre d'affichage des postes : la salle, puis la cuisine, puis le reste.
const ORDER = ['manager', 'direct', 'maitre', 'chef de rang', 'serveu', 'salle', 'runner', 'bar', 'accueil', 'hote',
  'chef de cuisine', 'chef', 'second', 'cuisin', 'commis', 'patiss', 'plong', 'recept', 'concierge', 'veilleur', 'gouvern', 'etage', 'menage', 'vente', 'caisse', 'maintenance'];
const rank = (p: string) => { const f = foldText(p); const i = ORDER.findIndex((k) => f.startsWith(k) || f.includes(k)); return i < 0 ? 99 : i; };
export const samePoste = (a: string, b: string) => foldText(a).trim() === foldText(b).trim();
export function sortPostes(list: string[]) {
  const out: string[] = [];
  for (const p of list) if (p && p.trim() && !out.some((x) => samePoste(x, p))) out.push(p.trim());
  return out.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'fr'));
}

// Une personne compte dans un service si son horaire en couvre au moins 1 h (ou la moitié, pour un service court).
function span(start: string, end: string) {
  const s = toMin(start); let e = toMin(end);
  if (e <= s) e += 1440;
  return [s, e] as const;
}
export function covers(shift: { start: string; end: string }, svc: Service) {
  const [a, b] = span(shift.start, shift.end), [c, d] = span(svc.start, svc.end);
  const overlap = Math.max(0, Math.min(b, d) - Math.max(a, c));
  return overlap > 0 && overlap >= Math.min(60, (d - c) / 2);
}

export const scopeOfWeekday = (i: number) => `w${i}`; // 0 = lundi
export const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

// « 1 runner », « 2 runners », « 2 chefs de cuisine »
export function countLabel(n: number, poste: string) {
  const p = poste.trim().toLowerCase();
  if (n <= 1) return `${n} ${p}`;
  const [first, ...rest] = p.split(' ');
  const pl = /[sxz]$/.test(first) ? first : first.endsWith('al') ? first.slice(0, -2) + 'aux' : first + 's';
  return `${n} ${[pl, ...rest].join(' ')}`;
}
