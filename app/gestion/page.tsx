import { redirect } from 'next/navigation';
import { activityOf, splitPostes } from '@/lib/activity';
import { accessOf, currentUser, isBoss, normPoste } from '@/lib/auth';
import { ACCESS_SHORT } from '@/lib/access';
import { one, q } from '@/lib/db';
import { Gestion } from '@/components/gestion/Gestion';
import type { DemoInfo } from '@/components/Demo';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Relève · Espace responsable' };

export default async function Page() {
  const u = await currentUser();
  if (!u) redirect('/connexion');
  if (!isBoss(u)) redirect('/espace');
  const access = accessOf(u);
  const owner = access === 'admin' || access === 'director';
  const org0 = await one<{ housekeeping_poste: string; kind: string; floor_postes: string; kitchen_postes: string }>(
    'select housekeeping_poste, kind, floor_postes, kitchen_postes from orgs where id = $1', [u.org_id]);
  const effPostes = activityOf(org0?.kind).mode === 'rooms' ? splitPostes(org0?.housekeeping_poste) : [...splitPostes(org0?.floor_postes), ...splitPostes(org0?.kitchen_postes)];
  const postes = u.role === 'manager' ? [] : u.lead_postes || [];
  const scope = {
    owner, name: u.name, access, direction: u.role === 'manager', role: access ? ACCESS_SHORT[access] : 'Manager',
    label: u.role === 'manager' ? '' : postes.length ? postes.join(', ') : 'tous les services',
    // Répartition des chambres : un hôtel, la direction ou la gouvernante (manager des étages).
    rooms: activityOf(org0?.kind).mode === 'rooms' && (owner || (u.role === 'employee' && (!postes.length || effPostes.some((p) => postes.map(normPoste).includes(normPoste(p)))))),
    housekeeping: u.role === 'manager' || !postes.length || effPostes.some((p) => postes.map(normPoste).includes(normPoste(p))),
  };
  let demo: DemoInfo | null = null;
  if (u.is_demo) {
    const people = await q<{ id: string; name: string; badge_pin: string; is_lead: boolean; lead_postes: string[] }>(
      "select id, name, badge_pin, is_lead, lead_postes from users where org_id = $1 and role = 'employee' and active order by created_at, name", [u.org_id]);
    const org = await one<{ kiosk_token: string; kind: string }>('select kiosk_token, kind from orgs where id = $1', [u.org_id]);
    const ines = people.find((p) => p.name.startsWith('Inès')) || people[0];
    const fatou = people.find((p) => p.name.startsWith('Fatou')) || people[1] || people[0];
    const lead = people.find((p) => p.is_lead);
    if (ines && fatou && org) demo = {
      ines: { id: ines.id, pin: ines.badge_pin }, fatou: { id: fatou.id, pin: fatou.badge_pin }, kiosk: org.kiosk_token,
      kind: activityOf(org.kind).mode === 'rooms' ? 'hotel' : 'restaurant',
      lead: lead ? { id: lead.id, name: lead.name.split(' ')[0], label: `manager ${lead.lead_postes?.length ? `: ${lead.lead_postes.join(', ')}` : ''}`.trim() } : undefined,
    };
  }
  return <Gestion orgName={u.org_name} demo={demo} scope={scope} />;
}
