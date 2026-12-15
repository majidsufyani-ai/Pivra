import type { Chart, Pane, PaneView, Bar } from './engine';

// ---------------- definitions ----------------
export interface Input { k: string; label: string; def: number; min: number; max: number; step: number }
export interface Def {
  id: string; name: string; short: string; desc: string; pane: boolean;
  inputs: Input[]; lines: string[]; colors: string[];
  calc(b: Bar[], p: number[]): Float64Array[];
  /** dashed guide levels in the window (RSI 30/70…) */
  levels?: number[];
  /** fixed window scale */
  fixed?: [number, number];
  /** series drawn as a histogram */
  hist?: number;
  /** fill between two series (bands) */
  fill?: [number, number];
  decimals?: number;
}
const nan = (n: number) => new Float64Array(n).fill(NaN);
const close = (b: Bar[]) => b.map(x => x.c);
function sma(src: ArrayLike<number>, len: number) {
  const n = src.length, o = nan(n); let s = 0, c = 0;
  for (let i = 0; i < n; i++) {
    const v = src[i]; if (isNaN(v)) { s = 0; c = 0; continue; }
    s += v; c++; if (c > len) { s -= src[i - len]; c = len; }
    if (c === len) o[i] = s / len;
  }
  return o;
}
function ema(src: ArrayLike<number>, len: number) {
  const n = src.length, o = nan(n), k = 2 / (len + 1); let prev = NaN, seed = 0, c = 0;
  for (let i = 0; i < n; i++) {
    const v = src[i]; if (isNaN(v)) continue;
    if (isNaN(prev)) { seed += v; c++; if (c === len) { prev = seed / len; o[i] = prev; } continue; }
    prev = v * k + prev * (1 - k); o[i] = prev;
  }
  return o;
}
/** Wilder's smoothing (RSI, ATR) */
function rma(src: ArrayLike<number>, len: number) {
  const n = src.length, o = nan(n); let prev = NaN, seed = 0, c = 0;
  for (let i = 0; i < n; i++) {
    const v = src[i]; if (isNaN(v)) continue;
    if (isNaN(prev)) { seed += v; c++; if (c === len) { prev = seed / len; o[i] = prev; } continue; }
    prev = (prev * (len - 1) + v) / len; o[i] = prev;
  }
  return o;
}
function rsiOf(src: ArrayLike<number>, len: number) {
  const n = src.length, up = nan(n), dn = nan(n);
  for (let i = 1; i < n; i++) { const d = src[i] - src[i - 1]; up[i] = Math.max(d, 0); dn[i] = Math.max(-d, 0); }
  const au = rma(up, len), ad = rma(dn, len), o = nan(n);
  for (let i = 0; i < n; i++) if (!isNaN(au[i])) o[i] = ad[i] === 0 ? 100 : au[i] === 0 ? 0 : 100 - 100 / (1 + au[i] / ad[i]);
  return o;
}
function stdev(src: ArrayLike<number>, mean: Float64Array, len: number) {
  const n = src.length, o = nan(n);
  for (let i = len - 1; i < n; i++) { if (isNaN(mean[i])) continue; let s = 0; for (let j = i - len + 1; j <= i; j++) { const d = src[j] - mean[i]; s += d * d; } o[i] = Math.sqrt(s / len); }
  return o;
}

