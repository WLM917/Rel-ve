// Formules d'abonnement : un prix par établissement et par mois, selon la taille de l'équipe.
// Pour changer un prix ou une tranche, il suffit de modifier ce tableau.
export const TRIAL_DAYS = 30;

// Phase de test : on choisit sa formule, mais toutes sont gratuites et rien ne se paie
// (pas de prix affiché, pas de paiement). Pour remettre les prix plus tard : passer à false.
export const FREE_PHASE = true;

export type Plan = { id: string; name: string; max: number | null; price: number | null; pitch: string };

export const PLANS: Plan[] = [
  { id: 'essentiel', name: 'Essentiel', max: 10, price: 29, pitch: 'Le petit restaurant ou hôtel' },
  { id: 'equipe', name: 'Équipe', max: 30, price: 59, pitch: 'La brasserie, l’hôtel de 40 à 80 chambres' },
  { id: 'grand', name: 'Grand établissement', max: 80, price: 99, pitch: 'Le grand hôtel, la grande salle' },
  { id: 'devis', name: 'Sur mesure', max: null, price: null, pitch: 'Plus de 80 personnes ou plusieurs adresses' },
];

export const INCLUDED = [
  'Planning sur le téléphone de chaque employé',
  'Notifications et « vu » à chaque changement',
  'Badgeuse sur tablette et heures comptées',
  'Messagerie d’équipe',
  'Effectif et intérimaires',
];

export const planById = (id: unknown) => PLANS.find((p) => p.id === id) || null;

export function planFor(people: number): Plan {
  return PLANS.find((p) => p.max === null || people <= p.max)!;
}

export function rangeLabel(p: Plan) {
  const i = PLANS.indexOf(p);
  const from = i === 0 ? 1 : (PLANS[i - 1].max || 0) + 1;
  if (p.max === null) return `Plus de ${from - 1} personnes`;
  return i === 0 ? `Jusqu'à ${p.max} personnes` : `De ${from} à ${p.max} personnes`;
}
