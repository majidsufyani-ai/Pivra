// Order flow: who is actually buying or selling.
//  - Binance spot and futures candles carry the volume bought by market orders ("taker buy"),
//    so spot vs futures CVD is available for the whole loaded history.
//  - Other exchanges don't publish that per candle, so "CVD by exchange" is built live from their trades.
import type { Bar } from './engine';
import type { Source } from './sources';

const SPOT_HOSTS = ['https://data-api.binance.vision', 'https://api.binance.com'];
const FUT_HOST = 'https://fapi.binance.com';
const IVS = new Set(['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M']);
const PAGE = 1000, MAX_PAGES = 8;

/** net market buying in USD per candle start time */
type Deltas = Map<number, number>;
interface Feed { d: Deltas; from: number; to: number; busy: boolean; dead: boolean; sym: string; lastTail: number }

async function getJson(url: string) { const r = await fetch(url); if (!r.ok) throw new Error(String(r.status)); return r.json(); }

export class Flow {
  private feeds = new Map<string, Feed>();
  /** called when new data arrived, so indicators recompute */
  onUpdate: () => void = () => {};

  private async klines(kind: 'spot' | 'fut', sym: string, tf: string, q: string): Promise<any[]> {
    if (kind === 'fut') return getJson(`${FUT_HOST}/fapi/v1/klines?symbol=${sym}&interval=${tf}&limit=${PAGE}${q}`);
    let err: unknown; for (const h of SPOT_HOSTS) { try { return await getJson(`${h}/api/v3/klines?symbol=${sym}&interval=${tf}&limit=${PAGE}${q}`); } catch (e) { err = e; } }
    throw err;
  }
  private add(f: Feed, rows: any[]) {
    for (const r of rows) { const t = +r[0], qv = +r[7], tb = +r[10]; if (isFinite(qv) && isFinite(tb)) f.d.set(t, 2 * tb - qv); if (t < f.from) f.from = t; if (t > f.to) f.to = t; }
  }
  /** make sure the candles from `from` to now are loaded (older pages first time, then only the newest candles) */
  private async load(key: string, kind: 'spot' | 'fut', syms: string[], tf: string, from: number) {
    let f = this.feeds.get(key);
    if (!f) { f = { d: new Map(), from: Infinity, to: -Infinity, busy: false, dead: false, sym: syms[0], lastTail: 0 }; this.feeds.set(key, f); }
    if (f.busy || f.dead) return;
    const needOld = !(f.from <= from), needTail = Date.now() - f.lastTail > 15000;
    if (!needOld && !needTail) return;
    f.busy = true;
    try {
      if (!isFinite(f.to)) {
        // first load: find the symbol that exists (futures list some coins as 1000PEPEUSDT), newest page first
        let rows: any[] | null = null;
        for (const s of syms) { try { rows = await this.klines(kind, s, tf, ''); f.sym = s; break; } catch { /* try the next name */ } }
        if (!rows) { f.dead = true; return; }
        this.add(f, rows);
      }
      for (let p = 0; p < MAX_PAGES && f.from > from; p++) {
        const rows = await this.klines(kind, f.sym, tf, `&endTime=${f.from - 1}`); if (!rows.length) break;
        const before = f.from; this.add(f, rows); if (f.from >= before) break;
      }
      if (needTail) { f.lastTail = Date.now(); this.add(f, await this.klines(kind, f.sym, tf, '&startTime=' + (f.to - 1))); }
      this.onUpdate();
    } catch { /* keep what we have; try again on the next draw */ } finally { f.busy = false; }
  }

