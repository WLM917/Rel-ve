import Link from 'next/link';
import { one, q } from '@/lib/db';
import { AuthShell } from '@/components/Shell';
import { SelfSignupForm } from '@/components/forms';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Relève · Rejoindre l’équipe', robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const org = await one<{ id: string; name: string; city: string }>('select id, name, city from orgs where team_token = $1', [String(token).slice(0, 64)]);
  if (!org) {
    return (
      <AuthShell title="Lien plus valable" sub="Ce lien d’inscription a été remplacé ou désactivé.">
        <p className="soft" style={{ margin: 0 }}>Demandez le nouveau lien à votre responsable. Si vous avez déjà créé votre accès, connectez-vous.</p>
        <Link className="btn gold" href="/connexion">Se connecter</Link>
      </AuthShell>
    );
  }
  const postes = (await q<{ poste: string }>(
    "select distinct trim(poste) as poste from users where org_id = $1 and role = 'employee' and active and coalesce(trim(poste), '') <> '' order by 1 limit 30", [org.id])).map((x) => x.poste);
  return (
    <AuthShell title={`Rejoindre ${org.name}`} sub="Remplissez votre fiche : vous verrez ensuite votre planning et vos heures dans l’appli.">
      <SelfSignupForm token={token} postes={postes} />
    </AuthShell>
  );
}
