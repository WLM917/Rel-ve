// Recherche d'adresse : Base Adresse Nationale, via le service de géocodage de l'IGN (Géoplateforme). Gratuit, sans clé.
import { str } from './http';

const BASE = process.env.ADRESSE_API_URL || 'https://data.geopf.fr/geocodage/search';

export type Place = { label: string; street: string; postcode: string; city: string; citycode: string; lat: number | null; lon: number | null; score?: number };

export async function searchAddress(text: string, limit = 6): Promise<Place[]> {
  const u = new URL(BASE);
  u.searchParams.set('q', text.slice(0, 200));
  u.searchParams.set('limit', String(limit));
  u.searchParams.set('autocomplete', '1');
  u.searchParams.set('index', 'address');
  const r = await fetch(u, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(4000), cache: 'no-store' });
  if (!r.ok) throw new Error(`adresse ${r.status}`);
  const j: any = await r.json();
  return (Array.isArray(j?.features) ? j.features : []).map((f: any) => {
    const p = f?.properties || {}, c = f?.geometry?.coordinates || [];
    return {
      label: String(p.label || ''), street: String(p.name || ''), postcode: String(p.postcode || ''), city: String(p.city || ''),
      citycode: String(p.citycode || ''), lat: Number.isFinite(c[1]) ? c[1] : null, lon: Number.isFinite(c[0]) ? c[0] : null, score: Number(p.score) || 0,
    };
  }).filter((p: Place) => p.label && p.city);
}

// Une adresse choisie dans la liste, renvoyée par le navigateur : on vérifie sa forme.
export function cleanPlace(x: any): Place | null {
  if (!x || typeof x !== 'object') return null;
  const label = str(x.label, 200), city = str(x.city, 60), postcode = str(x.postcode, 10);
  if (label.length < 3 || city.length < 2 || (postcode && !/^\d{5}$/.test(postcode))) return null;
  const lat = Number(x.lat), lon = Number(x.lon);
  return {
    label, city, postcode, street: str(x.street, 160), citycode: str(x.citycode, 10),
    lat: Number.isFinite(lat) && Math.abs(lat) <= 90 ? lat : null, lon: Number.isFinite(lon) && Math.abs(lon) <= 180 ? lon : null,
  };
}

// Une adresse tapée sans la choisir dans la liste : on la cherche une fois, sinon on garde le texte tel quel.
export async function placeFromText(text: string): Promise<Place | null> {
  const t = text.trim().slice(0, 200);
  if (t.length < 5) return null;
  const found = (await searchAddress(t, 1).catch(() => []))[0];
  if (found && (found.score ?? 0) >= 0.6) return found;
  const m = /(\d{5})\s+([^\d,][^,]*)\s*$/.exec(t);
  const city = m ? m[2].trim() : t.includes(',') ? t.split(',').pop()!.trim() : '';
  if (city.length < 2) return null;
  return { label: t, street: '', postcode: m ? m[1] : '', city: city.slice(0, 60), citycode: '', lat: null, lon: null };
}
