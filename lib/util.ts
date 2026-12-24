// Outils de dates et d'heures, utilisés côté serveur et côté navigateur.
export const TZ = 'Europe/Paris';
export const APP_NAME = 'Relève';

export function parisParts(d: Date = new Date()) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(d)) p[x.type] = x.value;
  const hour = p.hour === '24' ? '00' : p.hour;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${hour}:${p.minute}` };
}

export const today = () => parisParts().date;
export const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const isTime = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

export function addDays(iso: string, n: number) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function mondayOf(iso: string) {
  const d = new Date(iso + 'T12:00:00Z');
  return addDays(iso, -((d.getUTCDay() + 6) % 7));
}

export function fmtDay(iso: string, o: Intl.DateTimeFormatOptions) {
  return new Date(iso + 'T12:00:00Z').toLocaleDateString('fr-FR', { ...o, timeZone: 'UTC' });
}

export const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
export const shortDay = (iso: string) => fmtDay(iso, { weekday: 'short', day: 'numeric' });
export const longDay = (iso: string) => cap(fmtDay(iso, { weekday: 'long', day: 'numeric', month: 'long' }));
export const dayMonth = (iso: string) => fmtDay(iso, { day: 'numeric', month: 'long' });

export function weekLabel(start: string) {
  const end = addDays(start, 6);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  return `du ${sameMonth ? Number(start.slice(8)) : dayMonth(start)} au ${dayMonth(end)}`;
}

export const toMin = (t: string) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
export const weekDays = (start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i));

export function shiftMinutes(s: string, e: string) {
  const [a, b] = s.split(':').map(Number);
  const [c, d] = e.split(':').map(Number);
  let m = c * 60 + d - (a * 60 + b);
  if (m <= 0) m += 1440;
  return m;
}

export function fmtMin(m: number) {
  const sign = m < 0 ? '− ' : '';
  m = Math.abs(Math.round(m));
  const h = Math.floor(m / 60), r = m % 60;
  return sign + (r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`);
}

export function fmtTime(ts: string | Date) {
  return parisParts(new Date(ts)).time;
}

export const range = (s: string, e: string) => `${s} – ${e}`;

export type WeekState = 'past' | 'current' | 'future';
export function weekState(start: string, now = today()): WeekState {
  if (addDays(start, 6) < now) return 'past';
  if (start > now) return 'future';
  return 'current';
}

/** Minutes du contrat pour la semaine (au prorata des jours de mission pour un intérimaire). */
export function contractMinutes(weeklyHours: number, start: string, missionStart?: string | null, missionEnd?: string | null) {
  if (!missionStart || !missionEnd) return Math.round(weeklyHours * 60);
  const days = weekDays(start).filter((d) => d >= missionStart && d <= missionEnd).length;
  return Math.round((weeklyHours * 60 * days) / 7);
}

/** Heures en plus (vert) ou en moins (rouge) par rapport au contrat. */
export function balance(workedMin: number, contractMin: number, state: WeekState) {
  if (state === 'future') return { tone: 'none', text: '—' };
  const d = Math.round(workedMin - contractMin);
  if (state === 'current' && d < 0) return { tone: 'todo', text: `encore ${fmtMin(-d)}` };
  if (Math.abs(d) < 1) return { tone: 'zero', text: '0 h' };
  return d > 0 ? { tone: 'plus', text: `+ ${fmtMin(d)}` } : { tone: 'minus', text: `− ${fmtMin(-d)}` };
}
export const TONE: Record<string, string> = { plus: 'var(--plus)', minus: 'var(--minus)', zero: 'var(--soft)', todo: 'var(--mute)', none: 'var(--mute)' };

export function normIdentifier(raw: string) {
  const s = String(raw || '').trim().toLowerCase();
  if (/^[+\d][\d\s.\-()]{5,}$/.test(s)) {
    let d = s.replace(/\D/g, '');
    if (d.startsWith('33') && d.length === 11) d = '0' + d.slice(2);
    return d;
  }
  return s;
}

export type Preset = { label: string; start: string; end: string };
export const DEFAULT_PRESETS: Preset[] = [
  { label: 'Matin', start: '07:00', end: '14:30' },
  { label: 'Soir', start: '14:30', end: '22:00' },
  { label: 'Nuit', start: '22:00', end: '05:30' },
];

export const KIND_LABEL: Record<string, string> = {
  start: 'Début de service', pause_start: 'Début de pause', pause_end: 'Fin de pause', end: 'Fin de service',
};

// Texte de recherche : minuscules, sans accents (« Hôtel Évry » -> « hotel evry »).
export const foldText = (s: string) =>
  String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae');
export const orgSearchKey = (name: string, city: string, kind: string) => foldText(`${name} ${city} ${kind}`);

/** Le compteur cumulé d'un employé : heures sup (vert), heures dues (rouge) ou à jour. */
export function counterBadge(total: number) {
  if (Math.abs(total) < 1) return { tone: 'zero', text: '0 h', label: 'À jour', long: 'Ni heures sup, ni heures dues.' };
  return total > 0
    ? { tone: 'plus', text: `+ ${fmtMin(total)}`, label: 'Heures sup', long: "Heures faites en plus du contrat, à récupérer ou à payer." }
    : { tone: 'minus', text: `− ${fmtMin(-total)}`, label: 'Heures dues', long: "Heures en moins par rapport au contrat : l'employé les doit à l'établissement." };
}
