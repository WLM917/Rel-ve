import { currentUser } from '@/lib/auth';
import { one } from '@/lib/db';
import { cleanSilae, isPayMonth, payrollFor, silaeFile } from '@/lib/payroll';
import { today } from '@/lib/util';

export const dynamic = 'force-dynamic';

// Export paie du mois : le tableau pour le comptable (CSV « ; » qui s'ouvre dans Excel), ou le fichier au format Silae.
const dec = (min: number) => (Math.round((min / 60) * 100) / 100).toFixed(2).replace('.', ',');
const cell = (v: unknown) => {
  const s = String(v ?? '');
  return /[;"\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s;
};

export async function GET(req: Request) {
  const u = await currentUser().catch(() => null);
  if (!u || u.role !== 'manager') return new Response("Réservé à la direction de l'établissement.", { status: 401 });
  const sp = new URL(req.url).searchParams;
  const month = sp.get('month') || today().slice(0, 7);
  if (!isPayMonth(month)) return new Response('Mois invalide.', { status: 400 });
  const pay = await payrollFor(u.org_id, month);

  if (sp.get('format') === 'silae') {
    const o = await one<{ payroll: any }>('select payroll from orgs where id = $1', [u.org_id]);
    const f = silaeFile(pay, cleanSilae(o?.payroll?.silae));
    return new Response(f.text, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="silae-variables-${month}.csv"`,
        'cache-control': 'no-store',
      },
    });
  }

  const head = ['Nom', 'Poste', 'Contrat (h/semaine)', 'Heures prévues au planning', 'Heures badgées',
    ...pay.rates.map((r) => `Heures sup +${r} %`), 'Heures complémentaires (temps partiel)', 'Heures dues',
    'Heures de nuit (22 h – 7 h)', ...(pay.conv === 'hcr' ? ['Repos compensateur de nuit (1 %)'] : []), 'Heures un jour férié', 'Heures le 1er mai',
    'Semaines sans pointage', 'Fins de service non badgées'];
  const lines = [head.map(cell).join(';')];
  for (const r of pay.rows) {
    lines.push([
      r.name, r.poste, String(r.weeklyHours).replace('.', ','), dec(r.plannedMin), dec(r.workedMin),
      ...r.over.map((o) => dec(o.min)), dec(r.complementaryMin), dec(r.owedMin),
      dec(r.nightMin), ...(pay.conv === 'hcr' ? [dec(r.nightMin * 0.01)] : []), dec(r.holidayMin), dec(r.mayDayMin),
      r.skippedWeeks, r.missingEnds,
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
