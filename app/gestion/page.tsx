import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { Gestion } from '@/components/gestion/Gestion';
import type { DemoInfo } from '@/components/Demo';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Relève · Espace responsable' };

export default async function Page() {
  const u = await currentUser();
  if (!u) redirect('/connexion');
  if (u.role !== 'manager') redirect('/espace');
  let demo: DemoInfo | null = null;
  if (u.is_demo) {
    const people = await q<{ id: string; name: string; badge_pin: string }>(
      "select id, name, badge_pin from users where org_id = $1 and role = 'employee' and active", [u.org_id]);
    const org = await one<{ kiosk_token: string }>('select kiosk_token from orgs where id = $1', [u.org_id]);
    const ines = people.find((p) => p.name.startsWith('Inès')) || people[0];
    const fatou = people.find((p) => p.name.startsWith('Fatou')) || people[1] || people[0];
    if (ines && fatou && org) demo = { ines: { id: ines.id, pin: ines.badge_pin }, fatou: { id: fatou.id, pin: fatou.badge_pin }, kiosk: org.kiosk_token };
  }
  return <Gestion orgName={u.org_name} demo={demo} />;
}
