import { redirect } from 'next/navigation';
import { currentUser, isBoss, normPoste } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { Gestion } from '@/components/gestion/Gestion';
import type { DemoInfo } from '@/components/Demo';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Relève · Espace responsable' };

export default async function Page() {
  const u = await currentUser();
  if (!u) redirect('/connexion');
  if (!isBoss(u)) redirect('/espace');
  const owner = u.role === 'manager';
  const org0 = await one<{ housekeeping_poste: string }>('select housekeeping_poste from orgs where id = $1', [u.org_id]);
  const postes = owner ? [] : u.lead_postes || [];
  const scope = {
    owner, name: u.name,
    label: owner ? '' : postes.length ? postes.join(', ') : 'tous les services',
    housekeeping: owner || !postes.length || postes.map(normPoste).includes(normPoste(org0?.housekeeping_poste)),
  };
  let demo: DemoInfo | null = null;
  if (u.is_demo) {
    const people = await q<{ id: string; name: string; badge_pin: string }>(
      "select id, name, badge_pin from users where org_id = $1 and role = 'employee' and active", [u.org_id]);
    const org = await one<{ kiosk_token: string }>('select kiosk_token from orgs where id = $1', [u.org_id]);
    const ines = people.find((p) => p.name.startsWith('Inès')) || people[0];
    const fatou = people.find((p) => p.name.startsWith('Fatou')) || people[1] || people[0];
    const awa = people.find((p) => p.name.startsWith('Awa')) || people[0];
    if (ines && fatou && org) demo = { ines: { id: ines.id, pin: ines.badge_pin }, fatou: { id: fatou.id, pin: fatou.badge_pin }, awa: { id: awa.id, pin: awa.badge_pin }, kiosk: org.kiosk_token };
  }
  return <Gestion orgName={u.org_name} demo={demo} scope={scope} />;
}
