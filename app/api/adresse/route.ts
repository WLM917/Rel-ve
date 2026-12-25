import { searchAddress } from '@/lib/address';
import { fail, guard, ok } from '@/lib/http';

export const dynamic = 'force-dynamic';

// Quelques recherches par seconde suffisent pour taper une adresse ; au-delà, on ralentit.
const hits = new Map<string, number[]>();
function tooMany(ip: string) {
  const now = Date.now(), list = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 60;
}

export const GET = guard(async (req) => {
  const q = (new URL(req.url).searchParams.get('q') || '').trim();
  if (q.length < 3) return ok({ results: [] });
  const ip = (req.headers.get('x-forwarded-for') || 'local').split(',')[0].trim();
  if (tooMany(ip)) return fail('Trop de recherches d’un coup, attendez quelques secondes.', 429);
  try {
    const results = (await searchAddress(q)).map(({ score, ...p }) => p);
    return ok({ results });
  } catch {
    return fail('La recherche d’adresse ne répond pas pour le moment.', 503);
  }
});
