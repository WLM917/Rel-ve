// Modèles de contrats de travail pré-remplis. Ce sont des modèles indicatifs : la direction relit et modifie
// le texte avant de l'envoyer, et le fait valider par son comptable ou un avocat.

export type ContractKind = 'cdi' | 'cdd' | 'extra' | 'saisonnier';
export const CONTRACT_KINDS: Record<ContractKind, string> = {
  cdi: 'CDI (contrat à durée indéterminée)',
  cdd: 'CDD (contrat à durée déterminée)',
  extra: 'Extra (CDD d’usage)',
  saisonnier: 'Contrat saisonnier',
};

export type ContractFields = {
  poste: string; start: string; end?: string; weeklyHours: number; hourly?: string; trial?: string;
  motif?: string; place?: string; schedule?: string;
};
type Legal = { company?: string; siret?: string; address?: string; naf?: string; retraite?: string; prevoyance?: string; signer?: string };

const fr = (d?: string) => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '[date]');
const or = (v: string | undefined | null, ph: string) => (v && String(v).trim() ? String(v).trim() : `[${ph}]`);
const num = (n: number) => String(n).replace('.', ',');

export function contractTitle(kind: ContractKind, name: string) {
  return `${CONTRACT_KINDS[kind].split(' (')[0]} — ${name}`;
}

export function buildContract(kind: ContractKind, f: ContractFields, person: { name: string }, org: { name: string; city?: string; convention: string }, legal: Legal) {
  const hcr = org.convention !== 'code';
  const company = or(legal.company, 'Raison sociale de l’entreprise');
  const partial = f.weeklyHours < 35;
  const L: string[] = [];
  const art = (() => { let n = 0; return (t: string) => `\nArticle ${++n} – ${t}`; })();

  L.push({ cdi: 'CONTRAT DE TRAVAIL À DURÉE INDÉTERMINÉE', cdd: 'CONTRAT DE TRAVAIL À DURÉE DÉTERMINÉE', extra: 'CONTRAT DE TRAVAIL À DURÉE DÉTERMINÉE D’USAGE (EXTRA)', saisonnier: 'CONTRAT DE TRAVAIL SAISONNIER' }[kind] + (partial ? ' À TEMPS PARTIEL' : ''));
  L.push('');
  L.push('Entre les soussignés :');
  L.push(`${company}, SIRET ${or(legal.siret, 'n° SIRET')}, code NAF ${or(legal.naf, 'code NAF')}, dont le siège est situé ${or(legal.address, 'adresse')}, représentée par ${or(legal.signer, 'nom et fonction du signataire')}, ci-après « l’employeur »,`);
  L.push('');
  L.push(`Et ${person.name}, demeurant [adresse du salarié], né(e) le [date de naissance] à [lieu de naissance], n° de sécurité sociale [à compléter], ci-après « le salarié ».`);
  L.push('');
  L.push('Il a été convenu ce qui suit.');

  L.push(art('Engagement'));
  if (kind === 'cdi') L.push(`Le salarié est engagé à compter du ${fr(f.start)} pour une durée indéterminée, sous réserve des résultats de la visite d’information et de prévention.`);
  if (kind === 'cdd') L.push(`Le salarié est engagé pour une durée déterminée du ${fr(f.start)} au ${fr(f.end)} inclus.\nMotif du recours au contrat à durée déterminée : ${or(f.motif, 'motif précis obligatoire, par exemple remplacement de M./Mme X absent(e), ou accroissement temporaire d’activité')}.`);
  if (kind === 'extra') L.push(`Le salarié est engagé en qualité d’extra pour la ou les journées suivantes : ${or(f.schedule, 'dates et horaires de la mission')}, à compter du ${fr(f.start)}${f.end ? ` et jusqu’au ${fr(f.end)}` : ''}.\nLe recours à ce contrat se fonde sur le fait que, dans le secteur des hôtels, cafés et restaurants, il est d’usage constant de ne pas recourir au contrat à durée indéterminée pour ce type d’emploi, par nature temporaire.`);
  if (kind === 'saisonnier') L.push(`Le salarié est engagé pour la saison ${or(f.motif, 'été / hiver 20XX')}, du ${fr(f.start)} au ${fr(f.end)} inclus.`);
  L.push('La déclaration préalable à l’embauche a été effectuée auprès de l’URSSAF.');

  L.push(art('Fonctions'));
  L.push(`Le salarié occupe le poste de ${or(f.poste, 'poste')}, au niveau [niveau] échelon [échelon] de la grille de classification${hcr ? ' de la convention collective HCR' : ''}. Il exerce ses fonctions sous l’autorité de la direction ou de toute personne qu’elle désignera.`);

  if (f.trial && f.trial.trim()) {
    L.push(art('Période d’essai'));
    L.push(`Le contrat comporte une période d’essai de ${f.trial.trim()}, pendant laquelle chacune des parties peut y mettre fin dans les conditions prévues par la loi et la convention collective.`);
  }

  L.push(art('Durée du travail'));
  L.push(`La durée de travail est fixée à ${num(f.weeklyHours)} heures par semaine.${partial ? '\nRépartition de la durée du travail entre les jours de la semaine : [à préciser, obligatoire pour un temps partiel]. Le salarié pourra effectuer des heures complémentaires dans les limites prévues par la loi et l’accord applicable.' : ''}\nLes horaires sont communiqués par le planning, transmis au salarié par l’application Relève. Les heures supplémentaires éventuelles sont rémunérées selon les majorations prévues ${hcr ? 'par la convention collective HCR' : 'par le Code du travail'}.`);

  L.push(art('Rémunération'));
  const monthH = Math.round((f.weeklyHours * 52 / 12) * 100) / 100;
  const rate = Number(String(f.hourly || '').replace(',', '.'));
  const money = (n: number) => n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  L.push(`Le salarié percevra un salaire brut de ${rate > 0 ? `${money(rate)} € de l’heure, soit un salaire mensuel brut de base de ${money(Math.round(rate * monthH * 100) / 100)} € pour ${money(monthH)} heures par mois (${num(f.weeklyHours)} h × 52 semaines ÷ 12)` : '[montant] € brut de l’heure'}.${hcr ? '\nLes avantages en nature nourriture sont attribués dans les conditions prévues par la convention collective HCR.' : ''}`);

  L.push(art('Lieu de travail'));
  L.push(`Le salarié exercera ses fonctions à ${f.place && f.place.trim() ? f.place.trim() : `l’établissement ${org.name}${org.city ? ` (${org.city})` : ''}`}.`);

  L.push(art('Congés payés'));
  L.push(kind === 'extra' || kind === 'cdd' || kind === 'saisonnier'
    ? 'Le salarié a droit à des congés payés dans les conditions légales ; à défaut de prise effective, une indemnité compensatrice de congés payés lui sera versée en fin de contrat.'
    : 'Le salarié bénéficie des congés payés dans les conditions prévues par la loi et la convention collective.');

  if (kind === 'cdd') {
    L.push(art('Fin du contrat'));
    L.push('Le contrat prendra fin à la date prévue ci-dessus. Le salarié percevra, le cas échéant, l’indemnité de fin de contrat dans les conditions prévues par la loi.');
  }

  L.push(art('Convention collective et organismes'));
  L.push(`${hcr ? 'Le contrat est régi par la convention collective nationale des hôtels, cafés, restaurants du 30 avril 1997 (IDCC 1979), consultable sur le lieu de travail.' : 'Le contrat est régi par le Code du travail et, le cas échéant, par la convention collective applicable à l’entreprise : [à préciser].'}\nCaisse de retraite complémentaire : ${or(legal.retraite, 'nom et adresse')}.\nOrganisme de prévoyance : ${or(legal.prevoyance, 'nom et adresse')}.`);

  L.push(art('Obligations du salarié'));
  L.push('Le salarié s’engage à respecter le règlement intérieur, les consignes d’hygiène et de sécurité, à pointer ses heures de travail et ses pauses avec la badgeuse, et à informer l’employeur sans délai de toute absence.');

  L.push('');
  L.push(`Fait à ${org.city || '[ville]'}, en deux exemplaires originaux, signés électroniquement dans l’application Relève.`);
  return L.join('\n');
}