export const DEFS: Def[] = [
  { id: 'ma', name: 'Moving Average', short: 'MA', desc: 'Simple average of the last N closes', pane: false,
    inputs: [{ k: 'len', label: 'Length', def: 20, min: 1, max: 1000, step: 1 }], lines: ['MA'], colors: ['#2962ff'],
    calc: (b, [len]) => [sma(close(b), len)] },
  { id: 'ema', name: 'Exponential Moving Average', short: 'EMA', desc: 'Average that reacts faster to recent prices', pane: false,
    inputs: [{ k: 'len', label: 'Length', def: 50, min: 1, max: 1000, step: 1 }], lines: ['EMA'], colors: ['#ff9800'],
    calc: (b, [len]) => [ema(close(b), len)] },
  { id: 'bb', name: 'Bollinger Bands', short: 'BB', desc: 'Average with bands at ± N standard deviations', pane: false,
    inputs: [{ k: 'len', label: 'Length', def: 20, min: 2, max: 500, step: 1 }, { k: 'mult', label: 'StdDev', def: 2, min: 0.1, max: 10, step: 0.1 }],
    lines: ['Basis', 'Upper', 'Lower'], colors: ['#f7525f', '#2962ff', '#089981'], fill: [1, 2],
    calc: (b, [len, mult]) => { const c = close(b), m = sma(c, len), sd = stdev(c, m, len); return [m, m.map((v, i) => v + mult * sd[i]), m.map((v, i) => v - mult * sd[i])]; } },
  { id: 'vwap', name: 'VWAP', short: 'VWAP', desc: 'Volume-weighted average price, resets every day (UTC)', pane: false,
    inputs: [], lines: ['VWAP'], colors: ['#2196f3'],
    calc: b => { const o = nan(b.length); let day = -1, pv = 0, vv = 0; b.forEach((x, i) => { const d = Math.floor(x.t / 864e5); if (d !== day) { day = d; pv = 0; vv = 0; } const tp = (x.h + x.l + x.c) / 3; pv += tp * x.v; vv += x.v; o[i] = vv ? pv / vv : tp; }); return [o]; } },
  { id: 'rsi', name: 'Relative Strength Index', short: 'RSI', desc: 'Momentum 0–100: above 70 overbought, below 30 oversold', pane: true,
    inputs: [{ k: 'len', label: 'Length', def: 14, min: 2, max: 200, step: 1 }], lines: ['RSI'], colors: ['#7e57c2'], levels: [70, 50, 30], fixed: [0, 100], decimals: 2,
    calc: (b, [len]) => [rsiOf(close(b), len)] },
  { id: 'macd', name: 'MACD', short: 'MACD', desc: 'Trend momentum: fast EMA minus slow EMA, with signal line', pane: true,
    inputs: [{ k: 'fast', label: 'Fast', def: 12, min: 1, max: 200, step: 1 }, { k: 'slow', label: 'Slow', def: 26, min: 1, max: 400, step: 1 }, { k: 'sig', label: 'Signal', def: 9, min: 1, max: 100, step: 1 }],
    lines: ['Histogram', 'MACD', 'Signal'], colors: ['#26a69a', '#2962ff', '#ff6d00'], hist: 0, levels: [0],
    calc: (b, [f, s, g]) => { const c = close(b), a = ema(c, f), z = ema(c, s), m = a.map((v, i) => v - z[i]), sg = ema(m, g); return [m.map((v, i) => v - sg[i]), m, sg]; } },
  { id: 'stochrsi', name: 'Stochastic RSI', short: 'Stoch RSI', desc: 'Where RSI sits in its recent range — fast turns', pane: true,
    inputs: [{ k: 'k', label: 'K', def: 3, min: 1, max: 50, step: 1 }, { k: 'd', label: 'D', def: 3, min: 1, max: 50, step: 1 }, { k: 'rsi', label: 'RSI length', def: 14, min: 2, max: 200, step: 1 }, { k: 'st', label: 'Stoch length', def: 14, min: 2, max: 200, step: 1 }],
    lines: ['K', 'D'], colors: ['#2962ff', '#ff6d00'], levels: [80, 20], fixed: [0, 100], decimals: 2,
    calc: (b, [k, d, rl, sl]) => {
      const r = rsiOf(close(b), rl), n = b.length, st = nan(n);
      for (let i = sl - 1; i < n; i++) { let lo = Infinity, hi = -Infinity, ok = true; for (let j = i - sl + 1; j <= i; j++) { if (isNaN(r[j])) { ok = false; break; } lo = Math.min(lo, r[j]); hi = Math.max(hi, r[j]); } if (ok) st[i] = hi === lo ? 0 : (r[i] - lo) / (hi - lo) * 100; }
      const kk = sma(st, k); return [kk, sma(kk, d)];
    } },
  { id: 'atr', name: 'Average True Range', short: 'ATR', desc: 'How much the price moves per candle (volatility)', pane: true,
    inputs: [{ k: 'len', label: 'Length', def: 14, min: 1, max: 200, step: 1 }], lines: ['ATR'], colors: ['#f23645'],
    calc: (b, [len]) => { const tr = b.map((x, i) => i ? Math.max(x.h - x.l, Math.abs(x.h - b[i - 1].c), Math.abs(x.l - b[i - 1].c)) : x.h - x.l); return [rma(tr, len)]; } },
  { id: 'obv', name: 'On Balance Volume', short: 'OBV', desc: 'Running volume: rises on up candles, falls on down candles', pane: true,
    inputs: [], lines: ['OBV'], colors: ['#2962ff'],
    calc: b => { const o = new Float64Array(b.length); for (let i = 1; i < b.length; i++) o[i] = o[i - 1] + (b[i].c > b[i - 1].c ? b[i].v : b[i].c < b[i - 1].c ? -b[i].v : 0); return [o]; } },
];
export const DEF: Record<string, Def> = Object.fromEntries(DEFS.map(d => [d.id, d]));

