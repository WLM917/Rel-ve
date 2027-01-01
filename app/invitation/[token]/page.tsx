import Link from 'next/link';
import { one } from '@/lib/db';
import { AuthShell } from '@/components/Shell';
import { InviteForm } from '@/components/forms';
import { ACCESS_LABEL, asAccess } from '@/lib/access';

export const dynamic = 'force-dynamic';

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const u = await one<{ name: string; org: string; role: string; access: string | null; expired: boolean }>(
    `select u.name, u.role, u.access, o.name as org, coalesce(u.invite_expires < now(), false) as expired
       from users u join orgs o on o.id = u.org_id where u.invite_token = $1 and u.active`, [String(token).slice(0, 64)]);
  if (u?.expired) {
    return (
      <AuthShell title="Lien expiré" sub="Un lien d’accès à la direction est valable 7 jours.">
        <p className="soft" style={{ margin: 0 }}>Demandez un nouveau lien à la direction de {u.org} (Équipe → Direction → Nouveau lien).</p>
        <Link className="btn gold" href="/connexion">Se connecter</Link>
      </AuthShell>
    );
  }
  if (!u) {
    return (
      <AuthShell title="Lien expiré" sub="Ce lien a déjà servi ou a été remplacé.">
        <p className="soft" style={{ margin: 0 }}>Si vous avez déjà créé votre accès, connectez-vous. Sinon, demandez un nouveau lien à votre responsable.</p>
        <Link className="btn gold" href="/connexion">Se connecter</Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={`Bienvenue ${u.name.split(' ')[0]}`} sub={u.role === 'manager'
      ? `${u.org} vous donne un accès « ${ACCESS_LABEL[asAccess(u.access)]} » à l’espace de direction.`
      : `${u.org} vous invite à voir votre planning.`}>
      <InviteForm token={token} manager={u.role === 'manager'} />
    </AuthShell>
  );
}
