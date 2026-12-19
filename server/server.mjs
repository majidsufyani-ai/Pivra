// Pivra data server: one shared, cached copy of the market data for every Pivra user.
// The app asks here first. A saved copy is served at once and refreshed in the background,
// so the data sources see one request per item (not one per user) and users never wait on them.
import http from 'node:http';

const UP = {
  gt: 'https://api.geckoterminal.com/api/v2',
  ds: 'https://api.dexscreener.com',
  rc: 'https://api.rugcheck.xyz',
  gp: 'https://api.gopluslabs.io',
  cg: 'https://api.coingecko.com/api/v3',
};
// seconds a saved copy counts as fresh; older copies are still served at once while a new one is fetched
function ttl(src, path) {
  if (src === 'gt') {
    if (/\/ohlcv\//.test(path)) return 20;
    if (/\/trades/.test(path)) return 10;
    if (/\/info|\/dexes|^\/networks(\?|$)/.test(path)) return 86400;
    return 30;
  }
  if (src === 'ds') return 15;
  if (src === 'cg') return 60;
  return 1800;
}
const MAX_STALE = 6 * 3600e3, MAX_ITEMS = 20000;
const mem = new Map();  // key -> { t, body, hits }
const live = new Map(); // key -> Promise

// GeckoTerminal's keyless API allows ~30 calls a minute per IP: keep under it, and let calls a user is
// waiting on go before background refreshes.
const GT_CAP = 26, gtTimes = [], gtQueue = [];
function gtPump() {
  const now = Date.now();
  while (gtTimes.length && now - gtTimes[0] > 60e3) gtTimes.shift();
  while (gtQueue.length && gtTimes.length < GT_CAP) {
    gtQueue.sort((a, b) => a.bg - b.bg);
    gtTimes.push(Date.now()); gtQueue.shift().go();
  }
  if (gtQueue.length) setTimeout(gtPump, Math.max(200, 60e3 - (now - gtTimes[0]) + 20));
}
const gtSlot = bg => new Promise(go => { gtQueue.push({ bg: bg ? 1 : 0, go }); gtPump(); });
let gtCoolUntil = 0;

async function upstream(src, url, bg) {
  if (src === 'gt') {
    if (bg && Date.now() < gtCoolUntil) throw new Error('cooling');
    await gtSlot(bg);
  }
  const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'Pivra/1.0' }, signal: AbortSignal.timeout(15000) });
  const body = await r.text();
  if (src === 'gt' && r.status === 429) gtCoolUntil = Date.now() + 20e3;
  return { status: r.status, body };
}

function pull(key, src, url, bg) {
  if (live.has(key)) return live.get(key);
  const p = upstream(src, url, bg).then(r => {
    if (r.status === 200) {
      const old = mem.get(key);
      mem.set(key, { t: Date.now(), body: r.body, hits: old ? old.hits : 1 });
      if (mem.size > MAX_ITEMS) mem.delete(mem.keys().next().value);
    }
    return r;
  }).finally(() => live.delete(key));
  live.set(key, p);
  return p;
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Expose-Headers': 'x-pv-age', 'Access-Control-Max-Age': '86400' };
function send(res, status, body, age) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-pv-age': String(age), ...CORS });
  res.end(body);
}

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  const u = new URL(req.url, 'http://x');
  const m = u.pathname.match(/^\/(gt|ds|rc|gp|cg)(\/.*)$/);
  if (!m) return send(res, 200, JSON.stringify({ ok: true, name: 'pivra-data', items: mem.size, gtLastMin: gtTimes.length, queued: gtQueue.length }), 0);
  const [, src, path] = m;
  const key = src + path + u.search, url = UP[src] + path + u.search;
  const hit = mem.get(key);
  if (hit && Date.now() - hit.t < MAX_STALE) {
    hit.hits++;
    const age = (Date.now() - hit.t) / 1000;
    if (age > ttl(src, path)) pull(key, src, url, true).catch(() => {});
    return send(res, 200, hit.body, Math.round(age));
  }
  try {
    const r = await pull(key, src, url, false);
    send(res, r.status, r.body, 0);
  } catch {
    send(res, 502, '{"error":"upstream"}', 0);
  }
}).listen(process.env.PORT || 8080, () => console.log('pivra-data listening'));

// keep the most watched lists warm, so the first user of the minute never waits either
const WARM = ['solana', 'eth', 'bsc', 'base'].map(n => `/networks/${n}/trending_pools?page=1&include=base_token,quote_token,dex`);
setInterval(() => {
  for (const p of WARM) pull('gt' + p, 'gt', UP.gt + p, true).catch(() => {});
  // items people actually open get refreshed ahead of time; forget items nobody asked for in an hour
  const now = Date.now();
  for (const [k, v] of mem) if (now - v.t > 3600e3 && v.hits < 2) mem.delete(k);
}, 30e3);
