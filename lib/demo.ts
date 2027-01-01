import { hashPassword, newToken } from './auth';
import { buildContract, contractTitle } from './contracts';
import { tx } from './db';
import { ensureDefaults } from './messages';
import { UserError } from './http';
import { addDays, DEFAULT_PRESETS, mondayOf, shiftMinutes, shortDay, today, weekLabel } from './util';
import { distribute } from './rooms';

export type DemoKind = 'hotel' | 'restaurant';

// Une personne de l'établissement inventé : [nom, poste, contrat, semaine type, code badgeuse]
type Person = [string, string, 'salarie' | 'interim', string, string];
type Cfg = {
  org: string; kind: string; team: Person[]; shifts: Record<string, Shift | Shift[]>;
  services?: { id: string; label: string; start: string; end: string }[];
  mins?: { poste: string; service: string; n: number }[];
  newcomer: { name: string; inDays: number | 'next-monday' };
  // Une demande d'absence envoyée depuis l'appli, en attente de réponse (jours comptés à partir du lundi suivant).
  askAbsence?: { who: string; code: string; from: number; days: number; note: string };
  lastWeek: Record<string, string>; seen: string[]; leads: Record<string, string[]>; cost: Record<string, number>;
  partTime: Record<string, number>; minor?: string; ca: number[]; ratio: number;
  // Cahier de consignes : [service, titre, détails, auteur, urgent, terminée, réponse (auteur, texte)].
  notes?: [string, string, string, string, boolean, boolean, [string, string] | null][];
  // Compétences : d'autres postes que la personne sait tenir.
  skills?: Record<string, string[]>;
  // Un second établissement du même groupe, pour comparer (Pilotage) : [nom, poste, semaine type, coût horaire].
  sister?: { org: string; city: string; team: [string, string, string, number][]; ca: number[]; rooms?: number[][] };
  occupancy: (c: any, org: string, mon: string) => Promise<void>;
  unpublished: { who: string; day: number; to: [string, string, string] } | null;
  messages: (say: Say, x: Ctx) => Promise<void>;
};
type Shift = [string, string, string]; // libellé, début, fin
const shiftsOf = (cfg: Cfg, ch: string): Shift[] => { const x = cfg.shifts[ch]; return !x ? [] : Array.isArray(x[0]) ? (x as Shift[]) : [x as Shift]; };
type Say = (conv: string, who: string, body: string, ago: string) => Promise<any>;
type Ctx = { c: any; org: string; manager: string; ids: Record<string, string>; group: (name: string, members: string[]) => Promise<string>; conv: (name: string) => Promise<string>; read: (conv: string, who: string, ago: string) => Promise<any> };

// Hôtel inventé de 10 personnes : réception jour et nuit, étages le matin, un chef au restaurant.
// La réception est tenue à chaque service ; vendredi, les chambres demanderaient une personne de plus aux étages.
const HOTEL: Cfg = {
  org: 'Hôtel Sérénade', kind: 'Hôtel',
  team: [
    ['Inès Morel', 'Réception', 'salarie', 'MMMRRMM', '2580'],
    ['Chloé Martin', 'Réception', 'salarie', 'SRRMMSS', '4826'],
    ['Mehdi Saïdi', 'Réception', 'salarie', 'MSSSSRR', '9137'],
    ['Hugo Perrin', 'Réception', 'salarie', 'NNNRRNN', '3141'],
    ['Samir Belaïd', 'Réception', 'salarie', 'RRRNNRR', '5862'],
    ['Awa Diallo', 'Étages', 'salarie', 'MMRMMMR', '5719'],
    ['Léa Fontaine', 'Étages', 'salarie', 'RMMMRMM', '6093'],
    ['Fatou Camara', 'Étages', 'interim', 'MRMRMMM', '7350'],
    ['Nora Petit', 'Étages', 'salarie', 'RRRRRRR', '2204'],
    ['Thomas Girard', 'Chef de cuisine', 'salarie', 'SSRSSSR', '8462'],
  ],
  shifts: { M: ['Matin', '07:00', '14:30'], S: ['Soir', '14:30', '22:00'], N: ['Nuit', '22:00', '05:30'], J: ['Journée', '10:00', '18:00'] },
  lastWeek: {},
  newcomer: { name: 'Nora Petit', inDays: 'next-monday' },
  askAbsence: { who: 'Chloé Martin', code: 'CP', from: 0, days: 3, note: 'Mariage de ma sœur à Lyon.' },
  // La réception est toujours tenue : au moins une personne à chaque service.
  mins: [{ poste: 'Réception', service: 'matin', n: 1 }, { poste: 'Réception', service: 'soir', n: 1 }, { poste: 'Réception', service: 'nuit', n: 1 }],
  seen: ['Hugo Perrin', 'Chloé Martin', 'Mehdi Saïdi', 'Awa Diallo', 'Thomas Girard'],
  leads: { 'Awa Diallo': ['Étages'] },
  cost: { 'Inès Morel': 17.5, 'Chloé Martin': 16.8, 'Mehdi Saïdi': 17.9, 'Hugo Perrin': 18.4, 'Samir Belaïd': 18.6, 'Awa Diallo': 21, 'Léa Fontaine': 16.2, 'Fatou Camara': 24, 'Nora Petit': 16.2, 'Thomas Girard': 28.5 },
  partTime: { 'Samir Belaïd': 15 },
  skills: { 'Léa Fontaine': ['Réception'], 'Mehdi Saïdi': ['Étages'] },
  notes: [
    ['Étages', 'Chambre 204 : fuite sous le lavabo, ne pas la louer avant réparation', 'Le client a été changé de chambre (vers la 208).', 'Chloé Martin', true, false, ['Awa Diallo', 'Technicien appelé, il passe demain à 9 h.']],
    ['Réception', 'Chambre 305 : client fidèle, réveil à 6 h 30 et taxi à 7 h', 'Taxi réservé chez G7, confirmation n° 4471.', 'Hugo Perrin', false, false, null],
    ['Toute l’équipe', 'Inventaire du linge vendredi à 15 h', '20 minutes, lingerie du sous-sol.', 'Karim Benali', false, false, null],
    ['Direction', 'Facture de la blanchisserie à vérifier (draps en plus)', '', 'Awa Diallo', false, true, ['Karim Benali', 'Vérifiée, c’était bien 40 draps de plus pour le groupe.']],
  ],
  sister: {
    org: 'Hôtel Sérénade Opéra', city: 'Paris',
    team: [['Lina Barbier', 'Réception', 'MMRRMMS', 17.4], ['Omar Haddou', 'Réception', 'SSMMRRM', 17.9], ['Rose Lambert', 'Réception', 'NNRRNNN', 18.6],
      ['Maria Costa', 'Étages', 'MMMRRMM', 16.3], ['Aïcha Keita', 'Étages', 'RMMMMRM', 16.3], ['Sofia Nunes', 'Étages', 'MRRMMMM', 16.5]],
    ca: [1300, 1250, 1400, 1380, 1900, 2300, 1700], rooms: [[6, 10], [5, 11], [7, 9], [6, 12], [14, 12], [16, 14], [10, 6]],
  },
  ca: [1650, 1480, 1720, 1560, 2350, 2900, 2100], ratio: 30,
  occupancy: async (c, org, mon) => {
    const OCC = [[8, 14], [6, 16], [9, 12], [7, 15], [18, 16], [22, 20], [13, 8]];
    for (let i = 0; i < 7; i++)
      await c.query('insert into occupancy(org_id, day, departs, recouches) values ($1, $2, $3, $4)', [org, addDays(mon, i), OCC[i][0], OCC[i][1]]);
  },
  // Brouillon pas encore publié : Samir ajouté mercredi soir à la réception de nuit, en renfort.
  unpublished: { who: 'Samir Belaïd', day: 2, to: ['Nuit', '22:00', '05:30'] },
  messages: async (say, { manager, ids, group, conv }) => {
    const annonces = await conv('Annonces'), equipe = await conv("Toute l'équipe");
    const etages = await group('Étages', [manager, ids['Awa Diallo'], ids['Léa Fontaine'], ids['Fatou Camara']]);
    await say(annonces, manager, "Bonjour à tous ! Réunion d'équipe jeudi à 15 h en salle du petit-déjeuner. 20 minutes maximum, merci d'être là.", '3 hours');
    await say(equipe, ids['Inès Morel'], "Quelqu'un peut me remplacer samedi matin ? J'ai un empêchement.", '2 hours');
    await say(equipe, ids['Mehdi Saïdi'], 'Moi je peux, je suis en repos samedi.', '1 hour 50 minutes');
    await say(equipe, ids['Inès Morel'], 'Merci Mehdi, je préviens Karim !', '1 hour 45 minutes');
    await say(etages, ids['Awa Diallo'], 'Vendredi on a 18 départs, il nous faudra quelqu’un en plus. Léa, tu pourrais venir ?', '40 minutes');
    await say(etages, ids['Léa Fontaine'], 'Oui, je peux venir vendredi matin.', '35 minutes');
  },
};

