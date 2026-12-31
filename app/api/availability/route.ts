import { currentUser, normPoste, isBoss } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { AuthError, guard, ok, readBody, UserError } from '@/lib/http';
import { isDate, today } from '@/lib/util';
export const dynamic = 'force-dynamic';
export const GET = guard(async (req) => {
 const u=await currentUser(); if(!u) throw new AuthError('Connectez-vous.');
 if(new URL(req.url).searchParams.get('view')==='team') {
  if(!isBoss(u)) throw new AuthError('Accès réservé aux managers.');
  const rows=await q<any>("select a.id,a.day,a.kind,a.start_time,a.end_time,a.note,u.name,u.poste from availability_requests a join users u on u.id=a.user_id where a.org_id=$1 and a.status='pending' order by a.day,u.name limit 200",[u.org_id]);
  return ok({requests:rows.filter(r=>u.role==='manager'||!(u.lead_postes||[]).length||(u.lead_postes||[]).map(normPoste).includes(normPoste(r.poste)))});
 }
 return ok({requests:await q("select id,day,kind,start_time,end_time,note,status,answer from availability_requests where user_id=$1 and day >= $2::date - 30 order by day desc limit 60",[u.id,today()])});
});
export const POST = guard(async req=>{
 const u=await currentUser(); if(!u) throw new AuthError('Connectez-vous.'); const b=await readBody(req);
 if(b.action==='create') {
  if(u.role!=='employee') throw new UserError('Demande réservée aux salariés.');
  const day=String(b.day||''),kind=b.kind==='preferred'?'preferred':b.kind==='unavailable'?'unavailable':'';
  if(!isDate(day)||day<today()||day>'2030-12-31'||!kind) throw new UserError('Date ou type de demande invalide.');
  const start=String(b.start||''),end=String(b.end||''),valid=(v:string)=>!v||/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v);
  if(!valid(start)||!valid(end)||!!start!==!!end||(!!start&&end<=start)) throw new UserError('Plage horaire invalide.');
  if(await one("select id from availability_requests where user_id=$1 and day=$2 and kind=$3 and status='pending'",[u.id,day,kind])) throw new UserError('Demande identique déjà en attente.');
  const r=await one<{id:string}>("insert into availability_requests(org_id,user_id,day,kind,start_time,end_time,note) values($1,$2,$3,$4,$5,$6,$7) returning id",[u.org_id,u.id,day,kind,start||null,end||null,String(b.note||'').trim().slice(0,250)]); return ok({id:r!.id});
 }
 if(b.action==='cancel') { const r=await one("update availability_requests set status='cancelled' where id::text=$1 and user_id=$2 and status='pending' returning id",[String(b.id||''),u.id]); if(!r) throw new UserError('Demande non annulable.'); return ok(); }
 if(b.action==='decide') {
  if(!isBoss(u)) throw new AuthError('Accès réservé aux managers.'); const decision=b.decision==='approved'?'approved':b.decision==='rejected'?'rejected':''; if(!decision) throw new UserError('Décision invalide.');
  const r=await one<any>("select a.id,u.poste from availability_requests a join users u on u.id=a.user_id where a.id::text=$1 and a.org_id=$2 and a.status='pending'",[String(b.id||''),u.org_id]); if(!r) throw new UserError('Demande introuvable ou déjà traitée.');
  if(u.role!=='manager'&&(u.lead_postes||[]).length&&!(u.lead_postes||[]).map(normPoste).includes(normPoste(r.poste))) throw new AuthError('Vous ne gérez pas ce poste.');
  await q("update availability_requests set status=$1,answer=$2,decided_by=$3,decided_at=now() where id=$4",[decision,String(b.answer||'').slice(0,250),u.id,String(b.id)]); return ok();
 }
 throw new UserError('Action inconnue.');
});
