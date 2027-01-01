import Link from 'next/link';
import { accessOf, currentUser } from '@/lib/auth';
import { HelpReport, MyTickets } from '@/components/Help';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Relève · Aide', description: 'Guides pas à pas pour la direction, les managers, les salariés, la RH et la comptabilité, et un formulaire pour signaler un problème.' };

type Guide = { id: string; title: string; who: string; items: [string, string][] };

const GUIDES: Guide[] = [
  {
    id: 'direction', title: 'Direction', who: 'Directeur, gérant, administrateur du groupe',
    items: [
      ['Faire le planning de la semaine', 'Planning → touchez une case (une personne, un jour) → choisissez un horaire type ou « Autre horaire ». Les cases entourées en orange ne sont pas encore visibles par l’équipe : touchez « Publier » quand c’est prêt. Chacun est prévenu sur son téléphone.'],
      ['Savoir qui a vu le planning', 'Après la publication, « 5 sur 9 ont vu le planning » s’affiche en haut du Planning. « Relancer » envoie un rappel à ceux qui ne l’ont pas ouvert.'],
      ['Compléter automatiquement', 'Réglez d’abord Effectif (chambres, couverts ou minimums par poste). Planning → « Compléter automatiquement » : Relève propose des personnes libres, reposées, disponibles et dans leurs heures, et dit pourquoi pour chacune. Pour ce qui reste sans solution, il dit ce qui bloque. Rien n’est publié sans vous.'],
      ['Remplacer quelqu’un au dernier moment', 'Planning → touchez l’horaire de la personne absente → « Trouver un remplaçant ». Relève liste les personnes du poste (et celles qui savent le tenir) libres ce jour-là, avec la raison pour les autres. Cochez et « Prévenir » : elles répondent dans leur appli ; ou « Mettre à sa place » directement après un appel. L’horaire est publié et les deux personnes sont prévenues.'],
      ['Répartir les chambres (hôtel)', 'Chambres → une seule fois, tapez les numéros (101-120, 201-220…) et mettez les suites en difficulté 2. Chaque matin : « Départs et recouches du jour » (collez les numéros depuis le rapport de votre logiciel hôtelier, le reste du texte est ignoré), puis « Répartir automatiquement ». Chacun reçoit une part selon son temps de service, par étage, et voit ses chambres sur son téléphone. Vous suivez en direct : faites, en cours, bloquées ; touchez une chambre pour la contrôler ou la donner à quelqu’un d’autre.'],
      ['Cahier de consignes', 'Consignes → « Nouvelle consigne » : pour quel service (Réception, Étages, Maintenance, Toute l’équipe…), un responsable et une date si besoin. « Urgent » prévient tout le service sur son téléphone. Chacun la voit sur son accueil, la prend en charge, répond et la marque terminée : vous êtes prévenu. Rien ne se perd entre le matin, le soir et la nuit.'],
      ['Publier une mission d’extra', 'Planning → « Publier une mission d’extra » : jour, horaire, poste. Les personnes libres sont prévenues ; vous choisissez parmi celles qui se proposent.'],
      ['Ajouter l’équipe', 'Équipe → « Ajouter une personne », ou envoyez le lien d’équipe : chacun remplit sa fiche. Vous pouvez aussi importer un planning Excel, CSV ou PDF depuis le Planning.'],
      ['Compétences', 'Équipe → Modifier une fiche → « Sait aussi tenir » : par exemple une femme de chambre qui peut remplacer la gouvernante. Le planning automatique, les missions, les échanges et les remplacements en tiennent compte.'],
      ['Heures et badgeuse', 'Réglages → La badgeuse : ouvrez le lien sur une tablette à l’entrée. Chacun pointe avec son code à 4 chiffres. Heures → vérifiez les retards et oublis, puis « Valider ».'],
      ['Clôturer le mois', 'Heures → Clôture du mois : Relève vérifie les départs non badgés, les horaires sans pointage, les heures anormales, les demandes sans réponse, les heures non validées et les changements pas publiés. Une fois clôturé, le mois ne change plus. Pour corriger, « Rouvrir » avec un motif : il reste dans l’historique.'],
      ['Rapports et export paie', 'Heures → Rapports : heures par salarié, par poste, heures sup, absences, effectifs, étages, historique. Export en Excel, CSV ou impression PDF. « Export paie du mois » prépare le fichier pour le comptable.'],
      ['Envoyer la paie à Silae', 'Heures → Export vers Silae. Une seule fois : les codes de votre dossier Silae (donnés par votre gestionnaire de paie) et le matricule de chaque salarié. Ensuite, chaque mois : « Télécharger le fichier Silae », puis dans Silae : Traitement du mois → Import de données variables → « Import SILAE ». Relève dit avant qui n’a pas de matricule et quel élément n’a pas de code.'],
      ['Brancher vos propres outils (API)', 'Réglages → API et intégrations : créez une clé avec les droits utiles (lire le planning, lire les heures, envoyer l’activité), pour votre tableau de bord de groupe, votre logiciel de paie ou l’envoi des chambres depuis votre logiciel hôtelier. Vous ne donnez aucun de vos accès, et la clé se révoque à tout moment. Documentation : releveplanning.com/api-docs.'],
      ['Plusieurs établissements', 'Réglages → Mes établissements → ajouter. Passez de l’un à l’autre en haut à droite. Pilotage → « Vos établissements » compare effectif, heures, masse salariale, heures sup et absences.'],
      ['Donner un accès à la RH, à la comptabilité ou à un directeur', 'Équipe → Direction → « Donner un accès » : choisissez le type d’accès, copiez le lien et envoyez-le. Le lien est valable 7 jours et ne sert qu’une fois ; tant qu’il n’a pas servi, « Annuler l’invitation » le rend inutilisable. La RH voit l’équipe et les dossiers sans modifier le planning ; la comptabilité voit les heures, la clôture et les coûts, pas les dossiers.'],
      ['Sécuriser le compte', 'Réglages → Sécurité : activez la double authentification (un code à 6 chiffres en plus du mot de passe) et gardez vos 10 codes de secours hors du téléphone. « Télécharger toutes nos données » donne un fichier .zip chiffré avec le mot de passe que vous choisissez (à ouvrir avec 7-Zip, Keka ou The Unarchiver).'],
    ],
  },
  {
    id: 'manager', title: 'Manager d’équipe', who: 'Gouvernante, chef de réception, chef de cuisine, maître d’hôtel…',
    items: [
      ['Ce que vous voyez', 'Les personnes des postes que la direction vous a confiés (ou toute l’équipe). Vous gardez votre propre planning : « Mon planning » en haut à droite.'],
      ['Faire et publier le planning', 'Comme la direction : Planning → touchez une case → horaire → « Publier ».'],
      ['Absences, échanges, remplacements', 'Les demandes de votre équipe arrivent en haut du Planning : acceptez ou refusez. Pour une absence de dernière minute : touchez l’horaire → « Trouver un remplaçant ».'],
      ['Heures', 'Heures → vérifiez les retards et les oublis de badge, puis validez la semaine.'],
      ['Gouvernante : les chambres du jour', 'Chambres → entrez les départs et recouches, choisissez qui fait les chambres, « Répartir automatiquement ». Une femme de chambre signale une chambre bloquée (client présent, ne pas déranger, problème technique) : vous êtes prévenue tout de suite. Touchez une chambre faite → « Contrôlée », ou « À refaire ».'],
      ['Transmettre une consigne', 'Consignes → « Nouvelle consigne ». Pour les équipes du soir et de la nuit, c’est le cahier de transmission : elles la voient en arrivant sur leur accueil.'],
    ],
  },
  {
    id: 'salarie', title: 'Salarié', who: 'Tout le monde dans l’équipe',
    items: [
      ['Voir mon planning', 'Ouvrez Relève : Accueil montre aujourd’hui et le prochain service, Planning la semaine. Sans réseau, le dernier planning ouvert reste affiché (14 jours au plus). Il est effacé du téléphone quand vous vous déconnectez ou quand quelqu’un d’autre se connecte dessus.'],
      ['Être prévenu', 'Profil → « Activer les notifications ». Sur iPhone : d’abord Partager → « Sur l’écran d’accueil », puis ouvrez Relève depuis l’écran d’accueil.'],
      ['Mes chambres (femme ou valet de chambre)', 'Accueil → « Mes chambres aujourd’hui » : la liste dans l’ordre des étages. Touchez « Faite » après chaque chambre. « Bloquée » si vous ne pouvez pas entrer (client présent, ne pas déranger…) : la gouvernante est prévenue.'],
      ['Les consignes', 'Accueil → Consignes : ce que les autres équipes vous transmettent. « Je m’en occupe », répondez, puis « Terminée ». Vous pouvez aussi en laisser une (« Laisser une consigne »).'],
      ['Pointer', 'Sur la tablette de la badgeuse, tapez votre code à 4 chiffres (Profil le rappelle) : arrivée, pause, départ.'],
      ['Demander une absence', 'Planning → « Demander une absence » : congés, RTT, arrêt maladie… Votre responsable répond dans l’appli.'],
      ['Dire quand je ne peux pas travailler', 'Planning → Mes disponibilités : un jour précis ou chaque semaine, toute la journée ou des heures.'],
      ['Échanger un horaire', 'Planning → sous un horaire, « Proposer à un collègue ». Un collègue le prend, votre responsable valide.'],
      ['Missions et remplacements', 'Quand on cherche quelqu’un (extra ou remplacement urgent), vous recevez une notification : Planning → « Je suis disponible ». Le responsable choisit et vous confirme.'],
      ['Mon dossier et mon contrat', 'Profil → Mon dossier : documents, contrat à lire et signer.'],
    ],
  },
  {
    id: 'rh', title: 'RH et comptabilité', who: 'Accès donnés par la direction',
    items: [
      ['Ressources humaines', 'Équipe : fiches, dossiers, contrats, documents, soldes de congés. Planning : absences à accepter ou marquer ; le reste en lecture. Heures : consultation et rapports.'],
      ['Comptabilité', 'Heures : pointages, validation, clôture du mois, export paie, rapports. Pilotage : coûts et comparaison des établissements. Planning en lecture ; pas d’accès aux dossiers des salariés.'],
    ],
  },
];

