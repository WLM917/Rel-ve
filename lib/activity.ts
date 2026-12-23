// L'activité de l'établissement change ce que l'écran Effectif demande :
// un hôtel compte ses chambres, un restaurant ses couverts, un commerce ses clients.
export type Activity = {
  mode: 'rooms' | 'covers';
  unit: string;         // ce qu'on saisit chaque jour
  floor: string;        // l'équipe « de face »
  kitchen: string;      // l'équipe « de production »
  example: string;
};

export const ACTIVITIES = ['Hôtel', 'Restaurant', 'Brasserie', 'Café / Bar', 'Restauration rapide', 'Traiteur', 'Boulangerie', 'Commerce', 'Autre'];

export function activityOf(kind: string | null | undefined): Activity {
  const k = String(kind || '').toLowerCase();
  if (/h[ôo]tel|r[ée]sidence|camping|g[îi]te/.test(k))
    return { mode: 'rooms', unit: 'chambres', floor: 'Étages', kitchen: '', example: 'départs et recouches' };
  if (/restau|brasserie|caf[ée]|bar|traiteur|pizz|snack|fast|bistro/.test(k))
    return { mode: 'covers', unit: 'couverts', floor: 'serveurs (salle, bar)', kitchen: 'cuisiniers', example: 'couverts prévus' };
  return { mode: 'covers', unit: 'clients', floor: 'vendeurs', kitchen: 'préparation', example: 'clients prévus' };
}

export const splitPostes = (s: string | null | undefined) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
