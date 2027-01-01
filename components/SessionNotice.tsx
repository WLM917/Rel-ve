'use client';
import { api, clearOffline } from './ui';

/** Déjà connecté avec un vrai compte : on le dit, sans rediriger, pour que chaque bouton mène bien où il annonce. */
export function SessionNotice({ name, org, role }: { name: string; org: string; role: string }) {
  const out = async () => { await api('/api/auth', { action: 'logout' }).catch(() => {}); await clearOffline(); window.location.reload(); };
  return (
    <div className="card line stack" style={{ gap: 8 }}>
      <div className="soft small">Vous êtes déjà connecté : <b>{name}</b> ({org}).</div>
      <div className="row">
        <a className="btn small gold" href={role === 'manager' ? '/gestion' : '/espace'}>Aller à mon espace</a>
        <button type="button" className="btn small" onClick={out}>Me déconnecter</button>
      </div>
    </div>
  );
}
