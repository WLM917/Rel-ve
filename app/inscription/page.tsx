import Link from 'next/link';
import { currentUser } from '@/lib/auth';
import { SessionNotice } from '@/components/SessionNotice';
import { AuthShell } from '@/components/Shell';
import { SignupForm } from '@/components/forms';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const u = await currentUser().catch(() => null);
  // Une session de démo ne compte pas : elle est remplacée dès qu'on crée son compte ou qu'on se connecte.
  const real = u && !u.is_demo ? u : null;
  return (
    <AuthShell title="Patron ou directeur" sub="Inscrivez votre établissement. Vous aurez accès à tout, et vous pourrez ensuite nommer des managers (chef de cuisine, gouvernante…) pour vous aider."
      foot={<div className="stack" style={{ gap: 8 }}>
        <p className="mute" style={{ margin: 0 }}>Déjà inscrit ? <Link href="/connexion">Se connecter</Link></p>
        <p className="mute" style={{ margin: 0 }}>Vous êtes employé ou manager ? <Link href="/rejoindre">Rejoindre mon établissement</Link></p>
      </div>}>
      {real && <SessionNotice name={real.name} org={real.org_name} role={real.role} />}
      <SignupForm />
    </AuthShell>
  );
}
