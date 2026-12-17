// GET /api/ghcnd?id=SAM00040437&from=2000-01-01&to=2025-12-31
// Reads the station file directly from NOAA NCEI at request time. Nothing is stored.
import { parseDly } from './ghcnd-lib.mjs';
const json = (o, s = 200, extra = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', ...extra } });

export default async (req) => {
  const u = new URL(req.url);
  const id = u.searchParams.get('id') || '', from = u.searchParams.get('from') || '1900-01-01', to = u.searchParams.get('to') || '2999-12-31';
  if (!/^SA[A-Z0-9]{9}$/.test(id)) return json({ error: 'رمز المحطة غير صالح' }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return json({ error: 'صيغة التاريخ YYYY-MM-DD' }, 400);
  const r = await fetch(`https://www.ncei.noaa.gov/pub/data/ghcn/daily/all/${id}.dly`, { headers: { 'user-agent': 'saudi-rain-site/0.1' } });
  if (!r.ok) return json({ error: `NOAA رد بالحالة ${r.status}` }, 502);
  const rows = parseDly(await r.text(), from, to);
  return json({ source: 'NOAA GHCN-Daily', id, unit: 'mm', note: 'الأيام الغائبة ليست أصفارًا', rows }, 200, { 'cache-control': 'public, max-age=3600' });
};
export const config = { path: '/api/ghcnd' };
