import type { Chart } from './engine';
import type { Source, Book } from './sources';

/**
 * Market Eye: what moves the price, on the chart itself, from every exchange at once.
 *  - Liquidity: resting buy/sell orders of all exchanges as a faint heatmap behind the candles
 *  - Whales: the biggest trades as bubbles (green = aggressive buy, red = aggressive sell)
 *  - Leader: which exchange moves first, and how far ahead of the others
 * Off by default; each layer can be switched on its own.
 */
export interface Peer { src: Source; sym: string }
export interface EyeOpts { on: boolean; liq: boolean; whales: boolean; lead: boolean; op: number }
interface Print { t: number; p: number; usd: number; side: 1 | -1; ex: string; last: number }
interface Snap { t: number; bins: Map<number, number> }
interface Ev { ex: string; dir: 1 | -1; t: number }
interface Cluster { leader: string; t: number; dir: 1 | -1; lags: Record<string, number> }

const BIN = 0.0002;          // heatmap price step: 0.02% of the price
const SNAP_MS = 3000;        // order book snapshot every 3s
const MAX_SNAPS = 1200;      // ~1 hour of history
const MOVE = 0.0004;         // a "move" for the leader test: 0.04%
const SHOW = 12;             // at most this many bubbles on screen

export class MarketEye {
  opts: EyeOpts;
  private peers: Peer[] = [];
  private stops: (() => void)[] = [];
  private prints: Print[] = [];
  private snaps: Snap[] = [];
  private books = new Map<string, { b: Book; t: number }>();
  private binSize = 0;
  private bookTimer = 0;
  private bookTurn = 0;
  private refs = new Map<string, number>();
  private evs: Ev[] = [];
  private clusters: Cluster[] = [];
  private repaint = 0;
  floorUsd = 10000;
  onLeader: (text: string) => void = () => {};

