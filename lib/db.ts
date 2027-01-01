import { Pool, PoolClient, types } from 'pg';

// Les dates (type DATE) restent des textes AAAA-MM-JJ.
types.setTypeParser(1082, (v: string) => v);

const SCHEMA = `
begin;
select pg_advisory_xact_lock(4242017);
create table if not exists settings (key text primary key, value text not null);
create table if not exists orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'Hôtel',
  kiosk_token text not null unique,
  min_depart int not null default 35,
  min_recouche int not null default 20,
  work_minutes int not null default 420,
  housekeeping_poste text not null default 'Étages',
  presets jsonb not null default '[]',
  created_at timestamptz not null default now()
);
alter table orgs add column if not exists is_demo boolean not null default false;
alter table orgs add column if not exists city text not null default '';
alter table orgs add column if not exists search_key text not null default '';
alter table orgs add column if not exists convention text not null default 'hcr';
alter table orgs add column if not exists ratio_target numeric;
alter table orgs add column if not exists legal jsonb not null default '{}';
alter table orgs add column if not exists plan text;
alter table orgs add column if not exists services jsonb;
alter table orgs add column if not exists address text;
alter table orgs add column if not exists team_token text;
alter table users add column if not exists self_added_at timestamptz;
alter table users add column if not exists checked boolean not null default true;
alter table orgs add column if not exists postcode text;
alter table orgs add column if not exists lat double precision;
alter table orgs add column if not exists lon double precision;
alter table orgs add column if not exists covers_per_server int not null default 25;
alter table orgs add column if not exists covers_per_cook int not null default 35;
alter table orgs add column if not exists floor_postes text not null default 'Salle, Bar';
alter table orgs add column if not exists kitchen_postes text not null default 'Cuisine';
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  role text not null check (role in ('manager','employee')),
  name text not null,
  poste text not null default '',
  contract text not null default 'salarie' check (contract in ('salarie','interim')),
  mission_start date,
  mission_end date,
  weekly_hours numeric not null default 35,
  identifier text unique,
  password_hash text,
  invite_token text unique,
  badge_pin text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table users add column if not exists is_lead boolean not null default false;
alter table users add column if not exists counter_from date;
alter table users add column if not exists hourly_cost numeric;
alter table users add column if not exists minor boolean not null default false;
alter table users add column if not exists hire_date date;
alter table users add column if not exists dpae_at date;
alter table users add column if not exists dpae_ref text;
alter table users add column if not exists onboarding jsonb not null default '{}';
alter table users add column if not exists lead_postes text[] not null default '{}';
create unique index if not exists users_org_pin on users(org_id, badge_pin) where badge_pin is not null and active;
create table if not exists shifts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  d_on boolean not null default true,
  d_start text, d_end text, d_label text,
  p_on boolean not null default false,
  p_start text, p_end text, p_label text,
  updated_at timestamptz not null default now()
);
create index if not exists shifts_org_day on shifts(org_id, day);
create index if not exists shifts_user_day on shifts(user_id, day);
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  week_start date,
  title text not null,
  body text not null default '',
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index if not exists notif_user on notifications(user_id, seen_at);
create index if not exists notif_week on notifications(org_id, week_start);
create table if not exists clock_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('start','pause_start','pause_end','end')),
  at timestamptz not null default now()
);
create index if not exists clock_user_at on clock_events(user_id, at);
create table if not exists occupancy (
  org_id uuid not null references orgs(id) on delete cascade,
  day date not null,
  departs int not null default 0,
  recouches int not null default 0,
  primary key (org_id, day)
);
alter table occupancy add column if not exists covers int not null default 0;
-- Restaurant, café, commerce : couverts réservés (ou clients attendus) par jour et par service, et les paliers de chaque poste.
create table if not exists service_covers (
  org_id uuid not null references orgs(id) on delete cascade,
  day date not null,
  service text not null,
  n int not null,
  primary key (org_id, day, service)
);
alter table orgs add column if not exists cover_rules jsonb;
-- Minimum par poste et par service, tous les jours (facultatif) : « Réception · Nuit · au moins 1 ».
alter table orgs add column if not exists min_rules jsonb;
-- Un code d'absence sur un jour (CP, maladie…), repris d'un planning importé ou mis à la main.
create table if not exists absences (
  org_id uuid not null references orgs(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  code text not null,
  primary key (user_id, day)
);
-- Demandes d'absence faites par l'employé dans son appli : en attente, acceptées (marquées au planning), refusées ou annulées.
create table if not exists absence_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  code text not null,
  day_from date not null,
  day_to date not null,
  note text not null default '',
  status text not null default 'pending',
  answer text not null default '',
  decided_by uuid references users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists absence_requests_org on absence_requests(org_id, status, day_from);
create index if not exists absence_requests_user on absence_requests(user_id, day_to);
create index if not exists absences_org_day on absences(org_id, day);
-- Lectures de photos et de PDF (chiffres d'une autre appli) : limitées chaque jour par établissement.
create table if not exists read_hits (org_id uuid not null references orgs(id) on delete cascade, at timestamptz not null default now());
create index if not exists read_hits_org_at on read_hits(org_id, at);
create table if not exists push_subs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create table if not exists convs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  kind text not null check (kind in ('group','direct')),
  name text not null default '',
  announce boolean not null default false,
  all_members boolean not null default false,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create index if not exists convs_org on convs(org_id, last_at desc);
create table if not exists conv_members (
  conv_id uuid not null references convs(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  primary key (conv_id, user_id)
);
create index if not exists conv_members_user on conv_members(user_id);
create table if not exists conv_reads (
  conv_id uuid not null references convs(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  last_read timestamptz not null default now(),
  primary key (conv_id, user_id)
);
create table if not exists message_files (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  mime text not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  conv_id uuid not null references convs(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  body text not null default '',
  file_id uuid references message_files(id) on delete set null,
  deleted boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists messages_conv_at on messages(conv_id, created_at desc);
create table if not exists kiosk_fails (token text not null, at timestamptz not null default now());
create index if not exists kiosk_fails_token on kiosk_fails(token, at);
create table if not exists join_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  name text not null,
  identifier text not null,
  password_hash text not null,
  status text not null default 'pending' check (status in ('pending','refused')),
  created_at timestamptz not null default now()
);
create unique index if not exists join_requests_org_ident on join_requests(org_id, identifier);
create index if not exists join_requests_ident on join_requests(identifier);
create table if not exists revenue (
  org_id uuid not null references orgs(id) on delete cascade,
  day date not null,
  forecast numeric,
  actual numeric,
  primary key (org_id, day)
);
-- Besoins en personnel : combien de personnes par poste et par service, pour un jour de la semaine type (w0 = lundi) ou une date précise.
create table if not exists staff_needs (
  org_id uuid not null references orgs(id) on delete cascade,
  scope text not null,
  service text not null,
  poste text not null,
  n int not null,
  primary key (org_id, scope, service, poste)
);
create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null default 'autre',
  name text not null,
  mime text not null,
  size int not null,
  data bytea not null,
  uploaded_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists documents_user on documents(user_id, created_at);
create table if not exists contracts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null,
  status text not null default 'draft' check (status in ('draft','sent','signed','cancelled')),
  body_hash text,
  employer_name text, employer_sig text, employer_signed_at timestamptz, employer_ip text,
  employee_name text, employee_sig text, employee_signed_at timestamptz, employee_ip text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists contracts_user on contracts(user_id, created_at);
-- Journal des changements de planning : traçabilité des ajouts, modifications, retraits et publications.
create table if not exists planning_audit (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  actor_id uuid references users(id) on delete set null,
  target_user_id uuid references users(id) on delete set null,
  event_type text not null,
  event_day date,
  summary text not null,
  before_value text not null default '',
  after_value text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists planning_audit_org_created on planning_audit(org_id, created_at desc);
create table if not exists join_hits (ip text not null, at timestamptz not null default now());
create index if not exists join_hits_ip on join_hits(ip, at);
-- Disponibilités : l'employé indique quand il ne peut pas travailler, chaque semaine (weekday 0 = lundi) ou un jour précis.
create table if not exists unavailability (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  weekday smallint check (weekday between 0 and 6),
  day date,
  t_start text, t_end text,
  note text not null default '',
  created_at timestamptz not null default now(),
  check ((weekday is null) <> (day is null))
);
create index if not exists unavailability_user on unavailability(user_id);
-- Échanges d'horaires : un salarié propose son horaire publié, un collègue du même poste le prend, le responsable valide.
create table if not exists shift_swaps (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  shift_id uuid not null references shifts(id) on delete cascade,
  from_user uuid not null references users(id) on delete cascade,
  to_user uuid references users(id) on delete set null,
  day date not null, t_start text not null, t_end text not null,
  note text not null default '',
  status text not null default 'open',
  created_at timestamptz not null default now(),
  taken_at timestamptz, decided_at timestamptz,
  decided_by uuid references users(id) on delete set null
);
create index if not exists shift_swaps_org on shift_swaps(org_id, status, day);
-- Congés payés : un solde de départ (reprise de la paie) à une date ; le reste se calcule.
alter table users add column if not exists cp_base numeric;
alter table users add column if not exists cp_base_at date;
-- Heures validées par le responsable, semaine par semaine (avec les minutes validées, pour voir un changement après coup).
create table if not exists hours_validations (
  org_id uuid not null references orgs(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  week_start date not null,
  worked_min int not null,
  validated_by uuid references users(id) on delete set null,
  validated_at timestamptz not null default now(),
  primary key (user_id, week_start)
);
-- Missions d'extras : un horaire à pourvoir, envoyé aux personnes du poste ; elles se proposent, le responsable choisit.
create table if not exists missions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  day date not null, t_start text not null, t_end text not null,
  poste text not null, places int not null default 1, note text not null default '',
  status text not null default 'open',
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists missions_org on missions(org_id, status, day);
create table if not exists mission_applicants (
  mission_id uuid not null references missions(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  status text not null default 'applied',
  created_at timestamptz not null default now(),
  primary key (mission_id, user_id)
);
-- Plusieurs établissements : les établissements qu'un compte de direction peut ouvrir (l'établissement ouvert est users.org_id).
create table if not exists org_access (
  user_id uuid not null references users(id) on delete cascade,
  org_id uuid not null references orgs(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, org_id)
);
-- Compétences : les autres postes qu'une personne sait tenir (une femme de chambre qui remplace la gouvernante).
alter table users add column if not exists skills text[] not null default '{}';
-- Accès de la direction : administrateur du groupe (vide = ancien compte), direction d'un établissement, RH, comptabilité.
alter table users add column if not exists access text;
-- Double authentification (application d'authentification, code à 6 chiffres).
alter table users add column if not exists totp_secret text;
alter table users add column if not exists totp_on boolean not null default false;
-- Jour où la personne a quitté l'équipe (pour l'évolution des effectifs).
alter table users add column if not exists left_at date;
-- Remplacement d'urgence : une mission qui remplace l'horaire d'une personne absente, envoyée à certaines personnes.
alter table missions add column if not exists urgent boolean not null default false;
alter table missions add column if not exists replaces_shift uuid references shifts(id) on delete set null;
alter table missions add column if not exists replaces_user uuid references users(id) on delete set null;
alter table missions add column if not exists invited uuid[];
-- Clôture du mois : le mois est vérifié puis verrouillé ; on peut le rouvrir exceptionnellement (motif gardé dans l'historique).
create table if not exists month_closures (
  org_id uuid not null references orgs(id) on delete cascade,
  month text not null,
  status text not null default 'closed',
  closed_by uuid references users(id) on delete set null,
  closed_at timestamptz not null default now(),
  reopened_by uuid references users(id) on delete set null,
  reopened_at timestamptz,
  reason text not null default '',
  primary key (org_id, month)
);
-- Qui a consulté le dossier d'un salarié (dossier, document, contrat).
create table if not exists access_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  actor_id uuid references users(id) on delete set null,
  target_user_id uuid references users(id) on delete set null,
  kind text not null,
  detail text not null default '',
  at timestamptz not null default now()
);
create index if not exists access_log_org on access_log(org_id, at desc);
create index if not exists access_log_target on access_log(target_user_id, at desc);
-- Centre d'aide : les problèmes signalés depuis l'appli, et la réponse du support.
create table if not exists support_tickets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references orgs(id) on delete set null,
  user_id uuid references users(id) on delete set null,
  name text not null default '',
  contact text not null default '',
  subject text not null,
  body text not null,
  page text not null default '',
  ua text not null default '',
  status text not null default 'open',
  answer text not null default '',
  created_at timestamptz not null default now(),
  answered_at timestamptz
);
create index if not exists support_tickets_status on support_tickets(status, created_at desc);
create table if not exists support_hits (ip text not null, at timestamptz not null default now());
-- Lien d'accès à la direction (RH, comptabilité…) : valable 7 jours, un seul usage.
alter table users add column if not exists invite_expires timestamptz;
-- Codes de secours de la double authentification (empreintes), chacun utilisable une fois.
alter table users add column if not exists totp_recovery text[] not null default '{}';
-- Connexions ratées (par identifiant et par adresse IP), pour faire attendre de plus en plus longtemps après plusieurs échecs.
create table if not exists login_fails (key text not null, at timestamptz not null default now());
create index if not exists login_fails_key on login_fails(key, at);
-- Paie : matricule de chaque salarié dans le logiciel de paie, et correspondance des codes pour l'export Silae.
alter table users add column if not exists payroll_id text;
alter table orgs add column if not exists payroll jsonb not null default '{}';
-- API Relève : clés données par la direction (on ne garde que leur empreinte), et appels récents (limite par minute).
create table if not exists api_keys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  name text not null,
  prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default '{}',
  org_ids uuid[] not null default '{}',
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists api_keys_org on api_keys(org_id);
create table if not exists api_calls (key_id uuid not null references api_keys(id) on delete cascade, at timestamptz not null default now(), method text not null default '', path text not null default '', status int not null default 0);
create index if not exists api_calls_key on api_calls(key_id, at);
-- Chambres de l'hôtel (numéro, étage, difficulté) et leur journée : départ ou recouche, qui la fait, où elle en est.
create table if not exists rooms (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  number text not null,
  floor text not null default '',
  weight numeric not null default 1,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists rooms_org_number on rooms(org_id, number) where active;
create table if not exists room_days (
  org_id uuid not null references orgs(id) on delete cascade,
  room_id uuid not null references rooms(id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('depart', 'recouche')),
  assignee uuid references users(id) on delete set null,
  status text not null default 'todo' check (status in ('todo', 'doing', 'done', 'blocked')),
  note text not null default '',
  started_at timestamptz, done_at timestamptz, checked_at timestamptz,
  checked_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (room_id, day)
);
create index if not exists room_days_org_day on room_days(org_id, day);
-- Cahier de consignes : ce qu'une équipe transmet à une autre (service, responsable, date limite, statut), avec « lu » et réponses.
create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  service text not null,
  title text not null,
  body text not null default '',
  author_id uuid references users(id) on delete set null,
  assignee_id uuid references users(id) on delete set null,
  due_day date,
  urgent boolean not null default false,
  status text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  done_by uuid references users(id) on delete set null,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notes_org on notes(org_id, status, created_at desc);
create table if not exists note_reads (note_id uuid not null references notes(id) on delete cascade, user_id uuid not null references users(id) on delete cascade, at timestamptz not null default now(), primary key (note_id, user_id));
create table if not exists note_comments (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references notes(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists note_comments_note on note_comments(note_id, created_at);
create index if not exists support_hits_ip on support_hits(ip, at);
commit;
`;

