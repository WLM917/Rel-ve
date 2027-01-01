// Les trois rôles de Relève, expliqués de la même façon partout dans l'appli.
export const ROLES = [
  {
    key: 'direction', title: 'Direction', who: 'Patron, directeur, gérant, et les accès RH ou comptabilité qu’il donne',
    does: "Inscrit l'établissement, voit toute l'équipe, gère les réglages et l'abonnement, nomme les managers et donne des accès limités (RH, comptabilité).",
  },
  {
    key: 'manager', title: 'Managers', who: 'Chef de cuisine, chef de salle, gouvernante, chef de réception…',
    does: "Ce sont des employés : ils ont leur planning et leur code badgeuse. En plus, ils gèrent le planning, les heures et les nouveaux de leur service.",
  },
  {
    key: 'employe', title: 'Employés', who: 'Serveurs, runners, cuisiniers, femmes de chambre, réceptionnistes…',
    does: 'Voient leur planning, badgent, sont prévenus de chaque changement et reçoivent les messages.',
  },
] as const;