const FAQ: [string, string][] = [
  ['J’ai oublié mon mot de passe', 'Employé ou manager : demandez un nouveau lien à votre responsable (Équipe → Nouveau lien). Direction, RH, comptabilité : un autre compte de la direction peut vous envoyer un nouveau lien (Équipe → Direction). Sinon, signalez-le ci-dessous.'],
  ['J’ai perdu le téléphone de la double authentification', 'Connectez-vous avec un de vos codes de secours (chacun sert une fois), puis réactivez la double authentification avec votre nouveau téléphone. Plus de codes : un autre compte de la direction peut la désactiver pour vous (Équipe → Direction), avec son propre mot de passe, après avoir vérifié que c’est bien vous ; vous êtes prévenu. Seul compte de la direction : signalez-le ci-dessous, le support vérifiera votre identité avant toute action.'],
  ['« Trop d’essais ratés, attendez… »', 'Après 5 mots de passe ou codes faux en moins d’une heure, Relève fait attendre 30 secondes, puis 1, 5 et 15 minutes : c’est ce qui empêche un robot d’essayer des milliers de mots de passe. Le compte n’est jamais bloqué pour de bon, et son propriétaire est prévenu sur son téléphone.'],
  ['Les notifications n’arrivent pas', 'Vérifiez Profil → notifications activées. Sur iPhone, Relève doit être ouvert depuis l’écran d’accueil (iOS 16.4 ou plus récent).'],
  ['Comment récupérer nos données ?', 'Réglages → Sécurité → « Télécharger toutes nos données » (direction de l’établissement) : un fichier .zip chiffré avec l’équipe, le planning, les pointages, les absences, les contrats, les documents et l’historique de cet établissement seulement, lisible dans Excel une fois ouvert avec le mot de passe choisi.'],
  ['Qui voit quoi ?', 'Chaque salarié voit seulement son planning publié, ses heures et son dossier. Un manager voit les postes qui lui sont confiés. La direction voit tout son établissement ; un administrateur voit tous ses établissements. Chaque ouverture d’un dossier salarié est notée.'],
];

