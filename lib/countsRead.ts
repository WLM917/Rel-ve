// Chiffres de l'activité repris d'une autre appli : départs et recouches (hôtel), couverts par service (restaurant).
// La photo, la capture ou le PDF sont lus par le serveur ; ici, ce qui sert des deux côtés.

export type RoomCount = { day: string; departs: number; recouches: number };
export type CoverCount = { day: string; service: string; n: number };

const pad = (n: number) => String(n).padStart(2, '0');

/** Une date lue telle quelle (« 2026-12-21 », « 21/12/2026 », « 21/12 ») ; l'année manquante est la plus proche d'aujourd'hui. */
export function readDate(raw: string, todayIso: string): string | null {
  let m = raw.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = raw.match(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/);
  if (!m) return null;
  if (m[3]) return ok(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  const ty = +todayIso.slice(0, 4), now = Date.parse(todayIso);
  return [ty - 1, ty, ty + 1].map((y) => ok(y, +m![2], +m![1])).filter(Boolean)
    .sort((a, b) => Math.abs(Date.parse(a!) - now) - Math.abs(Date.parse(b!) - now))[0] ?? null;
}
function ok(y: number, mo: number, d: number) {
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? `${y}-${pad(mo)}-${pad(d)}` : null;
}

/** Vérifie ce qui a été lu : dates valides à un an près, nombres raisonnables, un seul chiffre par jour (et par service). */
export function cleanRooms(list: unknown, todayIso: string): RoomCount[] {
  const out = new Map<string, RoomCount>();
  for (const x of Array.isArray(list) ? list.slice(0, 120) : []) {
    const day = typeof (x as any)?.day === 'string' ? readDate((x as any).day, todayIso) : null;
    const dep = Math.round(Number((x as any)?.departs)), rec = Math.round(Number((x as any)?.recouches));
    if (!day || !near(day, todayIso) || !(dep >= 0 && dep <= 3000) || !(rec >= 0 && rec <= 3000)) continue;
    out.set(day, { day, departs: dep, recouches: rec });
  }
  return [...out.values()].sort((a, b) => a.day.localeCompare(b.day));
}
export function cleanCovers(list: unknown, services: string[], todayIso: string): CoverCount[] {
  const out = new Map<string, CoverCount>();
  for (const x of Array.isArray(list) ? list.slice(0, 240) : []) {
    const day = typeof (x as any)?.day === 'string' ? readDate((x as any).day, todayIso) : null;
    const service = String((x as any)?.service ?? ''), n = Math.round(Number((x as any)?.n));
    if (!day || !near(day, todayIso) || !services.includes(service) || !(n >= 0 && n <= 5000)) continue;
    out.set(`${day}|${service}`, { day, service, n });
  }
  return [...out.values()].sort((a, b) => a.day.localeCompare(b.day) || services.indexOf(a.service) - services.indexOf(b.service));
}
const near = (day: string, todayIso: string) => Math.abs(Date.parse(day) - Date.parse(todayIso)) <= 400 * 864e5;
