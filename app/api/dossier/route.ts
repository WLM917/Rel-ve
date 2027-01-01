import { createHash } from 'crypto';
import { accessOf, currentUser, type User } from '@/lib/auth';
import { can } from '@/lib/access';
import { buildContract, contractTitle, CONTRACT_KINDS, DOC_KINDS, EMPLOYEE_DOC_KINDS, ONBOARDING, type ContractKind } from '@/lib/contracts';
import { one, q } from '@/lib/db';
import { AuthError, fail, guard, ok, originOf, readBody, str, UserError } from '@/lib/http';
import { sendPush } from '@/lib/push';
import { addDays, isDate, today } from '@/lib/util';

export const dynamic = 'force-dynamic';

// Le dossier d'un salarié : réservé à la direction, et au salarié lui-même pour son propre dossier.
const MAX_FILE = 3 * 1024 * 1024;
const MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

// La direction et la RH ouvrent les dossiers ; la comptabilité non.
const boss = (u: User) => u.role === 'manager' && can.dossiers(accessOf(u));
/** Garder la trace de qui a consulté le dossier d'un salarié (jamais bloquant). */
async function logAccess(u: User, target: string, kind: string, detail = '') {
  if (target === u.id) return;
  // Une seule ligne par dossier et par quart d'heure (le dossier se recharge après chaque changement).
  await q(`insert into access_log(org_id, actor_id, target_user_id, kind, detail)
           select $1, $2, $3, $4, $5 where not exists (select 1 from access_log where actor_id = $2 and target_user_id = $3 and kind = $4 and detail = $5 and at > now() - interval '15 minutes')`,
    [u.org_id, u.id, target, kind, detail.slice(0, 200)]).catch(() => 0);
}

async function who() {
  const u = await currentUser();
  if (!u) throw new AuthError('Connectez-vous.');
  return u;
}

async function personFor(u: User, userId: unknown) {
  const id = String(userId || (u.role === 'employee' ? u.id : ''));
  if (!boss(u) && id !== u.id) throw new AuthError(u.role === 'manager' ? 'Les dossiers des salariés ne font pas partie de votre accès.' : 'Ce dossier ne vous appartient pas.');
  const p = await one<any>(
    `select id, name, poste, contract, weekly_hours, hire_date, dpae_at, dpae_ref, onboarding, mission_start, mission_end
       from users where id::text = $1 and org_id = $2 and role = 'employee' and active`, [id, u.org_id]);
  if (!p) throw new UserError('Salarié introuvable.');
  return p;
}

const fr = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const ip = (req: Request) => (req.headers.get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 64) || 'inconnue';
const hash = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const sigOk = (s: unknown) => typeof s === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s) && s.length < 300_000;

async function dossier(u: User, p: any) {
  const [docs, contracts, org] = await Promise.all([
    q<any>('select id, kind, name, mime, size, created_at, uploaded_by from documents where user_id = $1 order by created_at desc', [p.id]),
    q<any>(`select id, kind, title, body, status, body_hash, employer_name, employer_signed_at, employee_name, employee_signed_at, created_at, sent_at
              from contracts where user_id = $1 and status <> 'cancelled' order by created_at desc`, [p.id]),
    one<any>('select name, city, convention, legal from orgs where id = $1', [u.org_id]),
  ]);
  const has = (k: string) => docs.some((d) => d.kind === k);
  const ob = p.onboarding || {};
  const t = today();
  const dpaeDue = p.hire_date ? { from: addDays(p.hire_date, -8), until: p.hire_date, late: !p.dpae_at && p.hire_date < t } : null;
  const checklist = ONBOARDING.map((it) => {
    let done = false, detail = '';
    if (it.key === 'dpae') {
      done = !!p.dpae_at;
      detail = done ? `Déclarée le ${fr(p.dpae_at)}${p.dpae_ref ? `, récépissé n° ${p.dpae_ref}` : ''}`
        : dpaeDue ? (dpaeDue.late ? `En retard : l’embauche date du ${fr(p.hire_date)}. À faire tout de suite.`
          : p.hire_date === t ? 'À faire aujourd’hui, avant la prise de poste.'
          : `À faire entre le ${fr(dpaeDue.from)} et le ${fr(dpaeDue.until)}, avant la prise de poste.`)
        : 'Indiquez la date d’embauche dans la fiche pour connaître le délai.';
    } else if (it.key === 'contrat') {
      done = contracts.some((c) => c.status === 'signed') || has('contrat');
      detail = done ? 'Signé' : contracts.some((c) => c.status === 'sent') ? 'Envoyé, en attente de la signature du salarié' : '';
    } else if (it.doc) {
      done = has(it.doc);
    } else if (it.manual) {
      done = !!ob[it.key];
      if (done) detail = `Fait le ${fr(ob[it.key])}`;
    }
    return { ...it, done, detail };
  });
  return {
    person: { id: p.id, name: p.name, poste: p.poste, contract: p.contract, weekly_hours: Number(p.weekly_hours), hire_date: p.hire_date, dpae_at: p.dpae_at, dpae_ref: p.dpae_ref, mission_start: p.mission_start, mission_end: p.mission_end },
    org: { name: org.name, city: org.city, convention: org.convention, legal: boss(u) ? org.legal || {} : undefined },
    checklist: boss(u) ? checklist : undefined,
    docs, contracts: boss(u) ? contracts : contracts.filter((c) => c.status !== 'draft'), docKinds: DOC_KINDS, employeeKinds: EMPLOYEE_DOC_KINDS, contractKinds: CONTRACT_KINDS,
    me: { role: u.role, id: u.id },
    // Les dernières consultations de ce dossier (par la direction, la RH), pour la direction.
    views: boss(u) ? (await q<any>(`select l.at, l.kind, l.detail, a.name as by from access_log l left join users a on a.id = l.actor_id
                                     where l.target_user_id = $1 order by l.at desc limit 8`, [p.id])) : undefined,
  };
}

