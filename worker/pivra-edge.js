// Pivra edge: one shared, cached copy of the market data for every Pivra user.
// The app asks here first; the worker serves the saved copy at once and refreshes it in the background,
// so the data source sees one request per item instead of one per user, and users never wait on it.
const UP = {
  gt: 'https://api.geckoterminal.com/api/v2',
  ds: 'https://api.dexscreener.com',
  rc: 'https://api.rugcheck.xyz',
  gp: 'https://api.gopluslabs.io',
};
// how long a saved copy counts as fresh (seconds); older copies are still served at once while a new one is fetched
function ttl(src, path) {
  if (src === 'gt') {
    if (/\/ohlcv\//.test(path)) return 20;
    if (/\/trades/.test(path)) return 10;
    if (/\/info|\/dexes|^\/networks/.test(path)) return 86400;
    return 30; // pools, lists, search
  }
  if (src === 'ds') return 15;
  return 1800; // safety checks
}
const MAX_STALE = 6 * 3600 * 1000; // never serve a copy older than this
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Max-Age': '86400' };
const mem = new Map();   // key -> { t, body }
const live = new Map();  // key -> Promise (one upstream call per key at a time)

function out(body, status, age) {
  return new Response(body, { status, headers: { 'content-type': 'application/json', 'x-pv-age': String(age), ...CORS } });
}

function pull(key, url, src, path) {
  if (live.has(key)) return live.get(key);
  const p = (async () => {
    const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'Pivra/1.0' }, cf: { cacheTtl: ttl(src, path), cacheEverything: true } });
    const body = await r.text();
    if (r.ok) {
      mem.set(key, { t: Date.now(), body });
      if (mem.size > 4000) mem.delete(mem.keys().next().value);
    }
    return { status: r.status, body };
  })().finally(() => live.delete(key));
  live.set(key, p);
  return p;
}

export default {
  async fetch(req, env, ctx) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const u = new URL(req.url);
    const m = u.pathname.match(/^\/(gt|ds|rc|gp)(\/.*)$/);
    if (!m) return out('{"ok":true,"name":"pivra-edge"}', 200, 0);
    const [, src, path] = m;
    const key = src + path + u.search, url = UP[src] + path + u.search;
    const hit = mem.get(key);
    if (hit && Date.now() - hit.t < MAX_STALE) {
      const age = (Date.now() - hit.t) / 1000;
      if (age > ttl(src, path)) ctx.waitUntil(pull(key, url, src, path).catch(() => {}));
      return out(hit.body, 200, Math.round(age));
    }
    try {
      const r = await pull(key, url, src, path);
      return out(r.body, r.status, 0);
    } catch (e) {
      return out('{"error":"upstream"}', 502, 0);
    }
  },
};
