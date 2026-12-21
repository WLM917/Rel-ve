import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { AuthShell } from '@/components/Shell';
import { LoginForm } from '@/components/forms';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const u = await currentUser().catch(() => null);
  if (u) redirect(u.role === 'manager' ? '/gestion' : '/espace');
  return (
    <AuthShell title="Connexion" sub="Responsable ou employé, c'est ici."
      foot={<p className="mute" style={{ margin: 0 }}>Pas encore de compte ? <Link href="/inscription">Créer mon établissement</Link></p>}>
      <LoginForm />
    </AuthShell>
  );
}