export default async function Page() {
  const u = await currentUser().catch(() => null);
  const acc = u ? accessOf(u) : null;
  const mine = !u ? null : u.role === 'employee' ? (u.is_lead ? 'manager' : 'salarie') : acc === 'rh' || acc === 'accountant' ? 'rh' : 'direction';
  const order = mine ? [...GUIDES.filter((g) => g.id === mine), ...GUIDES.filter((g) => g.id !== mine)] : GUIDES;
  const back = !u ? '/' : u.role === 'manager' || u.is_lead ? '/gestion' : '/espace';
  return (
    <main className="wrap" style={{ paddingTop: 28, paddingBottom: 60, maxWidth: 860 }}>
      <div className="stack" style={{ gap: 20 }}>
        <Link href={back} className="mute small">← Retour à Relève</Link>
        <div className="stack" style={{ gap: 6 }}>
          <h1>Aide</h1>
          <p className="soft" style={{ margin: 0 }}>Des réponses pas à pas, selon ce que vous faites dans Relève. Un problème ? Signalez-le en bas de la page : vous suivez la réponse ici.</p>
        </div>
        <nav className="chips" aria-label="Guides">
          {order.map((g) => <a key={g.id} className="chip" href={`#${g.id}`}>{g.title}</a>)}
          <a className="chip" href="#faq">Questions fréquentes</a>
          <a className="chip" href="#signaler">Signaler un problème</a>
        </nav>
        {order.map((g, gi) => (
          <section key={g.id} id={g.id} className="stack" style={{ gap: 10, scrollMarginTop: 16 }}>
            <div>
              <h2 style={{ font: '400 28px var(--title)', color: 'var(--gold2)', margin: 0 }}>{g.title}{mine === g.id ? <span className="pill gold" style={{ marginLeft: 10, verticalAlign: 'middle' }}>Vous</span> : null}</h2>
              <div className="mute small">{g.who}</div>
            </div>
            <div className="card stack" style={{ gap: 0, padding: '4px 18px' }}>
              {g.items.map(([t, body], i) => (
                <details key={t} open={gi === 0 && i === 0 && !!mine} style={{ padding: '12px 0', borderTop: i ? '1px solid var(--line)' : 0 }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{t}</summary>
                  <p className="soft" style={{ margin: '8px 0 0' }}>{body}</p>
                </details>
              ))}
            </div>
          </section>
        ))}
        <section id="faq" className="stack" style={{ gap: 10, scrollMarginTop: 16 }}>
          <h2 style={{ font: '400 28px var(--title)', color: 'var(--gold2)', margin: 0 }}>Questions fréquentes</h2>
          <div className="card stack" style={{ gap: 0, padding: '4px 18px' }}>
            {FAQ.map(([t, body], i) => (
              <details key={t} style={{ padding: '12px 0', borderTop: i ? '1px solid var(--line)' : 0 }}>
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{t}</summary>
                <p className="soft" style={{ margin: '8px 0 0' }}>{body}</p>
              </details>
            ))}
          </div>
          <div className="mute small">Voir aussi : <Link href="/regles">les règles du temps de travail</Link> · <Link href="/confidentialite">confidentialité</Link>.</div>
        </section>
        <section id="signaler" className="stack" style={{ gap: 10, scrollMarginTop: 16 }}>
          <h2 style={{ font: '400 28px var(--title)', color: 'var(--gold2)', margin: 0 }}>Signaler un problème</h2>
          <HelpReport signedIn={!!u} />
          {u && <MyTickets />}
        </section>
      </div>
    </main>
  );
}
