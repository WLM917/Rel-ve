import { notFound, redirect } from 'next/navigation';
import { accessOf, currentUser } from '@/lib/auth';
import { can } from '@/lib/access';
import { one, q } from '@/lib/db';
import { PrintButton } from './PrintButton';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Relève · Contrat de travail', robots: { index: false } };

const when = (t?: string | Date | null) => (t ? new Date(t).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

// Le contrat, prêt à imprimer ou à enregistrer en PDF, avec les signatures et leur trace.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await currentUser();
  if (!u) redirect('/connexion');
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const c = await one<any>(
    `select c.*, o.name as org_name from contracts c join orgs o on o.id = c.org_id
      where c.id = $1 and c.org_id = $2 and c.status <> 'cancelled'`, [id, u.org_id]);
  const boss = u.role === 'manager' && can.dossiers(accessOf(u));
  if (!c || (!boss && (c.user_id !== u.id || c.status === 'draft'))) notFound();
  if (boss && c.user_id !== u.id)
    await q('insert into access_log(org_id, actor_id, target_user_id, kind, detail) values ($1, $2, $3, $4, $5)', [u.org_id, u.id, c.user_id, 'contrat', String(c.title || '').slice(0, 200)]).catch(() => 0);

  return (
    <main className="contract-page">
      <div className="no-print row between" style={{ maxWidth: 800, margin: '0 auto 16px' }}>
        <a className="btn" href={u.role === 'manager' ? '/gestion#equipe' : '/espace#profil'}>Retour</a>
        <PrintButton />
      </div>
      <article className="contract-sheet">
        {c.status === 'draft' && <p className="contract-draft">BROUILLON : pas encore signé ni envoyé</p>}
        <div style={{ whiteSpace: 'pre-wrap' }}>{c.body}</div>
        <div className="contract-sigs">
          <div>
            <div className="contract-sig-label">Pour l’employeur</div>
            {c.employer_sig ? <img src={c.employer_sig} alt={`Signature de ${c.employer_name}`} /> : <div className="contract-sig-empty" />}
            <div>{c.employer_name || ''}</div>
            {c.employer_signed_at && <div className="contract-small">Signé le {when(c.employer_signed_at)}</div>}
          </div>
          <div>
            <div className="contract-sig-label">Le salarié, précédé de la mention « Lu et approuvé »</div>
            {c.employee_sig ? <><div className="contract-small">Lu et approuvé</div><img src={c.employee_sig} alt={`Signature de ${c.employee_name}`} /></> : <div className="contract-sig-empty" />}
            <div>{c.employee_name || ''}</div>
            {c.employee_signed_at && <div className="contract-small">Signé le {when(c.employee_signed_at)}</div>}
          </div>
        </div>
        {c.status !== 'draft' && (
          <div className="contract-audit">
            <b>Trace de la signature électronique (Relève)</b><br />
            Établissement : {c.org_name}. Contrat n° {c.id}.<br />
            Signé par l’employeur ({c.employer_name}) le {when(c.employer_signed_at)}, adresse IP {c.employer_ip}.<br />
            {c.status === 'signed' ? <>Signé par le salarié ({c.employee_name}) le {when(c.employee_signed_at)}, adresse IP {c.employee_ip}, après avoir coché « J’ai lu et j’accepte ce contrat ».<br /></> : <>En attente de la signature du salarié.<br /></>}
            Empreinte SHA-256 du texte au moment de l’envoi : <span style={{ wordBreak: 'break-all' }}>{c.body_hash}</span>
          </div>
        )}
      </article>
    </main>
  );
}
