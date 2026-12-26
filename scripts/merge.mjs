// دمج بيانات هذه المهمة (مجلد مؤقت) فوق آخر نسخة في المستودع، شهرًا بشهر، حتى لا تتعارض المهام التي تكتب السنة نفسها.
import fs from 'node:fs';
import path from 'node:path';
const [src, dst] = process.argv.slice(2);
let merged = 0;
for (const kind of ['daily', 'obs']) {
  const kdir = path.join(src, kind);
  if (!fs.existsSync(kdir)) continue;
  for (const wmo of fs.readdirSync(kdir)) {
    for (const f of fs.readdirSync(path.join(kdir, wmo))) {
      if (!f.endsWith('.json')) continue;
      const mine = JSON.parse(fs.readFileSync(path.join(kdir, wmo, f), 'utf8'));
      const out = path.join(dst, kind, wmo, f);
      let base = null;
      if (fs.existsSync(out)) base = JSON.parse(fs.readFileSync(out, 'utf8'));
      if (!base) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(mine)); merged++; continue; }
      base.months = base.months || {};
      for (const [m, v] of Object.entries(mine.months || {})) base.months[m] = v;
      fs.writeFileSync(out, JSON.stringify(base)); merged++;
    }
  }
}
console.log('merged files:', merged);
