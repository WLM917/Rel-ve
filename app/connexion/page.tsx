import Link from 'next/link';
import { currentUser } from '@/lib/auth';
import { SessionNotice } from '@/components/SessionNotice';
import { AuthShell } from '@/components/Shell';
import { LoginForm } from '@/components/forms';
import { DemoButton } from '@/components/Demo';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const u = await currentUser().catch(() => null);
  // Une session de démo ne compte pas : elle est remplacée dès qu'on crée son compte ou qu'on se connecte.
  const real = u && !u.is_demo ? u : null;
  return (
    <AuthShell title="Connexion" sub="Direction, manager ou employé : tout le monde se connecte ici."
      foot={<div className="stack" style={{ gap: 12 }}>
        <div className="mute">Pas encore de compte ?</div>
        <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Link className="btn" href="/inscription">Patron ou directeur</Link>
          <Link className="btn" href="/rejoindre">Employé ou manager</Link>
        </div>
        <div className="row"><span className="mute">Juste pour voir ?</span><DemoButton className="btn small" label="Démo restaurant" kind="restaurant" /><DemoButton className="btn small" label="Démo hôtel" kind="hotel" /></div>
      </div>}>
      {real && <SessionNotice name={real.name} org={real.org_name} role={real.role} />}
      <LoginForm />
    </AuthShell>
  );
}
