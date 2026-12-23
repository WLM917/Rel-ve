import { currentUser, setSession } from '@/lib/auth';
import { one } from '@/lib/db';
import { createDemo } from '@/lib/demo';
import { AuthError, guard, ok, readBody, UserError } from '@/lib/http';

export const dynamic = 'force-dynamic';

export const POST = guard(async (req) => {
  const b = await readBody(req);

  if (b.action === 'start') {
    const { manager } = await createDemo(b.kind === 'restaurant' ? 'restaurant' : 'hotel');
    await setSession(manager);
    return ok({ to: '/gestion' });
  }

  const u = await currentUser();
  if (!u || !u.is_demo) throw new AuthError('Cette action est réservée à la démo.');

  if (b.action === 'as') {
    const t = await one<{ id: string; role: string }>(
      'select id, role from users where org_id = $1 and active and id::text = $2', [u.org_id, String(b.userId || '')]);
    if (!t) throw new UserError('Personne introuvable dans la démo.');
    await setSession(t.id);
    return ok({ to: t.role === 'manager' ? '/gestion' : '/espace' });
  }

  if (b.action === 'manager') {
    const m = await one<{ id: string }>("select id from users where org_id = $1 and role = 'manager' order by created_at limit 1", [u.org_id]);
    await setSession(m!.id);
    return ok({ to: '/gestion' });
  }

  throw new UserError('Action inconnue.');
});
