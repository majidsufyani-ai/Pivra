// Pivra data server: one shared, cached copy of the market data for every Pivra user.
// The app asks here first. A saved copy is served at once and refreshed in the background,
// so the data sources see one request per item (not one per user) and users never wait on them.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ownOhlcv, watch, recorderStatus } from './own.mjs';
import { solOhlcv, solWatch, solStatus } from './sol.mjs';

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
    if (/\/ohlcv\//.test(path)) return 60;
    if (/\/trades/.test(path)) return 10;
    if (/\/info|\/dexes|^\/networks(\?|$)/.test(path)) return 86400;
    return 60;
  }
  if (src === 'ds') return 15;
  if (src === 'cg') return 60;
  return 1800;
}
const MAX_STALE = 6 * 3600e3, MAX_ITEMS = 20000;
const mem = new Map();  // key -> { t, body, hits }

// ---------- candles kept on disk for good ----------
// A closed candle never changes, so every candle answer from GeckoTerminal is written to the server's disk and never
// asked for again: history pages (before a set time) are kept forever, the latest page is served at once from disk
// and only refreshed in the background. Restarts and updates keep everything.
const DISK = path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH || process.env.DATA_DIR || '/tmp/pivra-data', 'candles');
try { fs.mkdirSync(DISK, { recursive: true }); } catch { /* read-only: memory only */ }
const isCandles = (src, p) => src === 'gt' && (/\/ohlcv\//.test(p) || /trending_pools|new_pools/.test(p));
const fileOf = key => path.join(DISK, crypto.createHash('sha1').update(key).digest('hex') + '.json');
// a history page: every candle in it ended before the page's set time, which is in the past
const settled = key => { const m = /before_timestamp=(\d+)/.exec(key); return !!m && +m[1] * 1000 < Date.now() - 60e3; };
function diskGet(key) { try { return JSON.parse(fs.readFileSync(fileOf(key), 'utf8')); } catch { return null; } }
function diskPut(key, t, body) { fs.writeFile(fileOf(key), JSON.stringify({ t, body }), () => {}); }
const live = new Map(); // key -> Promise

// GeckoTerminal's keyless API allows only ~10 calls a minute per IP. The server never queues behind that limit:
// a call a user is waiting on goes out at once if a slot is free, otherwise the server answers 503 at once and the
// app asks GeckoTerminal itself (with the user's own allowance). Background refreshes use only spare slots.
const GT_CAP = 9, BG_CAP = 5, gtTimes = [];
let gtCoolUntil = 0;
function gtTake(bg) {
  const now = Date.now();
  while (gtTimes.length && now - gtTimes[0] > 60e3) gtTimes.shift();
  if (now < gtCoolUntil) return false;
  if (gtTimes.length >= (bg ? BG_CAP : GT_CAP)) return false;
  gtTimes.push(now); return true;
}

async function upstream(src, url, bg) {
  if (src === 'gt' && !gtTake(bg)) return { status: 503, body: '{"error":"busy"}' };
  const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'Pivra/1.0' }, signal: AbortSignal.timeout(15000) });
  const body = await r.text();
  if (src === 'gt' && r.status === 429) { gtCoolUntil = Date.now() + 30e3; return { status: 503, body: '{"error":"busy"}' }; }
  return { status: r.status, body };
}

