// يجلب رسائل SYNOP الخام من Ogimet لكل محطة وشهر، يفكّ شفرة الهطول، ويكتب:
//   data/daily/<wmo>/<year>.json  مجاميع يومية + إحصاءات الرسائل (لكل شهر)
//   data/obs/<wmo>/<year>.json    قيم الهطول كما وردت في الرسائل (6/12/24 ساعة...) للتدقيق
// الاستخدام: node scripts/fetch.mjs --from 2009-01 --to 2009-12 [--stations 41024,40437] [--force]
import fs from 'node:fs';
import path from 'node:path';
import { decodeLines, dailyFromMessages, obsRows, messageStats } from '../lib/synop.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const now = new Date();
const curYM = now.toISOString().slice(0, 7);
const from = arg('from', curYM), to = arg('to', curYM), force = !!arg('force', false);
const only = arg('stations', '') ? String(arg('stations')).split(',') : null;
const DELAY = +arg('delay', 1500);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const stations = JSON.parse(fs.readFileSync(path.join(root, 'stations.json'), 'utf8')).filter((s) => !only || only.includes(s.wmo));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ymd = (d) => d.toISOString().slice(0, 10).replaceAll('-', '');
const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const writeJson = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(o)); };

async function ogimet(wmo, first, last) {
  const prev = ymd(new Date(Date.parse(first) - 864e5)) + '0000';
  const end = ymd(new Date(Date.parse(last) + 864e5)) + '0100';
  const url = `https://www.ogimet.com/cgi-bin/getsynop?block=${wmo}&begin=${prev}&end=${end}`;
  for (let k = 1; k <= 5; k++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'saudi-synop-archive/1.0 (research; github.com/jubailmet1/saudi-synop-archive)' }, signal: AbortSignal.timeout(120000) });
      const text = await r.text();
      if (r.ok && /SELECT command denied/.test(text)) return { noArchive: true };
      if (r.ok && !/^\s*(<|Status)/.test(text)) return { text };
      console.error(`  ${wmo} ${first}: HTTP ${r.status} (محاولة ${k})`);
    } catch (e) { console.error(`  ${wmo} ${first}: ${e.message} (محاولة ${k})`); }
    await sleep(8000 * k);
  }
  throw new Error(`فشل الجلب ${wmo} ${first}`);
}

const months = [];
for (let [y, m] = from.split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= to; m === 12 ? (y++, m = 1) : m++) months.push([y, m]);
let fetched = 0, skipped = 0, failed = 0;
for (const [y, m] of months) {
  const mm = String(m).padStart(2, '0');
  const first = `${y}-${mm}-01`, last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const recent = `${y}-${mm}` >= new Date(now - 45 * 864e5).toISOString().slice(0, 7);
  for (const s of stations) {
    const fd = path.join(root, 'data/daily', s.wmo, `${y}.json`), fo = path.join(root, 'data/obs', s.wmo, `${y}.json`);
    const D = readJson(fd, { wmo: s.wmo, year: y, months: {} }), O = readJson(fo, { wmo: s.wmo, year: y, months: {} });
    if (D.months[mm] && !force && !recent) { skipped++; continue; }
    try {
      const res = await ogimet(s.wmo, first, last);
      if (res.noArchive) { D.months[mm] = { noArchive: true, messages: 0, iR: {}, rows: [] }; O.months[mm] = []; }
      else {
        const msgs = decodeLines(res.text);
        const inMonth = msgs.filter((x) => { const d = new Date(x.t).toISOString().slice(0, 10); return d >= first && d <= last; });
        const rows = dailyFromMessages(msgs, 6).filter((d) => d.date >= first && d.date <= last).map((d) => [d.date, d.mm, d.source.replace('SYNOP_', ''), d.cross_check_24h]);
        const st = messageStats(inMonth);
        D.months[mm] = { messages: st.messages, iR: st.iR, rows, fetched: now.toISOString().slice(0, 10) };
        O.months[mm] = obsRows(inMonth).filter((o) => o.section !== 'iR3' && o.amount_mm !== null).map((o) => [o.time_utc, o.section, o.amount_mm, o.period_h, o.trace ? 1 : 0, o.flags.join('|')]);
      }
      writeJson(fd, D); writeJson(fo, O); fetched++;
      console.log(`${s.wmo} ${y}-${mm}: ${D.months[mm].messages} رسالة، ${D.months[mm].rows?.length ?? 0} يوم بقيم`);
    } catch (e) { failed++; console.error(String(e.message)); }
    await sleep(DELAY);
  }
}
console.log(`تم: جُلب ${fetched}، تُخطّي ${skipped}، فشل ${failed}`);
if (failed && fetched === 0) process.exit(1);
