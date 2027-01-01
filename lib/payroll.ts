import { one, q } from './db';
import { sessionsFor } from './hours';
import { asConvention, holidayOf, nightMinutes, splitWeek } from './rules';
import { addDays, contractMinutes, mondayOf, parisParts, shiftMinutes } from './util';

// Les variables de paie d'un mois, calculées une seule fois pour l'export Excel, le fichier Silae et l'API.
// Les heures sup se calculent par semaine ; une semaine est rattachée au mois où elle se termine (le dimanche).
export type PayRow = {
  id: string; name: string; poste: string; payrollId: string; contract: string; weeklyHours: number;
  plannedMin: number; workedMin: number; over: { rate: number; min: number }[]; complementaryMin: number; owedMin: number;
  nightMin: number; holidayMin: number; mayDayMin: number; skippedWeeks: number; missingEnds: number; daysWorked: number;
  absences: { code: string; from: string; to: string; days: number }[];
};

export const isPayMonth = (m: unknown): m is string => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

export function monthBounds(month: string) {
  const first = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { first, last: addDays(next, -1) };
}

export async function payrollFor(orgId: string, month: string, onlyIds?: string[] | null) {
  const { first, last } = monthBounds(month);
  // Semaines dont le dimanche tombe dans le mois.
  const weeks: string[] = [];
  for (let w = mondayOf(first); addDays(w, 6) <= last; w = addDays(w, 7)) if (addDays(w, 6) >= first) weeks.push(w);
  const from = weeks.length && weeks[0] < first ? weeks[0] : first;
  const to = weeks.length && addDays(weeks[weeks.length - 1], 6) > last ? addDays(weeks[weeks.length - 1], 6) : last;
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;

  const org = await one<{ name: string; convention: string }>('select name, convention from orgs where id = $1', [orgId]);
  const conv = asConvention(org?.convention);
  const people = (await q<any>(
    `select id, name, poste, contract, weekly_hours, mission_start, mission_end, created_at, payroll_id
       from users where org_id = $1 and role = 'employee' and active order by name`, [orgId])).filter((p) => !onlyIds || onlyIds.includes(p.id));
  const ids = people.map((p) => p.id);
  const sessions = await sessionsFor(orgId, ids, from, days);
  const [planned, abs] = await Promise.all([
    q<{ user_id: string; p_start: string; p_end: string }>('select user_id, p_start, p_end from shifts where org_id = $1 and p_on and day between $2 and $3 and user_id = any($4::uuid[])', [orgId, first, last, ids]),
    q<{ user_id: string; day: string; code: string }>('select user_id, day, code from absences where org_id = $1 and day between $2 and $3 and user_id = any($4::uuid[]) order by user_id, day', [orgId, first, last, ids]),
  ]);
  const rates = conv === 'hcr' ? [10, 20, 50] : [25, 50];

  const rows: PayRow[] = people.map((p) => {
    const list = sessions.get(p.id) || [];
    const inMonth = list.filter((s) => s.day >= first && s.day <= last);
    const arrived = parisParts(new Date(p.created_at)).date;
    const over = new Map<number, number>(rates.map((r) => [r, 0]));
    let complementary = 0, owed = 0, skipped = 0;
    for (const w of weeks) {
      const interim = p.contract === 'interim';
      const contract = contractMinutes(Number(p.weekly_hours), w, interim ? p.mission_start : null, interim ? p.mission_end : null);
      const worked = list.filter((s) => s.day >= w && s.day <= addDays(w, 6)).reduce((a, s) => a + s.workMin, 0);
      // Une semaine sans pointage n'est pas comptée (congés, absence, ou personne pas encore arrivée).
      if (worked === 0) { if (contract > 0 && addDays(w, 6) >= arrived) skipped++; continue; }
      const sp = splitWeek(worked, contract, Number(p.weekly_hours), conv);
      for (const o of sp.over) over.set(o.rate, (over.get(o.rate) || 0) + o.min);
      complementary += sp.complementary;
      owed += sp.owed;
    }
    // Heures de nuit : la part du service passée entre 22 h et 7 h, pauses retirées au prorata.
    const night = inMonth.filter((s) => s.end).reduce((a, s) => {
      const span = s.workMin + s.pauseMin;
      return a + (span ? nightMinutes(s.start, s.end!) * (s.workMin / span) : 0);
    }, 0);
    // Absences : une période par suite de jours avec le même code.
    const periods: PayRow['absences'] = [];
    for (const a of abs.filter((x) => x.user_id === p.id)) {
      const cur = periods[periods.length - 1];
      if (cur && cur.code === a.code && addDays(cur.to, 1) === a.day) { cur.to = a.day; cur.days++; }
      else periods.push({ code: a.code, from: a.day, to: a.day, days: 1 });
    }
    return {
      id: p.id, name: p.name, poste: p.poste || '', payrollId: p.payroll_id || '', contract: p.contract, weeklyHours: Number(p.weekly_hours),
      plannedMin: planned.filter((s) => s.user_id === p.id).reduce((a, s) => a + shiftMinutes(s.p_start, s.p_end), 0),
      workedMin: inMonth.reduce((a, s) => a + s.workMin, 0),
      over: rates.map((rate) => ({ rate, min: over.get(rate) || 0 })), complementaryMin: complementary, owedMin: owed,
      nightMin: night, holidayMin: inMonth.filter((s) => holidayOf(s.day)).reduce((a, s) => a + s.workMin, 0),
      mayDayMin: inMonth.filter((s) => s.day.slice(5) === '05-01').reduce((a, s) => a + s.workMin, 0),
      skippedWeeks: skipped, missingEnds: inMonth.filter((s) => s.missingEnd).length,
      daysWorked: new Set(inMonth.filter((s) => s.workMin > 0).map((s) => s.day)).size,
      absences: periods,
    };
  });
  return { month, first, last, weeks, conv, rates, org: org?.name || '', rows };
}

