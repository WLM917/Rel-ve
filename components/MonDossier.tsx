'use client';
import { useCallback, useEffect, useState } from 'react';
import { dayMonth } from '@/lib/util';
import { readFileForUpload, sizeText } from './files';
import { SignaturePad } from './Signature';
import { api, useAction } from './ui';

/** Côté salarié : signer son contrat, voir et déposer ses documents. */
export function MonDossier() {
  const [d, setD] = useState<any>(null);
  const a = useAction();
  const load = useCallback(async () => setD(await api('/api/dossier')), []);
  useEffect(() => { load().catch((e) => a.setErr(e.message)); }, [load]);
  if (!d) return a.err ? <div className="err">{a.err}</div> : null;
  const toSign = d.contracts.filter((c: any) => c.status === 'sent');
  const signed = d.contracts.filter((c: any) => c.status === 'signed');
  return (
    <>
      {toSign.map((c: any) => <SignContract key={c.id} c={c} me={d.person} reload={load} />)}
      <div className="card stack" style={{ gap: 10 }}>
        <h3>Mon dossier</h3>
        {signed.map((c: any) => (
          <div key={c.id} className="row between">
            <div><b>{c.title}</b><div className="small" style={{ color: 'var(--plus)' }}>Signé le {dayMonth(String(c.employee_signed_at).slice(0, 10))}</div></div>
            <a className="btn small" href={`/contrat/${c.id}`}>Voir</a>
          </div>
        ))}
        <Docs d={d} reload={load} />
      </div>
    </>
  );
}

function SignContract({ c, me, reload }: any) {
  const [name, setName] = useState(me.name);
  const [agree, setAgree] = useState(false);
  const [sig, setSig] = useState<string | null>(null);
  const a = useAction();
  return (
    <div className="card stack" style={{ gap: 10, border: '1px solid var(--gold)' }}>
      <h3>Contrat à signer</h3>
      <div className="soft small">{c.title}. Envoyé par {c.employer_name}. Prenez le temps de le lire : vous pouvez poser vos questions à la direction avant de signer.</div>
      <div style={{ maxHeight: 320, overflowY: 'auto', whiteSpace: 'pre-wrap', background: '#fffdf8', color: '#17130a', borderRadius: 12, padding: 14, font: '14px/1.55 Georgia, serif' }}>{c.body}</div>
      <a className="small" href={`/contrat/${c.id}`}>Ouvrir en plein écran</a>
      <label className="field" htmlFor={`sn-${c.id}`}>Votre prénom et votre nom<input id={`sn-${c.id}`} className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></label>
      <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: 22, height: 22, flex: 'none' }} />
        <span>J'ai lu et j'accepte ce contrat (« Lu et approuvé »).</span>
      </label>
      <SignaturePad onChange={setSig} />
      <div className="err" role="alert">{a.err}</div>
      <button className="btn gold block" disabled={a.busy || !agree || !sig} onClick={() => a.run(async () => { await api('/api/dossier', { action: 'contract-sign', id: c.id, name, signature: sig, agree }); await reload(); })}>Signer le contrat</button>
    </div>
  );
}

function Docs({ d, reload }: any) {
  const [kind, setKind] = useState(d.employeeKinds[0]);
  const a = useAction();
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    a.run(async () => { const r = await readFileForUpload(file); await api('/api/dossier', { action: 'upload', kind, ...r }); await reload(); });
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="soft small">Déposez ici ce que la direction vous demande pour votre embauche : pièce d'identité, RIB, attestation de sécurité sociale. Seuls vous et la direction les voyez.</div>
      <div className="row">
        <select className="input" aria-label="Type de document" value={kind} onChange={(e) => setKind(e.target.value)} style={{ flex: '1 1 180px' }}>
          {d.employeeKinds.map((k: string) => <option key={k} value={k}>{d.docKinds[k]}</option>)}
        </select>
        <label className="btn gold" style={{ cursor: 'pointer' }}>{a.busy ? 'Envoi…' : 'Ajouter'}<input type="file" accept="application/pdf,image/*" onChange={pick} hidden /></label>
      </div>
      <div className="err" role="alert">{a.err}</div>
      {d.docs.map((x: any) => (
        <div key={x.id} className="row between" style={{ borderTop: '1px solid #2b2519', paddingTop: 8 }}>
          <div><b className="small">{x.name}</b><div className="mute small">{d.docKinds[x.kind] || x.kind} · {sizeText(x.size)}</div></div>
          <a className="btn small" href={`/api/dossier?view=file&id=${x.id}`} target="_blank" rel="noopener">Ouvrir</a>
        </div>
      ))}
    </div>
  );
}