export const ONBOARDING: { key: string; label: string; doc?: string; manual?: boolean }[] = [
  { key: 'dpae', label: 'DPAE envoyée à l’URSSAF' },
  { key: 'contrat', label: 'Contrat de travail signé' },
  { key: 'registre', label: 'Inscrit au registre unique du personnel', manual: true },
  { key: 'identite', label: 'Pièce d’identité (et titre de séjour si nécessaire)', doc: 'identite' },
  { key: 'rib', label: 'RIB pour le salaire', doc: 'rib' },
  { key: 'secu', label: 'Attestation de sécurité sociale (carte Vitale)', doc: 'secu' },
  { key: 'mutuelle', label: 'Mutuelle d’entreprise proposée', manual: true },
  { key: 'vip', label: 'Visite d’information et de prévention (médecine du travail) demandée', manual: true },
];

export const DOC_KINDS: Record<string, string> = {
  contrat: 'Contrat ou avenant',
  identite: 'Pièce d’identité / titre de séjour',
  rib: 'RIB',
  secu: 'Attestation de sécurité sociale',
  diplome: 'Diplôme, permis, certificat',
  medical: 'Avis de la médecine du travail',
  paie: 'Fiche de paie',
  autre: 'Autre document',
};
// Ce que l'employé peut déposer lui-même depuis son appli.
export const EMPLOYEE_DOC_KINDS = ['identite', 'rib', 'secu', 'diplome', 'autre'];
