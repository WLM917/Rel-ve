import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { AuthShell } from '@/components/Shell';
import { Espace } from '@/components/Espace';
import { dayMonth } from '@/lib/util';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Relève · Mon planning' };

export default async function Page() {
  const u = await currentUser();
  if (!u) redirect('/connexion');
  if (u.role === 'manager') redirect('/gestion');
  if (u.expired) {
    return (
      <AuthShell title="Mission terminée" sub={`Votre mission chez ${u.org_name} s'est terminée le ${dayMonth(u.mission_end!)}.`}>
        <p className="soft" style={{ margin: 0 }}>Votre accès est fermé. Si une nouvelle mission commence, votre responsable vous enverra un nouveau lien.</p>
      </AuthShell>
    );
  }
  return (
    <Espace me={{
      id: u.id, name: u.name, poste: u.poste, org: u.org_name, pin: u.badge_pin, contract: u.contract,
      missionStart: u.mission_start, missionEnd: u.mission_end,
    }} demo={u.is_demo} lead={u.is_lead ? ((u.lead_postes || []).join(', ') || 'tous les services') : null} />
  );
}
