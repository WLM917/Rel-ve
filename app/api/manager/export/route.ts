import { currentUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { sessionsFor } from '@/lib/hours';
import { asConvention, holidayOf, nightMinutes, splitWeek } from '@/lib/rules';
import { addDays, contractMinutes, mondayOf, parisParts, shiftMinutes, today } from '@/lib/util';

export const dynamic = 'force-dynamic';

// Export paie du mois, pour le comptable : un fichier CSV (séparateur « ; ») qui s'ouvre dans Excel.
// Les heures sup se calculent par semaine ; une semaine est rattachée au mois où elle se termine (le dimanche).
const dec = (min: number) => (Math.round((min / 60) * 100) / 100).toFixed(2).replace('.', ',');
const cell = (v: unknown) => {
  const s = String(v ?? '');
  return /[;"\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s;
};

export async function GET(req: Request) {
  const u = await currentUser().catch(() => null);
  if (!u || u.role !== 'manager') return new Response("Réservé à la direction de l'établissement.", { status: 401 });
  const month = new URL(req.url).searchParams.get('month') || today().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return new Response('Mois invalide.', { status: 400 });

  const first = `${month}-01`;
  const next = (() => { const [y, m] = month.split('-').map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`; })();
  const last = addDays(next, -1);
  // Semaines dont le dimanche tombe dans le mois.
  const weeks: string[] = [];
  for (let w = mondayOf(first); addDays(w, 6) <= last; w = addDays(w, 7)) if (addDays(w, 6) >= first) weeks.push(w);
  const from = weeks.length && weeks[0] < first ? weeks[0] : first;
  const to = weeks.length && addDays(weeks[weeks.length - 1], 6) > last ? addDays(weeks[weeks.length - 1], 6) : last;
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;

  const org = await one<{ name: string; convention: string }>('select name, convention from orgs where id = $1', [u.org_id]);
  const conv = asConvention(org?.convention);
  const people = await q<any>(
    `select id, name, poste, contract, weekly_hours, mission_start, mission_end, created_at
       from users where org_id = $1 and role = 'employee' and active order by name`, [u.org_id]);
  const sessions = await sessionsFor(u.org_id, people.map((p) => p.id), from, days);
  const planned = await q<{ user_id: string; p_start: string; p_end: string }>(
    'select user_id, p_start, p_end from shifts where org_id = $1 and p_on and day between $2 and $3', [u.org_id, first, last]);

  const rates = conv === 'hcr' ? [10, 20, 50] : [25, 50];
  const head = ['Nom', 'Poste', 'Contrat (h/semaine)', 'Heures prévues au planning', 'Heures badgées',
    ...rates.map((r) => `Heures sup +${r} %`), 'Heures complémentaires (temps partiel)', 'Heures dues',
    'Heures de nuit (22 h – 7 h)', ...(conv === 'hcr' ? ['Repos compensateur de nuit (1 %)'] : []), 'Heures un jour férié', 'Heures le 1er mai',
    'Semaines sans pointage', 'Fins de service non badgées'];
  const lines = [head.map(cell).join(';')];

  for (const p of people) {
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
    const plannedMin = planned.filter((s) => s.user_id === p.id).reduce((a, s) => a + shiftMinutes(s.p_start, s.p_end), 0);
    // Heures de nuit : la part du service passée entre 22 h et 7 h, pauses retirées au prorata.
    const night = inMonth.filter((s) => s.end).reduce((a, s) => {
      const span = s.workMin + s.pauseMin;
      return a + (span ? nightMinutes(s.start, s.end!) * (s.workMin / span) : 0);
    }, 0);
    const holiday = inMonth.filter((s) => holidayOf(s.day)).reduce((a, s) => a + s.workMin, 0);
    const mayDay = inMonth.filter((s) => s.day.slice(5) === '05-01').reduce((a, s) => a + s.workMin, 0);
    lines.push([
      p.name, p.poste || '', String(Number(p.weekly_hours)).replace('.', ','), dec(plannedMin), dec(inMonth.reduce((a, s) => a + s.workMin, 0)),
      ...rates.map((r) => dec(over.get(r) || 0)), dec(complementary), dec(owed),
      dec(night), ...(conv === 'hcr' ? [dec(night * 0.01)] : []), dec(holiday), dec(mayDay),
      skipped, inMonth.filter((s) => s.missingEnd).length,
    ].map(cell).join(';'));
  }

  const body = '\ufeff' + lines.join('\r\n') + '\r\n';
  return new Response(body, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="releve-export-paie-${month}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