// Restaurant inventé, qui travaille en deux services (midi et soir, avec des coupures).
// Thomas finit samedi à 23 h 45 et reprend dimanche à 9 h : Relève signale qu'il n'a pas ses 11 heures de repos.
const MIDI: Shift = ['Midi', '10:45', '15:30'], SOIR: Shift = ['Soir', '18:15', '23:45'];
const RESTAURANT: Cfg = {
  org: 'Brasserie Sérénade', kind: 'Restaurant',
  // M = midi, S = soir, C = coupure (midi + soir), R = repos
  team: [
    ['Nadia Belkacem', 'Manager', 'salarie', 'CCRRSSC', '2468'],
    ['Marc Lefèvre', 'Manager', 'salarie', 'RRCCCCR', '1793'],
    ['Julien Roche', 'Chef de cuisine', 'salarie', 'RRCSSCM', '1357'],
    ['Inès Morel', 'Serveur', 'salarie', 'SSRRCSC', '2580'],
    ['Hugo Perrin', 'Serveur', 'salarie', 'MMCRSCR', '3141'],
    ['Sarah Lopez', 'Serveur', 'salarie', 'RRRRRRR', '6620'],
    ['Fatou Camara', 'Serveur', 'interim', 'RRRCSCC', '7350'],
    ['Yanis Haddad', 'Runner', 'salarie', 'CCRRCSM', '9024'],
    ['Kévin Moreau', 'Runner', 'salarie', 'RRCCSCS', '4471'],
    ['Chloé Martin', 'Bar', 'salarie', 'RRRRSSC', '4826'],
    ['Thomas Girard', 'Cuisinier', 'salarie', 'RRCCSSE', '8462'],
    ['Mamadou Sy', 'Cuisinier', 'salarie', 'CCRRCRS', '6093'],
    ['Amine Bensaïd', 'Cuisinier', 'salarie', 'RRSSMCM', '5308'],
    ['Léo Petit', 'Plongeur', 'salarie', 'PPPRRPP', '5719'],
    ['Ibrahim Koné', 'Plongeur', 'salarie', 'SSRSCSR', '3986'],
    ['Kofi Mensah', 'Plongeur', 'salarie', 'RRSMRRS', '6475'],
  ],
  shifts: { M: MIDI, S: SOIR, C: [MIDI, SOIR], E: ['Ouverture', '09:00', '15:30'], P: ['Midi court', '11:00', '15:00'] },
  services: [{ id: 'midi', label: 'Midi', start: '10:45', end: '15:30' }, { id: 'soir', label: 'Soir', start: '18:15', end: '23:45' }],
  // Toujours un manager en salle, midi et soir.
  mins: [{ poste: 'Manager', service: 'midi', n: 1 }, { poste: 'Manager', service: 'soir', n: 1 }],
  lastWeek: {},
  newcomer: { name: 'Sarah Lopez', inDays: 'next-monday' },
  askAbsence: { who: 'Hugo Perrin', code: 'RTT', from: 5, days: 1, note: '' },
  seen: ['Nadia Belkacem', 'Marc Lefèvre', 'Julien Roche', 'Hugo Perrin', 'Thomas Girard', 'Mamadou Sy', 'Chloé Martin', 'Kévin Moreau'],
  leads: { 'Nadia Belkacem': ['Serveur', 'Runner', 'Bar'], 'Marc Lefèvre': ['Serveur', 'Runner', 'Bar'], 'Julien Roche': ['Cuisinier', 'Plongeur'] },
  cost: {
    'Nadia Belkacem': 22.5, 'Marc Lefèvre': 22, 'Julien Roche': 27, 'Inès Morel': 17.2, 'Hugo Perrin': 17.8, 'Sarah Lopez': 16.8, 'Fatou Camara': 23.5,
    'Yanis Haddad': 16.4, 'Kévin Moreau': 16.4, 'Chloé Martin': 16.9, 'Thomas Girard': 19.5, 'Mamadou Sy': 18, 'Amine Bensaïd': 18.2, 'Léo Petit': 9.8, 'Ibrahim Koné': 15.9, 'Kofi Mensah': 15.9,
  },
  partTime: { 'Chloé Martin': 21, 'Léo Petit': 20, 'Kofi Mensah': 16 },
  skills: { 'Kévin Moreau': ['Serveur', 'Bar'], 'Yanis Haddad': ['Serveur'], 'Amine Bensaïd': ['Plongeur'] },
  notes: [
    ['Serveur', 'Table 12 à 20 h : anniversaire, le gâteau est en chambre froide', 'Bougies dans le tiroir du bar. Prévenir la cuisine au dessert.', 'Nadia Belkacem', false, false, null],
    ['Cuisinier', 'Livraison du poisson demain à 9 h', 'Vérifier les températures à la réception de la livraison.', 'Julien Roche', false, false, ['Mamadou Sy', 'Je m’en occupe, je serai là à 8 h 45.']],
    ['Toute l’équipe', 'Lave-vaisselle : ne plus utiliser le programme long', 'Le technicien passe jeudi.', 'Marc Lefèvre', true, false, null],
  ],
  sister: {
    org: 'Café Sérénade', city: 'Paris',
    team: [['Elsa Garnier', 'Manager', 'CCRRCCM', 21.5], ['Bilal Cherif', 'Serveur', 'MMCRRCS', 16.9], ['Jade Fabre', 'Serveur', 'RRSSCMC', 16.9],
      ['Paolo Ricci', 'Cuisinier', 'CCRRCCS', 18.1], ['Moussa Diop', 'Plongeur', 'SSRRCSS', 15.8]],
    ca: [1800, 1700, 2100, 2300, 3400, 4100, 2600],
  },
  minor: 'Léo Petit',
  ca: [2900, 2800, 3300, 3500, 5600, 7400, 5200], ratio: 32,
  // Les couverts réservés (midi, soir) et les paliers de la brasserie. Jeudi soir, 130 couverts : il faudrait 2 serveurs, 1 est prévu.
  occupancy: async (c, org, mon) => {
    const rules = [
      { poste: 'Serveur', steps: [{ from: 0, n: 1 }, { from: 120, n: 2 }, { from: 200, n: 3 }] },
      { poste: 'Runner', steps: [{ from: 0, n: 1 }, { from: 180, n: 2 }] },
      { poste: 'Bar', steps: [{ from: 130, n: 1 }] },
      { poste: 'Cuisinier', steps: [{ from: 0, n: 1 }, { from: 140, n: 2 }] },
      { poste: 'Plongeur', steps: [{ from: 0, n: 1 }] },
    ];
    await c.query('update orgs set cover_rules = $1 where id = $2', [JSON.stringify(rules), org]);
    const COVERS = [[60, 70], [55, 75], [70, 90], [80, 130], [100, 210], [125, 260], [150, 125]];
    for (let i = 0; i < 7; i++) for (const [j, svc] of ['midi', 'soir'].entries())
      await c.query('insert into service_covers(org_id, day, service, n) values ($1, $2, $3, $4)', [org, addDays(mon, i), svc, COVERS[i][j]]);
  },
  // Brouillon pas encore publié : Chloé ajoutée au bar jeudi soir.
  unpublished: { who: 'Chloé Martin', day: 3, to: SOIR },
  messages: async (say, { manager, ids, group, conv }) => {
    const annonces = await conv('Annonces'), equipe = await conv("Toute l'équipe");
    const cuisine = await group('Cuisine', [manager, ids['Julien Roche'], ids['Thomas Girard'], ids['Mamadou Sy'], ids['Amine Bensaïd'], ids['Léo Petit'], ids['Ibrahim Koné'], ids['Kofi Mensah']]);
    await say(annonces, manager, 'Bonjour à tous ! Samedi soir on attend 260 couverts (un groupe de 40 à 20 h). Briefing à 17 h 45, merci d’être à l’heure.', '3 hours');
    await say(equipe, ids['Inès Morel'], "Quelqu'un peut échanger son service de vendredi midi avec moi ? J'ai un rendez-vous.", '2 hours');
    await say(equipe, ids['Kévin Moreau'], 'Moi je peux, je prends ton midi et tu prends mon dimanche soir.', '1 hour 50 minutes');
    await say(equipe, ids['Inès Morel'], 'Merci Kévin, je demande à Nadia de valider !', '1 hour 45 minutes');
    await say(cuisine, ids['Julien Roche'], 'Livraison du poisson demain 9 h, Mamadou tu la réceptionnes ?', '40 minutes');
    await say(cuisine, ids['Mamadou Sy'], 'Ok chef, je serai là.', '35 minutes');
  },
};

