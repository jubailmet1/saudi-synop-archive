// GHCN-Daily .dly parser (PRCP only). Values are tenths of mm; -9999 = missing.
export function parseDly(text, from, to) {
  const rows = [];
  for (const l of text.split(/\r?\n/)) {
    if (l.length < 21 || l.slice(17, 21) !== 'PRCP') continue;
    const y = +l.slice(11, 15), m = +l.slice(15, 17);
    const nd = new Date(Date.UTC(y, m, 0)).getUTCDate();
    for (let d = 1; d <= nd; d++) {
      const f = l.slice(21 + (d - 1) * 8, 21 + d * 8); if (f.length < 8) break;
      const v = parseInt(f.slice(0, 5), 10); if (v === -9999 || f[6].trim()) continue; // Q-flagged (failed QC) values are dropped
      const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (date < from || date > to) continue;
      rows.push({ date, mm: v / 10, q: f[6].trim(), s: f[7].trim() });
    }
  }
  return rows;
}
