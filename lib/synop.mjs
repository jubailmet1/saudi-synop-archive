// Parse Ogimet getsynop CSV lines, decode precipitation, and build daily totals.
import { decodeMessage, IR_MEANING } from './decoder.mjs';

export function parseLine(line) {
  const p = line.trim().split(',');
  if (p.length < 7) return null;
  const t = Date.UTC(+p[1], +p[2] - 1, +p[3], +p[4], +p[5]);
  if (Number.isNaN(t)) return null;
  return { t, wmo: p[0].trim(), msg: p.slice(6).join(',').trim() };
}
const iso = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
const H = 3600e3;

export function decodeLines(text) {
  const seen = new Set(), msgs = [];
  for (const l of text.split(/\r?\n/)) {
    if (!l.trim() || l.trim().startsWith('<') || l.startsWith('Status')) continue;
    const r = parseLine(l); if (!r) continue;
    const k = r.t + '|' + r.wmo + '|' + r.msg; if (seen.has(k)) continue; seen.add(k);
    const dm = decodeMessage(r.msg);
    const flags = [...dm.flags];
    if (dm.wmo && dm.wmo !== r.wmo) flags.push('STATION_MISMATCH');
    msgs.push({ t: r.t, wmo: r.wmo, dm, flags });
  }
  return msgs;
}

// day_end_hour: UTC hour ending the 24h window for 6h/1h sums (06 UTC = 09 local, like most climate days)
export function dailyFromMessages(msgs, dayEndHour = 6) {
  const six = new Map(), one = new Map(), twelve = new Map(), d24 = new Map(), trace6 = new Map();
  for (const { t, wmo, dm } of msgs) for (const r of dm.records) {
    if (r.amount === null || r.period === null) continue;
    const k = wmo + '|' + t;
    if (r.period === 6 && ['1', '3'].includes(r.section) && !six.has(k)) { six.set(k, r.amount); trace6.set(k, r.trace); }
    if (r.period === 1 && ['1', '3'].includes(r.section) && !one.has(k)) one.set(k, r.amount);
    if (r.period === 12 && ['1', '3'].includes(r.section) && !twelve.has(k)) twelve.set(k, r.amount);
    if (r.period === 24 && !d24.has(k)) d24.set(k, r.amount);
  }
  const keys = new Set();
  const hourOf = (k) => new Date(+k.split('|')[1]).getUTCHours();
  for (const m of [six, one, d24]) for (const k of m.keys()) if (hourOf(k) === dayEndHour) keys.add(k);
  for (const k of twelve.keys()) keys.add(k);
  const best = new Map();
  const order = ['SYNOP_24h', 'SYNOP_4x6h', 'SYNOP_2x12h', 'SYNOP_24x1h'];
  for (const k of [...keys].sort()) {
    const [wmo, ts] = k.split('|'); const t = +ts;
    const sum = (m, n, step) => { let s = 0; for (let i = 0; i < n; i++) { const v = m.get(wmo + '|' + (t - i * step * H)); if (v === undefined) return null; s += v; } return Math.round(s * 10) / 10; };
    const cand = [d24.get(k) ?? null, sum(six, 4, 6), sum(twelve, 2, 12), sum(one, 24, 1)];
    const i = cand.findIndex((v) => v !== null); if (i < 0) continue;
    const hour = new Date(t).getUTCHours();
    const label = new Date(t - (hour === 0 ? 24 * H : 0)).toISOString().slice(0, 10);
    const score = i * 2 + (hour === 0 ? 0 : 1);
    const key = wmo + '|' + label;
    if (!best.has(key) || score < best.get(key).score) best.set(key, { wmo, date: label, mm: cand[i], source: order[i], window_end_utc: iso(t), score,
      trace_periods: i === 1 ? [0, 1, 2, 3].filter((j) => trace6.get(wmo + '|' + (t - j * 6 * H))).length : 0,
      cross_check_24h: i !== 0 && cand[0] !== null ? cand[0] : null });
  }
  return [...best.values()].sort((a, b) => (a.wmo + a.date).localeCompare(b.wmo + b.date)).map(({ score, ...r }) => r);
}

export function obsRows(msgs) {
  const rows = [];
  for (const { t, wmo, dm, flags } of msgs) for (const r of dm.records)
    rows.push({ wmo, time_utc: iso(t), section: r.section, amount_mm: r.amount, trace: r.trace, period_h: r.period, iR: dm.iR, flags: [...r.flags, ...flags], group: r.raw });
  return rows;
}
export function messageStats(msgs) {
  const s = { messages: 0, aaxx: 0, nil: 0, iR: {}, with_precip_group: 0 };
  for (const { dm } of msgs) {
    s.messages++; if (dm.status !== 'not_aaxx') s.aaxx++; if (dm.status === 'nil') s.nil++;
    if (dm.status === 'ok') { const k = dm.iR ?? '?'; s.iR[k] = (s.iR[k] || 0) + 1; }
    if (dm.records.some((r) => r.section !== 'iR3')) s.with_precip_group++;
  }
  return s;
}
export { IR_MEANING };
