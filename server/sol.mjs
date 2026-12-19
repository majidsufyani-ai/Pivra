// Pivra's own Solana engine: prices read straight from the pools' own vaults on the Solana network, live over a
// WebSocket, with no data provider in between. Each update of a pool's vaults is one price point; points are kept
// like the EVM recorder keeps swaps (recent ones as they are, older ones folded to 4 points a minute) and saved to disk.
// Pool kinds read: PumpSwap, pump.fun launch curves, Raydium AMM v4 and Raydium CPMM (others answer 501 and the app
// uses another source for them).
import fs from 'node:fs';
import path from 'node:path';

const KEY = process.env.HELIUS_KEY || '';
const HTTP = ['https://solana-rpc.publicnode.com', ...(KEY ? ['https://mainnet.helius-rpc.com/?api-key=' + KEY] : [])];
const WSS = ['wss://solana-rpc.publicnode.com', ...(KEY ? ['wss://mainnet.helius-rpc.com/?api-key=' + KEY] : [])];
const DATA = process.env.RAILWAY_VOLUME_MOUNT_PATH || process.env.DATA_DIR || '/tmp/pivra-data';

const P_SWAP = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const P_FUN = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
const P_RAY4 = '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8';
const P_CPMM = 'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C';
const WSOL = 'So11111111111111111111111111111111111111112';
const USD = new Set(['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', 'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB']);
const TF = { '1m': 60e3, '5m': 300e3, '15m': 900e3, '1h': 3600e3, '4h': 14400e3, '12h': 43200e3, '1d': 86400e3 };
const MAX_WATCH = 60;

// ---------- base58 ----------
const A58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58(b) { let n = 0n; for (const x of b) n = n * 256n + BigInt(x); let s = ''; while (n > 0n) { s = A58[Number(n % 58n)] + s; n /= 58n; } for (const x of b) { if (x === 0) s = '1' + s; else break; } return s; }
const isAddr = s => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
const u64 = (d, o) => Number(d.readBigUInt64LE(o));
const key = (d, o) => b58(d.subarray(o, o + 32));

// ---------- JSON-RPC over HTTP (free public node first, the Helius key as the spare) ----------
let rid = 0, goodHttp = 0;
async function rpc(method, params) {
  let last;
  for (let k = 0; k < HTTP.length; k++) {
    const i = (goodHttp + k) % HTTP.length;
    try {
      const r = await fetch(HTTP[i], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rid, method, params }), signal: AbortSignal.timeout(8000) });
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || 'rpc error');
      goodHttp = i; return j.result;
    } catch (e) { last = e; }
  }
  throw last;
}
const accounts = async addrs => (await rpc('getMultipleAccounts', [addrs, { encoding: 'base64', commitment: 'confirmed' }])).value
  .map(v => v ? { owner: v.owner, d: Buffer.from(v.data[0], 'base64') } : null);

// ---------- SOL in dollars (Binance), refreshed every 20 seconds ----------
let solUsd = 0;
async function solPrice() {
  for (const h of ['https://data-api.binance.vision', 'https://api.binance.com']) {
    try { const j = await (await fetch(h + '/api/v3/ticker/price?symbol=SOLUSDT', { signal: AbortSignal.timeout(6000) })).json(); if (+j.price > 0) { solUsd = +j.price; return; } } catch { /* next */ }
  }
}
solPrice(); setInterval(solPrice, 20e3);
const quoteUsd = mint => mint === WSOL ? solUsd : USD.has(mint) ? 1 : 0;
const isQuote = mint => mint === WSOL || USD.has(mint);

