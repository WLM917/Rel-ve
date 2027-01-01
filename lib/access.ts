// Les accès de la direction. Utilisé côté serveur et côté navigateur.
//  - admin : administrateur du groupe, tous ses établissements, ajoute des établissements et des accès ;
//  - director : direction d'un établissement, tout dans cet établissement ;
//  - rh : équipe, dossiers, contrats, absences et congés ; le planning en lecture ;
//  - accountant : heures, clôture du mois, export paie, coûts ; le planning en lecture.
export type Access = 'admin' | 'director' | 'rh' | 'accountant';

export const ACCESSES: Access[] = ['admin', 'director', 'rh', 'accountant'];

export const ACCESS_LABEL: Record<Access, string> = {
  admin: 'Administrateur du groupe',
  director: "Direction de l'établissement",
  rh: 'Ressources humaines',
  accountant: 'Comptabilité',
};

export const ACCESS_SHORT: Record<Access, string> = { admin: 'Direction', director: 'Direction', rh: 'RH', accountant: 'Comptabilité' };

export const ACCESS_HELP: Record<Access, string> = {
  admin: 'Tous les établissements du groupe : planning, équipe, dossiers, heures, coûts, réglages ; ajoute des établissements et des accès.',
  director: 'Tout dans cet établissement : planning, équipe, dossiers, heures, coûts, réglages. Ne voit pas les autres établissements.',
  rh: 'Équipe, dossiers, contrats, absences et congés, heures. Voit le planning sans le modifier ; ne voit pas les coûts ni les réglages.',
  accountant: 'Heures, clôture du mois, export paie, coûts et rapports. Voit le planning sans le modifier ; pas les dossiers des salariés.',
};

export const asAccess = (v: unknown): Access => (ACCESSES.includes(v as Access) ? (v as Access) : 'admin');

/** Ce que chaque accès peut faire. */
export const can = {
  plan: (a: Access | null) => a === null || a === 'admin' || a === 'director',
  team: (a: Access | null) => a === null || a !== 'accountant',
  dossiers: (a: Access | null) => a === 'admin' || a === 'director' || a === 'rh',
  costs: (a: Access | null) => a === 'admin' || a === 'director' || a === 'accountant',
  pay: (a: Access | null) => a !== null,
  close: (a: Access | null) => a === 'admin' || a === 'director' || a === 'accountant',
  reopen: (a: Access | null) => a === 'admin' || a === 'director',
  settings: (a: Access | null) => a === 'admin' || a === 'director',
};