  /** per-candle net buying (USD) on Binance spot and futures for these candles; NaN where not loaded yet */
  binance(base: string, quote: string, tf: string, bars: Bar[]): { spot: Float64Array; fut: Float64Array; ok: { spot: boolean; fut: boolean } } {
    const n = bars.length, spot = new Float64Array(n).fill(NaN), fut = new Float64Array(n).fill(NaN);
    const ok = { spot: false, fut: false };
    if (!n || !IVS.has(tf)) return { spot, fut, ok };
    const q = ['USDT', 'USDC', 'FDUSD'].includes(quote) ? quote : 'USDT';
    const from = bars[0].t;
    const sk = `spot|${base}${q}|${tf}`, fk = `fut|${base}USDT|${tf}`;
    void this.load(sk, 'spot', [base + q], tf, from);
    void this.load(fk, 'fut', [base + 'USDT', '1000' + base + 'USDT', base + 'USDC'], tf, from);
    const fill = (k: string, o: Float64Array) => { const f = this.feeds.get(k); if (!f || f.dead) return false; for (let i = 0; i < n; i++) { const v = f.d.get(bars[i].t); if (v !== undefined) o[i] = v; } return f.d.size > 0; };
    ok.spot = fill(sk, spot); ok.fut = fill(fk, fut);
    return { spot, fut, ok };
  }

  // ---------- live CVD by exchange ----------
  private live = new Map<string, Map<number, number>>();
  private liveStops: (() => void)[] = [];
  private liveSig = '';
  private liveTf = 0;
  private liveRaf = 0;
  /** follow these exchanges' trades and sum net buying per candle of `tfMs` */
  follow(peers: { src: Source; sym: string }[], tfMs: number, bucket: (t: number) => number) {
    const sig = peers.map(p => p.src.id + ':' + p.sym).join(',') + '|' + tfMs;
    if (sig === this.liveSig) return; this.stopLive(); this.liveSig = sig; this.liveTf = tfMs;
    for (const pr of peers) {
      if (!pr.src.streamTrades) continue;
      const m = new Map<number, number>(); this.live.set(pr.src.name, m);
      this.liveStops.push(pr.src.streamTrades(pr.sym, (p, q, t, side) => {
        if (!(p > 0 && q > 0)) return; if (!isFinite(t) || Math.abs(t - Date.now()) > 864e5) t = Date.now();
        const b = bucket(t); m.set(b, (m.get(b) ?? 0) + side * p * q);
        if (!this.liveRaf) this.liveRaf = window.setTimeout(() => { this.liveRaf = 0; this.onUpdate(); }, 1000);
      }));
    }
  }
  stopLive() { for (const s of this.liveStops) s(); this.liveStops = []; this.live.clear(); this.liveSig = ''; }
  get following() { return this.liveSig !== ''; }
  /** cumulative net buying per exchange since following started, on these candles */
  liveCvd(bars: Bar[]): { name: string; v: Float64Array }[] {
    const out: { name: string; v: Float64Array }[] = [];
    for (const [name, m] of this.live) {
      const v = new Float64Array(bars.length).fill(NaN); let cum = 0, started = false;
      const first = Math.min(...m.keys());
      for (let i = 0; i < bars.length; i++) { const t = bars[i].t; if (!started && t >= first) started = true; if (!started) continue; cum += m.get(t) ?? 0; v[i] = cum; }
      out.push({ name, v });
    }
    return out;
  }
}

/** cumulative sum that starts where data starts */
export function cum(d: Float64Array) { const o = new Float64Array(d.length).fill(NaN); let s = 0, on = false; for (let i = 0; i < d.length; i++) { if (isNaN(d[i])) { if (on) o[i] = s; continue; } on = true; s += d[i]; o[i] = s; } return o; }
/** short money text: +$1.2B, −$530M */
export function money(v: number) { if (!isFinite(v)) return '—'; const a = Math.abs(v), s = v < 0 ? '−' : '+'; return s + '$' + (a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(1) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(1) + 'K' : a.toFixed(0)); }