// ——— Fichier au format standard Silae ———————————————————————————————————————————
// « Traitement du mois → Import de données variables », type d'import « Import SILAE ». Une ligne par élément :
//   Matricule;Code;Valeur;Date début;Date fin
//   HS-<code> : compteur d'heures · AB-<code> : absence (période, Silae compte les jours) · EV-<colonne> : élément variable.
// Les codes sont ceux du dossier Silae de l'entreprise (à demander au gestionnaire de paie).
export type SilaeCodes = {
  hs: Record<string, string>; // over10, over20, over50, over25, complementary, night, holiday, mayday, worked
  ev: Record<string, string>; // days (jours travaillés, pour les repas), nightComp (repos compensateur de nuit HCR)
  abs: Record<string, string>; // code d'absence Relève → code Silae
  decimal: '.' | ',';
};
export const SILAE_HOURS: [string, string][] = [
  ['over10', 'Heures sup +10 %'], ['over20', 'Heures sup +20 %'], ['over25', 'Heures sup +25 %'], ['over50', 'Heures sup +50 %'],
  ['complementary', 'Heures complémentaires (temps partiel)'], ['night', 'Heures de nuit (22 h – 7 h)'],
  ['holiday', 'Heures un jour férié'], ['mayday', 'Heures le 1er mai'], ['worked', 'Heures travaillées (badgées)'],
];
export const SILAE_VARS: [string, string][] = [
  ['days', 'Jours travaillés (pour les repas)'], ['nightComp', 'Repos compensateur de nuit HCR (heures)'],
];

const clean = (v: unknown) => String(v ?? '').trim().replace(/^(HS|AB|EV|AR)-/i, '').replace(/[;\r\n"]/g, '').slice(0, 40);
export function cleanSilae(raw: any): SilaeCodes {
  const pick = (keys: [string, string][], src: any) => Object.fromEntries(keys.map(([k]) => [k, clean(src?.[k])]).filter(([, v]) => v));
  const abs: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw?.abs || {})) { const code = String(k).toUpperCase().replace(/[^\p{L}]/gu, '').slice(0, 12); if (code && clean(v)) abs[code] = clean(v); }
  return { hs: pick(SILAE_HOURS, raw?.hs), ev: pick(SILAE_VARS, raw?.ev), abs, decimal: raw?.decimal === ',' ? ',' : '.' };
}

const fr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

export function silaeFile(pay: Awaited<ReturnType<typeof payrollFor>>, codes: SilaeCodes) {
  const num = (min: number) => (Math.round((min / 60) * 100) / 100).toFixed(2).replace('.', codes.decimal);
  const lines = ['Matricule;Code;Valeur;Date début;Date fin'];
  const missing: string[] = [];
  const unmapped = new Set<string>();
  let count = 0;
  const period = [fr(pay.first), fr(pay.last)];
  for (const r of pay.rows) {
    if (!r.payrollId) { if (r.workedMin || r.absences.length) missing.push(r.name); continue; }
    const mat = r.payrollId.replace(/[;\r\n"]/g, '');
    const hours: Record<string, number> = {
      over10: r.over.find((o) => o.rate === 10)?.min || 0, over20: r.over.find((o) => o.rate === 20)?.min || 0,
      over25: r.over.find((o) => o.rate === 25)?.min || 0, over50: r.over.find((o) => o.rate === 50)?.min || 0,
      complementary: r.complementaryMin, night: r.nightMin, holiday: r.holidayMin, mayday: r.mayDayMin, worked: r.workedMin,
    };
    for (const [k] of SILAE_HOURS) {
      const code = codes.hs[k];
      if (!hours[k] || hours[k] < 1) continue;
      if (!code) { if (k !== 'worked') unmapped.add(SILAE_HOURS.find((x) => x[0] === k)![1]); continue; }
      lines.push([mat, `HS-${code}`, num(hours[k]), ...period].join(';')); count++;
    }
    if (codes.ev.days && r.daysWorked) { lines.push([mat, `EV-${codes.ev.days}`, String(r.daysWorked), '', ''].join(';')); count++; }
    if (codes.ev.nightComp && pay.conv === 'hcr' && r.nightMin * 0.01 >= 0.6) { lines.push([mat, `EV-${codes.ev.nightComp}`, num(r.nightMin * 0.01), '', ''].join(';')); count++; }
    for (const a of r.absences) {
      const code = codes.abs[a.code];
      if (!code) { unmapped.add(`Absence ${a.code}`); continue; }
      // Valeur vide : Silae compte lui-même les jours d'après son calendrier.
      lines.push([mat, `AB-${code}`, '', fr(a.from), fr(a.to)].join(';')); count++;
    }
  }
  return { text: lines.join('\r\n') + '\r\n', count, missing, unmapped: [...unmapped] };
}