let pool: Pool | null = null;
let ready: Promise<void> | null = null;

function getPool() {
  if (pool) return pool;
  const raw = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!raw) throw new Error("La base de données n'est pas branchée (variable DATABASE_URL manquante).");
  const u = new URL(raw);
  const local = ['localhost', '127.0.0.1', '::1'].includes(u.hostname);
  for (const k of ['sslmode', 'channel_binding', 'pgbouncer', 'supa']) u.searchParams.delete(k);
  pool = new Pool({ connectionString: u.toString(), ssl: local ? undefined : { rejectUnauthorized: false }, max: 5 });
  return pool;
}

async function ensure() {
  if (!ready) {
    ready = getPool().query(SCHEMA).then(() => undefined);
    ready.catch(() => { ready = null; });
  }
  return ready;
}

export async function q<T = any>(text: string, params: any[] = []): Promise<T[]> {
  await ensure();
  const r = await getPool().query(text, params);
  return r.rows as T[];
}

export async function one<T = any>(text: string, params: any[] = []): Promise<T | null> {
  const rows = await q<T>(text, params);
  return rows[0] ?? null;
}

export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  await ensure();
  const c = await getPool().connect();
  try {
    await c.query('begin');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function getSetting(key: string, make: () => string) {
  const row = await one<{ value: string }>('select value from settings where key=$1', [key]);
  if (row) return row.value;
  await q('insert into settings(key, value) values ($1, $2) on conflict (key) do nothing', [key, make()]);
  return (await one<{ value: string }>('select value from settings where key=$1', [key]))!.value;
}