// ---------- live liquidations (Binance and Bybit futures) ----------
export interface Liq { t: number; p: number; usd: number; long: boolean; ex: string }
export class Liquidations {
  events: Liq[] = [];
  private stops: (() => void)[] = [];
  private sig = '';
  private tick = 0;
  onUpdate: () => void = () => {};
  private push(e: Liq) {
    if (!(e.usd > 0 && e.p > 0)) return;
    this.events.push(e); if (this.events.length > 5000) this.events.splice(0, 1000);
    if (!this.tick) this.tick = window.setTimeout(() => { this.tick = 0; this.onUpdate(); }, 500);
  }
  /** follow forced orders of this coin's USDT perpetual */
  follow(base: string) {
    const sym = base.toUpperCase() + 'USDT';
    if (sym === this.sig) return; this.stop(); this.sig = sym;
    // Binance: a SELL forced order closes a long
    this.stops.push(sock(() => new WebSocket(`wss://fstream.binance.com/ws/${sym.toLowerCase()}@forceOrder`), null, m => {
      const o = m?.o; if (!o) return; const p = +(o.ap || o.p), q = +(o.z || o.q);
      this.push({ t: +o.T || Date.now(), p, usd: p * q, long: o.S === 'SELL', ex: 'Binance' });
    }));
    // Bybit: side "Buy" means a long position was liquidated
    this.stops.push(sock(() => new WebSocket('wss://stream.bybit.com/v5/public/linear'), JSON.stringify({ op: 'subscribe', args: ['allLiquidation.' + sym] }), m => {
      const d = m?.data; if (!Array.isArray(d)) return;
      for (const x of d) { const p = +x.p, q = +x.v; this.push({ t: +x.T || Date.now(), p, usd: p * q, long: x.S === 'Buy', ex: 'Bybit' }); }
    }, JSON.stringify({ op: 'ping' })));
  }
  stop() { for (const s of this.stops) s(); this.stops = []; this.sig = ''; this.events = []; }
  get on() { return this.sig !== ''; }
}
/** websocket that reconnects, optionally subscribes and pings; returns a stop function */
function sock(make: () => WebSocket, sub: string | null, onMsg: (m: any) => void, ping?: string) {
  let ws: WebSocket | null = null, dead = false, timer = 0, pinger = 0;
  const open = () => {
    if (dead) return;
    try { ws = make(); } catch { timer = window.setTimeout(open, 5000); return; }
    ws.onopen = () => { if (sub) ws!.send(sub); if (ping) pinger = window.setInterval(() => { try { ws!.send(ping); } catch { /* reconnect below */ } }, 20000); };
    ws.onmessage = e => { try { onMsg(JSON.parse(e.data)); } catch { /* ignore */ } };
    ws.onclose = () => { clearInterval(pinger); if (!dead) timer = window.setTimeout(open, 3000); };
    ws.onerror = () => { try { ws!.close(); } catch { /* */ } };
  };
  open();
  return () => { dead = true; clearTimeout(timer); clearInterval(pinger); try { ws?.close(); } catch { /* */ } };
}

// ---------- Fear & Greed index (daily) ----------
export class FearGreed {
  private days = new Map<number, number>();
  private state: 'idle' | 'busy' | 'ok' | 'dead' = 'idle';
  onUpdate: () => void = () => {};
  /** value 0–100 for each candle's UTC day; NaN until loaded */
  values(bars: Bar[]) {
    if (this.state === 'idle') void this.load();
    const o = new Float64Array(bars.length).fill(NaN);
    for (let i = 0; i < bars.length; i++) { const v = this.days.get(Math.floor(bars[i].t / 864e5)); if (v !== undefined) o[i] = v; }
    return o;
  }
  get ok() { return this.state === 'ok'; }
  private async load() {
    this.state = 'busy';
    try {
      const j = await getJson('https://api.alternative.me/fng/?limit=0&format=json');
      for (const r of j.data ?? []) { const t = +r.timestamp * 1000, v = +r.value; if (isFinite(t) && isFinite(v)) this.days.set(Math.floor(t / 864e5), v); }
      this.state = this.days.size ? 'ok' : 'dead';
    } catch { this.state = 'dead'; }
    this.onUpdate();
  }
}
