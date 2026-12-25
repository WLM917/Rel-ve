// Règles du temps de travail : alertes sur le planning et sur la badgeuse, majorations des heures sup,
// et les explications données à la direction. Sources : convention collective HCR (IDCC 1979) et Code du travail.
// Ce sont des aides : la direction et son comptable restent juges.
import { addDays, dayMonth, shiftMinutes } from './util';

export type Convention = 'hcr' | 'code';
export const CONVENTIONS: Record<Convention, string> = {
  hcr: 'Convention HCR (hôtels, cafés, restaurants)',
  code: 'Code du travail (règles générales)',
};
export const asConvention = (v: unknown): Convention => (v === 'code' ? 'code' : 'hcr');

export type RuleKey = 'jour' | 'semaine' | 'moyenne' | 'amplitude' | 'repos' | 'hebdo' | 'pause' | 'nuit' | 'mineurs' | 'feries' | 'heuresSup' | 'complementaires' | 'embauche';

/** Chaque règle, expliquée simplement pour un patron qui n'est pas juriste. */
export const RULES: Record<RuleKey, { title: string; short: string; explain: string; example: string; hcr: string; code: string; source: string }> = {
  jour: {
    title: 'Durée maximale par jour',
    short: "Un salarié ne peut pas travailler plus d'un certain nombre d'heures dans la même journée.",
    explain: "On compte les heures de travail de la journée, coupure exclue. Au-delà du maximum, il faut une dérogation.",
    example: "Un cuisinier en HCR : 11 h maximum. S'il fait 9 h – 15 h puis 18 h – 23 h, cela fait 11 h : c'est la limite.",
    hcr: '11 h pour les cuisiniers, 11 h 30 pour les autres salariés, 12 h pour la réception et les veilleurs de nuit, 10 h pour l’administratif.',
    code: '10 h par jour.',
    source: 'https://www.service-public.gouv.fr/particuliers/vosdroits/F1911',
  },
  semaine: {
    title: 'Durée maximale par semaine',
    short: 'Jamais plus de 48 h de travail dans une même semaine.',
    explain: "C'est un plafond absolu, du lundi au dimanche, heures sup comprises.",
    example: '6 jours de 8 h 30 = 51 h : impossible, même si le salarié est d’accord.',
    hcr: '48 h.',
    code: '48 h.',
    source: 'https://www.service-public.gouv.fr/particuliers/vosdroits/F1911',
  },
  moyenne: {
    title: 'Moyenne sur 12 semaines',
    short: "En plus des 48 h, la moyenne sur 12 semaines d'affilée est plafonnée.",
    explain: "On peut faire une grosse semaine, mais pas enchaîner : sur n'importe quelles 12 semaines qui se suivent, la moyenne doit rester sous le plafond.",
    example: '6 semaines à 48 h puis 6 semaines à 44 h = 46 h de moyenne : c’est la limite en HCR.',
    hcr: '46 h de moyenne sur 12 semaines consécutives.',
    code: '44 h de moyenne sur 12 semaines consécutives.',
    source: 'https://www.service-public.gouv.fr/particuliers/vosdroits/F1911',
  },
  amplitude: {
    title: 'Amplitude de la journée',
    short: "Entre l'heure d'arrivée et l'heure de départ, pas plus de 13 h, coupures comprises.",
    explain: "L'amplitude, c'est tout le temps entre le début et la fin de la journée, même si le salarié a eu une longue coupure au milieu.",
    example: 'Arrivée 10 h, coupure 15 h – 18 h, départ 23 h 30 : 13 h 30 d’amplitude, c’est trop.',
    hcr: '13 h maximum.',
    code: '13 h maximum (découle des 11 h de repos par jour).',
    source: 'https://www.skello.io/blog/heures-de-travail-legales-en-hotellerie-restauration',
  },
  repos: {
    title: 'Repos quotidien (les 11 heures)',
    short: "Entre la fin d'une journée et le début de la suivante, au moins 11 h de repos d'affilée.",
    explain: "C'est la règle dont parlent souvent les patrons : si quelqu'un ferme le soir, il ne peut pas ouvrir tôt le lendemain.",
    example: 'Fin à 23 h → reprise au plus tôt à 10 h. Fin à 1 h du matin → reprise au plus tôt à 12 h.',
    hcr: '11 h consécutives (12 h pour les moins de 18 ans).',
    code: '11 h consécutives (12 h pour les moins de 18 ans).',
    source: 'https://www.editions-tissot.fr/actualite/droit-du-travail/respect-des-durees-maximales-de-travail-et-minimales-de-repos-la-preuve-pese-sur-lemployeur',
  },
  hebdo: {
    title: 'Repos hebdomadaire',
    short: 'Chaque semaine, des jours de repos obligatoires.',
    explain: "En HCR, 2 jours par semaine, consécutifs ou non, avec des aménagements possibles prévus par la convention. Une demi-journée travaillée ne doit alors pas dépasser 5 h d'affilée.",
    example: 'Un serveur qui travaille 7 jours sur 7 : interdit.',
    hcr: '2 jours par semaine (aménageables selon la convention).',
    code: '24 h + les 11 h de repos quotidien, soit 35 h d’affilée.',
    source: 'https://grand-est.dreets.gouv.fr/sites/grand-est.dreets.gouv.fr/IMG/pdf/hcr_vosgescouleura3_23.05.2016-2.pdf',
  },
  pause: {
    title: 'Pause obligatoire (pause légale)',
    short: 'Dès 6 h de travail, une pause de 20 minutes de suite.',
    explain: "La pause doit être prise au plus tard quand les 6 h sont atteintes, et les 20 minutes ne se découpent pas. Une pause repas peut compter. Relève le vérifie avec la badgeuse (bouton « Début de pause »).",
    example: 'Service de 11 h à 18 h sans pause badgée : alerte. Pause de 15 h à 15 h 20 : c’est bon.',
    hcr: '20 min dès 6 h de travail (30 min dès 4 h 30 pour les moins de 18 ans).',
    code: '20 min dès 6 h de travail (30 min dès 4 h 30 pour les moins de 18 ans).',
    source: 'https://www.justice.fr/fiche/combien-heures-salarie-travailler-continu',
  },
  nuit: {
    title: 'Travail de nuit',
    short: 'En HCR, les heures entre 22 h et 7 h sont des heures de nuit.',
    explain: "Elles ouvrent droit à du repos compensateur : 1 % du temps travaillé la nuit. Les moins de 18 ans n'ont pas le droit de travailler de 22 h à 6 h, sauf dérogation.",
    example: '15 h de nuit dans la semaine → 0,15 h de repos compensateur, soit environ 1 jour par an.',
    hcr: 'Plage 22 h – 7 h, repos compensateur de 1 %.',
    code: 'Plage de 9 h fixée par accord, comprise entre 21 h et 7 h.',
    source: 'https://www.ghr.fr/social/les-obligations-liees-a-l-execution-du-contrat-de-travail/l-encadrement-de-la-duree-du-travail/le-travail-de-nuit',
  },
  mineurs: {
    title: 'Salariés de moins de 18 ans',
    short: 'Des règles plus strictes pour les jeunes.',
    explain: "8 h par jour et 35 h par semaine maximum, 12 h de repos entre deux journées, 30 min de pause dès 4 h 30, pas de travail de nuit, et 2 jours de repos consécutifs. Cochez « Moins de 18 ans » dans la fiche pour que Relève l'applique.",
    example: 'Un apprenti de 17 ans ne peut pas finir à 23 h.',
    hcr: '8 h/jour, 35 h/semaine, 12 h de repos, pause 30 min dès 4 h 30, nuit interdite (22 h – 6 h).',
    code: '8 h/jour, 35 h/semaine, 12 h de repos, pause 30 min dès 4 h 30, nuit interdite (22 h – 6 h).',
    source: 'https://www.service-public.gouv.fr/particuliers/vosdroits/F2216',
  },
  feries: {
    title: 'Jours fériés',
    short: 'Relève les signale sur le planning et compte les heures travaillées ces jours-là.',
    explain: "En HCR, la convention prévoit 10 jours fériés dont 6 garantis, en plus du 1er mai. Le 1er mai travaillé est payé double. Les heures faites un jour férié sont dans l'export paie.",
    example: 'Noël tombe un jeudi : la colonne du jeudi affiche « Férié ».',
    hcr: '10 jours fériés dont 6 garantis, en plus du 1er mai.',
    code: '11 jours fériés ; seul le 1er mai est obligatoirement chômé et payé.',
    source: 'https://auvergne-rhone-alpes.dreets.gouv.fr/sites/auvergne-rhone-alpes.dreets.gouv.fr/IMG/pdf/HCR_e_ute_u_2014.pdf',
  },
  heuresSup: {
    title: 'Heures supplémentaires',
    short: 'Au-delà de 35 h dans la semaine, les heures sont majorées.',
    explain: 'Relève les calcule semaine par semaine et les découpe par taux, pour la paie.',
    example: '45 h en HCR = 4 h à +10 %, 4 h à +20 % et 2 h à +50 %.',
    hcr: '+10 % de la 36e à la 39e heure, +20 % de la 40e à la 43e, +50 % à partir de la 44e.',
    code: '+25 % de la 36e à la 43e heure, +50 % à partir de la 44e.',
    source: 'https://fiche-paie.fr/convention-collective/hcr-1979/heures-supplementaires',
  },
  complementaires: {
    title: 'Heures complémentaires (temps partiel)',
    short: "Pour un temps partiel, les heures au-delà du contrat s'appellent des heures complémentaires.",
    explain: "Elles sont majorées selon le contrat et l'accord applicable : Relève les compte, votre comptable applique le bon taux.",
    example: 'Contrat de 24 h, semaine de 27 h → 3 h complémentaires.',
    hcr: 'Comptées à part dans l’export paie.',
    code: 'Comptées à part dans l’export paie.',
    source: 'https://www.service-public.gouv.fr/particuliers/vosdroits/F1911',
  },
  embauche: {
    title: 'Travailler avant sa date d’embauche',
    short: 'Un salarié ne peut pas commencer à travailler avant d’avoir été déclaré à l’Urssaf (la DPAE).',
    explain: "La déclaration préalable à l'embauche se fait au plus tôt 8 jours avant, et au plus tard juste avant la prise de poste. Si quelqu'un est au planning avant sa date d'embauche, avancez la date dans sa fiche (Équipe) et faites la DPAE avant ce jour-là : sans déclaration, c'est du travail dissimulé.",
    example: 'Nora est embauchée le lundi 28, mais vous la mettez le vendredi 25 : changez sa date d’embauche au 25 et déclarez-la avant sa première heure.',
    hcr: 'DPAE avant la prise de poste, comme pour tout employeur.',
    code: 'DPAE avant la prise de poste (Code du travail, article L1221-10).',
    source: 'https://www.service-public.gouv.fr/professionnels-entreprises/vosdroits/F2307',
  },
};

