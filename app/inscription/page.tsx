import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { AuthShell } from '@/components/Shell';
import { SignupForm } from '@/components/forms';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const u = await currentUser().catch(() => null);
  if (u) redirect(u.role === 'manager' ? '/gestion' : '/espace');
  return (
    <AuthShell title="Créer mon établissement" sub="Vous serez le responsable. Vous ajouterez ensuite votre équipe."
      foot={<p className="mute" style={{ margin: 0 }}>Déjà inscrit ? <Link href="/connexion">Se connecter</Link></p>}>
      <SignupForm />
    </AuthShell>
  );
}
