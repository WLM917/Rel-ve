import Link from 'next/link';
import { currentUser } from '@/lib/auth';
import { SessionNotice } from '@/components/SessionNotice';
import { AuthShell } from '@/components/Shell';
import { JoinFlow } from '@/components/Join';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Relève · Rejoindre mon établissement' };

export default async function Page() {
  const u = await currentUser().catch(() => null);
  // Une session de démo ne compte pas : elle est remplacée dès qu'on crée son compte ou qu'on se connecte.
  const real = u && !u.is_demo ? u : null;
  return (
    <AuthShell title="Employé ou manager" sub="Cherche ton établissement, crée ton compte, et la direction n'a plus qu'à accepter."
      foot={<div className="stack" style={{ gap: 8 }}>
        <p className="mute" style={{ margin: 0 }}>Tu as déjà un compte ? <Link href="/connexion">Se connecter</Link></p>
        <p className="mute" style={{ margin: 0 }}>Tu es le patron ou le directeur ? <Link href="/inscription">Inscrire mon établissement</Link></p>
      </div>}>
      {real && <SessionNotice name={real.name} org={real.org_name} role={real.role} />}
      <div className="card line soft small">Tu es manager (chef de cuisine, chef de salle, gouvernante…) ? Inscris-toi ici comme tout le monde. La direction te donnera ensuite les droits de manager depuis son espace.</div>
      <JoinFlow />
    </AuthShell>
  );
}
