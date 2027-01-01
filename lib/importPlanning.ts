// Lecture d'un planning venu d'Excel, de Google Sheets ou d'un CSV : une ligne par personne, une colonne par jour.
// Utilisé dans le navigateur (aperçu) et sur le serveur (vérification avant d'enregistrer).

export type Cell = { shifts: [string, string][]; code?: string };
export type ImportPerson = { name: string; poste?: string; cells: Record<string, Cell> };
export type ImportResult = {
  people: ImportPerson[];
  dates: string[];
  codes: Record<string, number>;
  unknown: { name: string; day: string; text: string }[];
  shiftCount: number;
  /** Lignes avec un nom mais sans aucun horaire, repos ni absence : pas importées, montrées dans l'aperçu. */
  skipped: string[];
  error?: string;
};

/** Découpe un texte copié d'Excel (tabulations) ou un fichier CSV (point-virgule ou virgule), guillemets compris. */
export function parseTable(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const first = src.split('\n').slice(0, 5).join('\n');
  const count = (ch: string) => (first.match(new RegExp(ch === '\t' ? '\\t' : '\\' + ch, 'g')) || []).length;
  const sep = count('\t') ? '\t' : count(';') >= count(',') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim()));
}

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const valid = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

/** « 1/12 », « 01/12/2026 », « 2026-12-01 », « lun. 1/12 » → date ; l'année manquante est la plus proche d'aujourd'hui. */
export function parseDate(raw: string, todayIso: string): string | null {
  const s = raw.toLowerCase().replace(/^[a-zéû.]+\s+/, '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return valid(+m[1], +m[2], +m[3]) ? iso(+m[1], +m[2], +m[3]) : null;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
  if (!m) return null;
  const d = +m[1], mo = +m[2];
  if (m[3]) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; return valid(y, mo, d) ? iso(y, mo, d) : null; }
  const ty = +todayIso.slice(0, 4), now = Date.parse(todayIso);
  let best: string | null = null, gap = Infinity;
  for (const y of [ty - 1, ty, ty + 1]) {
    if (!valid(y, mo, d)) continue;
    const g = Math.abs(Date.parse(iso(y, mo, d)) - now);
    if (g < gap) { gap = g; best = iso(y, mo, d); }
  }
  return best;
}

const hm = (h: string, min?: string) => {
  const H = +h, M = min ? +min : 0;
  return H <= 24 && M < 60 ? `${pad(H === 24 ? 0 : H)}:${pad(M)}` : null;
};

/** « 6h30-14h30 », « 8H-16H », « 08:00 - 16:00 », « 8h-12h / 18h-22h » → horaires ; null si ce n'est pas un horaire. */
export function parseShifts(raw: string): [string, string][] | null {
  const parts = raw.split(/\s*(?:\/(?=\s*\d{1,2}\s*[h:.]?\d{0,2}\s*[-–])|\+|;|\n|\bet\b)\s*/i).filter(Boolean);
  const out: [string, string][] = [];
  for (const p of parts) {
    const m = p.trim().match(/^(\d{1,2})(?:\s*[hH:.]\s*(\d{2})?)?\s*(?:-|–|—|à|a)\s*(\d{1,2})(?:\s*[hH:.]\s*(\d{2})?)?$/);
    if (!m) return null;
    const s = hm(m[1], m[2]), e = hm(m[3], m[4]);
    if (!s || !e || s === e) return null;
    out.push([s, e]);
  }
  return out.length ? out : null;
}

const REST = new Set(['r', 'rh', 'rc', 'repos', 'rep', 'off', '-', '—']);

/** Un nom comparable : sans accents, sans majuscules, mots triés (« BENOMMA Khaoula » = « Khaoula Benomma »). */
export function nameKey(name: string) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').sort().join(' ');
}

/** Lit le tableau : la ligne d'en-tête est celle qui a le plus de dates ; la première colonne est le nom. */
export function parsePlanning(rows: string[][], todayIso: string): ImportResult {
  const empty: ImportResult = { people: [], dates: [], codes: {}, unknown: [], shiftCount: 0, skipped: [] };
  let head = -1, best = 0;
  rows.slice(0, 30).forEach((r, i) => {
    const n = r.filter((c) => parseDate(c, todayIso)).length;
    if (n > best) { best = n; head = i; }
  });
  if (head < 0 || best < 1) return { ...empty, error: 'Aucune date trouvée dans l’en-tête (par exemple 1/12 ou 01/12/2026).' };
  const header = rows[head];
  const cols = header.map((c) => parseDate(c, todayIso));
  const nameCol = header.findIndex((c, i) => !cols[i] && /^(nom|noms|salari|employ|pr[ée]nom|[ée]quipe|collaborat)/i.test(c));
  const posteCol = header.findIndex((c) => /^(poste|fonction|m[ée]tier|service)$/i.test(c));
  const nCol = nameCol >= 0 ? nameCol : cols.findIndex((d, i) => !d && i !== posteCol);
  const dates = [...new Set(cols.filter(Boolean) as string[])].sort();
  const people: ImportPerson[] = [];
  const codes: Record<string, number> = {};
  const unknown: ImportResult['unknown'] = [];
  const skipped: string[] = [];
  let shiftCount = 0;
  for (const r of rows.slice(head + 1)) {
    const name = (r[nCol] || '').replace(/\s+/g, ' ').trim();
    if (!name || !/\p{L}/u.test(name)) continue;
    const cells: Record<string, Cell> = {};
    const bad: ImportResult['unknown'] = [];
    let seen = 0;
    cols.forEach((day, i) => {
      if (!day) return;
      const text = (r[i] || '').trim();
      if (!text) return;
      if (REST.has(text.toLowerCase())) { seen++; return; }
      const sh = parseShifts(text);
      if (sh) { cells[day] = { shifts: sh }; shiftCount += sh.length; seen++; return; }
      if (/^[\p{L}]{1,12}$/u.test(text)) {
        const code = text.toUpperCase();
        cells[day] = { shifts: [], code };
        codes[code] = (codes[code] || 0) + 1;
        seen++;
        return;
      }
      bad.push({ name, day, text });
    });
    // Une ligne sans aucune case reconnue n'est pas importée : un total (« TO 527 567… »), un titre de section (« ÉTAGES »)…
    // Si elle n'a que des cases vides, c'est peut-être une personne sans horaire : son nom est montré dans l'aperçu.
    if (!seen) { if (!bad.length && !skipped.includes(name)) skipped.push(name.slice(0, 80)); continue; }
    unknown.push(...bad);
    const poste = posteCol >= 0 ? (r[posteCol] || '').trim().slice(0, 40) : '';
    const same = people.find((p) => nameKey(p.name) === nameKey(name));
    if (same) Object.assign(same.cells, cells);
    else people.push({ name: name.slice(0, 80), ...(poste ? { poste } : {}), cells });
  }
  if (!people.length) return { ...empty, dates, error: 'Aucune personne trouvée : la première colonne doit contenir les noms.' };
  return { people, dates, codes, unknown, shiftCount, skipped };
}

/** Un nom de service d'après l'heure de début, si l'horaire n'est pas un des vôtres. */
export function labelFor(start: string, presets: { label: string; start: string; end: string }[], end: string) {
  const p = presets.find((x) => x.start === start && x.end === end);
  if (p) return p.label;
  const h = +start.slice(0, 2);
  return h < 11 ? 'Matin' : h < 14 ? 'Après-midi' : h < 20 ? 'Soir' : 'Nuit';
}
