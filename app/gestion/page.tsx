import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { Gestion } from '@/components/gestion/Gestion';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Relève · Espace responsable' };

export default async function Page() {
  const u = await currentUser();
  if (!u) redirect('/connexion');
  if (u.role !== 'manager') redirect('/espace');
  return <Gestion orgName={u.org_name} />;
}
