'use client';
// Exporter un tableau depuis le navigateur : CSV (Excel en français), classeur Excel, ou impression (PDF).

export function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`) as HTMLScriptElement | null;
    if (existing?.dataset.loaded === 'yes') return resolve();
    const script = existing || document.createElement('script');
    script.src = src;
    script.onload = () => { script.dataset.loaded = 'yes'; resolve(); };
    script.onerror = () => reject(new Error('Impossible de préparer le fichier Excel.'));
    if (!existing) document.head.appendChild(script);
  });
}

const cell = (v: unknown) => {
  const s = v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : String(v);
  return /[;"\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s;
};

const fileName = (title: string, ext: string) =>
  `${title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'rapport'}.${ext}`;

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export type Table = { title: string; columns: string[]; rows: (string | number | null)[][]; note?: string; period?: string };

export async function exportTable(t: Table, format: 'csv' | 'xlsx' | 'print') {
  if (format === 'csv') {
    const text = '\ufeff' + [t.columns, ...t.rows].map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
    return save(new Blob([text], { type: 'text/csv;charset=utf-8' }), fileName(t.title, 'csv'));
  }
  if (format === 'xlsx') {
    await loadScript('/vendor/xlsx.full.min.js');
    const XLSX = (window as any).XLSX;
    if (!XLSX) throw new Error('Excel indisponible : essayez le CSV.');
    const ws = XLSX.utils.aoa_to_sheet([[t.title + (t.period ? ` · ${t.period}` : '')], [], t.columns, ...t.rows.map((r) => r.map((v) => v ?? ''))]);
    ws['!cols'] = t.columns.map((c, i) => ({ wch: Math.min(40, Math.max(c.length, ...t.rows.slice(0, 200).map((r) => String(r[i] ?? '').length)) + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, t.title.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '));
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    return save(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName(t.title, 'xlsx'));
  }
  // Impression : une page claire, à enregistrer en PDF depuis la fenêtre d'impression.
  const w = window.open('', '_blank');
  if (!w) throw new Error('Autorisez les fenêtres pour imprimer.');
  const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
  w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(t.title)}</title>
    <style>body{font:13px/1.4 system-ui,sans-serif;color:#111;margin:24px}h1{font-size:20px;margin:0 0 4px}p{color:#555;margin:0 0 14px}
    table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:5px 7px;text-align:left;vertical-align:top}th{background:#f2efe8}
    td.n{text-align:right;white-space:nowrap}@media print{button{display:none}}</style></head><body>
    <button onclick="print()" style="float:right;padding:8px 14px">Imprimer / PDF</button>
    <h1>${esc(t.title)}</h1><p>${esc(t.period || '')}${t.note ? ` — ${esc(t.note)}` : ''}</p>
    <table><thead><tr>${t.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>
    ${t.rows.map((r) => `<tr>${r.map((v) => `<td${typeof v === 'number' ? ' class="n"' : ''}>${esc(typeof v === 'number' ? String(v).replace('.', ',') : v)}</td>`).join('')}</tr>`).join('')}
    </tbody></table><p style="margin-top:14px">Relève · ${new Date().toLocaleString('fr-FR')}</p></body></html>`);
  w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch { /* l'utilisateur imprime avec le bouton */ } }, 300);
}
