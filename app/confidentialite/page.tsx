import { AuthShell } from '@/components/Shell';

export default function Page() {
  return (
    <AuthShell title="Confidentialité" sub="Ce que Relève garde, et pourquoi.">
      <div className="stack soft">
        <p style={{ margin: 0 }}>Relève sert à organiser le travail d'une équipe. Il garde uniquement ce qu'il faut pour cela : le nom et le poste de chaque personne, son identifiant de connexion (téléphone ou e-mail), ses horaires prévus, ses pointages à la badgeuse et les notifications envoyées.</p>
        <p style={{ margin: 0 }}>Les mots de passe sont enregistrés sous une forme chiffrée qui ne permet pas de les relire. Aucune donnée n'est vendue ni utilisée pour de la publicité.</p>
        <p style={{ margin: 0 }}>L'établissement qui utilise Relève est responsable des données de son équipe. Pour consulter, corriger ou supprimer vos informations, adressez-vous à votre responsable : il peut modifier ou retirer votre fiche à tout moment.</p>
        <p style={{ margin: 0 }}>Pour que les employés retrouvent leur lieu de travail, le nom, l'activité et la ville de chaque établissement inscrit apparaissent dans la recherche « Employé ou manager ». Rien d'autre n'y est visible, et personne n'entre dans une équipe sans l'accord du responsable.</p>
        <p style={{ margin: 0 }}>Les données d'un intérimaire restent visibles par l'établissement après la fin de sa mission, pour le suivi des heures ; son accès à l'appli se ferme le lendemain du dernier jour.</p>
      </div>
    </AuthShell>
  );
}
