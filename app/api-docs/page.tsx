import Link from 'next/link';

export const metadata = {
  title: 'Relève · API',
  description: 'API Relève : lire l’équipe, le planning, les absences, les pointages et les variables de paie ; envoyer l’activité (chambres, couverts, chiffre d’affaires).',
};

const BASE = 'https://releveplanning.com/api/v1';

type Ep = { m: 'GET' | 'POST'; path: string; scope: string; what: string; params?: [string, string][]; body?: string; out: string };

const EPS: Ep[] = [
  { m: 'GET', path: '/establishments', scope: 'toutes les clés', what: 'Les établissements que la clé ouvre (un seul, ou plusieurs pour une clé de groupe).',
    out: `{ "data": [ { "id": "7c1e…", "name": "Hôtel Sérénade", "kind": "Hôtel", "city": "Paris", "postcode": "75007" } ] }` },
  { m: 'GET', path: '/employees', scope: 'planning:read', what: 'L’équipe active : poste, compétences, contrat, heures par semaine, dates, matricule de paie. Jamais de coordonnées, de salaire ni de code badgeuse.',
    params: [['establishment', 'facultatif (obligatoire pour une clé de groupe)']],
    out: `{ "establishment": "7c1e…", "data": [ { "id": "a41f…", "name": "Léa Fontaine", "job": "Femme de chambre", "skills": ["Gouvernante"],
  "contract": "employee", "weekly_hours": 35, "hire_date": "2024-03-01", "mission_start": null, "mission_end": null,
  "payroll_id": "00042", "team_manager": false } ] }` },
  { m: 'GET', path: '/shifts', scope: 'planning:read', what: 'Les horaires publiés (ce que voit l’équipe). Avec status=planned : le planning en cours, publié ou non.',
    params: [['from, to', 'obligatoires, AAAA-MM-JJ, 93 jours au plus'], ['status', 'published (par défaut) ou planned'], ['establishment', 'facultatif']],
    out: `{ "from": "2027-01-04", "to": "2027-01-10", "status": "published", "data": [
  { "id": "…", "employee_id": "a41f…", "date": "2027-01-04", "start": "07:00", "end": "14:30", "label": "Matin", "published": true } ] }` },
  { m: 'GET', path: '/absences', scope: 'planning:read', what: 'Les absences, jour par jour (CP, RTT, arrêt maladie, formation, codes de l’établissement).',
    params: [['from, to', 'obligatoires'], ['establishment', 'facultatif']],
    out: `{ "data": [ { "employee_id": "a41f…", "date": "2027-01-06", "code": "CP", "label": "Congés payés" } ] }` },
  { m: 'GET', path: '/timeclock', scope: 'hours:read', what: 'Les pointages de la badgeuse, regroupés par service : arrivée, départ, pause, minutes travaillées.',
    params: [['from, to', 'obligatoires'], ['establishment', 'facultatif']],
    out: `{ "data": [ { "employee_id": "a41f…", "date": "2027-01-04", "start": "06:58", "end": "14:31", "pause_minutes": 30,
  "worked_minutes": 423, "in_progress": false, "missing_end": false } ] }` },
  { m: 'GET', path: '/payroll', scope: 'hours:read', what: 'Les variables de paie du mois : heures prévues et badgées, heures sup par taux, complémentaires, nuit, jours fériés, 1er mai, absences. Les heures sup se calculent par semaine ; une semaine compte dans le mois où elle se termine.',
    params: [['month', 'obligatoire, AAAA-MM'], ['establishment', 'facultatif']],
    out: `{ "month": "2026-12", "convention": "hcr", "data": [ { "employee_id": "a41f…", "payroll_id": "00042", "worked_hours": 151.5,
  "overtime": [ { "rate": 10, "hours": 4 }, { "rate": 20, "hours": 0 }, { "rate": 50, "hours": 0 } ], "night_hours": 0,
  "holiday_hours": 7, "absences": [ { "code": "CP", "from": "2026-12-21", "to": "2026-12-24", "days": 4 } ] } ] }` },
  { m: 'POST', path: '/occupancy', scope: 'activity:write', what: 'Hôtel : les chambres à faire par jour (départs et recouches), par exemple depuis un export de votre logiciel hôtelier. Relève en déduit le personnel nécessaire aux étages.',
    body: `{ "days": [ { "date": "2027-01-08", "departures": 18, "stayovers": 22 } ] }`, out: `{ "establishment": "7c1e…", "saved": 1 }` },
  { m: 'POST', path: '/covers', scope: 'activity:write', what: 'Restaurant : les couverts par jour et par service (identifiant du service, par exemple midi ou soir).',
    body: `{ "days": [ { "date": "2027-01-08", "service": "soir", "covers": 130 } ] }`, out: `{ "saved": 1 }` },
  { m: 'POST', path: '/revenue', scope: 'activity:write', what: 'Le chiffre d’affaires HT par jour, prévu et/ou réalisé (Pilotage : ratio masse salariale / CA).',
    body: `{ "days": [ { "date": "2027-01-07", "actual": 2450.5 }, { "date": "2027-01-08", "forecast": 2900 } ] }`, out: `{ "saved": 2 }` },
];

const box: React.CSSProperties = { background: '#0a0907', border: '1px solid var(--line2)', borderRadius: 12, padding: 12, overflowX: 'auto', fontSize: 13, whiteSpace: 'pre', margin: 0 };

