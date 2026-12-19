// Pivra's own on-chain engine (EVM chains): reads every swap of a pool straight from the chain
// and builds the candles itself. No market-data provider is involved.
//   GET /own/{net}/{pool}/{tf}?token=0x..&limit=1000&before=unixSeconds
// answers in the same shape the app already reads ({ data: { attributes: { ohlcv_list } } }),
// or 501 when the pool is of a kind the engine does not read yet (the app then uses its old path).

const RPC = {
  eth: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org', 'https://eth.llamarpc.com', 'https://1rpc.io/eth'],
  base: ['https://base-rpc.publicnode.com', 'https://base.drpc.org', 'https://mainnet.base.org', 'https://1rpc.io/base'],
  bsc: ['https://bsc-rpc.publicnode.com', 'https://bsc.drpc.org', 'https://binance.llamarpc.com', 'https://1rpc.io/bnb'],
  arbitrum: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com'],
  polygon_pos: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon.drpc.org'],
  avax: ['https://avalanche-c-chain-rpc.publicnode.com', 'https://avalanche.drpc.org'],
  optimism: ['https://optimism-rpc.publicnode.com', 'https://optimism.drpc.org'],
  linea: ['https://linea-rpc.publicnode.com', 'https://linea.drpc.org'],
  sonic: ['https://sonic-rpc.publicnode.com', 'https://sonic.drpc.org'],
  unichain: ['https://unichain-rpc.publicnode.com', 'https://unichain.drpc.org'],
  mantle: ['https://mantle-rpc.publicnode.com', 'https://mantle.drpc.org'],
  celo: ['https://celo-rpc.publicnode.com', 'https://celo.drpc.org'],
  scroll: ['https://scroll-rpc.publicnode.com', 'https://scroll.drpc.org'],
  berachain: ['https://berachain-rpc.publicnode.com', 'https://berachain.drpc.org'],
  hyperevm: ['https://hyperliquid-rpc.publicnode.com', 'https://hyperliquid.drpc.org'],
  zksync: ['https://mainnet.era.zksync.io', 'https://zksync.drpc.org'],
  abstract: ['https://api.mainnet.abs.xyz', 'https://abstract.drpc.org'],
  soneium: ['https://soneium-rpc.publicnode.com', 'https://soneium.drpc.org'],
  ink: ['https://ink-rpc.publicnode.com', 'https://ink.drpc.org'],
};
// blocks per eth_getLogs call (halved automatically when a node refuses)
const CHUNK = { eth: 5000, base: 20000, bsc: 50000, arbitrum: 50000, polygon_pos: 1000, avax: 10000, optimism: 20000, linea: 10000, sonic: 20000, unichain: 20000, mantle: 10000, celo: 10000, scroll: 10000, berachain: 10000, hyperevm: 10000, zksync: 10000, abstract: 10000, soneium: 20000, ink: 20000 };
const NATIVE = {
  eth: { w: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', sym: 'ETHUSDT' },
  base: { w: '0x4200000000000000000000000000000000000006', sym: 'ETHUSDT' },
  bsc: { w: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', sym: 'BNBUSDT' },
  arbitrum: { w: '0x82af49447d8a07e3bd95bd0d56f35241523fbab1', sym: 'ETHUSDT' },
  polygon_pos: { w: '0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270', sym: 'POLUSDT' },
  avax: { w: '0xb31f66aa3c1e785363f0875a1b74e27b85fd66c7', sym: 'AVAXUSDT' },
  optimism: { w: '0x4200000000000000000000000000000000000006', sym: 'ETHUSDT' },
  linea: { w: '0xe5d7c2a44ffddf6b295a15c148167daaaf5cf34f', sym: 'ETHUSDT' },
  sonic: { w: '0x039e2fb66102314ce7b64ce5ce3e5183bc94ad38', sym: 'SUSDT' },
  unichain: { w: '0x4200000000000000000000000000000000000006', sym: 'ETHUSDT' },
  mantle: { w: '0x78c1b0c915c4faa5fffa6cabf0219da63d7f4cb8', sym: 'MNTUSDT', bybit: true },
  celo: { w: '0x471ece3750da237f93b8e339c536989b8978a438', sym: 'CELOUSDT' },
  scroll: { w: '0x5300000000000000000000000000000000000004', sym: 'ETHUSDT' },
  berachain: { w: '0x6969696969696969696969696969696969696969', sym: 'BERAUSDT' },
  hyperevm: { w: '0x5555555555555555555555555555555555555555', sym: 'HYPEUSDT' },
  zksync: { w: '0x5aea5775959fbc2557cc8789bc1bf90a239d9a91', sym: 'ETHUSDT' },
  abstract: { w: '0x3439153eb7af838ad19d56e1571fbd09333c2809', sym: 'ETHUSDT' },
  soneium: { w: '0x4200000000000000000000000000000000000006', sym: 'ETHUSDT' },
  ink: { w: '0x4200000000000000000000000000000000000006', sym: 'ETHUSDT' },
};
// dollar coins on chains without an address list here are recognised by their symbol
const STABLE_SYM = new Set(['USDC', 'USDT', 'USDC.E', 'USDT.E', 'USDT0', 'USD₮0', 'USD₮', 'DAI', 'USDBC', 'FDUSD', 'USD1', 'USDS', 'BUSD']);
const STABLE = new Set([
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', '0xdac17f958d2ee523a2206206994597c13d831ec7', '0x6b175474e89094c44da98b954eedeac495271d0f',
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', '0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca', '0x50c5725949a6f0c72e6c4a641f24049a917db0cb',
  '0x55d398326f99059ff775485246999027b3197955', '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', '0xe9e7cea3dedca5984780bafc599bd69add087d56',
  '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d', '0xc5f0f7b66764f6ec8c8dff7ba683102295e16409',
]);
// Swap events: Uniswap V2 (and forks), Uniswap V3 (and forks), PancakeSwap V3, Aerodrome/Velodrome V2
const T_V2 = '0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822';
const T_V3 = '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67';
const T_PCS3 = '0x19b47279256b2a23a1665c810c8d55a1758940ee09377d4f8d26497a3577dc83';
const T_AERO = '0xb3e2773606abfd36b5bd91394b3a54d1398336c65005baf7bf7a05efeffaf75b';
const TF = { '1m': 60e3, '5m': 300e3, '15m': 900e3, '1h': 3600e3, '4h': 14400e3, '12h': 43200e3, '1d': 86400e3 };

let rpcId = 0;
const good = {}; // net -> index of the node that answered last (tried first next time)
async function rpc(net, method, params) {
  let last;
  const list = RPC[net], start = good[net] ?? 0;
  for (let i = 0; i < list.length; i++) {
    const k = (start + i) % list.length;
    try {
      const r = await fetch(list[k], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }), signal: AbortSignal.timeout(net === 'polygon_pos' ? 15000 : 6000) });
      const j = await r.json();
      if (j.error) { last = new Error(j.error.message || 'rpc error'); continue; }
      if (j.result == null && method === 'eth_getBlockByNumber') { last = new Error('block not on this node yet'); continue; }
      good[net] = k; return j.result;
    } catch (e) { last = e; }
  }
  throw last || new Error('rpc failed');
}
const call = (net, to, data) => rpc(net, 'eth_call', [{ to, data }, 'latest']);
const addrOf = hex => '0x' + hex.slice(-40).toLowerCase();
const big = hex => BigInt(hex);
const signed = hex => { const v = BigInt('0x' + hex); return v >= (1n << 255n) ? v - (1n << 256n) : v; };
const num = (v, dec) => Number(v) / 10 ** dec;

