// L'activité de l'établissement change ce que l'écran Effectif demande :
// un hôtel compte ses chambres, un restaurant ses couverts, un commerce ses clients.
export type Activity = {
  mode: 'rooms' | 'covers';
  unit: string;         // ce qu'on saisit chaque jour
  floor: string;        // l'équipe « de face »
  kitchen: string;      // l'équipe « de production »
  example: string;
  covers?: { unit: string; label: string; title: string }; // ce qu'on tape par service pour calculer l'effectif (restaurant, commerce)
};

export const ACTIVITIES = ['Hôtel', 'Restaurant', 'Brasserie', 'Café / Bar', 'Restauration rapide', 'Traiteur', 'Boulangerie', 'Commerce', 'Autre'];

export function activityOf(kind: string | null | undefined): Activity {
  const k = String(kind || '').toLowerCase();
  if (/h[ôo]tel|r[ée]sidence|camping|g[îi]te/.test(k))
    return { mode: 'rooms', unit: 'chambres', floor: 'Étages', kitchen: '', example: 'départs et recouches' };
  if (/restau|brasserie|caf[ée]|bar|traiteur|pizz|snack|fast|bistro/.test(k))
    return { mode: 'covers', unit: 'couverts', floor: 'serveurs (salle, bar)', kitchen: 'cuisiniers', example: 'couverts prévus',
      covers: { unit: 'couverts', label: 'couverts réservés', title: 'Réservations : ce qu’il faut de monde' } };
  return { mode: 'covers', unit: 'clients', floor: 'vendeurs', kitchen: 'préparation', example: 'clients prévus',
    covers: { unit: 'clients', label: 'clients attendus', title: 'Affluence : ce qu’il faut de monde' } };
}

export const splitPostes = (s: string | null | undefined) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

/** Les paliers d'un poste : « à partir de N couverts, il faut X personnes ». */
export type CoverRule = { poste: string; steps: { from: number; n: number }[] };

/** Combien de personnes d'après les paliers, pour un nombre de couverts (0 en dessous du premier palier). */
export function stepFor(rule: CoverRule | undefined, covers: number): number | null {
  if (!rule || !rule.steps.length) return null;
  let n = 0;
  for (const st of [...rule.steps].sort((a, b) => a.from - b.from)) if (covers >= st.from) n = st.n;
  return n;
}

/** Un exemple de paliers pour un restaurant (une brasserie d'environ 300 couverts au maximum). */
export const EXAMPLE_RULES: CoverRule[] = [
  { poste: 'Manager', steps: [{ from: 0, n: 1 }] },
  { poste: 'Serveur', steps: [{ from: 0, n: 2 }, { from: 80, n: 3 }, { from: 150, n: 4 }] },
  { poste: 'Runner', steps: [{ from: 0, n: 1 }, { from: 80, n: 2 }, { from: 180, n: 3 }, { from: 300, n: 4 }] },
  { poste: 'Bar', steps: [{ from: 0, n: 1 }, { from: 150, n: 2 }] },
  { poste: 'Chef de cuisine', steps: [{ from: 0, n: 1 }] },
  { poste: 'Cuisinier', steps: [{ from: 0, n: 3 }, { from: 90, n: 4 }, { from: 250, n: 5 }] },
  { poste: 'Plongeur', steps: [{ from: 0, n: 1 }] },
];

/** Nettoie des paliers reçus : postes uniques, paliers triés, sans doublon. */
export function cleanRules(v: unknown): { rules: CoverRule[]; error?: string } {
  const rules: CoverRule[] = [];
  for (const r of Array.isArray(v) ? v.slice(0, 40) : []) {
    const poste = String((r as any)?.poste ?? '').trim().slice(0, 40);
    if (!poste || rules.some((x) => x.poste.toLowerCase() === poste.toLowerCase())) continue;
    const steps: { from: number; n: number }[] = [];
    for (const st of Array.isArray((r as any)?.steps) ? (r as any).steps.slice(0, 12) : []) {
      const from = Math.round(Number(st?.from)), n = Math.round(Number(st?.n));
      if (!(from >= 0 && from <= 5000 && n >= 0 && n <= 50))
        return { rules: [], error: `Palier invalide pour « ${poste} » : un nombre entre 0 et 5000, et entre 0 et 50 personnes.` };
      const same = steps.find((x) => x.from === from);
      if (same) same.n = n; else steps.push({ from, n });
    }
    steps.sort((a, b) => a.from - b.from);
    if (steps.length) rules.push({ poste, steps });
  }
  return { rules };
}

/** Minimum par poste et par service, valable tous les jours : « Réception · Nuit · au moins 1 ». */
export type MinRule = { poste: string; service: string; n: number };

/** Garde les minimums valables : un poste, un service connu, de 1 à 50 personnes ; un seul par poste et par service. */
export function cleanMins(v: unknown, svcIds: string[]): MinRule[] {
  const out: MinRule[] = [];
  for (const x of Array.isArray(v) ? v : []) {
    const poste = String((x as any)?.poste ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const service = String((x as any)?.service ?? '');
    const n = Math.round(Number((x as any)?.n));
    if (!poste || !svcIds.includes(service) || !(n >= 1 && n <= 50)) continue;
    const same = out.find((r) => r.service === service && r.poste.toLowerCase() === poste.toLowerCase());
    if (same) same.n = n;
    else if (out.length < 60) out.push({ poste, service, n });
  }
  return out;
}
