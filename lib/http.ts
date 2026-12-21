import { NextResponse } from 'next/server';

export const ok = (data: any = {}) => NextResponse.json(data, { headers: { 'cache-control': 'no-store' } });
export const fail = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { 'cache-control': 'no-store' } });

export function sameOrigin(req: Request) {
  const o = req.headers.get('origin');
  if (!o) return true;
  try {
    const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
    return new URL(o).host === host;
  } catch {
    return false;
  }
}

export async function readBody(req: Request): Promise<any> {
  try {
    const b = await req.json();
    return b && typeof b === 'object' ? b : {};
  } catch {
    return {};
  }
}

export class UserError extends Error {}
export class AuthError extends UserError {}

export function guard(fn: (req: Request) => Promise<Response>) {
  return async (req: Request) => {
    if (req.method !== 'GET' && !sameOrigin(req)) return fail('Requête refusée.', 403);
    try {
      return await fn(req);
    } catch (e: any) {
      if (e instanceof AuthError) return fail(e.message, 401);
      if (e instanceof UserError) return fail(e.message, 400);
      console.error(e);
      const msg = String(e?.message || '');
      if (msg.includes('DATABASE_URL')) return fail(msg, 500);
      return fail('Une erreur est survenue, réessayez.', 500);
    }
  };
}

export function originOf(req: Request) {
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'localhost';
  const proto = (req.headers.get('x-forwarded-proto') || 'https').split(',')[0];
  return `${proto}://${host}`;
}

export const str = (v: unknown, max = 120) => String(v ?? '').trim().slice(0, max);
