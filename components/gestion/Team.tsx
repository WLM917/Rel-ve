'use client';
import { useCallback, useEffect, useState } from 'react';
import { dayMonth, fmtDay, today } from '@/lib/util';
import { ROLES } from '@/lib/roles';
import { api, CopyButton, useAction } from '../ui';
import { Dossier } from './Dossier';
import { ACCESS_HELP, ACCESS_LABEL, type Access } from '@/lib/access';

const POSTES = ['Salle', 'Runner', 'Bar', 'Cuisine', 'Plonge', 'Réception', 'Étages', 'Restaurant', 'Vente', 'Maintenance'];
const blank = { name: '', poste: '', contract: 'salarie', missionStart: today(), missionEnd: '', weeklyHours: 35, skills: [] as string[] };

/** Ce qui attend une réponse : les demandes pour rejoindre l'équipe (onglet Équipe) et les demandes d'absence (onglet Planning). */
export function usePending() {
  const [n, setN] = useState({ team: 0, absences: 0 });
  useEffect(() => {
    let live = true;
    const tick = () => api('/api/manager?view=pending').then((r) => { if (live) setN({ team: r.pending, absences: r.absences || 0 }); }).catch(() => {});
    tick();
    const t = setInterval(tick, 30000);
    const again = () => tick();
    window.addEventListener('releve:requests', again);
    return () => { live = false; clearInterval(t); window.removeEventListener('releve:requests', again); };
  }, []);
  return n;
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

function guess(req: any, free: any[]) {
  const full = fold(req.name), first = full.split(/\s+/)[0];
  return (free.find((p) => fold(p.name) === full) || free.find((p) => fold(p.name).split(/\s+/)[0] === first))?.id || 'new';
}

function Requests({ requests, team, reload, me }: { requests: any[]; team: any[]; reload: () => Promise<void>; me: any }) {
  const free = team.filter((p) => !p.activated);
  return (
    <div className="card stack" style={{ border: '1px solid var(--gold)', gap: 12 }}>
      <h3>Demandes pour rejoindre l'équipe ({requests.length})</h3>
      <div className="soft small">Ces personnes ont cherché votre établissement dans l'appli. Acceptez seulement celles qui travaillent chez vous : une fois acceptées, elles voient leur planning et les messages de l'équipe, jamais votre espace responsable.</div>
      {requests.map((r) => <Request key={r.id} r={r} free={free} reload={reload} only={!me.all && me.postes.length === 1 ? me.postes[0] : ''} />)}
      <datalist id="postes-rq">{POSTES.map((p) => <option key={p} value={p} />)}</datalist>
    </div>
  );
}

function Request({ r, free, reload, only }: any) {
  const [linkTo, setLinkTo] = useState<string>(() => guess(r, free));
  const [poste, setPoste] = useState(only || '');
  const [hours, setHours] = useState(35);
  const [refuse, setRefuse] = useState(false);
  const a = useAction();
  const done = async () => { await reload(); window.dispatchEvent(new Event('releve:requests')); };
  const id = `rq-${r.id}`;
  return (
    <div className="card line stack" style={{ gap: 10 }}>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div><b>{r.name}</b><div className="mute small">{r.identifier} · demande du {new Date(r.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</div></div>
      </div>
      <label className="field" htmlFor={`${id}-l`}>C'est qui dans votre équipe ?
        <select id={`${id}-l`} className="input" value={linkTo} onChange={(e) => setLinkTo(e.target.value)}>
          {free.map((p: any) => <option key={p.id} value={p.id}>{p.name} (fiche déjà créée, {p.poste || 'sans poste'})</option>)}
          <option value="new">Nouvelle personne : créer sa fiche</option>
        </select>
      </label>
      {linkTo === 'new' && (
        <div className="grid2">
          <label className="field" htmlFor={`${id}-p`}>Poste<input id={`${id}-p`} className="input" list="postes-rq" value={poste} onChange={(e) => setPoste(e.target.value)} maxLength={40} placeholder="Salle, Cuisine, Réception…" /></label>
          <label className="field" htmlFor={`${id}-h`}>Heures par semaine<input id={`${id}-h`} className="input" type="number" min={0} max={60} step={0.5} value={hours} onChange={(e) => setHours(Number(e.target.value))} /></label>
        </div>
      )}
      {refuse ? (
        <div className="row">
          <span className="soft small">Refuser la demande de {r.name.split(' ')[0]} ?</span>
          <button className="btn small danger" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/manager', { action: 'request-refuse', id: r.id }); await done(); })}>Refuser</button>
          <button className="btn small" onClick={() => setRefuse(false)}>Annuler</button>
        </div>
      ) : (
        <div className="row">
          <button className="btn gold small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/manager', { action: 'request-accept', id: r.id, linkTo, poste, weeklyHours: hours }); await done(); })}>Accepter</button>
          <button className="btn small" onClick={() => setRefuse(true)}>Refuser</button>
        </div>
      )}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

export function Team() {
  const [list, setList] = useState<any[] | null>(null);
  const [reqs, setReqs] = useState<any[]>([]);
  const [me, setMe] = useState<any>({ owner: true, all: true, postes: [] });
  const [direction, setDirection] = useState<any[]>([]);
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState('');
  const [origin, setOrigin] = useState('');
  const [teamToken, setTeamToken] = useState<string | null | undefined>(undefined);
  const [bulk, setBulk] = useState(false);
  const a = useAction();
  const load = useCallback(async () => { const r = await api('/api/manager?view=team'); setList(r.team); setReqs(r.requests || []); if (r.me) setMe(r.me); setDirection(r.direction || []); setTeamToken(r.teamToken); }, []);
  useEffect(() => { setOrigin(window.location.origin); load().catch((e) => a.setErr(e.message)); }, [load]);

  if (!list) return <p className="mute">{a.err || 'Chargement…'}</p>;
  const postes = [...new Set([...list.map((p) => (p.poste || '').trim()).filter(Boolean), ...(me.postes || [])])].sort();
  const ctx = { me, postes };
  const leads = list.filter((p) => p.is_lead), staff = list.filter((p) => !p.is_lead);
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row between">
        <h1>Mon équipe</h1>
        <div className="row" style={{ gap: 8 }}>
          {me.all && list.length > 1 && !bulk && <button className="btn" onClick={() => setBulk(true)}>Changer des postes</button>}
          {!adding && <button className="btn gold" onClick={() => setAdding(true)}>Ajouter une personne</button>}
        </div>
      </div>
      {bulk && <BulkPostes list={list} postes={postes} close={() => setBulk(false)} reload={load} />}
      {reqs.length > 0 && <Requests requests={reqs} team={list} reload={load} me={me} />}
      {!me.owner && !me.access && <div className="card line soft small">Vous êtes manager{me.all ? '' : ` de : ${me.postes.join(', ')}`}. Vous voyez et gérez {me.all ? 'toute l’équipe' : 'les personnes de ces postes'}. Les réglages de l'établissement, l'abonnement et la nomination des managers restent au responsable.</div>}
      {me.access === 'rh' && <div className="card line soft small">Accès Ressources humaines : fiches, dossiers, contrats, documents, congés et absences. Le planning se fait par la direction et les managers.</div>}
      {(me.owner || me.access === 'rh') && teamToken !== undefined && <TeamLink token={teamToken} origin={origin} onChange={setTeamToken} />}
      <div className="soft small">Vous pouvez aussi créer la fiche vous-même avec « Ajouter une personne » et lui envoyer son lien personnel. Chacun a un code à 4 chiffres pour la badgeuse.</div>
      {adding && (
        <PersonForm ctx={ctx} initial={{ ...blank, poste: !me.all && me.postes.length === 1 ? me.postes[0] : '' }} title="Nouvelle personne" onCancel={() => setAdding(false)}
          onSave={async (f: any) => { const r = await api('/api/manager', { action: 'employee-add', ...f }); setAdding(false); setFresh(r.id); await load(); }} />
      )}
      <Section role={ROLES[0]} count={direction.length}>
        {direction.map((d) => <DirectionCard key={d.id} d={d} me={me} origin={origin} reload={load} />)}
        {me.owner && <AccessInvite me={me} origin={origin} reload={load} />}
      </Section>
      <Section role={ROLES[1]} count={leads.length}>
        {leads.length === 0 && <div className="card line mute small">{me.owner ? "Aucun manager pour l'instant. Pour en nommer un : ouvrez la fiche d'un employé avec « Modifier », puis choisissez « Manager » dans « Rôle dans l'appli »." : 'Aucun autre manager.'}</div>}
        {leads.map((p) => <Person key={p.id} p={p} ctx={ctx} origin={origin} fresh={p.id === fresh} reload={load} />)}
      </Section>
      <Section role={ROLES[2]} count={staff.length}>
        {staff.length === 0 && !adding && <div className="card line mute small">Personne pour l'instant.</div>}
        {staff.map((p) => <Person key={p.id} p={p} ctx={ctx} origin={origin} fresh={p.id === fresh} reload={load} />)}
      </Section>
    </div>
  );
}

function Section({ role, count, children }: { role: (typeof ROLES)[number]; count: number; children: React.ReactNode }) {
  return (
    <section className="stack" style={{ gap: 10 }}>
      <div>
        <h2 style={{ font: '400 26px var(--title)', color: 'var(--gold2)', margin: 0 }}>{role.title} <span className="mute" style={{ font: '400 18px var(--body)' }}>({count})</span></h2>
        <div className="mute small">{role.who} · {role.does}</div>
      </div>
      <div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>{children}</div>
    </section>
  );
}

const leadLabel = (p: any) => (p.lead_postes?.length ? p.lead_postes.join(', ') : 'tous les services');

function Person({ p, ctx, origin, fresh, reload }: any) {
  const locked = !ctx.me.owner && p.is_lead && p.id !== ctx.me.id;
  const self = p.id === ctx.me.id;
  const [edit, setEdit] = useState(false);
  const [confirm, setConfirm] = useState<'' | 'reset' | 'remove'>('');
  const [dossier, setDossier] = useState(false);
  const a = useAction();
  const link = p.invite_token ? `${origin}/invitation/${p.invite_token}` : '';
  if (edit) {
    return (
      <PersonForm ctx={ctx} title={`Modifier ${p.name}`} onCancel={() => setEdit(false)}
        initial={{ name: p.name, poste: p.poste, contract: p.contract, missionStart: p.mission_start || today(), missionEnd: p.mission_end || '', weeklyHours: Number(p.weekly_hours), lead: !!p.is_lead, leadPostes: p.lead_postes || [], hourlyCost: p.hourly_cost == null ? '' : String(p.hourly_cost).replace('.', ','), minor: !!p.minor, hireDate: p.hire_date || '', skills: p.skills || [], payrollId: p.payroll_id || '' }}
        onSave={async (f: any) => { await api('/api/manager', { action: 'employee-update', id: p.id, ...f }); setEdit(false); await reload(); }} />
    );
  }
  const act = (action: string) => a.run(async () => { await api('/api/manager', { action, id: p.id }); setConfirm(''); await reload(); });
  const toCheck = p.self_added_at && !p.checked;
  return (
    <div className={`card stack${fresh || toCheck ? ' line' : ''}`} style={{ gap: 10, borderColor: fresh || toCheck ? 'var(--gold)' : undefined }}>
      {toCheck && (
        <div className="row between small" style={{ gap: 8 }}>
          <span style={{ color: 'var(--gold2)' }}>Nouveau : inscrit lui-même avec le lien d’équipe. Vérifiez son poste et ses heures.</span>
          <button className="btn small gold" disabled={a.busy} onClick={() => act('employee-checked')}>C’est bon</button>
        </div>
      )}
      <div className="row between" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <div><h3>{p.name}</h3><div className="mute small">{p.poste || 'Poste non indiqué'} · {String(Number(p.weekly_hours)).replace('.', ',')} h par semaine{p.minor ? ' · moins de 18 ans' : ''}</div>
          {p.leave && <LeaveLine p={p} locked={locked} reload={reload} />}</div>
        <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
          {p.is_lead && <span className="pill gold">Manager</span>}
          {p.contract === 'interim' ? <span className="pill gold">Intérim</span> : <span className="pill">Salarié</span>}
        </div>
      </div>
      {p.is_lead && <div className="soft small">Gère : {leadLabel(p)}</div>}
      {p.skills?.length > 0 && <div className="soft small">Sait aussi tenir : {p.skills.join(', ')}</div>}
      {p.contract === 'interim' && <div className="soft small">Mission du {dayMonth(p.mission_start)} au {dayMonth(p.mission_end)}</div>}
      {(ctx.me.dossiers ?? ctx.me.owner) && <DossierLine p={p} open={() => setDossier(true)} />}
      {dossier && <Dossier userId={p.id} onClose={() => { setDossier(false); reload(); }} />}
      <div className="row between">
        <span className="soft">Code badgeuse</span>
        <b style={{ font: '400 24px var(--title)', letterSpacing: 4, color: 'var(--gold2)' }}>{p.badge_pin}</b>
      </div>
      {p.activated ? <div className="small" style={{ color: 'var(--ok)' }}>Accès créé</div> : (
        <div className="stack" style={{ gap: 8 }}>
          <div className="small warn">Pas encore connecté : envoyez-lui son lien.</div>
          <div className="row">
            <CopyButton text={link} label="Copier le lien" className="btn gold small" />
            <button className="btn small" onClick={async () => {
              const text = `Bonjour ${p.name.split(' ')[0]}, voici ton lien pour voir ton planning : ${link}`;
              if (navigator.share) { try { await navigator.share({ text }); } catch { /* annulé */ } }
              else { try { await navigator.clipboard.writeText(text); } catch { window.prompt('Copiez ce message :', text); } }
            }}>Partager</button>
          </div>
        </div>
      )}
      {locked ? <div className="mute small">Seul le responsable peut modifier la fiche d'un autre manager.</div> : (
        <div className="row">
          <button className="btn small" onClick={() => setEdit(true)}>Modifier</button>
          <button className="btn small" onClick={() => setConfirm('reset')}>Nouveau lien</button>
          {!self && <button className="btn small danger" onClick={() => setConfirm('remove')}>Retirer</button>}
        </div>
      )}
      {confirm && (
        <div className="card line stack" style={{ gap: 8 }}>
          <div className="soft small">{confirm === 'reset'
            ? "Son ancien mot de passe ne marchera plus. Il devra recréer son accès avec le nouveau lien."
            : 'Cette personne disparaît du planning à partir d’aujourd’hui et ne peut plus se connecter.'}</div>
          <div className="row">
            <button className="btn small danger" disabled={a.busy} onClick={() => act(confirm === 'reset' ? 'employee-reset' : 'employee-remove')}>Confirmer</button>
            <button className="btn small" onClick={() => setConfirm('')}>Annuler</button>
          </div>
        </div>
      )}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

/** Un accès de direction : son type (administrateur, direction, RH, comptabilité), son lien s'il n'est pas encore activé. */
function DirectionCard({ d, me, origin, reload }: any) {
  const [edit, setEdit] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [pw, setPw] = useState('');
  const [link, setLink] = useState(d.invite ? `${origin}/invitation/${d.invite}` : '');
  const until = (x: string) => new Date(x).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const a = useAction();
  const canEdit = me.owner && !d.me && (d.access !== 'admin' || me.admin);
  const choices: Access[] = me.admin ? ['admin', 'director', 'rh', 'accountant'] : ['director', 'rh', 'accountant'];
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="row between" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <div><h3>{d.name}{d.me ? ' (vous)' : ''}</h3><div className="mute small">{d.label}{d.orgs > 1 ? ` · ${d.orgs} établissements` : ''}{d.totp ? ' · double authentification' : ''}</div></div>
        <span className="pill gold">{d.access === 'rh' ? 'RH' : d.access === 'accountant' ? 'Compta' : 'Direction'}</span>
      </div>
      {!d.activated && (d.expired && !link ? (
        <div className="small warn">Lien expiré sans avoir servi. Créez un nouveau lien, ou annulez l’invitation.</div>
      ) : link ? (
        <div className="stack" style={{ gap: 6 }}>
          <div className="small warn">Pas encore connecté : envoyez-lui son lien{d.expires ? `, valable jusqu’au ${until(d.expires)}` : ''}. Il ne sert qu’une fois.</div>
          <div className="row"><CopyButton text={link} label="Copier le lien" className="btn gold small" /></div>
        </div>
      ) : null)}
      {canEdit && !edit && !confirm && (
        <div className="row">
          <button className="btn small" onClick={() => setEdit(true)}>Changer l’accès</button>
          <button className="btn small" onClick={() => setConfirm('link')}>Nouveau lien</button>
          {d.totp && <button className="btn small" onClick={() => setConfirm('2fa')}>Désactiver la double authentification</button>}
          <button className="btn small danger" onClick={() => setConfirm('remove')}>{d.activated ? 'Retirer l’accès' : 'Annuler l’invitation'}</button>
        </div>
      )}
      {edit && (
        <div className="stack" style={{ gap: 6 }}>
          {choices.map((k) => (
            <button key={k} type="button" className="chip" aria-pressed={d.access === k} style={{ textAlign: 'left', height: 'auto', padding: '8px 12px' }} disabled={a.busy}
              onClick={() => a.run(async () => { await api('/api/manager', { action: 'access-update', id: d.id, access: k }); setEdit(false); await reload(); })}>
              <b>{ACCESS_LABEL[k]}</b><div className="small" style={{ fontWeight: 400 }}>{ACCESS_HELP[k]}</div>
            </button>
          ))}
          <div><button className="btn small" onClick={() => setEdit(false)}>Annuler</button></div>
        </div>
      )}
      {confirm && (
        <div className="card line stack" style={{ gap: 8 }}>
          <div className="soft small">{confirm === 'remove' ? (d.activated ? 'Cette personne ne pourra plus se connecter à cet établissement.' : 'Le lien ne marchera plus.')
            : confirm === 'link' ? 'Son mot de passe actuel ne marchera plus : elle en crée un nouveau avec ce lien (valable 7 jours, un seul usage), et réactive sa double authentification.'
            : 'Pour un téléphone perdu, après avoir vérifié que c’est bien elle qui le demande : elle se connectera avec son seul mot de passe, puis la réactivera dans Réglages. Elle est prévenue.'}</div>
          {confirm !== 'remove' && (
            <input className="input" type="password" autoComplete="current-password" placeholder="Votre mot de passe, pour confirmer" value={pw} onChange={(e) => setPw(e.target.value)} style={{ maxWidth: 300 }} />
          )}
          <div className="row">
            <button className="btn small danger" disabled={a.busy} onClick={() => a.run(async () => {
              const r = await api('/api/manager', { action: confirm === 'remove' ? 'access-remove' : confirm === 'link' ? 'access-link' : 'access-2fa-off', id: d.id, password: pw });
              if (r.token) setLink(`${origin}/invitation/${r.token}`);
              setConfirm(''); setPw(''); await reload();
            })}>Confirmer</button>
            <button className="btn small" onClick={() => { setConfirm(''); setPw(''); }}>Annuler</button>
          </div>
        </div>
      )}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

/** Donner un accès à la direction, à la RH ou à la comptabilité : un lien personnel pour créer son mot de passe. */
function AccessInvite({ me, origin, reload }: any) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [access, setAccess] = useState<Access>('rh');
  const [orgs, setOrgs] = useState<string[]>([]);
  const [link, setLink] = useState('');
  const a = useAction();
  const choices: Access[] = me.admin ? ['director', 'rh', 'accountant', 'admin'] : ['director', 'rh', 'accountant'];
  if (link) return (
    <div className="card line stack" style={{ gap: 8, borderColor: 'var(--gold)' }}>
      <b>Accès créé pour {name}</b>
      <div className="soft small">Envoyez-lui ce lien : elle choisit son identifiant et son mot de passe, puis arrive dans l’espace de direction avec l’accès « {ACCESS_LABEL[access]} ». Le lien est valable 7 jours et ne sert qu’une fois.</div>
      <div className="row"><CopyButton text={link} label="Copier le lien" className="btn gold small" /><button className="btn small" onClick={() => { setLink(''); setName(''); setOpen(false); }}>Fermer</button></div>
    </div>
  );
  if (!open) return <div className="card line stack" style={{ gap: 8, justifyContent: 'center' }}><div className="soft small">Direction d’un autre établissement, ressources humaines, comptable…</div><div><button className="btn gold small" onClick={() => setOpen(true)}>Donner un accès</button></div></div>;
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h3>Donner un accès</h3>
      <label className="field">Nom de la personne<input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
      <div className="stack" style={{ gap: 6 }}>
        {choices.map((k) => (
          <button key={k} type="button" className="chip" aria-pressed={access === k} style={{ textAlign: 'left', height: 'auto', padding: '8px 12px' }} onClick={() => setAccess(k)}>
            <b>{ACCESS_LABEL[k]}</b><div className="small" style={{ fontWeight: 400 }}>{ACCESS_HELP[k]}</div>
          </button>
        ))}
      </div>
      {me.admin && (me.orgs || []).length > 1 && (
        <div className="field">Établissements
          <div className="chips">
            {me.orgs.map((o: any) => <button key={o.id} type="button" className="chip" aria-pressed={orgs.includes(o.id)} onClick={() => setOrgs(orgs.includes(o.id) ? orgs.filter((x) => x !== o.id) : [...orgs, o.id])}>{o.name}</button>)}
          </div>
          <span className="mute small" style={{ fontWeight: 400 }}>L’établissement ouvert en ce moment est toujours compris. Cochez les autres (par exemple une RH pour tout le groupe).</span>
        </div>
      )}
      <div className="err" role="alert">{a.err}</div>
      <div className="row">
        <button className="btn gold" disabled={a.busy || !name.trim()} onClick={() => a.run(async () => { const r = await api('/api/manager', { action: 'access-invite', name, access, orgIds: orgs }); setLink(`${origin}/invitation/${r.token}`); await reload(); })}>Créer l’accès</button>
        <button className="btn" onClick={() => setOpen(false)}>Annuler</button>
      </div>
    </div>
  );
}

// Un seul lien pour toute l'équipe : chacun remplit sa fiche lui-même, elle arrive ici tout de suite.
function TeamLink({ token, origin, onChange }: { token: string | null; origin: string; onChange: (t: string | null) => void }) {
  const [confirm, setConfirm] = useState<'' | 'renew' | 'off'>('');
  const a = useAction();
  const link = token ? `${origin}/equipe/${token}` : '';
  const op = (o: string) => a.run(async () => { onChange((await api('/api/manager', { action: 'team-link', op: o })).teamToken); setConfirm(''); });
  return (
    <div className="card line stack" style={{ gap: 10 }}>
      <h3>Lien d’inscription de l’équipe</h3>
      <div className="soft small">Envoyez ce lien dans le groupe de l’équipe : chacun remplit sa fiche, elle apparaît ici tout de suite, puis il crée son accès.</div>
      {token ? (
        <>
          <div className="input" style={{ display: 'flex', alignItems: 'center', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', fontSize: 14 }}>{link}</div>
          <div className="row">
            <CopyButton text={link} label="Copier le lien" className="btn gold small" />
            <button className="btn small" onClick={async () => {
              const text = `Pour voir ton planning sur Relève, remplis ta fiche ici : ${link}`;
              if (navigator.share) { try { await navigator.share({ text }); } catch { /* annulé */ } }
              else { try { await navigator.clipboard.writeText(text); } catch { window.prompt('Copiez ce message :', text); } }
            }}>Partager</button>
            {!confirm && <><button className="btn small" onClick={() => setConfirm('renew')}>Nouveau lien</button><button className="btn small" onClick={() => setConfirm('off')}>Désactiver</button></>}
          </div>
          {confirm && (
            <div className="row small" style={{ gap: 8 }}>
              <span className="warn">{confirm === 'renew' ? 'L’ancien lien ne marchera plus.' : 'Plus personne ne pourra s’inscrire avec ce lien.'}</span>
              <button className="btn small danger" disabled={a.busy} onClick={() => op(confirm)}>{confirm === 'renew' ? 'Créer un nouveau lien' : 'Désactiver'}</button>
              <button className="btn small" onClick={() => setConfirm('')}>Annuler</button>
            </div>
          )}
        </>
      ) : <div className="row"><button className="btn gold small" disabled={a.busy} onClick={() => op('create')}>Créer le lien</button></div>}
      <div className="err" role="alert">{a.err}</div>
    </div>
  );
}

// Où en est le dossier d'embauche, en un coup d'œil (direction uniquement).
function DossierLine({ p, open }: any) {
  const t = today();
  const dpae = p.contract === 'interim' ? null
    : p.dpae_at ? { text: 'DPAE faite', tone: 'var(--plus)' }
    : p.hire_date ? (p.hire_date < t ? { text: 'DPAE en retard', tone: 'var(--minus)' } : { text: p.hire_date === t ? 'DPAE à faire aujourd’hui' : `DPAE à faire avant le ${dayMonth(p.hire_date)}`, tone: 'var(--gold2)' })
    : null;
  const ct = p.contract_status === 'signed' ? { text: 'Contrat signé', tone: 'var(--plus)' }
    : p.contract_status === 'sent' ? { text: 'Contrat à signer par le salarié', tone: 'var(--gold2)' }
    : p.contract_status === 'draft' ? { text: 'Contrat en brouillon', tone: 'var(--soft)' } : null;
  return (
    <div className="row between" style={{ borderTop: '1px solid #2b2519', paddingTop: 8 }}>
      <div className="small" style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px' }}>
        {dpae && <span style={{ color: dpae.tone }}>{dpae.text}</span>}
        {ct && <span style={{ color: ct.tone }}>{ct.text}</span>}
        <span className="mute">{p.docs ? `${p.docs} document${p.docs > 1 ? 's' : ''}` : 'Aucun document'}</span>
      </div>
      <button className="btn small gold" onClick={open}>Dossier</button>
    </div>
  );
}

function PersonForm({ ctx, initial, title, onSave, onCancel }: any) {
  const [f, setF] = useState({ lead: false, leadPostes: [], skills: [], ...initial });
  const owner = ctx?.me?.owner;
  const showCost = ctx?.me?.cost ?? owner;
  const [skill, setSkill] = useState('');
  const addSkill = (v: string) => { const x = v.trim(); if (!x || fold(x) === fold(f.poste || '') || f.skills.some((k: string) => fold(k) === fold(x)) || f.skills.length >= 8) return; setF({ ...f, skills: [...f.skills, x] }); setSkill(''); };
  const allowed: string[] = ctx && !ctx.me.all ? ctx.me.postes : POSTES;
  const toggle = (poste: string) => setF({ ...f, leadPostes: f.leadPostes.includes(poste) ? f.leadPostes.filter((x: string) => x !== poste) : [...f.leadPostes, poste] });
  const a = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const id = (k: string) => `pf-${k}-${title.length}`;
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); a.run(() => onSave({ ...f, weeklyHours: Number(f.weeklyHours) })); }}>
      <h3>{title}</h3>
      <div className="grid2">
        <label className="field" htmlFor={id('n')}>Prénom et nom<input id={id('n')} className="input" value={f.name} onChange={set('name')} required maxLength={80} /></label>
        <label className="field" htmlFor={id('p')}>Poste
          <input id={id('p')} className="input" list={`postes-${title.length}`} value={f.poste} onChange={set('poste')} maxLength={40} placeholder={allowed.slice(0, 2).join(', ') + '…'} />
        </label>
        <datalist id={`postes-${title.length}`}>{allowed.map((p) => <option key={p} value={p} />)}</datalist>
        <label className="field" htmlFor={id('h')}>Heures par semaine<input id={id('h')} className="input" type="number" min={0} max={60} step={0.5} value={f.weeklyHours} onChange={set('weeklyHours')} /></label>
      </div>
      <div className="chips">
        <button type="button" className="chip" aria-pressed={f.contract === 'salarie'} onClick={() => setF({ ...f, contract: 'salarie' })}>Salarié</button>
        <button type="button" className="chip" aria-pressed={f.contract === 'interim'} onClick={() => setF({ ...f, contract: 'interim' })}>Intérimaire</button>
      </div>
      {f.contract === 'interim' && (
        <div className="grid2">
          <label className="field" htmlFor={id('s')}>Début de mission<input id={id('s')} className="input" type="date" value={f.missionStart} onChange={set('missionStart')} required /></label>
          <label className="field" htmlFor={id('e')}>Fin de mission<input id={id('e')} className="input" type="date" value={f.missionEnd} onChange={set('missionEnd')} required /></label>
        </div>
      )}
      {f.contract === 'interim' && <div className="mute small">Son planning s'affiche jusqu'au dernier jour de mission, puis son accès se ferme tout seul.</div>}
      <div className="grid2">
        <label className="field" htmlFor={id('hire')}>Date d'embauche (premier jour)
          <input id={id('hire')} className="input" type="date" value={f.hireDate || ''} onChange={set('hireDate')} />
        </label>
        <label className="row" htmlFor={id('minor')} style={{ gap: 10, alignSelf: 'end', minHeight: 46, cursor: 'pointer' }}>
          <input id={id('minor')} type="checkbox" checked={!!f.minor} onChange={(e) => setF({ ...f, minor: e.target.checked })} style={{ width: 22, height: 22 }} />
          <span>Moins de 18 ans <span className="mute small">(règles plus strictes appliquées)</span></span>
        </label>
      </div>
      <div className="field">Sait aussi tenir (compétences)
        <div className="chips">
          {f.skills.map((k: string) => <button type="button" key={k} className="chip" aria-pressed="true" title="Retirer" onClick={() => setF({ ...f, skills: f.skills.filter((x: string) => x !== k) })}>{k} ×</button>)}
          {(ctx?.postes || []).filter((p: string) => fold(p) !== fold(f.poste || '') && !f.skills.some((k: string) => fold(k) === fold(p))).slice(0, 10).map((p: string) => (
            <button type="button" key={p} className="chip" onClick={() => addSkill(p)}>+ {p}</button>
          ))}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <input className="input" style={{ maxWidth: 260 }} value={skill} maxLength={40} placeholder="Autre poste (ex. Gouvernante)" onChange={(e) => setSkill(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSkill(skill); } }} />
          <button type="button" className="btn small" disabled={!skill.trim()} onClick={() => addSkill(skill)}>Ajouter</button>
        </div>
        <span className="mute small" style={{ fontWeight: 400 }}>Les autres postes que la personne sait tenir. Le planning automatique, les missions, les échanges et les remplacements en tiennent compte.</span>
      </div>
      {showCost && (
        <label className="field" htmlFor={id('mat')}>Matricule de paie
          <input id={id('mat')} className="input" value={f.payrollId ?? ''} onChange={set('payrollId')} maxLength={30} placeholder="Le numéro de la personne dans le logiciel de paie" style={{ maxWidth: 280 }} />
          <span className="mute small">Sert à l’export vers la paie (Silae). Tous les matricules se remplissent aussi d’un coup dans Heures → Export vers Silae.</span>
        </label>
      )}
      {showCost && (
        <label className="field" htmlFor={id('cost')}>Coût horaire chargé (€ / heure), visible seulement par la direction, la RH et la comptabilité
          <input id={id('cost')} className="input" inputMode="decimal" value={f.hourlyCost ?? ''} onChange={set('hourlyCost')} placeholder="Ex. 18,50" style={{ maxWidth: 200 }} />
          <span className="mute small">Ce que vous coûte 1 heure de cette personne, charges patronales comprises (votre comptable peut vous le donner). Sert au Pilotage : masse salariale et ratio sur le chiffre d'affaires.</span>
        </label>
      )}
      {owner && (
        <div className="card line stack" style={{ gap: 10 }}>
          <b>Rôle dans l'appli</b>
          <div className="chips">
            <button type="button" className="chip" aria-pressed={!f.lead} onClick={() => setF({ ...f, lead: false })}>Employé</button>
            <button type="button" className="chip" aria-pressed={f.lead} onClick={() => setF({ ...f, lead: true })}>Manager</button>
          </div>
          {f.lead && (
            <>
              <div className="soft small">Un manager garde son planning et son code badgeuse. En plus, pour les services cochés, il fait le planning, suit les heures, accepte les nouveaux et écrit les annonces. Il ne voit ni les réglages ni l'abonnement.</div>
              <div className="field">Il gère
                <div className="chips">
                  <button type="button" className="chip" aria-pressed={f.leadPostes.length === 0} onClick={() => setF({ ...f, leadPostes: [] })}>Tous les services</button>
                  {[...new Set([...(ctx.postes || []), ...f.leadPostes])].map((p: string) => (
                    <button type="button" key={p} className="chip" aria-pressed={f.leadPostes.includes(p)} onClick={() => toggle(p)}>{p}</button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}
      <div className="err" role="alert">{a.err}</div>
      <div className="row">
        <button className="btn gold" disabled={a.busy}>Enregistrer</button>
        <button type="button" className="btn" onClick={onCancel}>Annuler</button>
      </div>
    </form>
  );
}

/** Changer le poste de plusieurs personnes d'un coup : on coche, on écrit le nouveau poste. */
function BulkPostes({ list, postes, close, reload }: { list: any[]; postes: string[]; close: () => void; reload: () => Promise<void> }) {
  // Au départ : le poste qui a le plus de monde.
  const count = (v: string) => list.filter((p) => fold(p.poste || '') === fold(v)).length;
  const top = [...postes].sort((x, y) => count(y) - count(x))[0] || '';
  const [from, setFrom] = useState<string>(top);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(list.filter((p) => fold(p.poste || '') === fold(top)).map((p) => p.id)));
  const [poste, setPoste] = useState('');
  const [track, setTrack] = useState(true);
  const [done, setDone] = useState('');
  const a = useAction();
  const people = list.filter((p) => from === '*' || fold(p.poste || '') === fold(from));
  const choose = (v: string) => { setFrom(v); setPicked(new Set(list.filter((p) => v === '*' || fold(p.poste || '') === fold(v)).map((p) => p.id))); };
  const toggle = (id: string) => { const n = new Set(picked); if (n.has(id)) n.delete(id); else n.add(id); setPicked(n); };
  const ids = people.filter((p) => picked.has(p.id)).map((p) => p.id);
  const save = () => a.run(async () => {
    const r = await api('/api/manager', { action: 'postes-bulk', ids, poste: poste.trim(), track });
    setDone(`${r.changed} ${r.changed > 1 ? 'personnes passent' : 'personne passe'} au poste « ${r.poste} ».${r.housekeeping ? ` Calcul des chambres : ${r.housekeeping}.` : ''}`);
    setPoste('');
    await reload();
  });
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <div className="row between"><h3>Changer le poste de plusieurs personnes</h3><button type="button" className="btn small" onClick={close}>Fermer</button></div>
      {done && <div className="note" role="status">{done}</div>}
      <label className="field">Poste actuel
        <select className="input" value={from} onChange={(e) => choose(e.target.value)}>
          {postes.map((p) => <option key={p} value={p}>{p} ({count(p)})</option>)}
          <option value="*">Tout le monde ({list.length})</option>
        </select>
      </label>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn small" onClick={() => setPicked(new Set([...picked, ...people.map((p) => p.id)]))}>Tout cocher</button>
        <button type="button" className="btn small" onClick={() => setPicked(new Set([...picked].filter((id) => !people.some((p) => p.id === id))))}>Tout décocher</button>
        <span className="mute small">{ids.length} cochée{ids.length > 1 ? 's' : ''} sur {people.length}</span>
      </div>
      <div className="stack" style={{ gap: 2, maxHeight: 320, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 12, padding: 8 }}>
        {people.map((p) => (
          <label key={p.id} className="row" style={{ gap: 10, minHeight: 40 }}>
            <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} style={{ width: 20, height: 20 }} />
            <span>{p.name} <span className="mute small">· {p.poste || 'poste non indiqué'}</span></span>
          </label>
        ))}
        {!people.length && <div className="mute small">Personne à ce poste.</div>}
      </div>
      <label className="field">Nouveau poste
        <input className="input" list="bulk-postes" value={poste} maxLength={40} placeholder="Ex. Femme de chambre" onChange={(e) => setPoste(e.target.value)} />
      </label>
      <datalist id="bulk-postes">{[...new Set([...postes, 'Femme de chambre', 'Valet de chambre', 'Gouvernante'])].map((p) => <option key={p} value={p} />)}</datalist>
      <label className="row" style={{ gap: 10, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <input type="checkbox" checked={track} onChange={(e) => setTrack(e.target.checked)} style={{ width: 20, height: 20, flexShrink: 0 }} />
        <span className="small">Même métier, nouveau nom : elles restent suivies comme avant (calcul des chambres, manager de leur poste). Décochez si elles changent de métier, par exemple une femme de chambre qui devient gouvernante.</span>
      </label>
      <div className="err" role="alert">{a.err}</div>
      <button type="button" className="btn gold" disabled={a.busy || !ids.length || !poste.trim()} onClick={save}>
        {ids.length ? `Passer ${ids.length} ${ids.length > 1 ? 'personnes' : 'personne'} en « ${poste.trim() || '…'} »` : 'Cochez des personnes'}
      </button>
    </div>
  );
}

/** Le solde de congés payés d'une personne, et le solde de départ à reprendre de la paie. */
function LeaveLine({ p, locked, reload }: any) {
  const [open, setOpen] = useState(false);
  const [base, setBase] = useState(String(p.leave.balance).replace('.', ','));
  const [at, setAt] = useState(today());
  const a = useAction();
  const l = p.leave, n = (x: number) => String(x).replace('.', ',');
  return (
    <div className="small" style={{ marginTop: 4 }}>
      <span className="soft">Congés payés : <b style={{ color: l.balance < 0 ? 'var(--minus)' : 'var(--gold2)' }}>{n(l.balance)} j</b>{l.planned ? ` · ${l.planned} posé${l.planned > 1 ? 's' : ''} à venir` : ''}</span>
      {!locked && !open && <> · <button type="button" className="linkish" onClick={() => setOpen(true)}>Reprendre le solde de la paie</button></>}
      {open && (
        <div className="stack" style={{ gap: 6, marginTop: 6 }}>
          <div className="mute">Le « reste à prendre » du dernier bulletin de paie, à sa date. Relève ajoute ensuite 2,5 jours par mois et retire les CP posés.</div>
          <div className="row" style={{ gap: 8 }}>
            <label className="field" style={{ width: 120 }}>Jours<input className="input" inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} /></label>
            <label className="field" style={{ width: 170 }}>Au<input className="input" type="date" max={today()} value={at} onChange={(e) => setAt(e.target.value)} /></label>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn gold small" disabled={a.busy} onClick={() => a.run(async () => { await api('/api/manager', { action: 'cp-base-set', id: p.id, base, at }); setOpen(false); await reload(); })}>Enregistrer</button>
            <button type="button" className="btn small" onClick={() => setOpen(false)}>Annuler</button>
          </div>
          <div className="err" role="alert">{a.err}</div>
        </div>
      )}
      {!open && <div className="mute">Acquis {n(l.acquired)} j{l.base ? ` + solde repris ${n(l.base)} j` : ''} − pris {l.taken} j, depuis le {fmtDay(l.baseAt, { day: 'numeric', month: 'long', year: 'numeric' })}. Indicatif : la paie fait foi.</div>}
    </div>
  );
}
