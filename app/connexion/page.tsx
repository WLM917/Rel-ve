import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { AuthShell } from '@/components/Shell';
import { LoginForm } from '@/components/forms';
import { DemoButton } from '@/components/Demo';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const u = await currentUser().catch(() => null);
  if (u) redirect(u.role === 'manager' ? '/gestion' : '/espace');
  return (
    <AuthShell title="Connexion" sub="Responsable ou employé, c'est ici."
      foot={<div className="stack" style={{ gap: 12 }}><p className="mute" style={{ margin: 0 }}>Pas encore de compte ? <Link href="/inscription">Créer mon établissement</Link></p><div className="row"><span className="mute">Juste pour voir ?</span><DemoButton className="btn small" label="Voir la démo sans compte" /></div></div>}>
      <LoginForm />
    </AuthShell>
  );
}
