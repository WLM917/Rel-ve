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

// Dans quel service compte un horaire : tout service dont il couvre la moitié ; sinon seulement celui où il tombe le plus,
// s'il y passe au moins 1 h. Ainsi un 8 h-16 h ne compte pas dans un service du soir qui commence à 15 h.
function span(start: string, end: string) {
  const s = toMin(start); let e = toMin(end);
  if (e <= s) e += 1440;
  return [s, e] as const;
}
function overlapOf(shift: { start: string; end: string }, svc: Service) {
  const [a, b] = span(shift.start, shift.end), [c, d] = span(svc.start, svc.end);
  return Math.max(0, Math.min(b, d) - Math.max(a, c));
}
export function covers(shift: { start: string; end: string }, svc: Service, all: Service[] = [svc]) {
  const o = overlapOf(shift, svc);
  if (o <= 0) return false;
  const [c, d] = span(svc.start, svc.end);
  if (o >= (d - c) / 2) return true;
  if (o < Math.min(60, (d - c) / 2)) return false;
  const best = all.reduce<Service | null>((m, x) => (!m || overlapOf(shift, x) > overlapOf(shift, m) ? x : m), null);
  return !best || best.id === svc.id || overlapOf(shift, best) === o;
}

/** Les services d'après les horaires du planning : les heures de début proches forment un service (Matin, Soir, Nuit…). */
export function servicesFrom(shifts: { start: string; end: string }[], mode: 'rooms' | 'covers', unit?: string): Service[] {
  const pts = shifts.map((x) => span(x.start, x.end)).sort((x, y) => x[0] - y[0]);
  if (!pts.length) return [];
  const groups: (readonly [number, number])[][] = [[pts[0]]];
  for (const p of pts.slice(1)) {
    const g = groups[groups.length - 1];
    if (p[0] - g[g.length - 1][0] >= 210) groups.push([p]); else g.push(p);
  }
  const hh = (m: number) => `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const name = (startMin: number) => {
    const h = startMin / 60;
    if (h >= 20) return 'Nuit';
    if (mode === 'covers' && unit !== 'clients') return h < 15 ? 'Midi' : 'Soir';
    if (unit === 'clients') return h < 12 ? 'Matin' : 'Après-midi';
    return h < 11 ? 'Matin' : h < 13 ? 'Journée' : 'Soir';
  };
  const out: Service[] = [];
  for (const g of groups.slice(0, MAX_SERVICES)) {
    const from = g[0][0], to = Math.max(...g.map((x) => x[1]));
    let label = name(from), id = foldText(label).replace(/[^a-z]/g, '') || 'service';
    for (let k = 2; out.some((x) => x.id === id); k++) { id = `${foldText(label).replace(/[^a-z]/g, '')}${k}`; label = `${name(from)} ${k}`; }
    out.push({ id, label, start: hh(from), end: hh(Math.min(to, from + 1439)) });
  }
  return out;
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
