import { sessionsFor } from './hours';
import { addDays, contractMinutes, mondayOf, parisParts, today } from './util';

// Compteur d'heures : pour chaque semaine terminée, heures badgées moins heures du contrat, additionnées.
// - Il démarre le lundi qui suit l'arrivée de la personne dans l'appli (une semaine entamée ne compte pas),
//   ou à la date où la direction l'a remis à zéro.
// - Une semaine sans aucun pointage n'est pas comptée (congés, absence, badgeuse pas encore utilisée).
// - La semaine en cours n'entre dans le compteur qu'une fois terminée.

export type Person = {
  id: string; weekly_hours: string | number; contract: string;
  mission_start: string | null; mission_end: string | null; created_at: string | Date; counter_from: string | null;
};
export type Week = { start: string; worked: number; contract: number; diff: number };
export type Counter = { total: number; from: string; weeks: Week[]; counted: number; skipped: number };

const MAX_WEEKS = 53;

function firstMonday(p: Person) {
  if (p.counter_from) return mondayOf(String(p.counter_from));
  const d = parisParts(new Date(p.created_at)).date;
  const m = mondayOf(d);
  return m === d ? m : addDays(m, 7);
}

export async function counters(orgId: string, people: Person[]): Promise<Map<string, Counter>> {
  const res = new Map<string, Counter>();
  if (!people.length) return res;
  const lastWeek = addDays(mondayOf(today()), -7);
  const floor = addDays(lastWeek, -7 * (MAX_WEEKS - 1));
  const starts = new Map(people.map((p) => { const f = firstMonday(p); return [p.id, f < floor ? floor : f]; }));
  const from = [...starts.values()].reduce((a, b) => (a < b ? a : b));
  const days = from <= lastWeek ? Math.round((Date.parse(lastWeek) - Date.parse(from)) / 864e5) + 7 : 0;
  const sessions = days > 0 ? await sessionsFor(orgId, people.map((p) => p.id), from, days) : new Map();

  for (const p of people) {
    const start = starts.get(p.id)!;
    // Un extra (0 h par semaine) n'a pas d'heures de contrat : pas de compteur d'heures sup ni d'heures dues.
    if (Number(p.weekly_hours) === 0) { res.set(p.id, { total: 0, from: start, weeks: [], counted: 0, skipped: 0 }); continue; }
    const interim = p.contract === 'interim';
    const byWeek = new Map<string, number>();
    for (const s of sessions.get(p.id) || []) {
      const w = mondayOf(s.day);
      byWeek.set(w, (byWeek.get(w) || 0) + s.workMin);
    }
    const weeks: Week[] = [];
    let skipped = 0;
    for (let w = start; w <= lastWeek; w = addDays(w, 7)) {
      const contract = contractMinutes(Number(p.weekly_hours), w, interim ? p.mission_start : null, interim ? p.mission_end : null);
      const worked = byWeek.get(w) || 0;
      if (worked === 0) { if (contract > 0) skipped++; continue; }
      weeks.push({ start: w, worked, contract, diff: worked - contract });
    }
    res.set(p.id, {
      total: weeks.reduce((a, x) => a + x.diff, 0), from: start,
      weeks: weeks.slice(-8).reverse(), counted: weeks.length, skipped,
    });
  }
  return res;
}

export const PERSON_COLS = 'id, weekly_hours, contract, mission_start, mission_end, created_at, counter_from';
