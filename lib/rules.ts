// Règles du temps de travail : alertes sur le planning et majorations des heures sup.
// Sources : convention collective HCR (IDCC 1979, avenant n° 2 du 5 février 2007) et Code du travail.
// Ce sont des alertes d'aide : la direction et son comptable restent juges.
import { addDays, shiftMinutes } from './util';

export type Convention = 'hcr' | 'code';
export const CONVENTIONS: Record<Convention, string> = {
  hcr: 'Convention HCR (hôtels, cafés, restaurants)',
  code: 'Code du travail (règles générales)',
};
export const asConvention = (v: unknown): Convention => (v === 'code' ? 'code' : 'hcr');

/** Durée maximale par jour selon le poste. */
export function dailyMax(poste: string | null | undefined, conv: Convention) {
  if (conv === 'code') return { min: 600, label: '10 h par jour (Code du travail)' };
  const p = String(poste || '').toLowerCase();
  if (/r[ée]ception|veilleur|night|concierge/.test(p)) return { min: 720, label: '12 h par jour (réception, veille de nuit)' };
  if (/administrati|comptab|bureau/.test(p)) return { min: 600, label: '10 h par jour (administratif)' };
  if (/cuisin|chef de partie|p[âa]tiss|commis de cuisine/.test(p)) return { min: 660, label: '11 h par jour (cuisinier)' };
  return { min: 690, label: '11 h 30 par jour' };
}

export const WEEK_MAX = 48 * 60;
export const AMPLITUDE_MAX = 13 * 60;
export const DAILY_REST = 11 * 60;

export type Alert = { userId: string; name: string; day?: string; level: 'danger' | 'warn'; text: string };
type P = { id: string; name: string; poste: string };
type S = { user_id: string; day: string; d_start: string; d_end: string };

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const hm = (m: number) => { const h = Math.floor(m / 60), r = m % 60; return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`; };

/** Vérifie le planning d'une semaine (du lundi au dimanche) personne par personne. */
export function checkWeek(start: string, people: P[], shifts: S[], conv: Convention): Alert[] {
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const out: Alert[] = [];
  for (const p of people) {
    const mine = shifts.filter((s) => s.user_id === p.id);
    if (!mine.length) continue;
    const max = dailyMax(p.poste, conv);
    // Intervalles en minutes depuis le lundi 0 h, rattachés au jour où le service commence.
    const byDay = days.map((day, i) => mine.filter((s) => s.day === day).map((s) => {
      const a = i * 1440 + toMin(s.d_start);
      return { a, b: a + shiftMinutes(s.d_start, s.d_end) };
    }).sort((x, y) => x.a - y.a));
    let week = 0;
    byDay.forEach((list, i) => {
      if (!list.length) return;
      const total = list.reduce((t, x) => t + (x.b - x.a), 0);
      week += total;
      if (total > max.min) out.push({ userId: p.id, name: p.name, day: days[i], level: 'danger', text: `${hm(total)} prévues : le maximum est de ${max.label}` });
      const amp = list[list.length - 1].b - list[0].a;
      if (amp > AMPLITUDE_MAX) out.push({ userId: p.id, name: p.name, day: days[i], level: 'danger', text: `amplitude de ${hm(amp)} entre le début et la fin de journée (maximum 13 h)` });
      const next = byDay.slice(i + 1).findIndex((l) => l.length);
      if (next === 0) {
        const rest = byDay[i + 1][0].a - list[list.length - 1].b;
        if (rest < DAILY_REST) out.push({ userId: p.id, name: p.name, day: days[i + 1], level: 'danger', text: `seulement ${hm(Math.max(0, rest))} de repos depuis la veille (minimum 11 h)` });
      }
    });
    if (week > WEEK_MAX) out.push({ userId: p.id, name: p.name, level: 'danger', text: `${hm(week)} prévues sur la semaine (maximum absolu 48 h)` });
    const off = byDay.filter((l) => !l.length).length;
    if (conv === 'hcr' && off < 2) out.push({ userId: p.id, name: p.name, level: 'warn', text: `${off === 0 ? 'aucun jour' : 'un seul jour'} de repos cette semaine (HCR : 2 jours par semaine, aménageables sous conditions)` });
    if (conv === 'code' && off === 0) out.push({ userId: p.id, name: p.name, level: 'danger', text: 'aucun jour de repos cette semaine (minimum 24 h + 11 h de suite)' });
  }
  return out;
}

export type Split = { fullTime: boolean; over: { rate: number; min: number }[]; complementary: number; owed: number };

/**
 * Découpe la semaine d'une personne :
 * - temps plein (contrat de 35 h ou plus) : heures sup au-delà de 35 h, par tranche de majoration ;
 * - temps partiel : heures complémentaires au-delà du contrat (le taux dépend du contrat et de l'accord : à voir avec le comptable) ;
 * - heures dues : heures en moins par rapport au contrat.
 */
export function splitWeek(workedMin: number, contractMin: number, weeklyHours: number, conv: Convention): Split {
  const fullTime = weeklyHours >= 35;
  const owed = Math.max(0, contractMin - workedMin);
  if (!fullTime) return { fullTime, over: [], complementary: Math.max(0, workedMin - contractMin), owed };
  const extra = Math.max(0, workedMin - 35 * 60);
  const bands = conv === 'hcr' ? [[240, 10], [240, 20], [Infinity, 50]] : [[480, 25], [Infinity, 50]];
  const over: { rate: number; min: number }[] = [];
  let left = extra;
  for (const [size, rate] of bands) {
    const m = Math.min(left, size);
    if (m > 0) over.push({ rate, min: m });
    left -= m;
  }
  return { fullTime, over, complementary: 0, owed };
}

export const splitText = (s: Split) => [
  ...s.over.map((o) => `${hm(o.min)} à +${o.rate} %`),
  ...(s.complementary ? [`${hm(s.complementary)} complémentaires`] : []),
].join(' · ');