const DEMOS: Record<DemoKind, Cfg> = { hotel: HOTEL, restaurant: RESTAURANT };

// Signature (inventée) du directeur de la démo, pour le contrat envoyé à Inès.
const DEMO_SIG = 'data:image/png;base64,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';

export async function createDemo(kind: DemoKind = 'hotel') {
  const cfg = DEMOS[kind] || HOTEL;
  return tx(async (c) => {
    await c.query("delete from orgs where is_demo and created_at < now() - interval '1 day'");
    const recent = (await c.query("select count(*)::int as n from orgs where is_demo and created_at > now() - interval '1 hour'")).rows[0].n;
    if (recent > 150) throw new UserError('Beaucoup de démos sont ouvertes en ce moment, réessayez dans quelques minutes.');

    const mon = mondayOf(today()), prev = addDays(mon, -7), t0 = today();
    const legal = { company: `SAS ${cfg.org} (démo)`, siret: '12345678900011', address: '1 rue de la Démo, 75001 Paris', naf: kind === 'hotel' ? '5510Z' : '5610A', signer: 'Karim Benali, directeur', retraite: 'Caisse de retraite (exemple)', prevoyance: '' };
    const org = (await c.query(
      `insert into orgs(name, kind, city, kiosk_token, presets, is_demo, legal) values ($1, $2, 'Paris', $3, $4, true, $5) returning id`,
      [cfg.org, cfg.kind, newToken(18), JSON.stringify(kind === 'hotel' ? DEFAULT_PRESETS : [MIDI, SOIR].map(([label, start, end]) => ({ label, start, end }))), legal])).rows[0].id;
    if (cfg.services) await c.query('update orgs set services = $1 where id = $2', [JSON.stringify(cfg.services), org]);
    if (cfg.mins) await c.query('update orgs set min_rules = $1 where id = $2', [JSON.stringify(cfg.mins), org]);
    const manager = (await c.query(`insert into users(org_id, role, name) values ($1, 'manager', 'Karim Benali') returning id`, [org])).rows[0].id;
    // Une demande pour rejoindre l'équipe, pour voir le parcours côté responsable.
    await c.query(
      `insert into join_requests(org_id, name, identifier, password_hash) values ($1, 'Moussa Traoré', $2, $3)`,
      [org, `moussa.traore.${newToken(4).toLowerCase()}@exemple.fr`, hashPassword(newToken(12))]);

    const ids: Record<string, string> = {};
    for (const [name, poste, contract, , pin] of cfg.team) {
      const interim = contract === 'interim';
      ids[name] = (await c.query(
        `insert into users(org_id, role, name, poste, contract, mission_start, mission_end, weekly_hours, badge_pin, invite_token)
         values ($1, 'employee', $2, $3, $4, $5, $6, 35, $7, $8) returning id`,
        [org, name, poste, contract, interim ? prev : null, interim ? addDays(mon, 20) : null, pin, newToken()])).rows[0].id;
    }
    for (const [name, h] of Object.entries(cfg.partTime)) await c.query('update users set weekly_hours = $1 where id = $2', [h, ids[name]]);
    for (const [name, postes] of Object.entries(cfg.leads)) await c.query('update users set is_lead = true, lead_postes = $1 where id = $2', [postes, ids[name]]);
    if (cfg.minor) await c.query('update users set minor = true where id = $1', [ids[cfg.minor]]);
    for (const [name, list] of Object.entries(cfg.skills || {})) await c.query('update users set skills = $1 where id = $2', [list, ids[name]]);
    // Paie : des matricules et des codes Silae inventés (dans un vrai dossier, le gestionnaire de paie donne les siens).
    let mat = 0;
    for (const [name] of cfg.team) await c.query('update users set payroll_id = $1 where id = $2', [String(++mat * 7).padStart(5, '0'), ids[name]]);
    await c.query(`update orgs set payroll = $2 where id = $1`, [org, JSON.stringify({ silae: {
      hs: { over10: 'HS10', over20: 'HS20', over50: 'HS50', complementary: 'HC10', night: 'HNUIT', holiday: 'HFERIE' },
      ev: { days: 'NbRepas' }, abs: { CP: '300', RTT: '310', AM: '500', CSS: '610', FORMATION: '700' }, decimal: '.' } })]);
    // Coûts horaires chargés (inventés) et chiffre d'affaires, pour l'écran Pilotage.
    for (const [name, k] of Object.entries(cfg.cost)) await c.query('update users set hourly_cost = $1 where id = $2', [k, ids[name]]);
    await c.query('update orgs set ratio_target = $1 where id = $2', [cfg.ratio, org]);
    for (const week of [prev, mon]) for (let i = 0; i < 7; i++) {
      const day = addDays(week, i);
      await c.query('insert into revenue(org_id, day, forecast, actual) values ($1, $2, $3, $4)',
        [org, day, cfg.ca[i], day < t0 ? Math.round(cfg.ca[i] * (0.9 + ((i * 37) % 20) / 100)) : null]);
    }
    // Le compteur d'heures de la démo démarre la semaine dernière (la première semaine badgée).
    await c.query(`update users set counter_from = $1 where org_id = $2 and role = 'employee'`, [prev, org]);

    // Deux semaines de planning déjà publiées (la précédente et celle en cours).
    const u: string[] = [], d: string[] = [], s: string[] = [], e: string[] = [], l: string[] = [];
    for (const week of [prev, mon]) {
      for (const [name, , , normal] of cfg.team) {
        const pat = week === prev && cfg.lastWeek[name] ? cfg.lastWeek[name] : normal;
        [...pat].forEach((ch, i) => {
          for (const [label, start, end] of shiftsOf(cfg, ch)) { u.push(ids[name]); d.push(addDays(week, i)); s.push(start); e.push(end); l.push(label); }
        });
      }
    }
    await c.query(
      `insert into shifts(org_id, user_id, day, d_on, d_start, d_end, d_label, p_on, p_start, p_end, p_label)
       select $1, x.u, x.d, true, x.s, x.e, x.l, true, x.s, x.e, x.l
         from unnest($2::uuid[], $3::date[], $4::text[], $5::text[], $6::text[]) as x(u, d, s, e, l)`, [org, u, d, s, e, l]);

    // Notifications de la semaine : une partie de l'équipe a déjà cliqué sur « J'ai vu ».
    for (const [name, , , pat] of cfg.team) {
      const lines = [...pat].map((ch, i) => (ch === 'R' ? null : `${shortDay(addDays(mon, i))} : ${shiftsOf(cfg, ch).map((x) => `${x[1]}–${x[2]}`).join(' et ')}`)).filter(Boolean);
      if (!lines.length) continue;
      await c.query(
        `insert into notifications(org_id, user_id, week_start, title, body, seen_at) values ($1, $2, $3, $4, $5, $6)`,
        [org, ids[name], mon, `Votre planning ${weekLabel(mon)} est disponible`, lines.join('\n'), cfg.seen.includes(name) ? new Date() : null]);
    }

    // Un changement pas encore publié.
    if (cfg.unpublished) {
      const [label, start, end] = cfg.unpublished.to;
      const day = addDays(mon, cfg.unpublished.day), who = ids[cfg.unpublished.who];
      const r = await c.query('update shifts set d_start = $1, d_end = $2, d_label = $3 where user_id = $4 and day = $5', [start, end, label, who, day]);
      if (!r.rowCount) await c.query(
        `insert into shifts(org_id, user_id, day, d_on, d_start, d_end, d_label, p_on) values ($1, $2, $3, true, $4, $5, $6, false)`, [org, who, day, start, end, label]);
    }

    await cfg.occupancy(c, org, mon);

    // Les pointages déjà passés (à quelques minutes près), avec une pause de 30 minutes dans les services de 6 h ou plus.
    const clocks = (orgId: string) => c.query(`
      with s as (
        select user_id,
               ((day::text || ' ' || p_start)::timestamp at time zone 'Europe/Paris') + make_interval(mins => floor(random() * 5)::int) as t0,
               (((case when p_end <= p_start then day + 1 else day end)::text || ' ' || p_end)::timestamp at time zone 'Europe/Paris')
                 - make_interval(mins => floor(random() * 5)::int) as t3
          from shifts where org_id = $1 and p_on
      )
      insert into clock_events(org_id, user_id, kind, at)
      select $1, s.user_id, k.kind, k.at from s, lateral (values
        ('start', s.t0), ('pause_start', s.t0 + interval '3 hours'), ('pause_end', s.t0 + interval '3 hours 30 minutes'), ('end', s.t3)
      ) as k(kind, at)
      where k.at < now() and s.t0 > now() - interval '16 days' and (k.kind not like 'pause%' or s.t3 - s.t0 >= interval '6 hours')`, [orgId]);
    await clocks(org);

    // Le dossier d'embauche : dates d'embauche, DPAE faites, un nouveau à déclarer, un contrat à signer.
    await c.query("update users set created_at = now() - interval '30 days' where org_id = $1", [org]);
    let n = 0;
    for (const [name, , contract] of cfg.team) {
      n++;
      const hire = addDays(t0, -(40 + n * 53));
      await c.query(
        `update users set hire_date = $1, dpae_at = $2, onboarding = $3 where id = $4`,
        [hire, contract === 'interim' ? null : addDays(hire, -2), { registre: addDays(hire, 1), mutuelle: addDays(hire, 1), ...(n % 3 ? { vip: addDays(hire, 10) } : {}) }, ids[name]]);
    }
    const nc = cfg.newcomer;
    await c.query("update users set hire_date = $1, dpae_at = null, onboarding = '{}' where id = $2",
      [nc.inDays === 'next-monday' ? addDays(mon, 7) : addDays(t0, nc.inDays), ids[nc.name]]);
    const body = buildContract('cdi', { poste: cfg.team.find((p) => p[0] === 'Inès Morel')![1], start: addDays(t0, -40 - 53), weeklyHours: 35, hourly: '12,40', trial: '2 mois' },
      { name: 'Inès Morel' }, { name: cfg.org, city: 'Paris', convention: 'hcr' }, legal);
    const { createHash } = await import('crypto');
    await c.query(
      `insert into contracts(org_id, user_id, kind, title, body, status, body_hash, employer_name, employer_sig, employer_signed_at, employer_ip, sent_at)
       values ($1, $2, 'cdi', $3, $4, 'sent', $5, 'Karim Benali, directeur', $6, now() - interval '20 hours', 'démo', now() - interval '20 hours')`,
      [org, ids['Inès Morel'], contractTitle('cdi', 'Inès Morel'), body, createHash('sha256').update(body, 'utf8').digest('hex'), DEMO_SIG]);
    await c.query(
      `insert into notifications(org_id, user_id, week_start, title, body) values ($1, $2, null, 'Un contrat attend votre signature', $3)`,
      [org, ids['Inès Morel'], `${contractTitle('cdi', 'Inès Morel')}. Ouvrez « Mon dossier » dans l'appli pour le lire et le signer.`]);

    // De quoi voir les nouveautés dès l'ouverture de la démo : une indisponibilité, un échange à valider, des pointages à vérifier.
    {
      const week = (await c.query<{ user_id: string; day: string; p_start: string; poste: string; name: string }>(
        `select s.user_id, s.day::text as day, s.p_start, u.poste, u.name from shifts s join users u on u.id = s.user_id
          where s.org_id = $1 and s.p_on and s.d_on and u.contract <> 'interim' order by s.day, s.p_start`, [org])).rows;
      const worksOn = (u: string, day: string) => week.some((x) => x.user_id === u && x.day === day);
      // Indisponible chaque semaine, un jour où la personne est déjà au repos (cours du soir).
      for (const [name] of cfg.team) {
        const id = ids[name];
        const wd = [0, 1, 2, 3, 4, 5, 6].find((i) => !worksOn(id, addDays(mon, i)));
        if (id && wd !== undefined && week.some((x) => x.user_id === id)) {
          await c.query(`insert into unavailability(org_id, user_id, weekday, note) values ($1, $2, $3, 'cours')`, [org, id, wd]);
          break;
        }
      }
      // Un horaire à venir proposé, pris par un collègue du même poste : à valider par le responsable.
      const future = week.filter((x) => x.day > t0);
      const ordered = [...future.filter((x) => x.name.startsWith('Inès')), ...future];
      for (const x of ordered) {
        const mate = week.find((y) => y.user_id !== x.user_id && y.poste === x.poste && !worksOn(y.user_id, x.day));
        if (!mate) continue;
        const sh = (await c.query<{ id: string; p_end: string }>('select id, p_end from shifts where user_id = $1 and day = $2 and p_on order by p_start limit 1', [x.user_id, x.day])).rows[0];
        await c.query(`insert into shift_swaps(org_id, shift_id, from_user, to_user, day, t_start, t_end, note, status, taken_at) values ($1, $2, $3, $4, $5, $6, $7, 'Rendez-vous chez le médecin', 'taken', now())`,
          [org, sh.id, x.user_id, mate.user_id, x.day, x.p_start, sh.p_end]);
        break;
      }
      // Des pointages à vérifier : une arrivée en retard, un départ oublié, un horaire sans pointage (jours déjà passés).
      const past = week.filter((x) => x.day < t0).reverse();
      const pick = (skip: string[]) => past.find((x) => !skip.includes(x.user_id));
      const late = pick([]), noEnd = pick([late?.user_id || '']), none = pick([late?.user_id || '', noEnd?.user_id || '']);
      if (late) await c.query(`update clock_events set at = at + interval '17 minutes' where user_id = $1 and kind = 'start' and (at at time zone 'Europe/Paris')::date = $2`, [late.user_id, late.day]);
      if (noEnd) await c.query(`delete from clock_events where user_id = $1 and kind = 'end' and (at at time zone 'Europe/Paris')::date between $2::date and $2::date + 1
                                  and at < now() - interval '16 hours'`, [noEnd.user_id, noEnd.day]);
      if (none) await c.query(`delete from clock_events where user_id = $1 and (at at time zone 'Europe/Paris')::date = $2`, [none.user_id, none.day]);
    }

    // Une absence de dernière minute (arrêt maladie) sur un horaire à venir de la semaine : son horaire publié est retiré,
    // à remplacer. On choisit un horaire pour lequel au moins un collègue peut vraiment venir (libre, repos de 11 h, disponible).
    {
      const busy = (await c.query<{ id: string }>('select from_user as id from shift_swaps where org_id = $1 union select to_user from shift_swaps where org_id = $1', [org])).rows.map((r) => r.id);
      const rows = (await c.query<any>(
        `select s.id, s.user_id, s.day::text as day, s.p_start, s.p_end, u.poste, u.name, u.is_lead, u.contract, u.hire_date::text as hire
           from shifts s join users u on u.id = s.user_id where s.org_id = $1 and s.p_on and s.d_on and s.day between $2 and $3`, [org, addDays(mon, -1), addDays(mon, 7)])).rows;
      const people = (await c.query<any>(`select id, poste, skills, contract, hire_date::text as hire from users where org_id = $1 and role = 'employee' and active`, [org])).rows;
      const un = (await c.query<any>('select user_id, weekday, day::text as day from unavailability where org_id = $1', [org])).rows;
      const mn = (x: string) => +x.slice(0, 2) * 60 + +x.slice(3);
      const span = (x: any) => { const a = mn(x.p_start); let b = mn(x.p_end); if (b <= a) b += 1440; return [a, b]; };
      const wd = (d: string) => (new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7;
      const valid = (p: any, sh: any) => {
        if (p.id === sh.user_id || p.contract === 'interim' || (p.hire && p.hire > sh.day)) return false;
        if (!(p.poste === sh.poste || (p.skills || []).includes(sh.poste))) return false;
        if (un.some((x) => x.user_id === p.id && (x.day === sh.day || x.weekday === wd(sh.day)))) return false;
        const mine = rows.filter((r) => r.user_id === p.id);
        if (mine.some((r) => r.day === sh.day)) return false;
        const [s0, s1] = span(sh);
        if (mine.some((r) => r.day === addDays(sh.day, -1) && s0 + 1440 - span(r)[1] < 660)) return false;
        return !mine.some((r) => r.day === addDays(sh.day, 1) && span(r)[0] + 1440 - s1 < 660);
      };
      const cands = rows.filter((r) => r.day > t0 && r.day <= addDays(mon, 6) && r.contract !== 'interim' && !r.is_lead && !busy.includes(r.user_id)
        && !r.name.startsWith('Inès') && (!r.hire || r.hire <= r.day)).sort((a, b) => a.day.localeCompare(b.day) || a.p_start.localeCompare(b.p_start));
      let sick: any = null, free: string[] = [];
      for (const sh of cands) {
        const f = people.filter((p) => valid(p, sh)).sort((a, b) => Number(b.poste === sh.poste) - Number(a.poste === sh.poste));
        if (f.length) { sick = sh; free = f.slice(0, 2).map((p) => p.id); break; }
      }
      if (sick) {
        await c.query('update shifts set d_on = false where id = $1', [sick.id]);
        await c.query(`insert into absences(org_id, user_id, day, code) values ($1, $2, $3, 'AM') on conflict (user_id, day) do update set code = 'AM'`, [org, sick.user_id, sick.day]);
        // Le responsable a déjà prévenu des collègues ; l'une a répondu qu'elle peut venir : il reste à la choisir.
        const m = (await c.query(`insert into missions(org_id, day, t_start, t_end, poste, places, note, created_by, urgent, replaces_shift, replaces_user, invited, created_at)
                                  values ($1, $2, $3, $4, $5, 1, 'Arrêt maladie, merci !', $6, true, $7, $8, $9, now() - interval '40 minutes') returning id`,
          [org, sick.day, sick.p_start, sick.p_end, sick.poste, manager, sick.id, sick.user_id, free])).rows[0].id;
        await c.query(`insert into mission_applicants(mission_id, user_id, status, created_at) values ($1, $2, 'applied', now() - interval '25 minutes')`, [m, free[0]]);
      }
    }

    // Un second établissement du groupe, pour comparer les deux dans Pilotage et passer de l'un à l'autre.
    if (cfg.sister) {
      const x = cfg.sister;
      const org2 = (await c.query(`insert into orgs(name, kind, city, kiosk_token, presets, is_demo, legal) values ($1, $2, $3, $4, $5, true, $6) returning id`,
        [x.org, cfg.kind, x.city, newToken(18), JSON.stringify(kind === 'hotel' ? DEFAULT_PRESETS : [MIDI, SOIR].map(([label, start, end]) => ({ label, start, end }))), legal])).rows[0].id;
      if (cfg.services) await c.query('update orgs set services = $1 where id = $2', [JSON.stringify(cfg.services), org2]);
      await c.query('insert into org_access(user_id, org_id) values ($1, $2), ($1, $3) on conflict do nothing', [manager, org, org2]);
      const u2: string[] = [], d2: string[] = [], s2: string[] = [], e2: string[] = [], l2: string[] = [];
      let k = 0;
      for (const [name, poste, pat, cost] of x.team) {
        const id = (await c.query(`insert into users(org_id, role, name, poste, weekly_hours, badge_pin, invite_token, hourly_cost, hire_date, counter_from, created_at)
                                   values ($1, 'employee', $2, $3, 35, $4, $5, $6, $7, $8, now() - interval '30 days') returning id`,
          [org2, name, poste, String(1000 + (k++) * 1379).slice(-4), newToken(), cost, addDays(t0, -200 - k * 31), prev])).rows[0].id;
        for (const week of [prev, mon]) [...pat].forEach((ch, i) => {
          for (const [label, start, end] of shiftsOf(cfg, ch)) { u2.push(id); d2.push(addDays(week, i)); s2.push(start); e2.push(end); l2.push(label); }
        });
      }
      await c.query(
        `insert into shifts(org_id, user_id, day, d_on, d_start, d_end, d_label, p_on, p_start, p_end, p_label)
         select $1, x.u, x.d, true, x.s, x.e, x.l, true, x.s, x.e, x.l
           from unnest($2::uuid[], $3::date[], $4::text[], $5::text[], $6::text[]) as x(u, d, s, e, l)`, [org2, u2, d2, s2, e2, l2]);
      for (const week of [prev, mon]) for (let i = 0; i < 7; i++) {
        const day = addDays(week, i);
        await c.query('insert into revenue(org_id, day, forecast, actual) values ($1, $2, $3, $4)', [org2, day, x.ca[i], day < t0 ? Math.round(x.ca[i] * (0.92 + ((i * 29) % 16) / 100)) : null]);
        if (x.rooms) await c.query('insert into occupancy(org_id, day, departs, recouches) values ($1, $2, $3, $4)', [org2, day, x.rooms[i][0], x.rooms[i][1]]);
      }
      await c.query('update orgs set ratio_target = $1 where id = $2', [cfg.ratio, org2]);
      await clocks(org2);
    }

    // Hôtel : les chambres, et celles du jour réparties entre les personnes des étages au planning (certaines déjà faites).
    if (kind === 'hotel') {
      const nums = [1, 2, 3, 4].flatMap((f) => Array.from({ length: 12 }, (_, i) => `${f}${String(i + 1).padStart(2, '0')}`));
      const rid: Record<string, string> = {};
      for (const n of nums) rid[n] = (await c.query('insert into rooms(org_id, number, floor, weight) values ($1, $2, $3, $4) returning id', [org, n, n[0], n.endsWith('12') ? 2 : 1])).rows[0].id;
      const occ = (await c.query<{ departs: number; recouches: number }>('select departs, recouches from occupancy where org_id = $1 and day = $2', [org, t0])).rows[0] || { departs: 10, recouches: 12 };
      // Réparties sur les quatre étages, départs et recouches mélangés (la part de départs suit les chiffres du jour).
      // Pas plus de chambres que ce que l'équipe des étages du jour peut faire (environ 32 min par chambre en moyenne).
      const hkMin = (await c.query<{ m: number }>(
        `select coalesce(sum(greatest(0, extract(epoch from (d_end::time - d_start::time)) / 60 - 30)), 0)::int as m from shifts s join users u on u.id = s.user_id
          where s.org_id = $1 and s.day = $2 and s.d_on and (u.poste = 'Étages' or 'Étages' = any(u.skills)) and d_end > d_start`, [org, t0])).rows[0]?.m || 0;
      const total = Math.min(nums.length, occ.departs + occ.recouches, Math.max(6, Math.floor(hkMin / 40)));
      const items = Array.from({ length: total }, (_, j) => {
        const n = nums[Math.floor((j * nums.length) / total)];
        return { id: rid[n], number: n, floor: n[0], kind: (j * 37 + 11) % 100 < (occ.departs / Math.max(1, total)) * 100 ? 'depart' as const : 'recouche' as const, weight: n.endsWith('12') ? 2 : 1 };
      });
      for (const it of items) await c.query('insert into room_days(org_id, room_id, day, kind) values ($1, $2, $3, $4)', [org, it.id, t0, it.kind]);
      await c.query(`update occupancy set departs = $3, recouches = $4 where org_id = $1 and day = $2`, [org, t0, items.filter((x) => x.kind === 'depart').length, items.filter((x) => x.kind === 'recouche').length]);
      const hkStaff = (await c.query<{ user_id: string; d_start: string; d_end: string }>(
        `select s.user_id, s.d_start, s.d_end from shifts s join users u on u.id = s.user_id where s.org_id = $1 and s.day = $2 and s.d_on and (u.poste = 'Étages' or 'Étages' = any(u.skills)) and (u.hire_date is null or u.hire_date <= $2)`, [org, t0])).rows;
      if (hkStaff.length) {
        const plan = distribute(items, hkStaff.map((x) => ({ id: x.user_id, minutes: shiftMinutes(x.d_start, x.d_end) - 30 })), { depart: 35, recouche: 20 });
        const seenBy = new Map<string, number>();
        // Seuls ceux dont le service a commencé ont déjà fait des chambres.
        const nowHm = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(new Date());
        const started = new Set(hkStaff.filter((x) => x.d_start <= nowHm).map((x) => x.user_id));
        for (const it of items) {
          const who = plan.get(it.id)!;
          const k = (seenBy.get(who) || 0) + 1; seenBy.set(who, k);
          // Les premières chambres de chacun sont faites (la toute première contrôlée), une est bloquée.
          const status = !started.has(who) ? 'todo' : k <= 3 ? 'done' : k === 4 && who === hkStaff[0].user_id ? 'blocked' : k === 4 ? 'doing' : 'todo';
          await c.query(`update room_days set assignee = $1, status = $2, note = $3, started_at = case when $2 <> 'todo' then now() - interval '2 hours' end,
                           done_at = case when $2 = 'done' then now() - make_interval(mins => $4::int) end, checked_at = case when $5 then now() - interval '20 minutes' end, checked_by = case when $5 then $6::uuid end
                         where room_id = $7 and day = $8`,
            [who, status, status === 'blocked' ? 'Ne pas déranger' : '', 90 - k * 20, k === 1 && status === 'done', manager, it.id, t0]);
        }
      }
    }
    // Cahier de consignes : quelques transmissions en cours entre les équipes.
    for (const [i, [service, title, body, author, urgent, done, reply]] of (cfg.notes || []).entries()) {
      const by = author === 'Karim Benali' ? manager : ids[author];
      const n = (await c.query(`insert into notes(org_id, service, title, body, author_id, urgent, status, done_by, done_at, created_at)
                                values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now() - make_interval(hours => $10::int)) returning id`,
        [org, service, title, body, by, urgent, done ? 'done' : 'todo', done ? manager : null, done ? new Date() : null, 2 + i * 5])).rows[0].id;
      await c.query('insert into note_reads(note_id, user_id) values ($1, $2) on conflict do nothing', [n, by]);
      if (reply) {
        const rb = reply[0] === 'Karim Benali' ? manager : ids[reply[0]];
        await c.query(`insert into note_comments(note_id, user_id, body, created_at) values ($1, $2, $3, now() - interval '1 hour')`, [n, rb, reply[1]]);
        await c.query('insert into note_reads(note_id, user_id) values ($1, $2) on conflict do nothing', [n, rb]);
        if (!done) await c.query(`update notes set status = 'doing', assignee_id = $2 where id = $1`, [n, rb]);
      }
    }

    if (cfg.askAbsence) {
      const x = cfg.askAbsence, from = addDays(mon, 7 + x.from);
      await c.query(`insert into absence_requests(org_id, user_id, code, day_from, day_to, note, created_at) values ($1, $2, $3, $4, $5, $6, now() - interval '3 hours')`,
        [org, ids[x.who], x.code, from, addDays(from, x.days - 1), x.note]);
    }

    // Messagerie : quelques discussions déjà commencées.
    await ensureDefaults(org, c);
    const conv = async (name: string) => (await c.query('select id from convs where org_id = $1 and name = $2', [org, name])).rows[0].id as string;
    const group = async (name: string, members: string[]) => {
      const id = (await c.query("insert into convs(org_id, kind, name, created_by) values ($1, 'group', $2, $3) returning id", [org, name, manager])).rows[0].id;
      await c.query('insert into conv_members(conv_id, user_id) select $1, unnest($2::uuid[])', [id, members]);
      return id as string;
    };
    const say: Say = (convId, who, body, ago) => c.query(
      `insert into messages(org_id, conv_id, user_id, body, created_at) values ($1, $2, $3, $4, now() - $5::interval)`, [org, convId, who, body, ago]);
    const read = (convId: string, who: string, ago: string) => c.query(
      `insert into conv_reads(conv_id, user_id, last_read) values ($1, $2, now() - $3::interval)
       on conflict (conv_id, user_id) do update set last_read = excluded.last_read`, [convId, who, ago]);
    const direct = (await c.query("insert into convs(org_id, kind, created_by) values ($1, 'direct', $2) returning id", [org, manager])).rows[0].id;
    await c.query('insert into conv_members(conv_id, user_id) values ($1, $2), ($1, $3)', [direct, manager, ids['Fatou Camara']]);
    await say(direct, manager, 'Bienvenue Fatou ! Ton code pour la badgeuse est le 7350.', '26 hours');
    await say(direct, ids['Fatou Camara'], 'Merci, à demain !', '25 hours 50 minutes');
    await cfg.messages(say, { c, org, manager, ids, group, conv, read });
    // Le responsable a tout lu ; une partie de l'équipe a lu les annonces.
    await c.query(
      `insert into conv_reads(conv_id, user_id, last_read) select id, $2, now() - interval '30 minutes' from convs where org_id = $1
       on conflict (conv_id, user_id) do update set last_read = excluded.last_read`, [org, manager]);
    await c.query(`update conv_reads set last_read = now() - interval '2 hours' where user_id = $1 and conv_id in
      (select conv_id from messages where org_id = $2 group by conv_id having max(created_at) > now() - interval '1 hour')`, [manager, org]);
    const annonces = await conv('Annonces');
    for (const name of cfg.seen) await read(annonces, ids[name], '1 hour');
    await read(direct, ids['Fatou Camara'], '25 hours');
    await c.query(
      'update convs set last_at = coalesce((select max(m.created_at) from messages m where m.conv_id = convs.id), convs.last_at) where org_id = $1', [org]);

    return { manager };
  });
}
