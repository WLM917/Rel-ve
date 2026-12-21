import Link from 'next/link';
import { one } from '@/lib/db';
import { AuthShell } from '@/components/Shell';
import { InviteForm } from '@/components/forms';

export const dynamic = 'force-dynamic';

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const u = await one<{ name: string; org: string }>(
    `select u.name, o.name as org from users u join orgs o on o.id = u.org_id where u.invite_token = $1 and u.active`, [String(token).slice(0, 64)]);
  if (!u) {
    return (
      <AuthShell title="Lien expiré" sub="Ce lien a déjà servi ou a été remplacé.">
        <p className="soft" style={{ margin: 0 }}>Si vous avez déjà créé votre accès, connectez-vous. Sinon, demandez un nouveau lien à votre responsable.</p>
        <Link className="btn gold" href="/connexion">Se connecter</Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={`Bienvenue ${u.name.split(' ')[0]}`} sub={`${u.org} vous invite à voir votre planning.`}>
      <InviteForm token={token} />
    </AuthShell>
  );
}