/** Durée maximale par jour selon le poste. */
export function dailyMax(poste: string | null | undefined, conv: Convention, minor = false) {
  if (minor) return { min: 480, label: '8 h par jour (moins de 18 ans)' };
  if (conv === 'code') return { min: 600, label: '10 h par jour (Code du travail)' };
  const p = String(poste || '').toLowerCase();
  if (/r[ée]ception|veilleur|night|concierge/.test(p)) return { min: 720, label: '12 h par jour (réception, veille de nuit)' };
  if (/administrati|comptab|bureau/.test(p)) return { min: 600, label: '10 h par jour (administratif)' };
  if (/cuisin|chef de partie|p[âa]tiss|commis de cuisine/.test(p)) return { min: 660, label: '11 h par jour (cuisinier)' };
  return { min: 690, label: '11 h 30 par jour' };
}

export const WEEK_MAX = 48 * 60;
export const AMPLITUDE_MAX = 13 * 60;
const avgMax = (conv: Convention) => (conv === 'hcr' ? 46 * 60 : 44 * 60);

export type Alert = { userId: string; name: string; day?: string; level: 'danger' | 'warn'; rule: RuleKey; text: string };
type P = { id: string; name: string; poste: string; minor?: boolean; hire_date?: string | null };
type S = { user_id: string; day: string; d_start: string; d_end: string };

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const hm = (m: number) => { const h = Math.floor(m / 60), r = Math.round(m % 60); return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`; };

/** Minutes d'un service passées dans une plage de nuit (par défaut 22 h – 7 h, la plage HCR). */
export function nightMinutes(start: string, end: string, from = 22 * 60, to = 7 * 60) {
  const a = toMin(start), b = a + shiftMinutes(start, end);
  let n = 0;
  for (let day = -1440; day <= 1440; day += 1440) {
    const s = day + from, e = day + 1440 + to; // de 22 h jusqu'à 7 h le lendemain
    n += Math.max(0, Math.min(b, e) - Math.max(a, s));
  }
  return n;
}

/** Vérifie le planning d'une semaine (du lundi au dimanche) personne par personne. */
export function checkWeek(start: string, people: P[], shifts: S[], conv: Convention, history?: Map<string, number[]>): Alert[] {
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const out: Alert[] = [];
  for (const p of people) {
    const mine = shifts.filter((s) => s.user_id === p.id);
    if (!mine.length) continue;
    const minor = !!p.minor;
    const push = (rule: RuleKey, level: Alert['level'], text: string, day?: string) => out.push({ userId: p.id, name: p.name, day, level, rule, text });
    const early = p.hire_date ? days.find((day) => day < p.hire_date! && mine.some((s) => s.day === day)) : undefined;
    if (early) push('embauche', 'danger', `au planning avant sa date d’embauche (le ${dayMonth(p.hire_date!)}) : avancez la date dans sa fiche et faites la DPAE avant ce jour-là`, early);
    const max = dailyMax(p.poste, conv, minor);
    const byDay = days.map((day, i) => mine.filter((s) => s.day === day).map((s) => {
      const a = i * 1440 + toMin(s.d_start);
      return { a, b: a + shiftMinutes(s.d_start, s.d_end), s };
    }).sort((x, y) => x.a - y.a));
    let week = 0;
    byDay.forEach((list, i) => {
      if (!list.length) return;
      const total = list.reduce((t, x) => t + (x.b - x.a), 0);
      week += total;
      if (total > max.min) push(minor ? 'mineurs' : 'jour', 'danger', `${hm(total)} prévues : le maximum est de ${max.label}`, days[i]);
      const amp = list[list.length - 1].b - list[0].a;
      if (amp > AMPLITUDE_MAX) push('amplitude', 'danger', `amplitude de ${hm(amp)} entre le début et la fin de journée (maximum 13 h)`, days[i]);
      const need = minor ? 720 : 660;
      if (byDay[i + 1]?.length) {
        const rest = byDay[i + 1][0].a - list[list.length - 1].b;
        if (rest < need) push(minor ? 'mineurs' : 'repos', 'danger', `seulement ${hm(Math.max(0, rest))} de repos depuis la veille (minimum ${minor ? '12' : '11'} h)`, days[i + 1]);
      }
      if (minor) {
        if (list.some((x) => nightMinutes(x.s.d_start, x.s.d_end, 22 * 60, 6 * 60) > 0))
          push('mineurs', 'danger', 'travail entre 22 h et 6 h : interdit pour un salarié de moins de 18 ans (sauf dérogation)', days[i]);
        if (list.some((x) => x.b - x.a > 270))
          push('pause', 'warn', 'service de plus de 4 h 30 : prévoir une pause de 30 min (moins de 18 ans)', days[i]);
      }
    });
    const weekMax = minor ? 35 * 60 : WEEK_MAX;
    if (week > weekMax) push(minor ? 'mineurs' : 'semaine', 'danger', `${hm(week)} prévues sur la semaine (maximum ${minor ? '35 h pour un salarié de moins de 18 ans' : 'absolu 48 h'})`);
    const prev = history?.get(p.id);
    if (!minor && prev && prev.length) {
      const avg = (prev.slice(-11).reduce((a, b) => a + b, 0) + week) / 12;
      if (avg > avgMax(conv)) push('moyenne', 'danger', `moyenne de ${hm(avg)} sur les 12 dernières semaines (maximum ${conv === 'hcr' ? '46' : '44'} h)`);
    }
    const off = byDay.filter((l) => !l.length).length;
    if (minor) {
      const consecutive = byDay.some((l, i) => !l.length && i < 6 && !byDay[i + 1].length);
      if (!consecutive) push('mineurs', 'warn', 'pas 2 jours de repos consécutifs cette semaine (obligatoire pour les moins de 18 ans)');
    } else if (conv === 'hcr' && off < 2) push('hebdo', 'warn', `${off === 0 ? 'aucun jour' : 'un seul jour'} de repos cette semaine (HCR : 2 jours par semaine, aménageables sous conditions)`);
    else if (conv === 'code' && off === 0) push('hebdo', 'danger', 'aucun jour de repos cette semaine (minimum 24 h + 11 h de suite)');
  }
  return out;
}

type RealSession = { day: string; start: string; workMin: number; startTs: number; endTs: number; beforePause20: number; beforePause30: number; ongoing: boolean; missingEnd: boolean };

/** Vérifie ce qui a vraiment été badgé : pauses, repos entre deux journées, durée du jour. */
export function checkReal(people: P[], sessions: Map<string, RealSession[]>, conv: Convention): Alert[] {
  const out: Alert[] = [];
  for (const p of people) {
    const list = (sessions.get(p.id) || []).filter((s) => !s.missingEnd).sort((a, b) => a.startTs - b.startTs);
    const minor = !!p.minor;
    const push = (rule: RuleKey, level: Alert['level'], text: string, day?: string) => out.push({ userId: p.id, name: p.name, day, level, rule, text });
    for (const s of list) {
      if (!minor && s.beforePause20 > 360) push('pause', 'danger', `${hm(s.beforePause20)} travaillées avant une pause de 20 min (la pause doit arriver au plus tard à 6 h)`, s.day);
      if (minor && s.beforePause30 > 270) push('mineurs', 'danger', `${hm(s.beforePause30)} travaillées avant une pause de 30 min (moins de 18 ans : au plus tard à 4 h 30)`, s.day);
    }
    const byDay = new Map<string, RealSession[]>();
    for (const s of list) byDay.set(s.day, [...(byDay.get(s.day) || []), s]);
    const max = dailyMax(p.poste, conv, minor);
    for (const [day, l] of byDay) {
      const total = l.reduce((a, s) => a + s.workMin, 0);
      if (total > max.min) push(minor ? 'mineurs' : 'jour', 'danger', `${hm(total)} badgées : le maximum est de ${max.label}`, day);
    }
    const need = minor ? 720 : 660;
    for (let i = 1; i < list.length; i++) {
      if (list[i].day === list[i - 1].day || list[i - 1].ongoing) continue;
      const rest = (list[i].startTs - list[i - 1].endTs) / 60000;
      if (rest < need) push(minor ? 'mineurs' : 'repos', 'danger', `seulement ${hm(Math.max(0, rest))} de repos badgées depuis la veille (minimum ${minor ? 12 : 11} h)`, list[i].day);
    }
  }
  return out;
}

// --- Jours fériés en France ---
function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
export function holidayOf(day: string): string | null {
  const y = Number(day.slice(0, 4)), md = day.slice(5);
  const fixed: Record<string, string> = {
    '01-01': "Jour de l'an", '05-01': 'Fête du Travail (1er mai)', '05-08': 'Victoire 1945', '07-14': 'Fête nationale',
    '08-15': 'Assomption', '11-01': 'Toussaint', '11-11': 'Armistice', '12-25': 'Noël',
  };
  if (fixed[md]) return fixed[md];
  const e = easter(y);
  const mobile: Record<string, string> = { [addDays(e, 1)]: 'Lundi de Pâques', [addDays(e, 39)]: 'Ascension', [addDays(e, 50)]: 'Lundi de Pentecôte' };
  return mobile[day] || null;
}

// --- Heures sup ---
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
