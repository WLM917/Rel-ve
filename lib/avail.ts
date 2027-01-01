// Disponibilités : quand un employé a dit ne pas pouvoir travailler.
import { toMin } from './util';

export type Unavail = { id: string; user_id: string; weekday: number | null; day: string | null; t_start: string | null; t_end: string | null; note: string };
export const WEEKDAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
/** 0 = lundi … 6 = dimanche. */
export const weekdayOf = (day: string) => (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7;

/** Les indisponibilités d'une personne ce jour-là (chaque semaine, ou ce jour précis). */
export function unavailOn(list: Unavail[], userId: string, day: string) {
  const wd = weekdayOf(day);
  return list.filter((u) => u.user_id === userId && (u.day === day || (u.weekday != null && u.weekday === wd)));
}

const span = (a: string, b: string) => { const x = toMin(a); let y = toMin(b); if (y <= x) y += 1440; return [x, y] as const; };

/** L'indisponibilité qui gêne un horaire (toute la journée, ou des heures qui se chevauchent), ou null. */
export function clashOf(list: Unavail[], userId: string, day: string, start: string, end: string) {
  const [s0, s1] = span(start, end);
  return unavailOn(list, userId, day).find((u) => {
    if (!u.t_start || !u.t_end) return true;
    const [u0, u1] = span(u.t_start, u.t_end);
    return s0 < u1 && u0 < s1;
  }) || null;
}

/** « toute la journée » ou « de 18:00 à 23:00 », avec la raison donnée. */
export const unavailText = (u: Pick<Unavail, 't_start' | 't_end' | 'note'>) =>
  `${u.t_start && u.t_end ? `de ${u.t_start} à ${u.t_end}` : 'toute la journée'}${u.note ? ` (${u.note})` : ''}`;
export const unavailWhen = (u: Pick<Unavail, 'weekday' | 'day'>, fmt: (d: string) => string) =>
  u.weekday != null ? `Chaque ${WEEKDAY_NAMES[u.weekday]}` : `Le ${fmt(u.day!)}`;
