import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { AuthShell } from '@/components/Shell';
import { JoinFlow } from '@/components/Join';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Relève · Rejoindre mon établissement' };

export default async function Page() {
  const u = await currentUser().catch(() => null);
  if (u) redirect(u.role === 'manager' ? '/gestion' : '/espace');
  return (
    <AuthShell title="Je suis employé" sub="Cherche ton établissement, crée ton compte, et ton responsable n'a plus qu'à accepter."
      foot={<div className="stack" style={{ gap: 8 }}>
        <p className="mute" style={{ margin: 0 }}>Tu as déjà un compte ? <Link href="/connexion">Se connecter</Link></p>
        <p className="mute" style={{ margin: 0 }}>Tu es le patron ou le responsable ? <Link href="/inscription">Inscrire mon établissement</Link></p>
      </div>}>
      <JoinFlow />
    </AuthShell>
  );
}
