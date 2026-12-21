import { one } from '@/lib/db';
import { AuthShell } from '@/components/Shell';
import { Kiosk } from '@/components/Kiosk';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Relève · Badgeuse' };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const org = await one<{ name: string }>('select name from orgs where kiosk_token = $1', [String(token).slice(0, 64)]);
  if (!org) {
    return (
      <AuthShell title="Badgeuse introuvable" sub="Ce lien n'est plus valide.">
        <p className="soft" style={{ margin: 0 }}>Demandez le nouveau lien de la badgeuse à votre responsable (Réglages, dans son espace).</p>
      </AuthShell>
    );
  }
  return <Kiosk token={token} orgName={org.name} />;
}