function pull(key, src, url, bg) {
  if (live.has(key)) return live.get(key);
  const p = upstream(src, url, bg).then(r => {
    if (r.status === 200) {
      const old = mem.get(key);
      mem.set(key, { t: Date.now(), body: r.body, hits: old ? old.hits : 1 });
      if (isCandles(src, url.slice(UP[src].length))) diskPut(key, Date.now(), r.body);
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
  const own = u.pathname.match(/^\/own\/([a-z0-9_-]+)\/([0-9A-Za-z]+)\/(\w+)$/);
  if (own) {
    try { const r = own[1] === 'solana' ? await solOhlcv(own[2], own[3], u.searchParams) : await ownOhlcv(own[1], own[2], own[3], u.searchParams); return send(res, r.status, r.body, 0); }
    catch (e) { return send(res, 502, JSON.stringify({ error: String(e?.message || e) }), 0); }
  }
  const m = u.pathname.match(/^\/(gt|ds|rc|gp|cg)(\/.*)$/);
  if (!m) return send(res, 200, JSON.stringify({ ok: true, name: 'pivra-data', items: mem.size, gtLastMin: gtTimes.length, cooling: Date.now() < gtCoolUntil, recorder: recorderStatus(), solana: solStatus() }), 0);
  const [, src, path] = m;
  const key = src + path + u.search, url = UP[src] + path + u.search;
  let hit = mem.get(key);
  if (!hit && isCandles(src, path)) { const d = diskGet(key); if (d) { hit = { t: settled(key) ? Date.now() : d.t, body: d.body, hits: 2 }; mem.set(key, hit); } }
  if (hit && settled(key) && isCandles(src, path)) { hit.hits++; return send(res, 200, hit.body, 0); }
  // the latest candles are served from a saved copy only while it is recent; an older one would show a jump when
  // live prices join it, so the fresh page is fetched first (the old copy is still the fallback)
  if (hit && /\/ohlcv\//.test(path) && !settled(key) && Date.now() - hit.t > 600e3) {
    try { const r = await pull(key, src, url, false); if (r.status === 200) return send(res, 200, r.body, 0); } catch { /* the old copy below */ }
  }
  if (hit && (Date.now() - hit.t < MAX_STALE || isCandles(src, path))) {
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

// forget items nobody asked for again within an hour
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of mem) if (now - v.t > 3600e3 && v.hits < 2) mem.delete(k);
}, 60e3);

// the recorder watches each chain's trending pools (refreshed every 10 minutes) besides every pool someone opens
async function discover() {
  for (const net of ['solana', 'eth', 'base', 'bsc']) {
    const p = `/networks/${net}/trending_pools?page=1&include=base_token`;
    try {
      const r = mem.get('gt' + p)?.body ? { status: 200, body: mem.get('gt' + p).body } : await pull('gt' + p, 'gt', UP.gt + p, true);
      if (r.status !== 200) continue;
      const j = JSON.parse(r.body), inc = {};
      for (const x of j.included || []) inc[x.id] = x.attributes || {};
      for (const d of j.data || []) { const a = d.attributes || {}, bt = inc[d.relationships?.base_token?.data?.id] || {}; if (net === 'solana') solWatch(a.address, bt.address, 30 * 60e3); else watch(net, a.address, bt.address, 30 * 60e3); }
    } catch (e) { console.log('discover', net, e.message); }
  }
}
setTimeout(discover, 5000);
setInterval(discover, 10 * 60e3);
// every network's trending list is kept ready, so no one ever opens a network the server has not read yet:
// one list every 20 seconds from the spare allowance, each refreshed when older than 10 minutes
const NETS = ['solana', 'robinhood', 'bsc', 'eth', 'base', 'pulsechain', 'elysium', 'polygon_pos', 'ink', 'ton', 'hyperevm', 'xrpl', 'avax', 'arc', 'sui-network', 'starknet-alpha', 'cro', 'arbitrum', 'monad', 'near', 'tron', 'hyperliquid', 'hedera-hashgraph', 'world-chain', 'sonic', 'algorand', 'optimism', 'stable', 'opbnb', 'linea', 'plasma', 'cardano', 'berachain', 'mantle', 'sei-evm', 'zksync', 'megaeth', 'aptos', 'unichain', 'abstract', 'beam', 'celo', 'scroll', 'flow-evm', 'apechain', 'stacks', 'katana', 'soneium', 'icp', 'tlos', 'manta-pacific', 'injective', 'cfx', 'metis', 'merlin-chain', 'movement', 'fuse'];
const LISTS = ['/networks/trending_pools?page=1&include=base_token,quote_token,dex', ...NETS.map(n => `/networks/${n}/trending_pools?page=1&include=base_token,quote_token,dex`)];
let li = 0;
setInterval(() => {
  for (let k = 0; k < LISTS.length; k++) {
    const p = LISTS[li++ % LISTS.length], key = 'gt' + p, have = mem.get(key) ?? (() => { const d = diskGet(key); if (d) { const v = { t: d.t, body: d.body, hits: 2 }; mem.set(key, v); return v; } return null; })();
    if (have && Date.now() - have.t < 10 * 60e3) continue;
    pull(key, 'gt', UP.gt + p, true).then(() => { const v = mem.get(key); if (v) v.hits = Math.max(v.hits, 2); }).catch(() => {});
    return;
  }
}, 20e3);
// a chain whose list could not be read (busy source) is tried again every 2 minutes
setInterval(() => { const w = recorderStatus().watching; if (['eth', 'base', 'bsc'].some(n => !w[n]) || !solStatus().watching) discover(); }, 2 * 60e3);
