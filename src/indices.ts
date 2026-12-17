// Market indices that behave like any coin: TOTAL, TOTAL2, TOTAL3, OTHERS, BTC.D, ETH.D, USDT.D, USDC.D, STABLE.D.
// Every timeframe, full history and live candles — built in the browser, no server:
//   market cap of a coin at any moment = its circulating supply × its price at that moment (Binance candles),
//   stablecoins use their real supply history (DefiLlama), coins we cannot price keep their current market cap.
// Same coin set as TradingView's CRYPTOCAP indices: the 125 biggest coins, without wrapped copies or tokenized assets.
import type { Bar } from './engine';
import type { Source, Tick } from './sources';

export interface IdxCoin { s: string; cap: number; price: number; stable: boolean }
interface Cfg { coins: () => IdxCoin[]; hasPair: (sym: string) => boolean; binance: Source; dayOpen: (sym: string, fb: number) => number }
let cfg: Cfg | null = null;
export function idxSetup(c: Cfg) { cfg = c; }

export const INDEX_LIST: [string, string][] = [
  ['TOTAL', 'Value of the whole crypto market'],
  ['TOTAL2', 'Whole market without Bitcoin'],
  ['TOTAL3', 'Whole market without Bitcoin and Ethereum'],
  ['OTHERS', 'Smaller coins: market without the top 10'],
  ['BTC.D', "Bitcoin's share of the whole market"],
  ['ETH.D', "Ethereum's share of the whole market"],
  ['USDT.D', "Tether's share — rises when money hides in USDT"],
  ['USDC.D', "USDC's share of the whole market"],
  ['STABLE.D', 'All stablecoins\' share — money waiting on the side'],
];
export const isCapIndex = (sym: string) => /^(TOTAL|TOTAL2|TOTAL3|OTHERS)$/.test(sym);
/** market-cap indices are kept in billions of dollars; the chart axis shows them as 1.69T */
export const IDX_SCALE = 1e9;

const COVER = 60;      // coins priced candle by candle (≈97% of the market); the rest keep their current cap
const DAY = 864e5;
const WICK = 0.35;     // share of the coins' own wicks used for the index wick

// ---------- the coin set ----------
interface Set_ { priced: { s: string; sym: string; supply: number }[]; rest: number; restTop10: number; usdt: number; usdc: number; otherStable: number; top10: Set<string> }
function coinSet(): Set_ | null {
  if (!cfg) return null;
  const all = cfg.coins().filter(c => c.cap > 0).sort((a, b) => b.cap - a.cap).slice(0, 125);
  if (all.length < 20 || !cfg.hasPair('BTCUSDT')) return null;
  const top10 = new Set(all.filter(c => !c.stable).slice(0, 10).map(c => c.s));
  const priced: Set_['priced'] = []; let rest = 0, restTop10 = 0, usdt = 0, usdc = 0, otherStable = 0;
  for (const c of all) {
    if (c.s === 'USDT') { usdt += c.cap; continue; }
    if (c.s === 'USDC') { usdc += c.cap; continue; }
    if (c.stable) { otherStable += c.cap; continue; }
    const sym = c.s + 'USDT';
    if (priced.length < COVER && cfg.hasPair(sym) && c.price > 0) priced.push({ s: c.s, sym, supply: c.cap / c.price });
    else { rest += c.cap; if (top10.has(c.s)) restTop10 += c.cap; }
  }
  return { priced, rest, restTop10, usdt, usdc, otherStable, top10 };
}

// ---------- stablecoin supply history (daily) ----------
let stableHist: Promise<{ t: number; usdt: number; usdc: number; all: number }[]> | null = null;
function stables() {
  if (!stableHist) stableHist = (async () => {
    const day = (x: any) => +x.date * 1000;
    const [a, u, c] = await Promise.all([
      fetch('https://stablecoins.llama.fi/stablecoincharts/all').then(r => r.json()),
      fetch('https://stablecoins.llama.fi/stablecoin/1').then(r => r.json()),
      fetch('https://stablecoins.llama.fi/stablecoin/2').then(r => r.json()),
    ]);
    const m = (arr: any[], pick: (x: any) => number) => new Map(arr.map(x => [Math.floor(day(x) / DAY) * DAY, pick(x)]));
    const us = m(u.tokens ?? [], x => +(x.circulating?.peggedUSD ?? 0)), uc = m(c.tokens ?? [], x => +(x.circulating?.peggedUSD ?? 0));
    return (a as any[]).map(x => { const t = Math.floor(day(x) / DAY) * DAY; return { t, usdt: us.get(t) ?? 0, usdc: uc.get(t) ?? 0, all: +(x.totalCirculatingUSD?.peggedUSD ?? 0) }; })
      .filter(x => x.all > 0).sort((p, q) => p.t - q.t);
  })().catch(() => []);
  return stableHist;
}
/** stablecoin market caps at time t, scaled so today matches the coin list exactly */
function stableAt(h: Awaited<ReturnType<typeof stables>>, set: Set_, t: number) {
  if (!h.length) return { usdt: set.usdt, usdc: set.usdc, other: set.otherStable };
  const last = h[h.length - 1];
  let lo = 0, hi = h.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (h[m].t <= t) lo = m; else hi = m - 1; }
  const p = h[lo].t <= t ? h[lo] : h[0];
  const k = (a: number, b: number, now: number) => b > 0 ? now * a / b : now;
  const otherNow = Math.max(1, last.all - last.usdt - last.usdc);
  return { usdt: k(p.usdt, last.usdt, set.usdt), usdc: k(p.usdc, last.usdc, set.usdc), other: k(Math.max(0, p.all - p.usdt - p.usdc), otherNow, set.otherStable) };
}

