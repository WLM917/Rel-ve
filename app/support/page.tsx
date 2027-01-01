import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { isSupportAdmin, supportAdmins } from '@/lib/support';
import { SupportDesk } from '@/components/Help';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Relève · Support', robots: { index: false } };

// Les problèmes signalés depuis le centre d'aide. Réservé aux comptes listés dans SUPPORT_ADMINS (variable réglée dans Vercel).
export default async function Page() {
  const u = await currentUser().catch(() => null);
  if (!u) redirect('/connexion');
  const ok = await isSupportAdmin(u.id);
  return (
    <main className="wrap" style={{ paddingTop: 28, paddingBottom: 60, maxWidth: 900 }}>
      <div className="stack" style={{ gap: 18 }}>
        <Link href="/aide" className="mute small">← Aide</Link>
        <h1>Support · problèmes signalés</h1>
        {ok ? <SupportDesk /> : (
          <div className="card stack" style={{ gap: 8 }}>
            <b>Page réservée au support de Relève.</b>
            <div className="soft small">{supportAdmins().length
              ? 'Votre compte n’est pas dans la liste du support.'
              : 'Aucun compte de support n’est encore réglé : ajoutez la variable SUPPORT_ADMINS (votre e-mail de connexion) dans Vercel, puis redéployez.'}</div>
          </div>
        )}
      </div>
    </main>
  );
}