  constructor(private chart: Chart, opts: EyeOpts) {
    this.opts = opts;
    chart.underlays.push(ctx => this.drawHeat(ctx));
    chart.layers.push(ctx => this.drawWhales(ctx));
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.opts.on) this.pollBooks(); });
  }

  /** the exchanges trading this coin; call again when the symbol changes */
  setPeers(peers: Peer[]) {
    this.stop(); this.peers = peers; this.prints = []; this.snaps = []; this.books.clear(); this.binSize = 0;
    this.refs.clear(); this.evs = []; this.clusters = []; this.onLeader('');
    this.start();
  }
  apply(o: EyeOpts) { const was = this.opts; this.opts = o; if (was.on !== o.on || was.liq !== o.liq || was.whales !== o.whales || was.lead !== o.lead) { this.stop(); this.start(); } this.chart.invalidate(); }

  private start() {
    const o = this.opts; if (!o.on || !this.peers.length) { this.onLeader(''); this.chart.invalidate(); return; }
    if (o.whales || o.lead) for (const pr of this.peers) {
      if (!pr.src.streamTrades) continue;
      this.stops.push(pr.src.streamTrades(pr.sym, (p, q, t, side) => this.onTrade(pr.src.name, p, q, t, side)));
    }
    if (o.liq) { this.pollBooks(); this.bookTimer = window.setInterval(() => this.pollBooks(), SNAP_MS); }
    if (o.lead) this.stops.push((() => { const i = window.setInterval(() => this.leaderText(), 2000); return () => clearInterval(i); })());
  }
  stop() { for (const s of this.stops) s(); this.stops = []; clearInterval(this.bookTimer); this.bookTimer = 0; }

  // ---------- trades: whales + leader ----------
  private onTrade(ex: string, p: number, q: number, t: number, side: 1 | -1) {
    if (!(p > 0) || !(q > 0)) return;
    if (!isFinite(t) || t > Date.now() + 60000 || t < Date.now() - 864e5) t = Date.now();
    const usd = p * q;
    if (this.opts.whales) {
      // one order often fills as many small trades: merge same exchange + side within 300ms
      const last = this.prints[this.prints.length - 1];
      let pr = last && last.ex === ex && last.side === side && t - last.last < 300 ? last : null;
      if (!pr) for (let i = this.prints.length - 1; i >= 0 && i > this.prints.length - 30; i--) { const x = this.prints[i]; if (x.ex === ex && x.side === side && t - x.last < 300) { pr = x; break; } }
      if (pr) { pr.p = (pr.p * pr.usd + p * usd) / (pr.usd + usd); pr.usd += usd; pr.last = t; }
      else if (usd > 50) this.prints.push({ t, p, usd, side, ex, last: t });
      if (this.prints.length > 20000) this.prints = this.prints.filter(x => x.usd >= this.floorUsd / 4).slice(-8000);
      if ((pr ? pr.usd : usd) >= this.floorUsd && !this.repaint) this.repaint = requestAnimationFrame(() => { this.repaint = 0; this.chart.redraw(); });
    }
    if (this.opts.lead) this.leadTrade(ex, p, t);
  }

  private drawWhales(ctx: CanvasRenderingContext2D) {
    const o = this.opts, ch = this.chart; if (!o.on || !o.whales || !this.prints.length) return;
    const pw = ch.plotWidth, ph = ch.plotHeight;
    const vis: { x: number; y: number; pr: Print }[] = [];
    for (const pr of this.prints) {
      if (pr.usd < this.floorUsd) continue;
      const x = ch.timeToX(pr.t); if (x < -20 || x > pw + 20) continue;
      const y = ch.py(pr.p); if (y < -20 || y > ph + 20) continue;
      vis.push({ x, y, pr });
    }
    if (!vis.length) return;
    vis.sort((a, b) => b.pr.usd - a.pr.usd);
    // the biggest trades only, and never piled on each other: a bubble that would cover a bigger one is left out
    const max = vis[0].pr.usd, rad = (u: number) => 5 + 15 * Math.sqrt(u / max);
    const top: typeof vis = [];
    for (const v of vis) {
      if (top.length >= SHOW) break;
      const r = rad(v.pr.usd);
      if (top.every(o => Math.hypot(o.x - v.x, o.y - v.y) >= (r + rad(o.pr.usd)) * 0.8)) top.push(v);
    }
    const cross = ch.getCross(); let hit: { x: number; y: number; r: number; pr: Print } | null = null;
    // biggest first so smaller bubbles stay visible on top
    for (const v of top) {
      const r = rad(v.pr.usd), up = v.pr.side > 0;
      ctx.beginPath(); ctx.arc(v.x, v.y, r, 0, Math.PI * 2);
      ctx.fillStyle = up ? 'rgba(8,153,129,.32)' : 'rgba(242,54,69,.32)'; ctx.fill();
      ctx.lineWidth = 1.2; ctx.strokeStyle = up ? '#22ab94' : '#f7525f'; ctx.stroke();
      if (r >= 13) { ctx.fillStyle = '#fff'; ctx.font = '600 9.5px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(money(v.pr.usd), v.x, v.y); }
      if (cross && Math.hypot(cross.x - v.x, cross.y - v.y) <= r + 4 && (!hit || r < hit.r)) hit = { ...v, r };
    }
    if (hit) {
      const pr = hit.pr, d = new Date(pr.t);
      const lines = [`${pr.side > 0 ? 'Buy' : 'Sell'} ${money(pr.usd)}`, `${pr.ex} · ${ch.fmtP(pr.p)}`, d.toLocaleTimeString('en-GB')];
      ctx.font = '11px Inter, system-ui, sans-serif'; const w = Math.max(...lines.map(l => ctx.measureText(l).width)) + 16, h = lines.length * 15 + 8;
      let bx = hit.x + hit.r + 6, by = hit.y - h / 2; if (bx + w > pw - 4) bx = hit.x - hit.r - 6 - w; by = Math.max(4, Math.min(ph - h - 4, by));
      ctx.fillStyle = 'rgba(30,31,36,.95)'; ctx.beginPath(); ctx.roundRect(bx, by, w, h, 6); ctx.fill();
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      lines.forEach((l, i) => { ctx.fillStyle = i === 0 ? (pr.side > 0 ? '#22ab94' : '#f7525f') : '#d1d4dc'; ctx.font = (i === 0 ? '600 ' : '') + '11px Inter, system-ui, sans-serif'; ctx.fillText(l, bx + 8, by + 5 + i * 15); });
    }
  }

  // ---------- order books: liquidity heatmap ----------
  private async pollBooks() {
    if (document.hidden || !this.opts.on || !this.opts.liq) return;
    // Binance (deepest book) every time, the others take turns: gentle on every exchange's limits
    const withDepth = this.peers.filter(p => p.src.depth);
    if (!withDepth.length) return;
    const main = withDepth[0], others = withDepth.slice(1);
    const pick = [main, ...(others.length ? [others[this.bookTurn++ % others.length], others[this.bookTurn++ % others.length]] : [])];
    await Promise.allSettled([...new Set(pick)].map(async pr => { const b = await pr.src.depth!(pr.sym); this.books.set(pr.src.id, { b, t: Date.now() }); }));
    this.snapshot();
  }
  private snapshot() {
    const now = Date.now(), bins = new Map<number, number>();
    let mid = 0;
    for (const [id, { b, t }] of this.books) { if (now - t > 30000) { this.books.delete(id); continue; } if (!mid && b.bids[0] && b.asks[0]) mid = (b.bids[0][0] + b.asks[0][0]) / 2; }
    if (!mid) return;
    if (!this.binSize) this.binSize = mid * BIN;
    const lo = mid * 0.9, hi = mid * 1.1, bs = this.binSize;
    for (const { b } of this.books.values()) for (const side of [b.bids, b.asks]) for (const [p, q] of side) {
      if (p < lo || p > hi) continue; const k = Math.round(p / bs); bins.set(k, (bins.get(k) ?? 0) + p * q);
    }
    this.snaps.push({ t: now, bins }); if (this.snaps.length > MAX_SNAPS) this.snaps.shift();
    this.chart.invalidate();
  }
  private drawHeat(ctx: CanvasRenderingContext2D) {
    const o = this.opts, ch = this.chart; if (!o.on || !o.liq || !this.snaps.length || !this.binSize) return;
    const pw = ch.plotWidth, ph = ch.plotHeight, bs = this.binSize;
    const pTop = ch.yp(0), pBot = ch.yp(ph); if (!(pTop > pBot)) return;
    // rows at least 2px tall: several price steps merge into one row when zoomed out
    const binPx = Math.abs(ch.py(pBot) - ch.py(pBot + bs)); const merge = Math.max(1, Math.ceil(2 / Math.max(binPx, 1e-6)));
    const k0 = Math.floor(pBot / bs / merge), k1 = Math.ceil(pTop / bs / merge); if (k1 - k0 > 2000) return;
    // intensity scale: the strong levels of the latest book (95th percentile)
    const rowsOf = (s: Snap) => { const m = new Map<number, number>(); for (const [k, v] of s.bins) { const r = Math.floor(k / merge); if (r >= k0 && r <= k1) m.set(r, (m.get(r) ?? 0) + v); } return m; };
    const lastRows = rowsOf(this.snaps[this.snaps.length - 1]); const vals = [...lastRows.values()].sort((a, b) => a - b);
    const scale = vals.length ? vals[Math.floor(vals.length * 0.95)] || vals[vals.length - 1] : 0; if (!scale) return;
    const alpha = o.op / 100;
    const n = this.snaps.length; let prevX = Infinity;
    // newest first; each snapshot paints from its time to the next one's (the latest reaches the right edge)
    for (let i = n - 1; i >= 0; i--) {
      const s = this.snaps[i], x0 = ch.timeToX(s.t), x1 = i === n - 1 ? pw : Math.min(prevX, ch.timeToX(this.snaps[i + 1].t));
      if (x1 < 0) break; if (x0 > pw || x1 - x0 < 0.5) continue;
      prevX = x0;
      const rows = i === n - 1 ? lastRows : rowsOf(s);
      for (const [r, v] of rows) {
        const it = Math.min(1, v / scale); if (it < 0.12) continue;
        const yA = ch.py(r * merge * bs - bs / 2), yB = ch.py((r + 1) * merge * bs - bs / 2);
        ctx.fillStyle = heat(it, alpha); ctx.fillRect(Math.max(0, x0), Math.min(yA, yB), Math.min(pw, x1) - Math.max(0, x0), Math.max(1, Math.abs(yA - yB)));
      }
    }
  }

  // ---------- who moves first ----------
  private leadTrade(ex: string, p: number, t: number) {
    const ref = this.refs.get(ex); if (!ref) { this.refs.set(ex, p); return; }
    const ch = (p - ref) / ref; if (Math.abs(ch) < MOVE) return;
    this.refs.set(ex, p);
    const dir: 1 | -1 = ch > 0 ? 1 : -1;
    // join a move in the same direction within 1.5s (by exchange time: messages can arrive out of order), or start a new one
    const near = this.clusters.filter(c => c.dir === dir && Math.abs(t - c.t) < 1500);
    if (near.some(c => c.leader === ex || ex in c.lags)) return;
    const c = near[0];
    if (!c) this.clusters.push({ leader: ex, t, dir, lags: {} });
    else if (t < c.t) {
      // this exchange actually moved first: it becomes the leader
      const d = c.t - t; for (const k in c.lags) c.lags[k] += d; c.lags[c.leader] = d; c.leader = ex; c.t = t;
    } else c.lags[ex] = t - c.t;
    const cut = Date.now() - 300000; this.clusters = this.clusters.filter(c => c.t > cut);
  }
  private leaderText() {
    const ex = this.peers.filter(p => p.src.streamTrades).length;
    if (ex < 2) { this.onLeader('Lead: one exchange only'); return; }
    const done = this.clusters.filter(c => Object.keys(c.lags).length >= 1 && Date.now() - c.t > 1500);
    if (done.length < 4) { this.onLeader('Lead: measuring…'); return; }
    const wins: Record<string, number> = {}, lags: number[] = [];
    for (const c of done) wins[c.leader] = (wins[c.leader] ?? 0) + 1;
    const [best, n] = Object.entries(wins).sort((a, b) => b[1] - a[1])[0];
    for (const c of done) if (c.leader === best) lags.push(...Object.values(c.lags));
    lags.sort((a, b) => a - b); const med = lags[Math.floor(lags.length / 2)] ?? 0;
    this.onLeader(n / done.length >= 0.4 ? `${best} leads · ${(med / 1000).toFixed(1)}s` : 'Lead: mixed');
  }
}

export const money = (v: number) => '$' + (v >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(0) + 'K' : v.toFixed(0));
/** faint blue → cyan → yellow, like an order-flow heatmap */
function heat(t: number, a: number) {
  const s = [[41, 98, 255], [0, 188, 212], [255, 213, 79]];
  const u = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5, c0 = t < 0.5 ? s[0] : s[1], c1 = t < 0.5 ? s[1] : s[2];
  const c = c0.map((v, i) => Math.round(v + (c1[i] - v) * u));
  return `rgba(${c[0]},${c[1]},${c[2]},${(0.12 + 0.6 * t) * a})`;
}