// ---------------- instances on the chart ----------------
export interface Inst { u: string; id: string; inp: number[]; col: string[]; hide?: boolean }

export class Indicators {
  list: Inst[];
  private cache = new Map<string, { key: string; v: Float64Array[] }>();
  onChange: () => void = () => {};

  constructor(private chart: Chart, saved: Inst[]) {
    this.list = saved.filter(x => DEF[x.id]).map(x => ({ ...x, inp: DEF[x.id].inputs.map((d, i) => x.inp?.[i] ?? d.def), col: DEF[x.id].colors.map((c, i) => x.col?.[i] ?? c) }));
    chart.mains.push(ctx => this.drawMain(ctx));
    this.syncPanes();
  }
  add(id: string) { const d = DEF[id]; const u = id + Date.now().toString(36); this.list.push({ u, id, inp: d.inputs.map(i => i.def), col: [...d.colors] }); this.changed(); return u; }
  remove(u: string) { this.list = this.list.filter(x => x.u !== u); this.cache.delete(u); this.changed(); }
  update(u: string, ch: Partial<Inst>) { const x = this.list.find(i => i.u === u); if (!x) return; Object.assign(x, ch); this.cache.delete(u); this.changed(); }
  private changed() { this.syncPanes(); this.chart.invalidate(); this.onChange(); }
  private syncPanes() { this.chart.setPanes(this.list.filter(x => DEF[x.id].pane && !x.hide).map(x => this.pane(x))); }

  /** computed series, recalculated only when the candles or inputs change */
  values(x: Inst): Float64Array[] {
    const b = this.chart.bars, l = b[b.length - 1];
    const key = `${b.length}|${b[0]?.t}|${l?.t}|${l?.c}|${l?.v}|${x.inp.join(',')}`;
    const c = this.cache.get(x.u); if (c && c.key === key && (c as any).bars === b) return c.v;
    const v = b.length ? DEF[x.id].calc(b, x.inp) : [];
    const e = { key, v }; (e as any).bars = b; this.cache.set(x.u, e); return v;
  }
  label(x: Inst) { const d = DEF[x.id]; return d.short + (x.inp.length ? ' ' + x.inp.join(' ') : ''); }
  /** values at a candle, formatted */
  valuesAt(x: Inst, i: number) {
    const d = DEF[x.id], v = this.values(x), b = this.chart.bars; if (i < 0 || i >= b.length) i = b.length - 1;
    return v.map((s, k) => ({ c: x.col[k], t: isNaN(s[i]) ? '—' : d.pane ? fmtV(s[i], d.decimals) : this.chart.fmtP(s[i]) }));
  }

  private drawMain(ctx: CanvasRenderingContext2D) {
    const ch = this.chart; const pw = ch.plotWidth;
    const from = Math.max(0, Math.floor(ch.xToIndex(0)) - 1), to = Math.min(ch.bars.length - 1, Math.ceil(ch.xToIndex(pw)) + 1);
    for (const x of this.list) {
      const d = DEF[x.id]; if (d.pane || x.hide) continue;
      const v = this.values(x);
      if (d.fill) fillBetween(ctx, v[d.fill[0]], v[d.fill[1]], from, to, i => ch.indexToX(i), y => ch.py(y), hexA(x.col[d.fill[0]], 0.07));
      v.forEach((s, k) => line(ctx, s, from, to, i => ch.indexToX(i), y => ch.py(y), x.col[k], 1.3));
    }
  }

