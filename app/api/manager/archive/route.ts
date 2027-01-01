import { accessOf, currentUser } from '@/lib/auth';
import { can } from '@/lib/access';
import { one, q } from '@/lib/db';
import { absLabel } from '@/lib/absence';
import { csv, zip } from '@/lib/zip';
import { parisParts, today } from '@/lib/util';

export const dynamic = 'force-dynamic';

// « Télécharger toutes nos données » : un fichier .zip avec tout ce que l'établissement a mis dans Relève,
// en fichiers CSV lisibles dans Excel, plus les contrats (texte) et les documents des salariés.
// Réservé à la direction. Une réponse ne doit pas dépasser ~4 Mo : au-delà, les documents sont listés mais pas joints.
const MAX_BYTES = 4_000_000;
const ts = (v: unknown) => (v ? (() => { const p = parisParts(new Date(v as string)); return `${p.date} ${p.time}`; })() : '');
const safe = (s: string) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').slice(0, 60) || 'fichier';
const yes = (b: unknown) => (b ? 'oui' : 'non');

const page = (status: number, text: string) => new Response(
  `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Relève</title>
   <body style="font:16px system-ui;background:#0d0c0a;color:#eee;padding:32px"><p>${text}</p><p><a style="color:#e2b85c" href="/gestion#reglages">Retour aux réglages</a></p></body></html>`,
  { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

// Le téléchargement se fait depuis Réglages → Sécurité, avec un mot de passe pour chiffrer le fichier.
export async function GET() {
  return page(405, 'Pour télécharger toutes vos données, choisissez un mot de passe dans Réglages → Sécurité.');
}

export async function POST(req: Request) {
  // Seulement depuis Relève (pas un formulaire d'un autre site).
  const origin = req.headers.get('origin'), host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (origin && host && new URL(origin).host !== host) return page(403, 'Demande refusée.');
  const u = await currentUser().catch(() => null);
  if (!u || u.role !== 'manager' || !can.settings(accessOf(u))) return page(401, "Réservé à la direction de l'établissement.");
  const form = await req.formData().catch(() => null);
  const password = String(form?.get('password') || '');
  if (password.length < 8 || password.length > 128) return page(400, 'Choisissez un mot de passe de 8 caractères au moins pour chiffrer le fichier.');
  const org = u.org_id;
  const o = await one<any>('select id, name, kind, city, address, postcode, convention, created_at, legal from orgs where id = $1', [org]);
  const people = await q<any>(
    `select id, name, role, access, poste, skills, contract, weekly_hours, mission_start, mission_end, hire_date, left_at, minor, is_lead, lead_postes,
            hourly_cost, dpae_at, dpae_ref, cp_base, cp_base_at, active, identifier, created_at
       from users where org_id = $1 order by role, name`, [org]);
  const name = new Map(people.map((p) => [p.id, p.name]));
  const who = (id: string | null) => (id ? name.get(id) || '' : '');
  const [shifts, absences, requests, clocks, vals, contracts, docs, convs, msgs, audit, access, unavail, swaps, missions, occ, covers, revenue] = await Promise.all([
    q<any>('select user_id, day, d_on, d_start, d_end, d_label, p_on, p_start, p_end, p_label from shifts where org_id = $1 order by day, user_id', [org]),
    q<any>('select user_id, day, code from absences where org_id = $1 order by day', [org]),
    q<any>('select user_id, code, day_from, day_to, note, status, answer, created_at from absence_requests where org_id = $1 order by created_at', [org]),
    q<any>('select user_id, kind, at from clock_events where org_id = $1 order by at', [org]),
    q<any>('select user_id, week_start, worked_min, validated_by, validated_at from hours_validations where org_id = $1 order by week_start', [org]),
    q<any>('select id, user_id, kind, title, body, status, employer_name, employer_signed_at, employee_name, employee_signed_at, created_at, sent_at, body_hash from contracts where org_id = $1 order by created_at', [org]),
    q<any>('select id, user_id, kind, name, mime, size, created_at from documents where org_id = $1 order by created_at', [org]),
    q<any>('select id, kind, name from convs where org_id = $1', [org]),
    q<any>('select conv_id, user_id, body, created_at, deleted, file_id from messages where org_id = $1 order by created_at', [org]),
    q<any>('select actor_id, target_user_id, event_type, event_day, summary, before_value, after_value, created_at from planning_audit where org_id = $1 order by created_at', [org]),
    q<any>('select actor_id, target_user_id, kind, detail, at from access_log where org_id = $1 order by at', [org]),
    q<any>('select user_id, weekday, day, t_start, t_end, note from unavailability where org_id = $1', [org]),
    q<any>('select from_user, to_user, day, t_start, t_end, status, note, created_at from shift_swaps where org_id = $1 order by created_at', [org]),
    q<any>('select day, t_start, t_end, poste, places, note, status, urgent, created_at from missions where org_id = $1 order by day', [org]),
    q<any>('select day, departs, recouches, covers from occupancy where org_id = $1 order by day', [org]),
    q<any>('select day, service, n from service_covers where org_id = $1 order by day', [org]),
    q<any>('select day, forecast, actual from revenue where org_id = $1 order by day', [org]),
  ]);
  const convName = new Map(convs.map((c) => [c.id, c.kind === 'direct' ? 'Message privé' : c.name]));
  const ROLE = (p: any) => (p.role === 'manager' ? `Direction (${p.access || 'admin'})` : p.is_lead ? 'Manager' : 'Employé');
  const KIND: Record<string, string> = { start: 'Arrivée', pause_start: 'Début de pause', pause_end: 'Fin de pause', end: 'Départ' };
  const WD = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

  const files: { name: string; data: Buffer | string }[] = [
    { name: 'etablissement.csv', data: csv(['Nom', 'Activité', 'Adresse', 'Code postal', 'Ville', 'Convention', 'Créé le', 'Raison sociale', 'SIRET', 'Code NAF', 'Signataire des contrats'],
      [[o.name, o.kind, o.address || '', o.postcode || '', o.city, o.convention, ts(o.created_at), o.legal?.company || '', o.legal?.siret || '', o.legal?.naf || '', o.legal?.signer || '']]) },
    { name: 'equipe.csv', data: csv(['Nom', 'Rôle', 'Poste', 'Sait aussi tenir', 'Contrat', 'Heures / semaine', 'Début de mission', 'Fin de mission', 'Date d’embauche', 'Départ', 'Moins de 18 ans',
      'Postes gérés', 'Coût horaire (€)', 'DPAE le', 'N° DPAE', 'Solde CP repris', 'Au', 'Identifiant de connexion', 'Actif', 'Créé le'],
      people.map((p) => [p.name, ROLE(p), p.poste, (p.skills || []).join(', '), p.contract === 'interim' ? 'Intérim' : 'Salarié', Number(p.weekly_hours), p.mission_start || '', p.mission_end || '',
        p.hire_date || '', p.left_at || '', yes(p.minor), p.is_lead ? ((p.lead_postes || []).join(', ') || 'tous') : '', p.hourly_cost ?? '', p.dpae_at || '', p.dpae_ref || '',
        p.cp_base ?? '', p.cp_base_at || '', p.identifier || '', yes(p.active), ts(p.created_at)])) },
    { name: 'horaires.csv', data: csv(['Jour', 'Nom', 'Début', 'Fin', 'Libellé', 'Publié', 'Début publié', 'Fin publiée'],
      shifts.map((s) => [s.day, who(s.user_id), s.d_on ? s.d_start : '', s.d_on ? s.d_end : '', s.d_on ? s.d_label || '' : 'retiré', yes(s.p_on), s.p_on ? s.p_start : '', s.p_on ? s.p_end : ''])) },
    { name: 'absences.csv', data: csv(['Jour', 'Nom', 'Code', 'Absence'], absences.map((a) => [a.day, who(a.user_id), a.code, absLabel(a.code)])) },
    { name: 'demandes-absence.csv', data: csv(['Nom', 'Absence', 'Du', 'Au', 'Mot', 'Réponse', 'Statut', 'Demandé le'],
      requests.map((r) => [who(r.user_id), absLabel(r.code), r.day_from, r.day_to, r.note, r.answer || '', r.status, ts(r.created_at)])) },
    { name: 'pointages.csv', data: csv(['Date et heure (Paris)', 'Nom', 'Pointage'], clocks.map((c) => [ts(c.at), who(c.user_id), KIND[c.kind] || c.kind])) },
    { name: 'heures-validees.csv', data: csv(['Semaine du', 'Nom', 'Heures validées', 'Validé par', 'Le'],
      vals.map((v) => [v.week_start, who(v.user_id), Math.round((v.worked_min / 60) * 100) / 100, who(v.validated_by), ts(v.validated_at)])) },
    { name: 'contrats.csv', data: csv(['Fichier', 'Salarié', 'Type', 'Titre', 'Statut', 'Créé le', 'Envoyé le', 'Signé par l’employeur', 'Le', 'Signé par le salarié', 'Le', 'Empreinte du texte (SHA-256)'],
      contracts.map((c, i) => [`contrats/${String(i + 1).padStart(3, '0')}-${safe(who(c.user_id))}.txt`, who(c.user_id), c.kind, c.title, c.status, ts(c.created_at), ts(c.sent_at),
        c.employer_name || '', ts(c.employer_signed_at), c.employee_name || '', ts(c.employee_signed_at), c.body_hash || ''])) },
    ...contracts.map((c, i) => ({ name: `contrats/${String(i + 1).padStart(3, '0')}-${safe(who(c.user_id))}.txt`, data: `${c.title}\n\n${c.body}\n` })),
    { name: 'messages.csv', data: csv(['Date (Paris)', 'Conversation', 'Auteur', 'Message'],
      msgs.map((m) => [ts(m.created_at), convName.get(m.conv_id) || '', who(m.user_id), m.deleted ? '(supprimé)' : `${m.body}${m.file_id ? ' [pièce jointe]' : ''}`])) },
    { name: 'historique.csv', data: csv(['Date (Paris)', 'Par', 'Pour', 'Jour', 'Changement', 'Avant', 'Après'],
      audit.map((a) => [ts(a.created_at), who(a.actor_id), who(a.target_user_id), a.event_day || '', a.summary, a.before_value, a.after_value])) },
    { name: 'consultations-dossiers.csv', data: csv(['Date (Paris)', 'Par', 'Dossier de', 'Quoi', 'Détail'], access.map((a) => [ts(a.at), who(a.actor_id), who(a.target_user_id), a.kind, a.detail])) },
    { name: 'disponibilites.csv', data: csv(['Nom', 'Quand', 'De', 'À', 'Mot'],
      unavail.map((x) => [who(x.user_id), x.day || `chaque ${WD[x.weekday]}`, x.t_start || 'toute la journée', x.t_end || '', x.note])) },
    { name: 'echanges.csv', data: csv(['Proposé par', 'Pris par', 'Jour', 'De', 'À', 'Statut', 'Mot', 'Le'],
      swaps.map((w) => [who(w.from_user), who(w.to_user), w.day, w.t_start, w.t_end, w.status, w.note, ts(w.created_at)])) },
    { name: 'missions.csv', data: csv(['Jour', 'De', 'À', 'Poste', 'Places', 'Mot', 'Statut', 'Remplacement urgent', 'Créée le'],
      missions.map((m) => [m.day, m.t_start, m.t_end, m.poste === '*' ? 'toute l’équipe' : m.poste, m.places, m.note, m.status, yes(m.urgent), ts(m.created_at)])) },
    { name: 'activite.csv', data: csv(['Jour', 'Départs', 'Recouches', 'Couverts (total)'], occ.map((x) => [x.day, x.departs, x.recouches, x.covers])) },
    { name: 'couverts-par-service.csv', data: csv(['Jour', 'Service', 'Couverts'], covers.map((x) => [x.day, x.service, x.n])) },
    { name: 'chiffre-affaires.csv', data: csv(['Jour', 'Prévu (€)', 'Réalisé (€)'], revenue.map((x) => [x.day, x.forecast ?? '', x.actual ?? ''])) },
  ];
  // Les documents des salariés : joints tant que le fichier reste sous la limite, sinon listés seulement.
  let size = zip(files, new Date(), password).length;
  const docRows: unknown[][] = [];
  for (const d of docs) {
    const path = `documents/${safe(who(d.user_id))}/${safe(d.name)}`;
    let joined = false;
    if (size + d.size + 200 < MAX_BYTES) {
      const row = await one<{ data: Buffer }>('select data from documents where id = $1', [d.id]);
      if (row) { files.push({ name: path, data: row.data }); size += d.size + 200; joined = true; }
    }
    docRows.push([who(d.user_id), d.kind, d.name, Math.round(d.size / 1024), ts(d.created_at), joined ? path : 'trop lourd pour ce fichier : à télécharger depuis le dossier du salarié']);
  }
  files.push({ name: 'documents.csv', data: csv(['Salarié', 'Type', 'Nom', 'Taille (Ko)', 'Ajouté le', 'Dans ce fichier'], docRows) });
  files.unshift({ name: 'LISEZMOI.txt', data:
    `Données de ${o.name}, exportées de Relève le ${ts(new Date())} par ${u.name}.\r\n` +
    `Seulement cet établissement. Fichier chiffré (AES-256) avec le mot de passe choisi au téléchargement.\r\n\r\n` +
    `Les fichiers .csv s'ouvrent dans Excel (séparateur point-virgule, accents en UTF-8).\r\n` +
    `Heures en décimal (7,5 = 7 h 30). Dates au format AAAA-MM-JJ, heures de Paris.\r\n\r\n` +
    `equipe.csv : toutes les personnes, y compris celles qui ont quitté l'équipe.\r\n` +
    `horaires.csv : le planning (en cours et publié). pointages.csv : la badgeuse.\r\n` +
    `contrats/ : le texte de chaque contrat ; contrats.csv dit qui l'a signé et quand.\r\n` +
    `documents/ : les documents des dossiers salariés (documents.csv dit lesquels sont joints).\r\n` +
    `historique.csv : les changements de planning, d'accès et de clôture ; consultations-dossiers.csv : qui a ouvert quel dossier.\r\n` });
  const body = zip(files, new Date(), password);
  await q('insert into access_log(org_id, actor_id, target_user_id, kind, detail) values ($1, $2, null, $3, $4)', [org, u.id, 'export', `${files.length} fichiers`]).catch(() => 0);
  await q(`insert into planning_audit(org_id, actor_id, event_type, summary, after_value) values ($1, $2, 'data-export', $3, $4)`,
    [org, u.id, 'Export de toutes les données', `${files.length} fichiers, ${Math.round(body.length / 1024)} Ko`]).catch(() => 0);
  return new Response(new Uint8Array(body), {
    headers: {
      'content-type': 'application/zip', 'cache-control': 'private, no-store',
      'content-disposition': `attachment; filename="releve-${safe(o.name)}-${today()}-chiffre.zip"`,
    },
  });
}