// ---------- the index value from coin prices ----------
type Parts = { total: number; btc: number; eth: number; usdt: number; usdc: number; stable: number; top10: number };
function value(sym: string, p: Parts) {
  switch (sym) {
    case 'TOTAL': return p.total / IDX_SCALE;
    case 'TOTAL2': return (p.total - p.btc) / IDX_SCALE;
    case 'TOTAL3': return (p.total - p.btc - p.eth) / IDX_SCALE;
    case 'OTHERS': return (p.total - p.top10 - p.stable) / IDX_SCALE;
    case 'BTC.D': return p.btc / p.total * 100;
    case 'ETH.D': return p.eth / p.total * 100;
    case 'USDT.D': return p.usdt / p.total * 100;
    case 'USDC.D': return p.usdc / p.total * 100;
    case 'STABLE.D': return p.stable / p.total * 100;
  }
  return NaN;
}
function parts(set: Set_, price: (sym: string) => number, st: { usdt: number; usdc: number; other: number }): Parts {
  let total = set.rest, btc = 0, eth = 0, top10 = set.restTop10;
  for (const c of set.priced) {
    const cap = c.supply * price(c.sym); total += cap;
    if (c.s === 'BTC') btc = cap; else if (c.s === 'ETH') eth = cap;
    if (set.top10.has(c.s)) top10 += cap;
  }
  const stable = st.usdt + st.usdc + st.other;
  return { total: total + stable, btc, eth, usdt: st.usdt, usdc: st.usdc, stable, top10 };
}

// ---------- history: one Binance candle request per coin, shared by all indices ----------
const raw = new Map<string, { at: number; p: Promise<Map<string, Bar[]>> }>();
function coinBars(set: Set_, tf: string, end?: number) {
  const key = tf + '|' + (end ?? 'now'), hit = raw.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.p;
  const p = (async () => {
    const out = new Map<string, Bar[]>(), list = set.priced;
    const one = async (sym: string, tries = 1) => { for (let k = 0; k <= tries; k++) { try { out.set(sym, await cfg!.binance.klines(sym, tf, end)); return; } catch { /* retry once */ } } };
    await Promise.all(list.map((c, i) => new Promise<void>(r => setTimeout(() => one(c.sym, c.sym === 'BTCUSDT' ? 3 : 1).then(r), Math.floor(i / 20) * 120))));
    return out;
  })();
  raw.set(key, { at: Date.now(), p });
  return p;
}

/** wait for the coin list and exchange pairs (the app may open an index before they load) */
async function readySet(): Promise<Set_> {
  for (let i = 0; i < 100; i++) { const s = coinSet(); if (s) return s; await new Promise(r => setTimeout(r, 200)); }
  throw new Error('market data is still loading');
}
// last history per index and timeframe, so a reopened chart shows at once while fresh candles load
const CK = 'pivra_idx_';
function cacheGet(key: string): Bar[] | null { try { const j = JSON.parse(localStorage.getItem(CK + key) || 'null'), small = /\d+[sm]$/.test(key); return j && Date.now() - j.at < (small ? 10 * 60e3 : 6 * 3600e3) ? (j.b as number[][]).map(([t, o, h, l, c]) => ({ t, o, h, l, c, v: 0 })) : null; } catch { return null; } }
function cachePut(key: string, b: Bar[]) { try { localStorage.setItem(CK + key, JSON.stringify({ at: Date.now(), b: b.slice(-1000).map(x => [x.t, +x.o.toPrecision(7), +x.h.toPrecision(7), +x.l.toPrecision(7), +x.c.toPrecision(7)]) })); } catch { /* storage full */ } }
const building = new Map<string, Promise<Bar[]>>();
async function buildBars(sym: string, tf: string, end?: number): Promise<Bar[]> {
  if (end != null) return buildFresh(sym, tf, end);
  const key = sym + '|' + tf, hit = cacheGet(key);
  let job = building.get(key);
  if (!job) { job = buildFresh(sym, tf).then(b => { cachePut(key, b); return b; }).finally(() => building.delete(key)); building.set(key, job); }
  if (hit && hit.length) { job.catch(() => {}); return hit; }   // instant: saved candles; the live stream fills in the current one
  return job;
}
async function buildFresh(sym: string, tf: string, end?: number): Promise<Bar[]> {
  const set = await readySet();
  const [bars, hist] = await Promise.all([coinBars(set, tf, end), stables()]);
  const master = bars.get('BTCUSDT'); if (!master?.length) throw new Error('no data');
  // each coin's candle at each time; before a coin was listed its first price is used
  const at = new Map<string, Map<number, Bar>>(); for (const [s, b] of bars) at.set(s, new Map(b.map(x => [x.t, x])));
  const lastSeen = new Map<string, Bar>();
  // before listing: a flat candle at the first close (the listing candle itself swings wildly)
  for (const [s, b] of bars) if (b.length) lastSeen.set(s, { ...b[0], o: b[0].c, h: b[0].c, l: b[0].c });
  return master.map(m => {
    for (const s of bars.keys()) { const b = at.get(s)!.get(m.t); if (b) lastSeen.set(s, b); }
    const st = stableAt(hist, set, m.t);
    const v = (pick: (b: Bar, s: string) => number) => value(sym, parts(set, s => { const b = lastSeen.get(s); return b ? pick(b, s) : 0; }, st));
    const o = v(b => b.o), c = v(b => b.c);
    // each coin's high and low happen at different moments, so all highs at once would draw wicks far too long:
    // the wick uses a share of every coin's own wick, moving together (spikes cut off)
    const up = (b: Bar) => { const top = Math.max(b.o, b.c); return top + WICK * (Math.min(b.h, top * 1.3) - top); };
    const dn = (b: Bar) => { const bot = Math.min(b.o, b.c); return bot - WICK * (bot - Math.max(b.l, bot / 1.3)); };
    const cand = [o, c, v(up), v(dn)];
    return { t: m.t, o, h: Math.max(...cand), l: Math.min(...cand), c, v: 0 };
  });
}