// ---------- pools ----------
const pools = new Map(); // pool -> state
async function readPool(pool, token) {
  const [acc] = await accounts([pool]);
  if (!acc) throw new Error('no such account');
  const d = acc.d;
  let m;
  if (acc.owner === P_SWAP) m = { kind: 'pumpswap', mb: key(d, 43), mq: key(d, 75), vb: key(d, 139), vq: key(d, 171) };
  else if (acc.owner === P_RAY4 && d.length >= 464) m = { kind: 'ray4', mb: key(d, 400), mq: key(d, 432), vb: key(d, 336), vq: key(d, 368), db: u64(d, 32), dq: u64(d, 40) };
  else if (acc.owner === P_CPMM && d.length >= 333) m = { kind: 'cpmm', mb: key(d, 168), mq: key(d, 200), vb: key(d, 72), vq: key(d, 104), db: d[331], dq: d[332] };
  else if (acc.owner === P_FUN && d.length >= 49) m = { kind: 'curve', mb: token || '', mq: WSOL, db: 6, dq: 9 };
  else return null;
  // the coin is the side that is not SOL or a dollar coin (or the side the app named)
  if (m.kind !== 'curve' && (token ? m.mq === token : isQuote(m.mb) && !isQuote(m.mq))) [m.mb, m.mq, m.vb, m.vq, m.db, m.dq] = [m.mq, m.mb, m.vq, m.vb, m.dq, m.db];
  if (!isQuote(m.mq)) return null; // priced in some other coin: not read here yet
  if (m.db == null || m.dq == null) { const [x, y] = await accounts([m.mb, m.mq]); m.db = x?.d[44] ?? 6; m.dq = y?.d[44] ?? 9; }
  return m;
}
function stateOf(pool) {
  let st = pools.get(pool);
  if (!st) { st = { pool, meta: null, pts: [], since: 0, rb: 0, rq: 0, used: Date.now(), dirty: false, err: 0, reading: null }; pools.set(pool, st); }
  return st;
}
async function ensureMeta(st, token) {
  if (st.meta) return st.meta;
  if (st.err > Date.now()) return null;
  if (!st.reading) st.reading = readPool(st.pool, token).then(m => { if (m) st.meta = m; else st.err = Date.now() + 3600e3; return m; }, () => { st.err = Date.now() + 120e3; return null; }).finally(() => { st.reading = null; });
  return st.reading;
}
// a price point from the latest reserves: vault pools take both vaults (they change in the same transaction, so the
// point is taken a moment after the last of the two changes); curves have both reserves in one account
function point(st, slotT) {
  const m = st.meta, q = quoteUsd(m.mq);
  if (!q || !(st.rb > 0) || !(st.rq > 0)) return;
  const p = (st.rq / 10 ** m.dq) / (st.rb / 10 ** m.db) * q;
  if (!isFinite(p) || p <= 0) return;
  const v = st.lastQ ? Math.abs(st.rq - st.lastQ) / 10 ** m.dq * q : 0;
  st.lastQ = st.rq;
  const last = st.pts[st.pts.length - 1];
  if (last && !last.c && last.p === p && !v) return;
  st.pts.push({ t: slotT || Date.now(), p, v });
  if (!st.since) st.since = Date.now();
  st.dirty = true;
}

// ---------- the live connection ----------
const watched = new Map(); // pool -> { token, until }
let ws = null, wsI = 0, wsOpen = false, reqId = 1;
const pending = new Map(); // request id -> { pool, side }
const subs = new Map();    // subscription id -> { pool, side }
const mine = new Map();    // pool -> [subscription ids]
const timers = new Map();
function connect() {
  try { ws = new WebSocket(WSS[wsI % WSS.length]); } catch (e) { console.log('sol ws', e.message); setTimeout(connect, 5000); return; }
  ws.onopen = () => { wsOpen = true; subs.clear(); pending.clear(); mine.clear(); for (const p of watched.keys()) subscribe(p); };
  ws.onclose = () => { wsOpen = false; wsI++; setTimeout(connect, 3000); };
  ws.onerror = () => {};
  ws.onmessage = ev => {
    let msg; try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.id && pending.has(msg.id)) {
      const w = pending.get(msg.id); pending.delete(msg.id);
      if (msg.result != null) { subs.set(msg.result, w); (mine.get(w.pool) ?? mine.set(w.pool, []).get(w.pool)).push(msg.result); }
      return;
    }
    if (msg.method !== 'accountNotification') return;
    const w = subs.get(msg.params.subscription); if (!w) return;
    const st = pools.get(w.pool); if (!st?.meta) return;
    const d = Buffer.from(msg.params.result.value.data[0], 'base64');
    if (w.side === 'curve') { st.rb = u64(d, 8); st.rq = u64(d, 16); point(st); return; }
    const amt = u64(d, 64);
    if (w.side === 'b') st.rb = amt; else st.rq = amt;
    clearTimeout(timers.get(w.pool));
    timers.set(w.pool, setTimeout(() => point(st), 350));
  };
}
function send(method, params, w) { const id = ++reqId; if (w) pending.set(id, w); ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params })); }
async function subscribe(pool) {
  if (!wsOpen || mine.has(pool)) return;
  const st = stateOf(pool), w = watched.get(pool), m = await ensureMeta(st, w?.token);
  if (!m || !wsOpen || mine.has(pool)) return;
  mine.set(pool, []);
  const opt = { encoding: 'base64', commitment: 'confirmed' };
  if (m.kind === 'curve') send('accountSubscribe', [pool, opt], { pool, side: 'curve' });
  else { send('accountSubscribe', [m.vb, opt], { pool, side: 'b' }); send('accountSubscribe', [m.vq, opt], { pool, side: 'q' }); }
  // the starting reserves, so the first change already gives a full price
  try {
    if (m.kind === 'curve') { const [c] = await accounts([pool]); st.rb = u64(c.d, 8); st.rq = u64(c.d, 16); }
    else { const [b, q] = await accounts([m.vb, m.vq]); st.rb = u64(b.d, 64); st.rq = u64(q.d, 64); }
    st.lastQ = st.rq; point(st);
  } catch { /* the next change fills them */ }
}
function unsubscribe(pool) {
  for (const id of mine.get(pool) || []) { subs.delete(id); if (wsOpen) send('accountUnsubscribe', [id]); }
  mine.delete(pool);
}
export function solWatch(pool, token, ms = 6 * 3600e3) {
  if (!isAddr(pool)) return;
  const cur = watched.get(pool);
  watched.set(pool, { token: token || cur?.token || '', until: Math.max(Date.now() + ms, cur?.until || 0) });
  if (watched.size > MAX_WATCH) { const old = [...watched.entries()].sort((a, b) => a[1].until - b[1].until)[0]; watched.delete(old[0]); unsubscribe(old[0]); }
  subscribe(pool);
}
setInterval(() => { const now = Date.now(); for (const [p, w] of watched) if (w.until <= now) { watched.delete(p); unsubscribe(p); } }, 60e3);
connect();