// ---------- native coin price in USD (to turn ETH/BNB-quoted swaps into dollars) ----------
const nat = {}; // sym -> { t, bars: [[t, close]] } 5-minute closes for the last 7 days
async function nativeSeries(sym, bybit = false) {
  const c = nat[sym];
  if (c && Date.now() - c.t < 60e3) return c.bars;
  const out = [], end = Date.now();
  if (bybit) {
    for (let from = end - 7 * 864e5; from < end; from += 1000 * 300e3) {
      const r = await fetch(`https://api.bybit.com/v5/market/kline?category=spot&symbol=${sym}&interval=5&start=${from}&end=${Math.min(end, from + 1000 * 300e3)}&limit=1000`, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error('native price ' + r.status);
      const j = await r.json();
      for (const k of (j?.result?.list ?? []).reverse()) out.push([+k[0], +k[4]]);
    }
    nat[sym] = { t: Date.now(), bars: out };
    return out;
  }
  for (let from = end - 7 * 864e5; from < end; from += 1000 * 300e3) {
    const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=5m&startTime=${from}&limit=1000`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error('native price ' + r.status);
    for (const k of await r.json()) out.push([k[0], +k[4]]);
  }
  nat[sym] = { t: Date.now(), bars: out };
  return out;
}
function nativeAt(bars, t) {
  if (!bars.length) return 0;
  let lo = 0, hi = bars.length - 1;
  if (t <= bars[0][0]) return bars[0][1];
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (bars[m][0] <= t) lo = m; else hi = m - 1; }
  return bars[lo][1];
}

// ---------- pools ----------
const pools = new Map(); // net:pool -> state
async function poolMeta(net, pool, token) {
  const t0 = addrOf(await call(net, pool, '0x0dfe1681')), t1 = addrOf(await call(net, pool, '0xd21220a7'));
  let kind = 'v2';
  try { const s = await call(net, pool, '0x3850c7bd'); if (s && s.length > 2 + 64 * 2) kind = 'v3'; } catch { /* not v3 */ }
  const dec = async a => { const d = await call(net, a, '0x313ce567'); return Number(big(d)); };
  const [d0, d1] = await Promise.all([dec(t0), dec(t1)]);
  const tk = (token || '').toLowerCase();
  const symOf = async a => { try { const h = (await call(net, a, '0x95d89b41')).slice(2), n = parseInt(h.slice(64, 128), 16); return Buffer.from(h.slice(128, 128 + n * 2), 'hex').toString('utf8').toUpperCase(); } catch { return ''; } };
  const [s0, s1] = await Promise.all([symOf(t0), symOf(t1)]), stab = new Set([...STABLE]);
  if (STABLE_SYM.has(s0) && d0 >= 6 && d0 <= 18) stab.add(t0); if (STABLE_SYM.has(s1) && d1 >= 6 && d1 <= 18) stab.add(t1);
  const nw = NATIVE[net].w, isQ = a => stab.has(a) || a === nw;
  let b = tk === t0 ? 0 : tk === t1 ? 1 : isQ(t1) ? 0 : isQ(t0) ? 1 : -1;
  if (b < 0) return null;
  const quote = b === 0 ? t1 : t0;
  if (!isQ(quote)) return null; // quoted in some other token: not read yet
  return { t0, t1, d0, d1, b, kind, quoteNative: quote === nw };
}

async function blockTs(net, n) {
  const b = await rpc(net, 'eth_getBlockByNumber', ['0x' + n.toString(16), false]);
  return Number(big(b.timestamp)) * 1000;
}

function decode(st, lg) {
  const d = lg.data.slice(2), w = i => d.slice(i * 64, i * 64 + 64);
  const { d0, d1, b } = st.meta;
  let a0, a1, px;
  if (lg.topics[0] === T_V2 || lg.topics[0] === T_AERO) {
    a0 = big('0x' + w(0)) + big('0x' + w(2)); a1 = big('0x' + w(1)) + big('0x' + w(3));
    if (a0 === 0n || a1 === 0n) return null;
    const x0 = num(a0, d0), x1 = num(a1, d1);
    px = b === 0 ? x1 / x0 : x0 / x1;
    return { px, vq: b === 0 ? x1 : x0 };
  }
  // V3: amount0, amount1 (signed), sqrtPriceX96
  a0 = signed(w(0)); a1 = signed(w(1));
  const sp = Number(big('0x' + w(2))) / 2 ** 96, p10 = sp * sp * 10 ** (d0 - d1);
  if (!(p10 > 0)) return null;
  px = b === 0 ? p10 : 1 / p10;
  const q = b === 0 ? a1 : a0, qd = b === 0 ? d1 : d0;
  return { px, vq: Math.abs(num(q < 0n ? -q : q, qd)) };
}

async function logs(net, st, from, to) {
  // the range is split into chunks read 4 at a time; a chunk a node refuses is split in half and read again
  const parts = [];
  for (let a = from; a <= to; a += st.chunk) parts.push([a, Math.min(to, a + st.chunk - 1)]);
  const out = [];
  const one = async (a, z) => {
    try {
      return await rpc(net, 'eth_getLogs', [{ address: st.pool, fromBlock: '0x' + a.toString(16), toBlock: '0x' + z.toString(16), topics: [[T_V2, T_V3, T_PCS3, T_AERO]] }]);
    } catch (e) {
      if (z - a < 50) throw e;
      const m = (a + z) >> 1; st.chunk = Math.max(50, Math.floor(st.chunk / 2));
      return [...await one(a, m), ...await one(m + 1, z)];
    }
  };
  for (let i = 0; i < parts.length; i += 4) {
    const got = await Promise.all(parts.slice(i, i + 4).map(([a, z]) => one(a, z)));
    for (const g of got) out.push(...g);
  }
  return out;
}

// turn raw logs of blocks [from, to] into swaps {t, p, v} in USD; block times are interpolated between two read blocks
async function toSwaps(net, st, lgs, from, to, tsFrom, tsTo) {
  const span = Math.max(1, to - from), out = [];
  const nb = st.meta.quoteNative ? await nativeSeries(NATIVE[net].sym, !!NATIVE[net].bybit) : null;
  for (const lg of lgs) {
    const s = decode(st, lg); if (!s) continue;
    const bn = Number(big(lg.blockNumber)), t = tsFrom + (tsTo - tsFrom) * (bn - from) / span;
    const usd = nb ? nativeAt(nb, t) : 1;
    if (!(usd > 0)) continue;
    out.push({ t, p: s.px * usd, v: s.vq * usd, bn, li: Number(big(lg.logIndex)) });
  }
  return out;
}

async function stateFor(net, pool, token) {
  const k = net + ':' + pool;
  let st = pools.get(k);
  if (st) return st;
  const meta = await poolMeta(net, pool, token);
  st = { pool, meta, swaps: [], lo: 0, hi: 0, loT: 0, chunk: CHUNK[net], busy: null, used: Date.now() };
  pools.set(k, st);
  if (pools.size > 400) { const old = [...pools.entries()].sort((a, b) => a[1].used - b[1].used)[0]; pools.delete(old[0]); }
  return st;
}

// bring a pool up to the newest block, and back in time until `wantFrom` is covered (or the time budget runs out)
async function fill(net, st, wantFrom, budgetMs) {
  const t0 = Date.now();
  if (st.hi && t0 - (st.fwdAt || 0) < 3000 && st.loT <= wantFrom) return;
  st.fwdAt = t0;
  const head = Number(big(await rpc(net, 'eth_blockNumber', []))) - 1; // one block back: every node has it
  const headTs = await blockTs(net, head);
  if (!st.hi) { st.hi = head; st.lo = head + 1; st.loT = headTs; st.hiT = headTs; }
  else if (head > st.hi) {
    const lgs = await logs(net, st, st.hi + 1, head);
    st.swaps.push(...await toSwaps(net, st, lgs, st.hi, head, st.hiT, headTs));
    st.hi = head; st.hiT = headTs;
  }
  // backwards, one chunk at a time
  while (st.loT > wantFrom && st.lo > 1 && !st.done && !st.histEnd && Date.now() - t0 < budgetMs) {
    const to = st.lo - 1, from = Math.max(1, to - st.chunk * 8 + 1);
    let lgs, fromTs;
    // free public nodes keep only recent blocks: past that point the history is read once our own record grows
    try { lgs = await logs(net, st, from, to); fromTs = await blockTs(net, from); }
    catch (e) { if (/archive|pruned|missing trie|not available|state.*not/i.test(String(e?.message))) { st.histEnd = true; break; } throw e; }
    const sw = await toSwaps(net, st, lgs, from, to, fromTs, st.loT);
    st.swaps = sw.concat(st.swaps);
    st.lo = from; st.loT = fromTs;
    // three empty steps in a row with swaps already found after them: the pool had not started trading yet
    st.empty = sw.length ? 0 : (st.empty || 0) + 1;
    if (st.empty >= 3 && st.swaps.length) { st.done = true; break; }
    if (st.swaps.length > 200000) { st.swaps = st.swaps.slice(-200000); st.loT = st.swaps[0].t; break; }
  }
}

function candles(swaps, ms, before, limit) {
  const out = [];
  let cur = null;
  for (const s of swaps) {
    if (before && s.t >= before) break;
    const b = Math.floor(s.t / ms) * ms;
    if (!cur || cur[0] !== b) { if (cur) out.push(cur); cur = [b, s.p, s.p, s.p, s.p, 0]; }
    if (s.p > cur[2]) cur[2] = s.p; if (s.p < cur[3]) cur[3] = s.p; cur[4] = s.p; cur[5] += s.v;
  }
  if (cur) out.push(cur);
  return out.slice(-limit);
}

export async function ownOhlcv(net, pool, tf, q) {
  if (!RPC[net] || !TF[tf] || !/^0x[0-9a-fA-F]{40}$/.test(pool)) return { status: 501, body: '{"error":"not read yet"}' };
  pool = pool.toLowerCase();
  const ms = TF[tf], limit = Math.min(1000, +q.get('limit') || 300), before = (+q.get('before') || 0) * 1000;
  let st;
  try { st = await stateFor(net, pool, q.get('token')); } catch (e) { return { status: 502, body: JSON.stringify({ error: 'chain: ' + e.message }) }; }
  if (!st.meta) return { status: 501, body: '{"error":"pool kind not read yet"}' };
  if (st.tooBusy) return { status: 501, body: '{"error":"too busy to read on demand yet"}' };
  st.used = Date.now(); st.dirty = true;
  watch(net, pool, q.get('token'), 6 * 3600e3);
  const end = before || Date.now(), wantFrom = end - ms * Math.min(limit, 300);
  try {
    if (!st.busy) st.busy = fill(net, st, wantFrom, 3500).finally(() => { st.busy = null; });
    await st.busy;
  } catch (e) { if (!st.swaps.length) return { status: 502, body: JSON.stringify({ error: 'chain: ' + e.message }) }; }
  // a pool trading so much that the wanted history would be hundreds of thousands of swaps cannot be read on demand
  if (st.swaps.length > 500 && !st.done && st.loT > wantFrom) {
    const span = Math.max(60e3, (st.hiT || Date.now()) - st.loT), need = st.swaps.length / span * (end - wantFrom);
    if (need > 150000) { st.tooBusy = true; return { status: 501, body: '{"error":"too busy to read on demand yet"}' }; }
  }
  // keep filling the rest of the history in the background
  if (st.loT > end - ms * limit && !st.histEnd && !st.busy) st.busy = fill(net, st, end - ms * limit, 20000).catch(() => {}).finally(() => { st.busy = null; });
  const bars = candles(st.swaps, ms, before, limit);
  if (!bars.length) return { status: 501, body: '{"error":"no swaps in range yet"}' };
  const list = bars.reverse().map(b => [b[0] / 1000, b[1], b[2], b[3], b[4], b[5]]);
  return { status: 200, body: JSON.stringify({ data: { attributes: { ohlcv_list: list } }, meta: { src: 'pivra-own', swaps: st.swaps.length, covered: st.loT <= wantFrom || !!st.done } }) };
}

// ================= recorder: records the swaps of watched pools around the clock =================
// One eth_getLogs call per chain every few seconds covers every watched pool on that chain. Swaps older than two
// hours are folded into four points per minute (open, high, low, close), so a pool's whole history stays small,
// and everything is saved to disk, so Pivra's own history keeps growing and survives restarts.
import fs from 'node:fs';
import path from 'node:path';
const DATA = process.env.RAILWAY_VOLUME_MOUNT_PATH || process.env.DATA_DIR || '/tmp/pivra-data';
const watched = Object.fromEntries(Object.keys(RPC).map(n => [n, new Map()])); // net -> pool -> { token, until }
const cursor = {};
const MAX_WATCH = 60;

export function watch(net, pool, token, ms = 6 * 3600e3) {
  const w = watched[net]; if (!w || !/^0x[0-9a-fA-F]{40}$/.test(pool)) return;
  pool = pool.toLowerCase();
  const until = Date.now() + ms, cur = w.get(pool);
  w.set(pool, { token: (token || cur?.token || '').toLowerCase(), until: Math.max(until, cur?.until || 0) });
  if (w.size > MAX_WATCH) { const old = [...w.entries()].sort((a, b) => a[1].until - b[1].until)[0]; w.delete(old[0]); }
}

function compact(st) {
  const cut = Date.now() - 2 * 3600e3, sw = st.swaps;
  let a = 0; while (a < sw.length && sw[a].c) a++;
  let b = a; while (b < sw.length && sw[b].t < cut) b++;
  if (b - a < 8) return;
  const out = [];
  let m = -1, g = null;
  const flush = () => { if (!g) return; const v = g.v; out.push({ t: m, p: g.o, v: 0, c: 1 }, { t: m + 15e3, p: g.h, v: 0, c: 1 }, { t: m + 30e3, p: g.l, v: 0, c: 1 }, { t: m + 45e3, p: g.cl, v, c: 1 }); };
  for (let i = a; i < b; i++) {
    const s = sw[i], mm = Math.floor(s.t / 60e3) * 60e3;
    if (mm !== m) { flush(); m = mm; g = { o: s.p, h: s.p, l: s.p, cl: s.p, v: 0 }; }
    if (s.p > g.h) g.h = s.p; if (s.p < g.l) g.l = s.p; g.cl = s.p; g.v += s.v;
  }
  flush();
  st.swaps = sw.slice(0, a).concat(out, sw.slice(b));
}

async function multiLogs(net, addrs, from, to) {
  const out = [];
  for (let a = from; a <= to; a += 500) {
    const z = Math.min(to, a + 499);
    out.push(...await rpc(net, 'eth_getLogs', [{ address: addrs, fromBlock: '0x' + a.toString(16), toBlock: '0x' + z.toString(16), topics: [[T_V2, T_V3, T_PCS3, T_AERO]] }]));
  }
  return out;
}

async function recordNet(net) {
  const now = Date.now(), list = [...watched[net].entries()].filter(([, w]) => w.until > now);
  for (const [p, w] of watched[net]) if (w.until <= now) watched[net].delete(p);
  if (!list.length) return;
  const sts = [];
  for (const [p, w] of list) { try { const st = await stateFor(net, p, w.token); if (st.meta) { st.used = now; sts.push(st); } } catch { /* not readable */ } }
  if (!sts.length) return;
  const head = Number(big(await rpc(net, 'eth_blockNumber', []))) - 1, headTs = await blockTs(net, head);
  if (!cursor[net]) cursor[net] = { b: head, t: headTs };
  const c = cursor[net];
  if (head <= c.b) return;
  const ready = [];
  for (const st of sts) {
    if (st.busy) continue;
    if (!st.hi) { st.hi = c.b; st.hiT = c.t; st.lo = c.b + 1; st.loT = c.t; }
    if (st.hi < c.b) { // a gap (new to the list, or a restart): catch it up on its own, or skip it if the nodes no longer have it
      try { const lgs = await logs(net, st, st.hi + 1, c.b); st.swaps.push(...await toSwaps(net, st, lgs, st.hi, c.b, st.hiT, c.t)); }
      catch { /* history no longer on the free nodes */ }
      st.hi = c.b; st.hiT = c.t;
    }
    if (st.hi === c.b) ready.push(st);
  }
  if (!ready.length) { cursor[net] = { b: head, t: headTs }; return; }
  const lgs = await multiLogs(net, ready.map(s => s.pool), c.b + 1, head);
  const by = new Map(); for (const lg of lgs) { const a = lg.address.toLowerCase(); if (!by.has(a)) by.set(a, []); by.get(a).push(lg); }
  for (const st of ready) {
    const mine = by.get(st.pool) || [];
    if (mine.length) st.swaps.push(...await toSwaps(net, st, mine, c.b, head, c.t, headTs));
    st.hi = head; st.hiT = headTs; st.dirty = true;
  }
  cursor[net] = { b: head, t: headTs };
}

let recording = false;
setInterval(async () => {
  if (recording) return; recording = true;
  try { for (const net of Object.keys(watched)) { try { await recordNet(net); } catch (e) { console.log('record', net, e.message); } } }
  finally { recording = false; }
}, 8000);

// ---------- saving and loading ----------
function save() {
  try { fs.mkdirSync(DATA, { recursive: true }); } catch { return; }
  for (const [k, st] of pools) {
    if (!st.meta) continue;
    compact(st);
    if (!st.dirty) continue;
    const [net] = k.split(':');
    const body = JSON.stringify({ net, pool: st.pool, meta: st.meta, lo: st.lo, loT: st.loT, hi: st.hi, hiT: st.hiT, done: !!st.done, histEnd: !!st.histEnd,
      swaps: st.swaps.map(s => [Math.round(s.t), s.p, +s.v.toFixed(2), s.c ? 1 : 0]) });
    try { fs.writeFileSync(path.join(DATA, k.replace(':', '_') + '.json.tmp'), body); fs.renameSync(path.join(DATA, k.replace(':', '_') + '.json.tmp'), path.join(DATA, k.replace(':', '_') + '.json')); st.dirty = false; }
    catch (e) { console.log('save', k, e.message); }
  }
}
function load() {
  let files = [];
  try { files = fs.readdirSync(DATA).filter(f => f.endsWith('.json')); } catch { return; }
  for (const f of files) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
      const st = { pool: j.pool, meta: j.meta, swaps: j.swaps.map(s => ({ t: s[0], p: s[1], v: s[2], c: s[3] === 1 })), lo: j.lo, loT: j.loT, hi: j.hi, hiT: j.hiT, done: j.done, histEnd: j.histEnd, chunk: CHUNK[j.net], busy: null, used: Date.now() };
      pools.set(j.net + ':' + j.pool, st);
      watch(j.net, j.pool, j.meta.b === 0 ? j.meta.t0 : j.meta.t1, 24 * 3600e3);
    } catch (e) { console.log('load', f, e.message); }
  }
  console.log('loaded', files.length, 'recorded pools from', DATA);
}
load();
setInterval(save, 5 * 60e3);
process.on('SIGTERM', () => { save(); setTimeout(() => process.exit(0), 500); });

export function recorderStatus() {
  const by = {};
  for (const net of Object.keys(watched)) by[net] = watched[net].size;
  let swaps = 0; for (const st of pools.values()) swaps += st.swaps.length;
  return { watching: by, pools: pools.size, points: swaps, dataDir: DATA };
}
