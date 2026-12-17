import ghcnd from './ghcnd-fn.mjs';
import html from './index.html';
import stations from './stations.json';
const RAW = 'https://raw.githubusercontent.com/jubailmet1/saudi-synop-archive/main/';
export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/ghcnd') return ghcnd(request);
    if (pathname === '/stations.json') return new Response(stations, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' } });
    if (pathname.startsWith('/data/') && /^\/data\/(daily|obs)\/\d{5}\/\d{4}\.json$|^\/data\/meta\.json$/.test(pathname)) {
      const r = await fetch(RAW + pathname.slice(1), { cf: { cacheTtl: 300, cacheEverything: true } });
      return new Response(r.ok ? r.body : 'not found', { status: r.ok ? 200 : 404, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300' } });
    }
    if (pathname === '/' || pathname === '/index.html') return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    return new Response('not found', { status: 404 });
  },
};