export default function Page() {
  return (
    <main className="wrap" style={{ paddingTop: 28, paddingBottom: 60, maxWidth: 900 }}>
      <div className="stack" style={{ gap: 22 }}>
        <Link href="/" className="mute small">← Relève</Link>
        <div className="stack" style={{ gap: 8 }}>
          <h1>API Relève</h1>
          <p className="soft" style={{ margin: 0 }}>Pour brancher les outils d’un établissement ou d’un groupe sur Relève : lire l’équipe, le planning, les absences, les pointages et les variables de paie ; envoyer l’activité (chambres à faire, couverts, chiffre d’affaires). Description OpenAPI : <a href="/api/v1/openapi.json">/api/v1/openapi.json</a>.</p>
        </div>

        <section className="stack" style={{ gap: 8 }}>
          <h2>Clé et droits</h2>
          <p className="soft" style={{ margin: 0 }}>La direction crée une clé dans Réglages → API et intégrations, avec un nom, des droits et une durée. La clé (« rlv_… ») n’est affichée qu’une fois ; Relève n’en garde que l’empreinte. Elle se révoque à tout moment, et chaque appel est daté dans Réglages.</p>
          <ul className="soft" style={{ margin: 0, paddingLeft: 20 }}>
            <li><b>planning:read</b> : équipe, planning publié, absences.</li>
            <li><b>hours:read</b> : pointages et variables de paie.</li>
            <li><b>activity:write</b> : envoyer les chambres, les couverts, le chiffre d’affaires.</li>
          </ul>
          <pre style={box}>{`curl ${BASE}/shifts?from=2027-01-04&to=2027-01-10 \\
  -H "Authorization: Bearer rlv_VOTRE_CLE"`}</pre>
          <p className="soft small" style={{ margin: 0 }}>Une clé de groupe (créée par l’administrateur du groupe) ouvre plusieurs établissements : ajoutez alors <code>establishment=&lt;id&gt;</code> (voir <code>/establishments</code>). Appelez l’API depuis un serveur, jamais depuis une page web ou une appli publique : la clé serait visible.</p>
        </section>

        <section className="stack" style={{ gap: 8 }}>
          <h2>Limites et erreurs</h2>
          <ul className="soft" style={{ margin: 0, paddingLeft: 20 }}>
            <li>120 appels par minute et par clé ; 93 jours au plus par lecture ; 400 jours au plus par envoi.</li>
            <li>Dates AAAA-MM-JJ, heures HH:MM (heure de Paris), durées en minutes ou en heures décimales (7.5 = 7 h 30).</li>
            <li>Réponses en JSON. Une erreur renvoie un code HTTP et <code>{`{ "error": { "code": "…", "message": "…" } }`}</code> : 400 données invalides, 401 clé absente, inconnue, révoquée ou expirée, 403 droit manquant, 404 inconnu, 429 trop d’appels.</li>
            <li>Un envoi remplace les valeurs du même jour (et du même service pour les couverts). Il est noté dans l’historique de l’établissement.</li>
          </ul>
        </section>

        <section className="stack" style={{ gap: 14 }}>
          <h2>Points d’accès</h2>
          {EPS.map((e) => (
            <div key={e.m + e.path} className="card stack" style={{ gap: 8 }}>
              <div className="row" style={{ gap: 10 }}>
                <span className="pill gold">{e.m}</span><b style={{ fontFamily: 'ui-monospace, monospace' }}>/api/v1{e.path}</b><span className="mute small">droit : {e.scope}</span>
              </div>
              <div className="soft small">{e.what}</div>
              {e.params && <div className="small">{e.params.map(([k, v]) => <div key={k}><code>{k}</code> <span className="mute">: {v}</span></div>)}</div>}
              {e.body && <><div className="mute small">Corps (JSON)</div><pre style={box}>{e.body}</pre></>}
              <div className="mute small">Réponse</div>
              <pre style={box}>{e.out}</pre>
            </div>
          ))}
        </section>

        <section className="stack" style={{ gap: 8 }}>
          <h2>Exemple : envoyer les chambres du lendemain chaque soir</h2>
          <p className="soft small" style={{ margin: 0 }}>Votre service informatique exporte les départs et recouches de votre logiciel hôtelier, puis les envoie à Relève. Relève ne se connecte jamais à votre logiciel hôtelier : c’est vous qui envoyez ce que vous voulez.</p>
          <pre style={box}>{`curl -X POST ${BASE}/occupancy \\
  -H "Authorization: Bearer rlv_VOTRE_CLE" -H "Content-Type: application/json" \\
  -d '{ "days": [ { "date": "2027-01-08", "departures": 18, "stayovers": 22 } ] }'`}</pre>
        </section>

        <section className="stack" style={{ gap: 8 }}>
          <h2>Paie : fichier Silae</h2>
          <p className="soft small" style={{ margin: 0 }}>Sans développement : Heures → Export vers Silae donne chaque mois le fichier au format standard de Silae (Matricule;Code;Valeur;Date début;Date fin), avec les codes de votre dossier Silae. Pour un autre logiciel de paie, <code>GET /payroll</code> donne les mêmes chiffres.</p>
        </section>
        <div className="mute small">Une question sur l’API ? <Link href="/aide#signaler">Signalez-la au support</Link>.</div>
      </div>
    </main>
  );
}
