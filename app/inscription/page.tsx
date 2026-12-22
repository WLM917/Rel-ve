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
    <AuthShell title="Patron ou directeur" sub="Inscrivez votre établissement. Vous aurez accès à tout, et vous pourrez ensuite nommer des managers (chef de cuisine, gouvernante…) pour vous aider."
      foot={<div className="stack" style={{ gap: 8 }}>
        <p className="mute" style={{ margin: 0 }}>Déjà inscrit ? <Link href="/connexion">Se connecter</Link></p>
        <p className="mute" style={{ margin: 0 }}>Vous êtes employé ou manager ? <Link href="/rejoindre">Rejoindre mon établissement</Link></p>
      </div>}>
      <SignupForm />
    </AuthShell>
  );
}