  private pane(x: Inst): Pane {
    const d = DEF[x.id];
    return {
      id: x.u,
      fmt: v => Math.abs(v - Math.round(v)) < 1e-9 && Math.abs(v) >= 1 ? String(Math.round(v)) : fmtV(v, d.decimals),
      range: (from, to) => {
        if (d.fixed) return { min: d.fixed[0], max: d.fixed[1] };
        let lo = Infinity, hi = -Infinity;
        for (const s of this.values(x)) for (let i = from; i <= to; i++) { const v = s[i]; if (isNaN(v)) continue; if (v < lo) lo = v; if (v > hi) hi = v; }
        if (d.levels) for (const l of d.levels) { lo = Math.min(lo, l); hi = Math.max(hi, l); }
        return isFinite(lo) ? { min: lo, max: hi } : null;
      },
      draw: (ctx, pv) => this.drawPane(ctx, x, pv),
    };
  }
  private drawPane(ctx: CanvasRenderingContext2D, x: Inst, pv: PaneView) {
    const d = DEF[x.id], v = this.values(x), { from, to } = pv;
    // RSI-style band between the outer levels
    if (d.levels && d.levels.length >= 2 && d.fixed) {
      const a = pv.y(Math.max(...d.levels)), b = pv.y(Math.min(...d.levels));
      ctx.fillStyle = hexA(x.col[0], 0.06); ctx.fillRect(0, a, pv.w, b - a);
    }
    if (d.levels) { ctx.strokeStyle = 'rgba(120,123,134,.55)'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1; ctx.beginPath(); for (const l of d.levels) { const y = Math.round(pv.y(l)) + 0.5; ctx.moveTo(0, y); ctx.lineTo(pv.w, y); } ctx.stroke(); ctx.setLineDash([]); }
    v.forEach((s, k) => {
      if (k === d.hist) {
        const sp = Math.max(1, (pv.x(1) - pv.x(0)) * 0.7), y0 = pv.y(0);
        for (let i = from; i <= to; i++) {
          const val = s[i]; if (isNaN(val)) continue; const prev = s[i - 1];
          const rising = isNaN(prev) || val >= prev;
          ctx.fillStyle = val >= 0 ? (rising ? '#26a69a' : '#b2dfdb') : (rising ? '#ffcdd2' : '#ff5252');
          const y = pv.y(val); ctx.fillRect(pv.x(i) - sp / 2, Math.min(y, y0), sp, Math.max(1, Math.abs(y - y0)));
        }
      } else line(ctx, s, from, to, pv.x, pv.y, x.col[k], 1.3);
    });
    // name + values at the crosshair, top-left of the window
    const at = this.valuesAt(x, pv.ci);
    ctx.font = '11px Inter, system-ui, sans-serif'; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    let tx = 8; const ty = pv.top + 5;
    ctx.fillStyle = '#9598a1'; const name = this.label(x); ctx.fillText(name, tx, ty); tx += ctx.measureText(name).width + 8;
    at.forEach(a => { ctx.fillStyle = a.c; ctx.fillText(a.t, tx, ty); tx += ctx.measureText(a.t).width + 7; });
  }
}

function line(ctx: CanvasRenderingContext2D, s: Float64Array, from: number, to: number, X: (i: number) => number, Y: (v: number) => number, col: string, w: number) {
  ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.beginPath(); let pen = false;
  for (let i = from; i <= to; i++) { const v = s[i]; if (isNaN(v)) { pen = false; continue; } const x = X(i), y = Y(v); if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; } }
  ctx.stroke();
}
function fillBetween(ctx: CanvasRenderingContext2D, a: Float64Array, b: Float64Array, from: number, to: number, X: (i: number) => number, Y: (v: number) => number, col: string) {
  let i0 = from; while (i0 <= to && (isNaN(a[i0]) || isNaN(b[i0]))) i0++; if (i0 > to) return;
  ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(X(i0), Y(a[i0]));
  let last = i0; for (let i = i0; i <= to; i++) if (!isNaN(a[i])) { ctx.lineTo(X(i), Y(a[i])); last = i; }
  for (let i = last; i >= i0; i--) if (!isNaN(b[i])) ctx.lineTo(X(i), Y(b[i]));
  ctx.closePath(); ctx.fill();
}
export function hexA(hex: string, a: number) { const h = hex.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }
export function fmtV(v: number, dec?: number) {
  if (dec != null) return v.toFixed(dec);
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(2) + 'B'; if (a >= 1e6) return (v / 1e6).toFixed(2) + 'M'; if (a >= 1e4) return (v / 1e3).toFixed(2) + 'K';
  if (a >= 100) return v.toFixed(2); if (a >= 1) return v.toFixed(3); if (a === 0) return '0'; return v.toPrecision(4);
}