// ---------- history: a pool's past transactions read from the chain ----------
// When a pool is asked for, its earlier transactions are read back (newest first) until the wanted time is covered,
// up to a cap per pool and per day so the free node allowance lasts. Each transaction gives the price after it (from
// the pool's vault balances, or the reserve change for launch curves) and its volume, in dollars at that minute.
const HIST_CAP = 4000, DAY_CAP = 150000;
let dayN = 0, dayAt = Date.now();
let solHist = { t: 0, bars: [] }; // 5-minute SOL closes for the last 7 days
async function solAt(t) {
  if (Date.now() - solHist.t > 5 * 60e3) {
    try {
      const out = [], end = Date.now();
      for (let from = end - 7 * 864e5; from < end; from += 1000 * 300e3) {
        const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=SOLUSDT&interval=5m&startTime=${from}&limit=1000`, { signal: AbortSignal.timeout(10000) });
        for (const k of await r.json()) out.push([k[0], +k[4]]);
      }
      if (out.length) solHist = { t: Date.now(), bars: out };
    } catch { /* keep the last */ }
  }
  const b = solHist.bars; if (!b.length || t > b[b.length - 1][0] + 600e3) return solUsd;
  let lo = 0, hi = b.length - 1; if (t <= b[0][0]) return b[0][1];
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (b[m][0] <= t) lo = m; else hi = m - 1; }
  return b[lo][1];
}
let hIdx = 0;
async function txOf(sig) {
  for (let k = 0; k < HTTP.length; k++) {
    const url = HTTP[(hIdx++ + k) % HTTP.length];
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }] }), signal: AbortSignal.timeout(8000) });
      const j = await r.json(); if (j.result) return j.result;
    } catch { /* next node */ }
  }
  return null;
}
async function histPoint(st, sig) {
  const tx = await txOf(sig); if (!tx?.meta || tx.meta.err || !tx.blockTime) return null;
  const m = st.meta, t = tx.blockTime * 1000, keys = (tx.transaction?.message?.accountKeys ?? []).map(k => typeof k === 'string' ? k : k.pubkey);
  const bal = (list, acct) => { const i = keys.indexOf(acct); const b = (list ?? []).find(x => x.accountIndex === i); return b ? +(b.uiTokenAmount?.amount ?? 0) : null; };
  const q = m.mq === WSOL ? await solAt(t) : USD.has(m.mq) ? 1 : 0; if (!q) return null;
  if (m.kind === 'curve') {
    // launch curve: the coin's change in the curve's own token account, and its plain SOL change
    const own = (list) => (list ?? []).filter(x => x.owner === st.pool && x.mint === m.mb).reduce((a, x) => a + +(x.uiTokenAmount?.amount ?? 0), 0);
    const db = own(tx.meta.postTokenBalances) - own(tx.meta.preTokenBalances), i = keys.indexOf(st.pool);
    const dq = i >= 0 ? (tx.meta.postBalances[i] - tx.meta.preBalances[i]) : 0;
    if (!db || !dq || Math.sign(db) === Math.sign(dq)) return null;
    return { t, p: Math.abs(dq) / 1e9 / (Math.abs(db) / 10 ** m.db) * q, v: Math.abs(dq) / 1e9 * q, h: 1 };
  }
  const b1 = bal(tx.meta.postTokenBalances, m.vb), q1 = bal(tx.meta.postTokenBalances, m.vq), q0 = bal(tx.meta.preTokenBalances, m.vq);
  if (!(b1 > 0) || !(q1 > 0) || q0 == null || q0 === q1) return null;
  return { t, p: (q1 / 10 ** m.dq) / (b1 / 10 ** m.db) * q, v: Math.abs(q1 - q0) / 10 ** m.dq * q, h: 1 };
}
async function backfill(st, wantFrom, budgetMs) {
  const t0 = Date.now(), h = st.hist ??= { before: '', lo: 0, n: 0, done: false };
  // points older than the unbroken record (left from before a restart) are replaced by the history read now
  if (!h.lo) { h.lo = st.since || Date.now(); st.pts = st.pts.filter(x => x.t >= h.lo); }
  if (Date.now() - dayAt > 864e5) { dayAt = Date.now(); dayN = 0; }
  while (!h.done && h.lo > wantFrom && h.n < HIST_CAP && dayN < DAY_CAP && Date.now() - t0 < budgetMs) {
    const sigs = await rpc('getSignaturesForAddress', [st.pool, { limit: 200, ...(h.before ? { before: h.before } : {}), commitment: 'confirmed' }]);
    if (!sigs.length) { h.done = true; break; }
    h.before = sigs[sigs.length - 1].signature;
    const todo = sigs.filter(x => !x.err && x.blockTime && x.blockTime * 1000 < h.lo);
    const got = [];
    for (let i = 0; i < todo.length; i += 8) {
      const part = await Promise.all(todo.slice(i, i + 8).map(x => histPoint(st, x.signature).catch(() => null)));
      for (const p of part) if (p) got.push(p);
      dayN += Math.min(8, todo.length - i); h.n += Math.min(8, todo.length - i);
    }
    const oldest = sigs[sigs.length - 1].blockTime * 1000;
    got.sort((a, z) => a.t - z.t);
    st.pts = got.concat(st.pts); st.dirty = true;
    h.lo = Math.min(h.lo, oldest || h.lo); st.since = Math.min(st.since || h.lo, h.lo);
    if (sigs.length < 200) { h.done = true; st.since = Math.min(st.since, got[0]?.t ?? st.since); }
  }
}

// ---------- candles ----------
function candles(pts, ms, before, limit) {
  const out = []; let cur = null;
  for (const s of pts) {
    if (before && s.t >= before) break;
    const b = Math.floor(s.t / ms) * ms;
    if (!cur || cur[0] !== b) { if (cur) out.push(cur); cur = [b, s.p, s.p, s.p, s.p, 0]; }
    if (s.p > cur[2]) cur[2] = s.p; if (s.p < cur[3]) cur[3] = s.p; cur[4] = s.p; cur[5] += s.v;
  }
  if (cur) out.push(cur);
  return out.slice(-limit);
}
export async function solOhlcv(pool, tf, q) {
  if (!isAddr(pool) || !TF[tf]) return { status: 501, body: '{"error":"not read yet"}' };
  solWatch(pool, q.get('token') || '', 6 * 3600e3);
  const st = stateOf(pool);
  const m = await ensureMeta(st, q.get('token') || '');
  if (!m) return { status: 501, body: '{"error":"pool kind not read yet"}' };
  st.used = Date.now();
  const ms = TF[tf], limit = Math.min(1000, +q.get('limit') || 300), before = (+q.get('before') || 0) * 1000, end = before || Date.now();
  // only candles seen from their first second: a candle that began before the pool was first watched would have a
  // wrong open, high, low and volume, so the app takes those from elsewhere until Pivra has watched them whole
  // read back the pool's own history first (a few seconds now; the rest keeps going in the background)
  const want = (before || Date.now()) - ms * Math.min(limit, 300);
  if (!st.since) st.since = Date.now();
  if (!st.hist?.done && (st.hist?.lo ?? st.since) > want) {
    const fresh = !st.filling;
    if (!st.filling) st.filling = backfill(st, want, 4000).catch(() => {}).finally(() => { st.filling = null; if (!st.hist?.done && st.hist && st.hist.lo > want) st.filling = backfill(st, want, 60000).catch(() => {}).finally(() => { st.filling = null; }); });
    if (fresh) await Promise.race([st.filling, new Promise(r => setTimeout(r, 3000))]);
  }
  const first = st.since ? Math.ceil(st.since / ms) * ms : Infinity;
  const bars = candles(st.pts, ms, before, limit).filter(b => b[0] >= first);
  const wantFrom = end - ms * Math.min(limit, 300);
  return { status: 200, body: JSON.stringify({ data: { attributes: { ohlcv_list: bars.reverse().map(b => [b[0] / 1000, b[1], b[2], b[3], b[4], b[5]]) } }, meta: { src: 'pivra-own', points: st.pts.length, since: st.since, covered: !!st.since && st.since <= wantFrom } }) };
}

// ---------- keeping it small, saving and loading ----------
function compact(st) {
  const cut = Date.now() - 2 * 3600e3, sw = st.pts;
  let a = 0; while (a < sw.length && sw[a].c) a++;
  let b = a; while (b < sw.length && sw[b].t < cut) b++;
  if (b - a < 8) return;
  const out = []; let mm = -1, g = null;
  const flush = () => { if (g) out.push({ t: mm, p: g.o, v: 0, c: 1 }, { t: mm + 15e3, p: g.h, v: 0, c: 1 }, { t: mm + 30e3, p: g.l, v: 0, c: 1 }, { t: mm + 45e3, p: g.cl, v: g.v, c: 1 }); };
  for (let i = a; i < b; i++) {
    const s = sw[i], k = Math.floor(s.t / 60e3) * 60e3;
    if (k !== mm) { flush(); mm = k; g = { o: s.p, h: s.p, l: s.p, cl: s.p, v: 0 }; }
    if (s.p > g.h) g.h = s.p; if (s.p < g.l) g.l = s.p; g.cl = s.p; g.v += s.v;
  }
  flush();
  st.pts = sw.slice(0, a).concat(out, sw.slice(b));
}
function save() {
  try { fs.mkdirSync(DATA, { recursive: true }); } catch { return; }
  for (const st of pools.values()) {
    if (!st.meta) continue;
    compact(st);
    if (!st.dirty) continue;
    const f = path.join(DATA, 'solana_' + st.pool + '.json');
    try { fs.writeFileSync(f + '.tmp', JSON.stringify({ net: 'solana', pool: st.pool, meta: st.meta, since: st.since, pts: st.pts.map(s => [Math.round(s.t), s.p, +s.v.toFixed(2), s.c ? 1 : 0]) })); fs.renameSync(f + '.tmp', f); st.dirty = false; }
    catch (e) { console.log('sol save', e.message); }
  }
}
function load() {
  let files = [];
  try { files = fs.readdirSync(DATA).filter(f => f.startsWith('solana_') && f.endsWith('.json')); } catch { return; }
  for (const f of files) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
      const st = stateOf(j.pool); st.meta = j.meta; st.since = j.since; st.pts = j.pts.map(s => ({ t: s[0], p: s[1], v: s[2], c: s[3] === 1 }));
      // after a restart the gap is real: a fresh start keeps the chart honest instead of drawing a line across it
      if (st.pts.length && Date.now() - st.pts[st.pts.length - 1].t > 10 * 60e3) st.since = Date.now();
      solWatch(j.pool, j.meta.mb, 24 * 3600e3);
    } catch (e) { console.log('sol load', f, e.message); }
  }
  console.log('sol: loaded', files.length, 'recorded pools');
}
load();
setInterval(save, 5 * 60e3);
process.on('SIGTERM', save);

export function solStatus() {
  let pts = 0, kinds = {};
  for (const st of pools.values()) { pts += st.pts.length; if (st.meta) kinds[st.meta.kind] = (kinds[st.meta.kind] || 0) + 1; }
  return { watching: watched.size, live: wsOpen, subs: subs.size, pools: pools.size, kinds, points: pts, solUsd };
}