export const GET = guard(async (req) => {
  const u = await who();
  const sp = new URL(req.url).searchParams;
  if (sp.get('view') === 'file') {
    const d = await one<any>('select d.*, u.org_id as uorg from documents d join users u on u.id = d.user_id where d.id::text = $1', [sp.get('id') || '']);
    if (!d || d.uorg !== u.org_id || (!boss(u) && d.user_id !== u.id)) return fail('Document introuvable.', 404);
    await logAccess(u, d.user_id, 'document', d.name);
    return new Response(d.data, {
      headers: {
        'content-type': d.mime, 'content-length': String(d.size), 'cache-control': 'private, no-store',
        'content-disposition': `${sp.get('download') ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(d.name)}`,
        'x-content-type-options': 'nosniff',
      },
    });
  }
  const p = await personFor(u, sp.get('userId'));
  await logAccess(u, p.id, 'dossier');
  return ok(await dossier(u, p));
});

export const POST = guard(async (req) => {
  const u = await who();
  const b = await readBody(req);
  const owner = boss(u);
  const needOwner = () => { if (!owner) throw new AuthError('Réservé à la direction.'); };

  switch (b.action) {
    case 'upload': {
      const p = await personFor(u, b.userId);
      const kind = DOC_KINDS[b.kind] ? String(b.kind) : 'autre';
      if (!owner && !EMPLOYEE_DOC_KINDS.includes(kind)) throw new UserError('Ce type de document est déposé par la direction.');
      const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.data || ''));
      if (!m || !MIMES.includes(m[1])) throw new UserError('Envoyez un PDF ou une photo (JPEG, PNG).');
      const buf = Buffer.from(m[2], 'base64');
      if (!buf.length || buf.length > MAX_FILE) throw new UserError('Le fichier doit faire moins de 3 Mo.');
      const name = str(b.name, 120).replace(/[\\/\r\n"]/g, '_') || `${DOC_KINDS[kind]}.${m[1] === 'application/pdf' ? 'pdf' : 'jpg'}`;
      const count = await one<{ n: number }>('select count(*)::int as n from documents where user_id = $1', [p.id]);
      if ((count?.n || 0) >= 60) throw new UserError('Ce dossier contient déjà 60 documents : supprimez-en avant d’en ajouter.');
      const r = await one<{ id: string }>(
        'insert into documents(org_id, user_id, kind, name, mime, size, data, uploaded_by) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id',
        [u.org_id, p.id, kind, name, m[1], buf.length, buf, u.id]);
      return ok({ id: r!.id });
    }

    case 'delete-doc': {
      needOwner();
      const r = await one('delete from documents where id::text = $1 and org_id = $2 returning id', [String(b.id || ''), u.org_id]);
      if (!r) throw new UserError('Document introuvable.');
      return ok();
    }

    case 'dpae': {
      needOwner();
      const p = await personFor(u, b.userId);
      if (b.clear) { await q('update users set dpae_at = null, dpae_ref = null where id = $1', [p.id]); return ok(); }
      if (!isDate(b.date)) throw new UserError('Indiquez la date à laquelle la DPAE a été envoyée.');
      await q('update users set dpae_at = $1, dpae_ref = $2 where id = $3', [b.date, str(b.ref, 60) || null, p.id]);
      return ok();
    }

    case 'check': {
      needOwner();
      const p = await personFor(u, b.userId);
      const it = ONBOARDING.find((x) => x.key === b.key && x.manual);
      if (!it) throw new UserError('Étape inconnue.');
      const ob = { ...(p.onboarding || {}) };
      if (b.done) ob[it.key] = today(); else delete ob[it.key];
      await q('update users set onboarding = $1 where id = $2', [ob, p.id]);
      return ok();
    }

    case 'contract-create': {
      needOwner();
      const p = await personFor(u, b.userId);
      const kind = (Object.keys(CONTRACT_KINDS).includes(b.kind) ? b.kind : 'cdi') as ContractKind;
      const f = b.fields || {};
      if (!isDate(f.start)) throw new UserError('Indiquez la date de début.');
      if ((kind === 'cdd' || kind === 'saisonnier') && !isDate(f.end)) throw new UserError('Indiquez la date de fin du contrat.');
      if (f.end && isDate(f.end) && f.end < f.start) throw new UserError('La date de fin doit venir après la date de début.');
      const weekly = Number(String(f.weeklyHours ?? p.weekly_hours).replace(',', '.'));
      if (!(weekly > 0 && weekly <= 48)) throw new UserError('Les heures par semaine doivent être entre 1 et 48.');
      const org = await one<any>('select name, city, convention, legal from orgs where id = $1', [u.org_id]);
      const body = buildContract(kind, {
        poste: str(f.poste, 60) || p.poste, start: f.start, end: isDate(f.end) ? f.end : undefined, weeklyHours: weekly,
        hourly: str(f.hourly, 12), trial: str(f.trial, 60), motif: str(f.motif, 300), place: str(f.place, 160), schedule: str(f.schedule, 300),
      }, { name: p.name }, org, org.legal || {});
      const r = await one<{ id: string }>(
        'insert into contracts(org_id, user_id, kind, title, body) values ($1, $2, $3, $4, $5) returning id',
        [u.org_id, p.id, kind, contractTitle(kind, p.name), body]);
      return ok({ id: r!.id });
    }

    case 'contract-update': {
      needOwner();
      const body = String(b.body || '').slice(0, 60000);
      if (body.trim().length < 50) throw new UserError('Le texte du contrat est trop court.');
      const r = await one("update contracts set body = $1 where id::text = $2 and org_id = $3 and status = 'draft' returning id", [body, String(b.id || ''), u.org_id]);
      if (!r) throw new UserError('Ce contrat ne peut plus être modifié : il a déjà été envoyé.');
      return ok();
    }

    case 'contract-send': {
      needOwner();
      if (!sigOk(b.signature)) throw new UserError('Signez dans le cadre avant d’envoyer.');
      const name = str(b.name, 80);
      if (name.length < 3) throw new UserError('Indiquez votre nom et votre fonction.');
      const c = await one<any>("select id, user_id, body, title from contracts where id::text = $1 and org_id = $2 and status = 'draft'", [String(b.id || ''), u.org_id]);
      if (!c) throw new UserError('Ce contrat a déjà été envoyé.');
      await q(
        `update contracts set status = 'sent', sent_at = now(), body_hash = $1, employer_name = $2, employer_sig = $3, employer_signed_at = now(), employer_ip = $4
          where id = $5`, [hash(c.body), name, b.signature, ip(req), c.id]);
      await q('insert into notifications(org_id, user_id, week_start, title, body) values ($1, $2, null, $3, $4)',
        [u.org_id, c.user_id, 'Un contrat attend votre signature', `${c.title}. Ouvrez « Mon dossier » dans l'appli pour le lire et le signer.`]).catch(() => 0);
      await sendPush([c.user_id], { title: 'Un contrat attend votre signature', body: 'Ouvrez Relève pour le lire et le signer.', url: '/espace#profil' }, originOf(req)).catch(() => 0);
      return ok();
    }

    case 'contract-sign': {
      if (owner) throw new UserError('C’est le salarié qui signe ici.');
      if (!sigOk(b.signature)) throw new UserError('Signez dans le cadre.');
      const name = str(b.name, 80);
      if (name.length < 3) throw new UserError('Tapez votre prénom et votre nom.');
      if (b.agree !== true) throw new UserError('Cochez la case « J’ai lu et j’accepte ce contrat ».');
      const c = await one<any>("select id, body, body_hash from contracts where id::text = $1 and user_id = $2 and status = 'sent'", [String(b.id || ''), u.id]);
      if (!c) throw new UserError('Ce contrat n’est pas à signer.');
      if (hash(c.body) !== c.body_hash) throw new UserError('Le contrat a été modifié depuis son envoi : demandez à la direction de le renvoyer.');
      await q(`update contracts set status = 'signed', employee_name = $1, employee_sig = $2, employee_signed_at = now(), employee_ip = $3 where id = $4`,
        [name, b.signature, ip(req), c.id]);
      const managers = await q<{ id: string }>("select id from users where org_id = $1 and role = 'manager' and active", [u.org_id]);
      await sendPush(managers.map((m) => m.id), { title: 'Contrat signé', body: `${u.name} a signé son contrat.`, url: '/gestion#equipe' }, originOf(req)).catch(() => 0);
      return ok();
    }

    case 'contract-cancel': {
      needOwner();
      const r = await one("update contracts set status = 'cancelled' where id::text = $1 and org_id = $2 and status in ('draft', 'sent') returning id", [String(b.id || ''), u.org_id]);
      if (!r) throw new UserError('Un contrat signé ne peut pas être annulé ici.');
      return ok();
    }

    default: throw new UserError('Action inconnue.');
  }
});