// ---------- live: every Binance price each second ----------
const live = new Map<string, number>();
const listeners = new Set<() => void>();
let ws: WebSocket | null = null, wsHost = 0;
function liveOn() {
  if (ws) return;
  const hosts = ['wss://data-stream.binance.vision', 'wss://stream.binance.com:9443'];
  ws = new WebSocket(`${hosts[wsHost++ % 2]}/ws/!miniTicker@arr`);
  ws.onmessage = ev => { try { for (const d of JSON.parse(ev.data)) live.set(d.s, +d.c); listeners.forEach(f => f()); } catch { /* skip */ } };
  ws.onclose = () => { ws = null; if (listeners.size) setTimeout(liveOn, 2000); };
}
function liveOff() { if (!listeners.size && ws) { ws.onclose = null; ws.close(); ws = null; } }
async function nowValue(sym: string, open = false) {
  const set = coinSet(); if (!set) return NaN;
  const hist = await stables(), st = stableAt(hist, set, Date.now());
  return value(sym, parts(set, s => { const p = live.get(s) ?? cfg!.coins().find(c => c.s + 'USDT' === s)?.price ?? 0; return open ? cfg!.dayOpen(s, p) : p; }, st));
}

export function makeIndexSource(tfs: Set<string>, bucket: (tf: string, t: number) => number): Source {
  return {
    id: 'idx', name: 'Index', tfs,
    async info(sym) { return { base: sym, quote: '', pp: 2 }; },
    klines: (sym, tf, end) => buildBars(sym, tf, end),
    async tickers() {
      const out: Record<string, Tick> = {};
      if (!coinSet()) return out;
      for (const [s] of INDEX_LIST) { const c = await nowValue(s), o = await nowValue(s, true); if (isFinite(c)) out[s] = { c, o: isFinite(o) ? o : c, v: 0, base: s, quote: '' }; }
      return out;
    },
    streamKlines(sym, tf, onBar, onStatus) {
      let cur: Bar | null = null, last = 0, stop = false;
      // carry on from the candle that is already on the chart
      buildBars(sym, tf).then(b => { if (!stop && b.length) cur = { ...b[b.length - 1] }; }).catch(() => {});
      const f = async () => {
        if (Date.now() - last < 1000) return; last = Date.now();
        const v = await nowValue(sym); if (!isFinite(v) || stop) return;
        const t = bucket(tf, Date.now());
        if (!cur || cur.t !== t) cur = { t, o: cur && cur.t < t ? cur.c : v, h: v, l: v, c: v, v: 0 };
        cur.c = v; cur.h = Math.max(cur.h, v); cur.l = Math.min(cur.l, v);
        onBar({ ...cur }); onStatus('live');
      };
      listeners.add(f); liveOn();
      return () => { stop = true; listeners.delete(f); liveOff(); };
    },
    streamTicker(sym, onTick) {
      let last = 0;
      const f = async () => {
        if (Date.now() - last < 1000) return; last = Date.now();
        const c = await nowValue(sym), o = await nowValue(sym, true); if (isFinite(c)) onTick({ c, o: isFinite(o) ? o : c, v: 0 });
      };
      listeners.add(f); liveOn();
      return () => { listeners.delete(f); liveOff(); };
    },
  };
}

