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
  /** series drawn as columns coloured by candle direction (volume) */
  bars?: number;
  /** how the columns are coloured: candle direction (default), value sign, or rising/falling */
  barsBy?: 'candle' | 'sign' | 'rise';
  /** series drawn as dots instead of a line (Parabolic SAR) */
  dots?: number[];
  /** cloud between two series, green when the first is above, red when below (Ichimoku) */
  cloud?: [number, number];
  /** draw lines as flat steps per candle (pivot levels) */
  step?: boolean;
  /** custom text for a value in the legend (e.g. the real $ amount behind a normalized line) */
  valueText?: (k: number, i: number, v: Float64Array[]) => string;
  /** keep the inputs out of the name in the legend */
  hideInputs?: boolean;
  /** own legend text from the inputs */
  tag?: (inp: number[]) => string;
  /** volume profile of the candles on screen, drawn from the right edge (inputs: rows, width %, value area %) */
  vp?: boolean;
  /** series drawn as columns coloured by sign (green above 0, red below) */
  cols?: number[];
  /** own drawing on the price chart (live liquidation bubbles) */
  paint?: (ctx: CanvasRenderingContext2D, ch: Chart, col: string[], inp: number[]) => void;
}
/** a line drawn between two points of a pane series, with a tag (divergences) */
export interface Seg { i1: number; v1: number; i2: number; v2: number; col: string; tag: string; up: boolean }
/** free line on the price chart (zigzag, fib levels); i2 may run past the last candle */
export interface Ln { i1: number; v1: number; i2: number; v2: number; col: string; label?: string; w?: number; dash?: boolean }
/** shaded price band on the chart (support/resistance zones) */
export interface Zone { i1: number; i2: number; lo: number; hi: number; col: string; label?: string }
/** marker on a candle: triangle above/below, or a price label */
export interface Mk { i: number; v: number; up: boolean; col: string; text?: string; pos?: 'above' | 'below' }
export type Out = Float64Array[] & { segs?: Seg[]; zones?: Zone[]; lns?: Ln[]; mks?: Mk[]; cc?: Map<number, string> };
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
function mfiOf(b: Bar[], len: number) {
  const n = b.length, o = nan(n), tp = b.map(x => (x.h + x.l + x.c) / 3);
  for (let i = len; i < n; i++) {
    let up = 0, dn = 0;
    for (let j = i - len + 1; j <= i; j++) { const f = tp[j] * b[j].v; if (tp[j] > tp[j - 1]) up += f; else if (tp[j] < tp[j - 1]) dn += f; }
    o[i] = dn === 0 ? 100 : up === 0 ? 0 : 100 - 100 / (1 + up / dn);
  }
  return o;
}
/** pivot at i: extreme of the lbL candles before and the lbR after */
function isPivot(s: ArrayLike<number>, i: number, lbL: number, lbR: number, low: boolean) {
  if (i - lbL < 0 || i + lbR >= s.length || isNaN(s[i])) return false;
  for (let j = i - lbL; j <= i + lbR; j++) {
    if (j === i) continue; const v = s[j]; if (isNaN(v)) return false;
    if (low ? (j < i ? v <= s[i] : v < s[i]) : (j < i ? v >= s[i] : v > s[i])) return false;
  }
  return true;
}
const BULL = '#089981', BEAR = '#f23645', HBULL = '#4caf50', HBEAR = '#ff6d00';
/** regular + hidden divergences between price and an oscillator (same rules as TradingView's RSI Divergence Indicator) */
export function divergences(b: Bar[], osc: Float64Array, lbL: number, lbR: number, rMin: number, rMax: number, hidden: boolean) {
  const segs: Seg[] = []; let pl = -1, ph = -1;
  for (let i = 0; i < b.length; i++) {
    if (isPivot(osc, i, lbL, lbR, true)) {
      if (pl >= 0 && i - pl >= rMin && i - pl <= rMax) {
        const oHL = osc[i] > osc[pl], pLL = b[i].l < b[pl].l;
        if (oHL && pLL) segs.push({ i1: pl, v1: osc[pl], i2: i, v2: osc[i], col: BULL, tag: 'Bull', up: false });
        else if (hidden && !oHL && osc[i] < osc[pl] && b[i].l > b[pl].l) segs.push({ i1: pl, v1: osc[pl], i2: i, v2: osc[i], col: HBULL, tag: 'H Bull', up: false });
      }
      pl = i;
    }
    if (isPivot(osc, i, lbL, lbR, false)) {
      if (ph >= 0 && i - ph >= rMin && i - ph <= rMax) {
        const oLH = osc[i] < osc[ph], pHH = b[i].h > b[ph].h;
        if (oLH && pHH) segs.push({ i1: ph, v1: osc[ph], i2: i, v2: osc[i], col: BEAR, tag: 'Bear', up: true });
        else if (hidden && osc[i] > osc[ph] && b[i].h < b[ph].h) segs.push({ i1: ph, v1: osc[ph], i2: i, v2: osc[i], col: HBEAR, tag: 'H Bear', up: true });
      }
      ph = i;
    }
  }
  return segs;
}
function highest(src: ArrayLike<number>, len: number) { const n = src.length, o = nan(n); for (let i = len - 1; i < n; i++) { let m = -Infinity; for (let j = i - len + 1; j <= i; j++) if (src[j] > m) m = src[j]; o[i] = m; } return o; }
function lowest(src: ArrayLike<number>, len: number) { const n = src.length, o = nan(n); for (let i = len - 1; i < n; i++) { let m = Infinity; for (let j = i - len + 1; j <= i; j++) if (src[j] < m) m = src[j]; o[i] = m; } return o; }
/** +DI, -DI and ADX (TradingView ta.dmi) */
function dmi(b: Bar[], diLen: number, adxLen: number) {
  const n = b.length, pdm = nan(n), mdm = nan(n), tr = nan(n);
  for (let i = 1; i < n; i++) {
    const up = b[i].h - b[i - 1].h, dn = b[i - 1].l - b[i].l;
    pdm[i] = up > dn && up > 0 ? up : 0; mdm[i] = dn > up && dn > 0 ? dn : 0;
    tr[i] = Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c));
  }
  const str = rma(tr, diLen), sp = rma(pdm, diLen), sm = rma(mdm, diLen), p = nan(n), m = nan(n), dx = nan(n);
  for (let i = 0; i < n; i++) if (!isNaN(str[i])) {
    p[i] = str[i] ? 100 * sp[i] / str[i] : 0; m[i] = str[i] ? 100 * sm[i] / str[i] : 0;
    const sum = p[i] + m[i]; dx[i] = Math.abs(p[i] - m[i]) / (sum === 0 ? 1 : sum);
  }
  const adx = rma(dx, adxLen).map(v => v * 100);
  return { p, m, adx };
}
/** TradingView ta.atr (Wilder) */
function atrOf(b: Bar[], len: number) { return rma(b.map((x, i) => i ? Math.max(x.h - x.l, Math.abs(x.h - b[i - 1].c), Math.abs(x.l - b[i - 1].c)) : x.h - x.l), len); }
function psar(b: Bar[], start: number, inc: number, max: number) {
  const n = b.length, o = nan(n); if (n < 2) return o;
  let up = b[1].c >= b[0].c, sar = up ? b[0].l : b[0].h, ep = up ? b[0].h : b[0].l, af = start;
  for (let i = 1; i < n; i++) {
    sar = sar + af * (ep - sar);
    if (up) {
      sar = Math.min(sar, b[i - 1].l, i > 1 ? b[i - 2].l : b[i - 1].l);
      if (b[i].l < sar) { up = false; sar = ep; ep = b[i].l; af = start; }
      else if (b[i].h > ep) { ep = b[i].h; af = Math.min(af + inc, max); }
    } else {
      sar = Math.max(sar, b[i - 1].h, i > 1 ? b[i - 2].h : b[i - 1].h);
      if (b[i].h > sar) { up = true; sar = ep; ep = b[i].h; af = start; }
      else if (b[i].l < ep) { ep = b[i].l; af = Math.min(af + inc, max); }
    }
    o[i] = sar;
  }
  return o;
}
/** TradingView ta.supertrend → [line while up-trend, line while down-trend] */
function supertrend(b: Bar[], factor: number, len: number) {
  const n = b.length, atr = atrOf(b, len), upL = nan(n), dnL = nan(n);
  let lower = NaN, upper = NaN, dir = 1, st = NaN;
  for (let i = 0; i < n; i++) {
    if (isNaN(atr[i])) continue;
    const hl2 = (b[i].h + b[i].l) / 2; let lo = hl2 - factor * atr[i], hi = hl2 + factor * atr[i];
    const pc = i ? b[i - 1].c : b[i].c;
    if (!isNaN(lower)) lo = lo > lower || pc < lower ? lo : lower;
    if (!isNaN(upper)) hi = hi < upper || pc > upper ? hi : upper;
    if (isNaN(st)) dir = 1; else if (st === upper) dir = b[i].c > hi ? -1 : 1; else dir = b[i].c < lo ? 1 : -1;
    st = dir === -1 ? lo : hi; lower = lo; upper = hi;
    if (dir === -1) upL[i] = st; else dnL[i] = st;
  }
  return [upL, dnL];
}
const donch = (b: Bar[], len: number, i: number) => { let h = -Infinity, l = Infinity; for (let j = i - len + 1; j <= i; j++) { if (b[j].h > h) h = b[j].h; if (b[j].l < l) l = b[j].l; } return (h + l) / 2; };
function wma(src: ArrayLike<number>, len: number) {
  const n = src.length, o = nan(n), den = len * (len + 1) / 2;
  for (let i = len - 1; i < n; i++) { let s = 0, ok = true; for (let j = 0; j < len; j++) { const v = src[i - j]; if (isNaN(v)) { ok = false; break; } s += v * (len - j); } if (ok) o[i] = s / den; }
  return o;
}
function hma(src: ArrayLike<number>, len: number) { const a = wma(src, Math.max(1, Math.floor(len / 2))), b = wma(src, len); return wma(a.map((v, i) => 2 * v - b[i]), Math.max(1, Math.round(Math.sqrt(len)))); }
function dema(src: ArrayLike<number>, len: number) { const e1 = ema(src, len), e2 = ema(e1, len); return e1.map((v, i) => 2 * v - e2[i]); }
function tema(src: ArrayLike<number>, len: number) { const e1 = ema(src, len), e2 = ema(e1, len), e3 = ema(e2, len); return e1.map((v, i) => 3 * (v - e2[i]) + e3[i]); }
function vwma(b: Bar[], len: number) { const pv = sma(b.map(x => x.c * x.v), len), v = sma(b.map(x => x.v), len); return pv.map((x, i) => v[i] ? x / v[i] : NaN); }
function alma(src: ArrayLike<number>, len: number, offset: number, sigma: number) {
  const n = src.length, o = nan(n), m = offset * (len - 1), sg = len / sigma, w: number[] = []; let ws = 0;
  for (let k = 0; k < len; k++) { const x = Math.exp(-((k - m) ** 2) / (2 * sg * sg)); w.push(x); ws += x; }
  for (let i = len - 1; i < n; i++) { let s = 0; for (let k = 0; k < len; k++) s += src[i - len + 1 + k] * w[k]; o[i] = s / ws; }
  return o;
}
function kama(src: ArrayLike<number>, len: number, fast: number, slow: number) {
  const n = src.length, o = nan(n), fa = 2 / (fast + 1), sa = 2 / (slow + 1); let prev = NaN;
  for (let i = len; i < n; i++) {
    let vol = 0; for (let j = i - len + 1; j <= i; j++) vol += Math.abs(src[j] - src[j - 1]);
    const er = vol ? Math.abs(src[i] - src[i - len]) / vol : 0, a = (er * (fa - sa) + sa) ** 2;
    prev = a * src[i] + (1 - a) * (isNaN(prev) ? src[i] : prev); o[i] = prev;
  }
  return o;
}
/** least-squares line through the last len values, read at its end (minus offset) — TradingView ta.linreg */
function linreg(src: ArrayLike<number>, len: number, off: number) {
  const n = src.length, o = nan(n);
  for (let i = len - 1; i < n; i++) {
    let sx = 0, sy = 0, sxy = 0, sxx = 0;
    for (let k = 0; k < len; k++) { const y = src[i - len + 1 + k]; sx += k; sy += y; sxy += k * y; sxx += k * k; }
    const slope = (len * sxy - sx * sy) / (len * sxx - sx * sx || 1), icpt = (sy - slope * sx) / len;
    o[i] = icpt + slope * (len - 1 - off);
  }
  return o;
}
function mcginley(src: ArrayLike<number>, len: number) {
  const e = ema(src, len), n = src.length, o = nan(n); let prev = NaN;
  for (let i = 0; i < n; i++) { if (isNaN(prev)) { if (!isNaN(e[i])) prev = e[i]; } else prev = prev + (src[i] - prev) / (len * Math.pow(src[i] / prev, 4)); o[i] = prev; }
  return o;
}
const L = (def: number, label = 'Length') => ({ k: 'len', label, def, min: 1, max: 1000, step: 1 });
const sum = (src: ArrayLike<number>, len: number) => sma(src, len).map(v => v * len);
const diff = (src: ArrayLike<number>, k = 1) => { const n = src.length, o = nan(n); for (let i = k; i < n; i++) o[i] = src[i] - src[i - k]; return o; };
const rocOf = (src: ArrayLike<number>, k: number) => { const n = src.length, o = nan(n); for (let i = k; i < n; i++) o[i] = 100 * (src[i] - src[i - k]) / src[i - k]; return o; };
const hl2 = (b: Bar[]) => b.map(x => (x.h + x.l) / 2);
const hlc3 = (b: Bar[]) => b.map(x => (x.h + x.l + x.c) / 3);
/** money-flow volume of a candle (close position in its range × volume) */
const mfv = (x: Bar) => x.h === x.l ? 0 : ((x.c - x.l) - (x.h - x.c)) / (x.h - x.l) * x.v;
const cumul = (a: number[]) => { const o = new Float64Array(a.length); let t = 0; a.forEach((v, i) => { t += isNaN(v) ? 0 : v; o[i] = t; }); return o; };
/** TradingView ta.tsi (ratio −1…1) */
function tsiOf(src: ArrayLike<number>, short: number, long: number) {
  const pc = diff(src), a = ema(ema(pc, long), short), b = ema(ema(pc.map(Math.abs), long), short);
  return a.map((v, i) => b[i] ? v / b[i] : NaN);
}
const zero = [0];
const stdevS = (src: ArrayLike<number>, len: number) => stdev(src, sma(src, len), len);
const shift = (src: Float64Array, k: number) => { const o = nan(src.length + k); for (let i = 0; i < src.length; i++) o[i + k] = src[i]; return o; };
/** TradingView ta.swma: weights 1,2,2,1 */
const swma = (src: ArrayLike<number>) => { const n = src.length, o = nan(n); for (let i = 3; i < n; i++) o[i] = (src[i - 3] + 2 * src[i - 2] + 2 * src[i - 1] + src[i]) / 6; return o; };
/** interval of the candles in ms */
const step = (b: Bar[]) => b.length > 1 ? b[b.length - 1].t - b[b.length - 2].t : 864e5;
/** period key for pivot points: day for intraday, week for daily, month for weekly, year above */
function periodKey(t: number, iv: number) {
  const d = new Date(t);
  if (iv < 864e5) return Math.floor(t / 864e5);
  if (iv < 7 * 864e5) return Math.floor((t / 864e5 + 3) / 7);
  if (iv < 28 * 864e5) return d.getUTCFullYear() * 12 + d.getUTCMonth();
  return d.getUTCFullYear();
}
/** zigzag pivots: a new leg needs a move of dev % and at least depth candles */
function zigzag(b: Bar[], dev: number, depth: number) {
  const pts: { i: number; v: number; hi: boolean }[] = []; const n = b.length; if (n < 2) return pts;
  const gap = Math.max(1, Math.floor(depth / 2)); let dir = 0, hiI = 0, hiV = b[0].h, loI = 0, loV = b[0].l;
  for (let i = 1; i < n; i++) {
    const h = b[i].h, l = b[i].l;
    if (dir === 0) {
      if (h > hiV) { hiV = h; hiI = i; } if (l < loV) { loV = l; loI = i; }
      if ((hiV - loV) / loV * 100 >= dev) { if (hiI > loI) { pts.push({ i: loI, v: loV, hi: false }); dir = 1; } else { pts.push({ i: hiI, v: hiV, hi: true }); dir = -1; } }
    } else if (dir === 1) {
      if (h > hiV) { hiV = h; hiI = i; }
      if ((hiV - l) / hiV * 100 >= dev && hiI - pts[pts.length - 1].i >= gap) { pts.push({ i: hiI, v: hiV, hi: true }); dir = -1; loV = l; loI = i; }
    } else {
      if (l < loV) { loV = l; loI = i; }
      if ((h - loV) / loV * 100 >= dev && loI - pts[pts.length - 1].i >= gap) { pts.push({ i: loI, v: loV, hi: false }); dir = 1; hiV = h; hiI = i; }
    }
  }
  if (dir === 1) pts.push({ i: hiI, v: hiV, hi: true }); else if (dir === -1) pts.push({ i: loI, v: loV, hi: false });
  return pts;
}
/** Spearman rank correlation of price with time ×100 (RCI) */
function rci(src: ArrayLike<number>, len: number) {
  const n = src.length, o = nan(n);
  for (let i = len - 1; i < n; i++) {
    const w = Array.from({ length: len }, (_, k) => src[i - k]); if (w.some(isNaN)) continue;
    const order = w.map((v, k) => ({ v, k })).sort((a, z) => z.v - a.v); const rank = new Array(len);
    for (let r = 0; r < len;) { let e = r; while (e + 1 < len && order[e + 1].v === order[r].v) e++; for (let q = r; q <= e; q++) rank[order[q].k] = (r + e) / 2 + 1; r = e + 1; }
    let d = 0; for (let k = 0; k < len; k++) d += (k + 1 - rank[k]) ** 2;
    o[i] = (1 - 6 * d / (len * (len * len - 1))) * 100;
  }
  return o;
}
function corrIdx(src: ArrayLike<number>, len: number) {
  const n = src.length, o = nan(n);
  for (let i = len - 1; i < n; i++) {
    let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    for (let k = 0; k < len; k++) { const x = i - len + 1 + k, y = src[x]; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; }
    const den = Math.sqrt((len * sxx - sx * sx) * (len * syy - sy * sy)); o[i] = den ? (len * sxy - sx * sy) / den : 0;
  }
  return o;
}
/** trailing stop that flips sides (Chandelier, Volatility stop) → [long line, short line] */
function flipStops(b: Bar[], lo: ArrayLike<number>, hi: ArrayLike<number>) {
  const n = b.length, L1 = nan(n), S1 = nan(n); let ls = NaN, ss = NaN, dir = 1;
  for (let i = 0; i < n; i++) {
    if (isNaN(lo[i]) || isNaN(hi[i])) continue;
    const pls = isNaN(ls) ? lo[i] : ls, pss = isNaN(ss) ? hi[i] : ss, pc = i ? b[i - 1].c : b[i].c;
    ls = pc > pls ? Math.max(lo[i], pls) : lo[i]; ss = pc < pss ? Math.min(hi[i], pss) : hi[i];
    dir = b[i].c > pss ? 1 : b[i].c < pls ? -1 : dir;
    if (dir === 1) L1[i] = ls; else S1[i] = ss;
  }
  return [L1, S1];
}
const fmtPx = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) >= 100 ? 2 : Math.abs(v) >= 1 ? 4 : 8 });
const FIB = [[0, '#787b86'], [0.236, '#f44336'], [0.382, '#81c784'], [0.5, '#4caf50'], [0.618, '#009688'], [0.786, '#64b5f6'], [1, '#787b86']] as const;

export const DEFS: Def[] = [
  { id: 'ma', name: 'Simple Moving Average', short: 'MA', desc: 'Simple average of the last N closes', pane: false,
    inputs: [{ k: 'len', label: 'Length', def: 20, min: 1, max: 1000, step: 1 }], lines: ['MA'], colors: ['#2962ff'],
    calc: (b, [len]) => [sma(close(b), len)] },
  { id: 'ema', name: 'Exponential Moving Average', short: 'EMA', desc: 'Average that reacts faster to recent prices', pane: false,
    inputs: [{ k: 'len', label: 'Length', def: 50, min: 1, max: 1000, step: 1 }], lines: ['EMA'], colors: ['#ff9800'],
    calc: (b, [len]) => [ema(close(b), len)] },
  { id: 'wma', name: 'Weighted Moving Average', short: 'WMA', desc: 'Average that gives newer candles more weight', pane: false,
    inputs: [L(9)], lines: ['WMA'], colors: ['#2962ff'], calc: (b, [len]) => [wma(close(b), len)] },
  { id: 'hma', name: 'Hull Moving Average', short: 'HMA', desc: 'Very smooth average with almost no lag', pane: false,
    inputs: [L(9)], lines: ['HMA'], colors: ['#2962ff'], calc: (b, [len]) => [hma(close(b), len)] },
  { id: 'dema', name: 'Double Exponential Moving Average', short: 'DEMA', desc: 'EMA with less lag (2·EMA − EMA of EMA)', pane: false,
    inputs: [L(9)], lines: ['DEMA'], colors: ['#43a047'], calc: (b, [len]) => [dema(close(b), len)] },
  { id: 'tema', name: 'Triple Exponential Moving Average', short: 'TEMA', desc: 'EMA with even less lag than DEMA', pane: false,
    inputs: [L(9)], lines: ['TEMA'], colors: ['#2962ff'], calc: (b, [len]) => [tema(close(b), len)] },
  { id: 'vwma', name: 'Volume Weighted Moving Average', short: 'VWMA', desc: 'Average where high-volume candles count more', pane: false,
    inputs: [L(20)], lines: ['VWMA'], colors: ['#2962ff'], calc: (b, [len]) => [vwma(b, len)] },
  { id: 'smma', name: 'Smoothed Moving Average', short: 'SMMA', desc: 'Slow, steady average (Wilder smoothing)', pane: false,
    inputs: [L(7)], lines: ['SMMA'], colors: ['#673ab7'], calc: (b, [len]) => [rma(close(b), len)] },
  { id: 'alma', name: 'Arnaud Legoux Moving Average', short: 'ALMA', desc: 'Smooth average shifted toward recent candles (Gaussian weights)', pane: false,
    inputs: [L(9), { k: 'off', label: 'Offset', def: 0.85, min: 0, max: 1, step: 0.01 }, { k: 'sig', label: 'Sigma', def: 6, min: 0.1, max: 50, step: 0.1 }],
    lines: ['ALMA'], colors: ['#2962ff'], calc: (b, [len, off, sig]) => [alma(close(b), len, off, sig)] },
  { id: 'kama', name: "Kaufman's Adaptive Moving Average", short: 'KAMA', desc: 'Average that speeds up in trends and slows down in chop', pane: false,
    inputs: [L(14), { k: 'fast', label: 'Fast length', def: 2, min: 1, max: 100, step: 1 }, { k: 'slow', label: 'Slow length', def: 30, min: 1, max: 500, step: 1 }],
    lines: ['KAMA'], colors: ['#2962ff'], calc: (b, [len, f, sl]) => [kama(close(b), len, f, sl)] },
  { id: 'lsma', name: 'Least Squares Moving Average', short: 'LSMA', desc: 'End of a straight best-fit line through recent closes', pane: false,
    inputs: [L(25), { k: 'off', label: 'Offset', def: 0, min: 0, max: 500, step: 1 }], lines: ['LSMA'], colors: ['#2962ff'], calc: (b, [len, off]) => [linreg(close(b), len, off)] },
  { id: 'mcginley', name: 'McGinley Dynamic', short: 'McGinley', desc: 'Average that adjusts its speed to the market', pane: false,
    inputs: [L(14)], lines: ['McGinley'], colors: ['#2962ff'], calc: (b, [len]) => [mcginley(close(b), len)] },
  { id: 'maribbon', name: 'Moving Average Ribbon', short: 'MA Ribbon', desc: 'Four averages (20, 50, 100, 200) to read trend strength', pane: false,
    inputs: [L(20, 'MA 1'), { ...L(50, 'MA 2'), k: 'l2' }, { ...L(100, 'MA 3'), k: 'l3' }, { ...L(200, 'MA 4'), k: 'l4' }],
    lines: ['MA 1', 'MA 2', 'MA 3', 'MA 4'], colors: ['#f6c309', '#fb9800', '#fb6500', '#f60c0c'], calc: (b, ls) => { const c = close(b); return ls.map(l => sma(c, l)); } },
  { id: 'macross', name: 'Moving Average Cross', short: 'MA Cross', desc: 'Fast and slow averages — crossings mark trend changes', pane: false,
    inputs: [L(9, 'Short'), { ...L(21, 'Long'), k: 'l2' }], lines: ['Short', 'Long'], colors: ['#f23645', '#43a047'], calc: (b, [a, z]) => { const c = close(b); return [sma(c, a), sma(c, z)]; } },
  { id: 'envelope', name: 'Envelope', short: 'Env', desc: 'Average with bands a fixed percent above and below', pane: false,
    inputs: [L(20), { k: 'pct', label: 'Percent', def: 10, min: 0.1, max: 100, step: 0.1 }, { k: 'exp', label: 'Exponential (0/1)', def: 0, min: 0, max: 1, step: 1 }],
    lines: ['Basis', 'Upper', 'Lower'], colors: ['#ff6d00', '#2962ff', '#2962ff'], fill: [1, 2],
    calc: (b, [len, pct, ex]) => { const m = ex >= 1 ? ema(close(b), len) : sma(close(b), len); return [m, m.map(v => v * (1 + pct / 100)), m.map(v => v * (1 - pct / 100))]; } },
  { id: 'bb', name: 'Bollinger Bands', short: 'BB', desc: 'Average with bands at ± N standard deviations', pane: false,
    inputs: [{ k: 'len', label: 'Length', def: 20, min: 2, max: 500, step: 1 }, { k: 'mult', label: 'StdDev', def: 2, min: 0.1, max: 10, step: 0.1 }],
    lines: ['Basis', 'Upper', 'Lower'], colors: ['#f7525f', '#2962ff', '#089981'], fill: [1, 2],
    calc: (b, [len, mult]) => { const c = close(b), m = sma(c, len), sd = stdev(c, m, len); return [m, m.map((v, i) => v + mult * sd[i]), m.map((v, i) => v - mult * sd[i])]; } },
  { id: 'psar', name: 'Parabolic SAR', short: 'SAR', desc: 'Dots that trail the price and flip side when the trend turns', pane: false,
    inputs: [{ k: 'st', label: 'Start', def: 0.02, min: 0.001, max: 1, step: 0.001 }, { k: 'inc', label: 'Increment', def: 0.02, min: 0.001, max: 1, step: 0.001 }, { k: 'max', label: 'Max value', def: 0.2, min: 0.01, max: 1, step: 0.01 }],
    lines: ['SAR'], colors: ['#2962ff'], dots: [0],
    calc: (b, [st, inc, mx]) => [psar(b, st, inc, mx)] },
  { id: 'supertrend', name: 'Supertrend', short: 'Supertrend', desc: 'ATR trailing line: green under price in up-trends, red above in down-trends', pane: false,
    inputs: [{ k: 'len', label: 'ATR length', def: 10, min: 1, max: 200, step: 1 }, { k: 'f', label: 'Factor', def: 3, min: 0.1, max: 20, step: 0.1 }],
    lines: ['Up trend', 'Down trend'], colors: ['#089981', '#f23645'],
    calc: (b, [len, f]) => supertrend(b, f, len) },
  { id: 'ichimoku', name: 'Ichimoku Cloud', short: 'Ichimoku', desc: 'Trend, support and resistance at a glance, with a cloud projected ahead', pane: false,
    inputs: [{ k: 'conv', label: 'Conversion', def: 9, min: 1, max: 200, step: 1 }, { k: 'base', label: 'Base', def: 26, min: 1, max: 200, step: 1 }, { k: 'span', label: 'Leading span B', def: 52, min: 1, max: 400, step: 1 }, { k: 'lag', label: 'Lagging span', def: 26, min: 1, max: 200, step: 1 }],
    lines: ['Conversion', 'Base', 'Lagging', 'Lead A', 'Lead B'], colors: ['#2962ff', '#b71c1c', '#43a047', '#a5d6a7', '#ef9a9a'], cloud: [3, 4],
    calc: (b, [cv, bs, sp, lg]) => {
      const n = b.length, off = lg - 1, conv = nan(n), base = nan(n), lag = nan(n), A = nan(n + off), B = nan(n + off);
      for (let i = 0; i < n; i++) {
        if (i >= cv - 1) conv[i] = donch(b, cv, i);
        if (i >= bs - 1) base[i] = donch(b, bs, i);
        if (i + off < n) lag[i] = b[i + off].c;
        if (!isNaN(conv[i]) && !isNaN(base[i])) A[i + off] = (conv[i] + base[i]) / 2;
        if (i >= sp - 1) B[i + off] = donch(b, sp, i);
      }
      return [conv, base, lag, A, B];
    } },
  { id: 'donchian', name: 'Donchian Channels', short: 'DC', desc: 'Highest high and lowest low of the last N candles, with their midline', pane: false,
    inputs: [{ k: 'len', label: 'Length', def: 20, min: 1, max: 500, step: 1 }],
    lines: ['Basis', 'Upper', 'Lower'], colors: ['#ff6d00', '#2962ff', '#2962ff'], fill: [1, 2],
    calc: (b, [len]) => { const hh = highest(b.map(x => x.h), len), ll = lowest(b.map(x => x.l), len); return [hh.map((h, i) => (h + ll[i]) / 2), hh, ll]; } },
  { id: 'keltner', name: 'Keltner Channels', short: 'KC', desc: 'EMA with bands at a multiple of the ATR around it', pane: false,
    inputs: [{ k: 'len', label: 'Length', def: 20, min: 1, max: 500, step: 1 }, { k: 'mult', label: 'Multiplier', def: 2, min: 0.1, max: 10, step: 0.1 }, { k: 'atr', label: 'ATR length', def: 10, min: 1, max: 200, step: 1 }],
    lines: ['Basis', 'Upper', 'Lower'], colors: ['#2962ff', '#2962ff', '#2962ff'], fill: [1, 2],
    calc: (b, [len, mult, al]) => { const m = ema(close(b), len), r = atrOf(b, al); return [m, m.map((v, i) => v + mult * r[i]), m.map((v, i) => v - mult * r[i])]; } },
  { id: 'pivots', name: 'Pivot Points Standard', short: 'Pivots', desc: 'Classic floor-trader pivot, support and resistance levels for each day / week / month', pane: false,
    inputs: [], lines: ['P', 'R1', 'S1', 'R2', 'S2', 'R3', 'S3'], colors: ['#ff9800', '#f23645', '#089981', '#f23645', '#089981', '#f23645', '#089981'], step: true,
    calc: b => {
      const n = b.length, iv = step(b), out: Out = Array.from({ length: 7 }, () => nan(n)); out.mks = [];
      let key = NaN, H = -Infinity, Lo = Infinity, C = NaN, lv: number[] | null = null;
      for (let i = 0; i < n; i++) {
        const k = periodKey(b[i].t, iv);
        if (k !== key) {
          if (!isNaN(key)) { const P = (H + Lo + C) / 3; lv = [P, 2 * P - Lo, 2 * P - H, P + (H - Lo), P - (H - Lo), H + 2 * (P - Lo), Lo - 2 * (H - P)]; }
          key = k; H = -Infinity; Lo = Infinity;
          if (lv) ['P', 'R1', 'S1', 'R2', 'S2', 'R3', 'S3'].forEach((t, j) => out.mks!.push({ i, v: lv![j], up: true, col: j === 0 ? '#ff9800' : j % 2 ? '#f23645' : '#089981', text: t }));
        }
        H = Math.max(H, b[i].h); Lo = Math.min(Lo, b[i].l); C = b[i].c;
        if (lv) lv.forEach((v, j) => out[j][i] = v);
      }
      return out;
    } },
  { id: 'pivotshl', name: 'Pivot Points High Low', short: 'Pivots HL', desc: 'Labels swing highs and lows with their price', pane: false,
    inputs: [{ ...L(10, 'Left bars'), k: 'l' }, { ...L(10, 'Right bars'), k: 'r' }], lines: [], colors: [],
    calc: (b, [l, r]) => { const out: Out = []; out.mks = []; const H = b.map(x => x.h), Lw = b.map(x => x.l);
      for (let i = 0; i < b.length; i++) { if (isPivot(H, i, l, r, false)) out.mks.push({ i, v: H[i], up: true, col: '#089981', text: fmtPx(H[i]) }); if (isPivot(Lw, i, l, r, true)) out.mks.push({ i, v: Lw[i], up: false, col: '#f23645', text: fmtPx(Lw[i]) }); }
      return out; } },
  { id: 'zigzag', name: 'Zig Zag', short: 'ZigZag', desc: 'Joins swing highs and lows, ignoring moves smaller than the deviation', pane: false,
    inputs: [{ k: 'dev', label: 'Deviation %', def: 5, min: 0.1, max: 100, step: 0.1 }, { ...L(10, 'Depth'), k: 'dp' }], lines: [], colors: [],
    calc: (b, [dev, dp]) => { const out: Out = [], z = zigzag(b, dev, dp); out.lns = []; out.mks = [];
      for (let k = 1; k < z.length; k++) { const a = z[k - 1], c = z[k]; out.lns.push({ i1: a.i, v1: a.v, i2: c.i, v2: c.v, col: '#2962ff', w: 2 }); out.mks.push({ i: c.i, v: c.v, up: c.hi, col: '#9598a1', text: `${fmtPx(c.v)} (${((c.v - a.v) / a.v * 100).toFixed(2)}%)` }); }
      return out; } },
  { id: 'autofib', name: 'Auto Fib Retracement', short: 'Auto Fib', desc: 'Fibonacci levels drawn automatically on the latest swing', pane: false,
    inputs: [{ k: 'mult', label: 'Deviation', def: 3, min: 0.1, max: 20, step: 0.1 }, { ...L(10, 'Depth'), k: 'dp' }], lines: [], colors: [],
    calc: (b, [mult, dp]) => { const out: Out = []; out.lns = []; const n = b.length; if (n < 20) return out;
      const atr = atrOf(b, 10), dev = mult * (atr[n - 1] / b[n - 1].c) * 100, z = zigzag(b, dev, dp); if (z.length < 3) return out;
      const a = z[z.length - 3], c = z[z.length - 2], end = n - 1 + 15;
      for (const [f, col] of FIB) { const v = c.v + (a.v - c.v) * f; out.lns.push({ i1: a.i, v1: v, i2: end, v2: v, col, w: 1, label: `${f} (${fmtPx(v)})` }); }
      out.lns.push({ i1: a.i, v1: a.v, i2: c.i, v2: c.v, col: 'rgba(149,152,161,.6)', w: 1 });
      return out; } },
  { id: 'fractal', name: 'Williams Fractal', short: 'Fractals', desc: 'Marks local tops (▲) and bottoms (▼) — a high/low with lower highs/higher lows on both sides', pane: false,
    inputs: [{ ...L(2, 'Periods'), k: 'p' }], lines: [], colors: [],
    calc: (b, [p]) => { const out: Out = []; out.mks = []; const H = b.map(x => x.h), Lw = b.map(x => x.l);
      for (let i = p; i < b.length - p; i++) { if (isPivot(H, i, p, p, false)) out.mks.push({ i, v: H[i], up: true, col: '#009688' }); if (isPivot(Lw, i, p, p, true)) out.mks.push({ i, v: Lw[i], up: false, col: '#f44336' }); }
      return out; } },
  { id: 'alligator', name: 'Williams Alligator', short: 'Alligator', desc: 'Three shifted averages: jaws, teeth and lips — tangled means no trend', pane: false,
    inputs: [{ ...L(13, 'Jaw'), k: 'j' }, { ...L(8, 'Teeth'), k: 't' }, { ...L(5, 'Lips'), k: 'l' }], lines: ['Jaw', 'Teeth', 'Lips'], colors: ['#2962ff', '#e91e63', '#66bb6a'],
    calc: (b, [j, t, l]) => { const m = hl2(b); return [shift(rma(m, j), 8), shift(rma(m, t), 5), shift(rma(m, l), 3)]; } },
  { id: 'chandelier', name: 'Chandelier Exit', short: 'CE', desc: 'ATR trailing stop hung from the highest close (long) or lowest close (short)', pane: false,
    inputs: [{ ...L(22, 'ATR period'), k: 'p' }, { k: 'm', label: 'ATR multiplier', def: 3, min: 0.1, max: 20, step: 0.1 }], lines: ['Long stop', 'Short stop'], colors: ['#089981', '#f23645'],
    calc: (b, [p, m]) => { const a = atrOf(b, p), c = close(b), hh = highest(c, p), ll = lowest(c, p); return flipStops(b, hh.map((v, i) => v - m * a[i]), ll.map((v, i) => v + m * a[i])); } },
  { id: 'volstop', name: 'Volatility Stop', short: 'VStop', desc: 'Stop placed a multiple of ATR away from the price, flips when price crosses it', pane: false,
    inputs: [L(20), { k: 'm', label: 'Multiplier', def: 2, min: 0.1, max: 20, step: 0.1 }], lines: ['Up trend', 'Down trend'], colors: ['#089981', '#f23645'],
    calc: (b, [len, m]) => {
      const a = atrOf(b, len), n = b.length, up = nan(n), dn = nan(n); let mx = NaN, mn = NaN, stop = NaN, upT = true;
      for (let i = 0; i < n; i++) {
        const src = b[i].c; if (isNaN(a[i])) continue; const am = a[i] * m;
        if (isNaN(stop)) { mx = src; mn = src; stop = src - am; }
        mx = Math.max(mx, src); mn = Math.min(mn, src);
        stop = upT ? Math.max(stop, mx - am) : Math.min(stop, mn + am);
        const nu = src - stop >= 0; if (nu !== upT) { mx = src; mn = src; stop = nu ? mx - am : mn + am; } upT = nu;
        if (upT) up[i] = stop; else dn[i] = stop;
      }
      return [up, dn];
    } },
  { id: 'lrc', name: 'Linear Regression Channel', short: 'LR Channel', desc: 'Best-fit line through the last N candles with deviation bands', pane: false,
    inputs: [{ ...L(100, 'Count'), k: 'c' }, { k: 'd', label: 'Deviation', def: 2, min: 0.1, max: 10, step: 0.1 }], lines: ['Base', 'Upper', 'Lower'], colors: ['#f23645', '#2962ff', '#2962ff'], fill: [1, 2],
    calc: (b, [cnt, dv]) => {
      const n = b.length, o = [nan(n), nan(n), nan(n)], len = Math.min(cnt, n); if (len < 2) return o;
      let sx = 0, sy = 0, sxy = 0, sxx = 0; for (let k = 0; k < len; k++) { const y = b[n - len + k].c; sx += k; sy += y; sxy += k * y; sxx += k * k; }
      const sl = (len * sxy - sx * sy) / (len * sxx - sx * sx), ic = (sy - sl * sx) / len; let e = 0;
      for (let k = 0; k < len; k++) e += (b[n - len + k].c - (ic + sl * k)) ** 2; const sd = Math.sqrt(e / len);
      for (let k = 0; k < len; k++) { const v = ic + sl * k; o[0][n - len + k] = v; o[1][n - len + k] = v + dv * sd; o[2][n - len + k] = v - dv * sd; }
      return o;
    } },
  { id: 'median', name: 'Median', short: 'Median', desc: 'Median of the candle midpoints with ATR bands', pane: false,
    inputs: [{ ...L(3, 'Median length'), k: 'm' }, { ...L(14, 'ATR length'), k: 'a' }, { k: 'x', label: 'ATR multiplier', def: 2, min: 0.1, max: 20, step: 0.1 }], lines: ['Median', 'Upper', 'Lower'], colors: ['#ff6d00', '#2962ff', '#2962ff'], fill: [1, 2],
    calc: (b, [ml, al, x]) => { const m = hl2(b), n = b.length, md = nan(n), a = atrOf(b, al); for (let i = ml - 1; i < n; i++) { const w = m.slice(i - ml + 1, i + 1).sort((p, q) => p - q); md[i] = ml % 2 ? w[(ml - 1) / 2] : (w[ml / 2 - 1] + w[ml / 2]) / 2; } return [md, md.map((v, i) => v + x * a[i]), md.map((v, i) => v - x * a[i])]; } },
  { id: 'chandekroll', name: 'Chande Kroll Stop', short: 'CKS', desc: 'Two ATR stops: one for longs, one for shorts', pane: false,
    inputs: [{ ...L(10, 'P'), k: 'p' }, { k: 'x', label: 'X', def: 1, min: 0.1, max: 20, step: 0.1 }, { ...L(9, 'Q'), k: 'q' }], lines: ['Stop long', 'Stop short'], colors: ['#2962ff', '#ff6d00'],
    calc: (b, [p, x, q]) => { const a = atrOf(b, p), fh = highest(b.map(z => z.h), p).map((v, i) => v - x * a[i]), fl = lowest(b.map(z => z.l), p).map((v, i) => v + x * a[i]); return [lowest(fl, q), highest(fh, q)]; } },
  { id: 'twap', name: 'Time Weighted Average Price', short: 'TWAP', desc: 'Plain average of each candle’s price since the day began', pane: false,
    inputs: [], lines: ['TWAP'], colors: ['#f23645'],
    calc: b => { const o = nan(b.length); let day = -1, s2 = 0, c = 0; b.forEach((x, i) => { const d = Math.floor(x.t / 864e5); if (d !== day) { day = d; s2 = 0; c = 0; } s2 += (x.o + x.h + x.l + x.c) / 4; c++; o[i] = s2 / c; }); return [o]; } },
  { id: 'vwap', name: 'VWAP', short: 'VWAP', desc: 'Volume-weighted average price, resets every day (UTC)', pane: false,
    inputs: [], lines: ['VWAP'], colors: ['#2196f3'],
    calc: b => { const o = nan(b.length); let day = -1, pv = 0, vv = 0; b.forEach((x, i) => { const d = Math.floor(x.t / 864e5); if (d !== day) { day = d; pv = 0; vv = 0; } const tp = (x.h + x.l + x.c) / 3; pv += tp * x.v; vv += x.v; o[i] = vv ? pv / vv : tp; }); return [o]; } },
  { id: 'vpvr', name: 'Volume Profile (visible range)', short: 'VP', desc: 'How much traded at each price on the screen — the longest bar (POC) and the 70% value area show real support and resistance', pane: false, vp: true, hideInputs: true,
    inputs: [{ k: 'rows', label: 'Rows', def: 40, min: 10, max: 150, step: 1 }, { k: 'w', label: 'Width %', def: 30, min: 10, max: 80, step: 5 }, { k: 'va', label: 'Value area %', def: 70, min: 50, max: 95, step: 5 }],
    lines: ['Up volume', 'Down volume', 'Point of control'], colors: ['#26a69a', '#ef5350', '#ffb300'],
    calc: () => [] },
  { id: 'volume', name: 'Volume', short: 'Vol', desc: 'Traded volume per candle with its moving average', pane: true,
    inputs: [{ k: 'len', label: 'MA length', def: 20, min: 1, max: 500, step: 1 }], lines: ['Volume', 'Volume MA'], colors: ['#26a69a', '#2962ff'], bars: 0,
    calc: (b, [len]) => { const v = Float64Array.from(b, x => x.v); return [v, sma(v, len)]; } },
  { id: 'mfi', name: 'Money Flow Index', short: 'MFI', desc: 'RSI that also weighs volume: above 80 overbought, below 20 oversold', pane: true,
    inputs: [{ k: 'len', label: 'Length', def: 14, min: 1, max: 200, step: 1 }], lines: ['MF'], colors: ['#7e57c2'], levels: [80, 20], fixed: [0, 100], decimals: 2,
    calc: (b, [len]) => [mfiOf(b, len)] },
  { id: 'rsidiv', name: 'RSI Divergence Indicator', short: 'RSI Div', desc: 'RSI that marks bullish and bearish divergences with price', pane: true,
    inputs: [{ k: 'len', label: 'RSI length', def: 14, min: 2, max: 200, step: 1 }, { k: 'lbr', label: 'Pivot right', def: 5, min: 1, max: 50, step: 1 }, { k: 'lbl', label: 'Pivot left', def: 5, min: 1, max: 50, step: 1 },
      { k: 'rmax', label: 'Max range', def: 60, min: 2, max: 500, step: 1 }, { k: 'rmin', label: 'Min range', def: 5, min: 1, max: 500, step: 1 }, { k: 'hid', label: 'Hidden (0/1)', def: 0, min: 0, max: 1, step: 1 }],
    lines: ['RSI'], colors: ['#7e57c2'], levels: [70, 50, 30], fixed: [0, 100], decimals: 2,
    calc: (b, [len, lbr, lbl, rmax, rmin, hid]) => { const r = rsiOf(close(b), len), out: Out = [r]; out.segs = divergences(b, r, lbl, lbr, rmin, rmax, hid >= 1); return out; } },
  { id: 'stoch', name: 'Stochastic', short: 'Stoch', desc: 'Where the close sits in the recent high–low range: above 80 overbought, below 20 oversold', pane: true,
    inputs: [{ k: 'k', label: '%K length', def: 14, min: 1, max: 200, step: 1 }, { k: 'ks', label: '%K smoothing', def: 1, min: 1, max: 50, step: 1 }, { k: 'd', label: '%D smoothing', def: 3, min: 1, max: 50, step: 1 }],
    lines: ['%K', '%D'], colors: ['#2962ff', '#ff6d00'], levels: [80, 50, 20], fixed: [0, 100], decimals: 2,
    calc: (b, [k, ks, d]) => {
      const hh = highest(b.map(x => x.h), k), ll = lowest(b.map(x => x.l), k), n = b.length, st = nan(n);
      for (let i = 0; i < n; i++) if (!isNaN(hh[i])) st[i] = hh[i] === ll[i] ? 0 : 100 * (b[i].c - ll[i]) / (hh[i] - ll[i]);
      const kk = sma(st, ks); return [kk, sma(kk, d)];
    } },
  { id: 'dmi', name: 'Directional Movement Index', short: 'DMI', desc: '+DI vs −DI shows who controls the trend, ADX how strong it is', pane: true,
    inputs: [{ k: 'adx', label: 'ADX smoothing', def: 14, min: 1, max: 200, step: 1 }, { k: 'di', label: 'DI length', def: 14, min: 1, max: 200, step: 1 }],
    lines: ['ADX', '+DI', '−DI'], colors: ['#f50057', '#2962ff', '#ff6d00'], decimals: 2,
    calc: (b, [a, di]) => { const r = dmi(b, di, a); return [r.adx, r.p, r.m]; } },
  { id: 'adx', name: 'Average Directional Index', short: 'ADX', desc: 'Trend strength only: above 25 trending, below 20 ranging', pane: true,
    inputs: [{ k: 'adx', label: 'ADX smoothing', def: 14, min: 1, max: 200, step: 1 }, { k: 'di', label: 'DI length', def: 14, min: 1, max: 200, step: 1 }],
    lines: ['ADX'], colors: ['#ff5252'], decimals: 2,
    calc: (b, [a, di]) => [dmi(b, di, a).adx] },
  { id: 'cci', name: 'Commodity Channel Index', short: 'CCI', desc: 'Distance of price from its average: above +100 strong, below −100 weak', pane: true,
    inputs: [{ k: 'len', label: 'Length', def: 20, min: 1, max: 500, step: 1 }], lines: ['CCI'], colors: ['#2962ff'], levels: [100, 0, -100], decimals: 2,
    calc: (b, [len]) => {
      const tp = b.map(x => (x.h + x.l + x.c) / 3), m = sma(tp, len), n = b.length, o = nan(n);
      for (let i = len - 1; i < n; i++) { if (isNaN(m[i])) continue; let d = 0; for (let j = i - len + 1; j <= i; j++) d += Math.abs(tp[j] - m[i]); d /= len; o[i] = d === 0 ? 0 : (tp[i] - m[i]) / (0.015 * d); }
      return [o];
    } },
  { id: 'willr', name: 'Williams Percent Range (%R)', short: '%R', desc: 'Close vs recent high: above −20 overbought, below −80 oversold', pane: true,
    inputs: [{ k: 'len', label: 'Length', def: 14, min: 1, max: 500, step: 1 }], lines: ['%R'], colors: ['#7e57c2'], levels: [-20, -50, -80], fixed: [-100, 0], decimals: 2,
    calc: (b, [len]) => { const hh = highest(b.map(x => x.h), len), ll = lowest(b.map(x => x.l), len); return [hh.map((h, i) => isNaN(h) ? NaN : h === ll[i] ? 0 : 100 * (b[i].c - h) / (h - ll[i]))]; } },
  { id: 'cmf', name: 'Chaikin Money Flow', short: 'CMF', desc: 'Buying vs selling pressure over N candles (above 0 buyers lead)', pane: true,
    inputs: [L(20)], lines: ['CMF'], colors: ['#43a047'], levels: zero, decimals: 3,
    calc: (b, [len]) => { const a = sum(b.map(mfv), len), v = sum(b.map(x => x.v), len); return [a.map((x, i) => v[i] ? x / v[i] : isNaN(v[i]) ? NaN : 0)]; } },
  { id: 'chaikinosc', name: 'Chaikin Oscillator', short: 'Chaikin Osc', desc: 'Momentum of the accumulation/distribution line', pane: true,
    inputs: [{ ...L(3, 'Fast'), k: 'f' }, { ...L(10, 'Slow'), k: 's' }], lines: ['Chaikin Osc'], colors: ['#ec407a'], levels: zero,
    calc: (b, [f, sl]) => { const ad = cumul(b.map(mfv)), a = ema(ad, f), z = ema(ad, sl); return [a.map((v, i) => v - z[i])]; } },
  { id: 'accdist', name: 'Accumulation/Distribution', short: 'Accum/Dist', desc: 'Running total of volume weighted by where each candle closes', pane: true,
    inputs: [], lines: ['Accum/Dist'], colors: ['#999915'], calc: b => [cumul(b.map(mfv))] },
  { id: 'cvd', name: 'Cumulative Volume Delta', short: 'CVD', desc: 'Running buy-minus-sell volume, reset each day (estimated from each candle)', pane: true,
    inputs: [], lines: ['CVD'], colors: ['#2962ff'],
    calc: b => { const o = new Float64Array(b.length); const daily = b.length > 1 && b[1].t - b[0].t < 864e5; let day = -1, t = 0; b.forEach((x, i) => { const d = Math.floor(x.t / 864e5); if (daily && d !== day) { day = d; t = 0; } t += mfv(x); o[i] = t; }); return [o]; } },
  { id: 'vdelta', name: 'Volume Delta', short: 'Vol Δ', desc: 'Buy minus sell volume of each candle (estimated from the candle)', pane: true,
    inputs: [], lines: ['Delta'], colors: ['#26a69a'], bars: 0, barsBy: 'sign', levels: zero, calc: b => [Float64Array.from(b, mfv)] },
  { id: 'pvt', name: 'Price Volume Trend', short: 'PVT', desc: 'Running volume scaled by each candle’s percent change', pane: true,
    inputs: [], lines: ['PVT'], colors: ['#2962ff'], calc: b => [cumul(b.map((x, i) => i ? x.v * (x.c - b[i - 1].c) / b[i - 1].c : 0))] },
  { id: 'klinger', name: 'Klinger Oscillator', short: 'KVO', desc: 'Long-term money flow with a signal line', pane: true,
    inputs: [{ ...L(34, 'Fast'), k: 'f' }, { ...L(55, 'Slow'), k: 's' }, { ...L(13, 'Signal'), k: 'g' }], lines: ['KVO', 'Signal'], colors: ['#2962ff', '#43a047'], levels: zero,
    calc: (b, [f, sl, g]) => { const t = hlc3(b), sv = b.map((x, i) => i && t[i] - t[i - 1] < 0 ? -x.v : x.v), es = ema(sv, sl), k = ema(sv, f).map((v, i) => v - es[i]); return [k, ema(k, g)]; } },
  { id: 'eom', name: 'Ease of Movement', short: 'EOM', desc: 'How easily price moves per unit of volume', pane: true,
    inputs: [L(14), { k: 'div', label: 'Divisor', def: 10000, min: 1, max: 1e9, step: 1 }], lines: ['EOM'], colors: ['#43a047'], levels: zero,
    calc: (b, [len, dv]) => { const m = hl2(b); return [sma(b.map((x, i) => i && x.v ? dv * (m[i] - m[i - 1]) * (x.h - x.l) / x.v : NaN), len)]; } },
  { id: 'efi', name: "Elder's Force Index", short: 'EFI', desc: 'Price change × volume, smoothed — the force behind a move', pane: true,
    inputs: [L(13)], lines: ['EFI'], colors: ['#f44336'], levels: zero, calc: (b, [len]) => [ema(b.map((x, i) => i ? (x.c - b[i - 1].c) * x.v : NaN), len)] },
  { id: 'mom', name: 'Momentum', short: 'Mom', desc: 'Close minus the close N candles ago', pane: true,
    inputs: [L(10)], lines: ['Mom'], colors: ['#2962ff'], levels: zero, calc: (b, [len]) => [diff(close(b), len)] },
  { id: 'roc', name: 'Rate Of Change', short: 'ROC', desc: 'Percent change versus N candles ago', pane: true,
    inputs: [L(9)], lines: ['ROC'], colors: ['#2962ff'], levels: zero, decimals: 2, calc: (b, [len]) => [rocOf(close(b), len)] },
  { id: 'trix', name: 'TRIX', short: 'TRIX', desc: 'Rate of change of a triple-smoothed EMA — filters out noise', pane: true,
    inputs: [L(18)], lines: ['TRIX'], colors: ['#f44336'], levels: zero, decimals: 3,
    calc: (b, [len]) => { const e = ema(ema(ema(b.map(x => Math.log(x.c)), len), len), len); return [diff(e).map(v => v * 10000)]; } },
  { id: 'tsi', name: 'True Strength Index', short: 'TSI', desc: 'Double-smoothed momentum with a signal line', pane: true,
    inputs: [{ ...L(25, 'Long'), k: 'l' }, { ...L(13, 'Short'), k: 's' }, { ...L(13, 'Signal'), k: 'g' }], lines: ['TSI', 'Signal'], colors: ['#2962ff', '#e91e63'], levels: zero, decimals: 2,
    calc: (b, [l, sh, g]) => { const t = tsiOf(close(b), sh, l).map(v => v * 100); return [t, ema(t, g)]; } },
  { id: 'ao', name: 'Awesome Oscillator', short: 'AO', desc: 'Fast minus slow average of the candle midpoints, as columns', pane: true,
    inputs: [], lines: ['AO'], colors: ['#26a69a'], bars: 0, barsBy: 'rise', levels: zero,
    calc: b => { const m = hl2(b), a = sma(m, 5), z = sma(m, 34); return [a.map((v, i) => v - z[i])]; } },
  { id: 'uo', name: 'Ultimate Oscillator', short: 'UO', desc: 'Buying pressure averaged over three time spans', pane: true,
    inputs: [{ ...L(7, 'Fast'), k: 'f' }, { ...L(14, 'Middle'), k: 'm' }, { ...L(28, 'Slow'), k: 's' }], lines: ['UO'], colors: ['#f44336'], decimals: 2,
    calc: (b, [f, m, sl]) => {
      const bp = b.map((x, i) => x.c - Math.min(x.l, i ? b[i - 1].c : x.l)), tr = b.map((x, i) => Math.max(x.h, i ? b[i - 1].c : x.h) - Math.min(x.l, i ? b[i - 1].c : x.l));
      const av = (k: number) => { const a = sum(bp, k), t = sum(tr, k); return a.map((v, i) => t[i] ? v / t[i] : isNaN(t[i]) ? NaN : 0); };
      const a1 = av(f), a2 = av(m), a3 = av(sl); return [a1.map((v, i) => 100 * (4 * v + 2 * a2[i] + a3[i]) / 7)];
    } },
  { id: 'aroon', name: 'Aroon', short: 'Aroon', desc: 'How long since the highest high and lowest low — trend age', pane: true,
    inputs: [L(14)], lines: ['Up', 'Down'], colors: ['#fb8c00', '#2962ff'], fixed: [0, 100], decimals: 2,
    calc: (b, [len]) => {
      const n = b.length, up = nan(n), dn = nan(n);
      for (let i = len; i < n; i++) { let hi = i - len, lo = i - len; for (let j = i - len; j <= i; j++) { if (b[j].h >= b[hi].h) hi = j; if (b[j].l <= b[lo].l) lo = j; } up[i] = 100 * (len - (i - hi)) / len; dn[i] = 100 * (len - (i - lo)) / len; }
      return [up, dn];
    } },
  { id: 'vortex', name: 'Vortex Indicator', short: 'VI', desc: 'Upward vs downward price movement; crossings flag new trends', pane: true,
    inputs: [L(14)], lines: ['VI +', 'VI −'], colors: ['#2962ff', '#e91e63'], decimals: 3,
    calc: (b, [len]) => {
      const vp = b.map((x, i) => i ? Math.abs(x.h - b[i - 1].l) : NaN), vm = b.map((x, i) => i ? Math.abs(x.l - b[i - 1].h) : NaN);
      const tr = b.map((x, i) => i ? Math.max(x.h - x.l, Math.abs(x.h - b[i - 1].c), Math.abs(x.l - b[i - 1].c)) : NaN);
      const sp = sum(vp, len), sm = sum(vm, len), st = sum(tr, len); return [sp.map((v, i) => v / st[i]), sm.map((v, i) => v / st[i])];
    } },
  { id: 'fisher', name: 'Fisher Transform', short: 'Fisher', desc: 'Turns price into sharp turning points', pane: true,
    inputs: [L(9)], lines: ['Fisher', 'Trigger'], colors: ['#2962ff', '#ff6d00'], levels: [1.5, 0.75, 0, -0.75, -1.5], decimals: 2,
    calc: (b, [len]) => {
      const m = hl2(b), hh = highest(m, len), ll = lowest(m, len), n = b.length, f = nan(n), t = nan(n); let val = 0, fi = 0;
      for (let i = len - 1; i < n; i++) {
        const r = hh[i] === ll[i] ? 0 : (m[i] - ll[i]) / (hh[i] - ll[i]) - 0.5;
        val = Math.max(-0.999, Math.min(0.999, 0.66 * r + 0.67 * val));
        t[i] = fi; fi = 0.5 * Math.log((1 + val) / (1 - val)) + 0.5 * fi; f[i] = fi;
      }
      return [f, t];
    } },
  { id: 'coppock', name: 'Coppock Curve', short: 'Coppock', desc: 'Long-term momentum — turns up from below 0 mark big bottoms', pane: true,
    inputs: [{ ...L(10, 'WMA length'), k: 'w' }, { ...L(14, 'Long ROC'), k: 'l' }, { ...L(11, 'Short ROC'), k: 's' }], lines: ['Coppock'], colors: ['#2962ff'], levels: zero, decimals: 2,
    calc: (b, [w, l, sh]) => { const c = close(b), a = rocOf(c, l), z = rocOf(c, sh); return [wma(a.map((v, i) => v + z[i]), w)]; } },
  { id: 'kst', name: 'Know Sure Thing', short: 'KST', desc: 'Four rates of change blended into one momentum line', pane: true,
    inputs: [{ ...L(10, 'ROC 1'), k: 'r1' }, { ...L(15, 'ROC 2'), k: 'r2' }, { ...L(20, 'ROC 3'), k: 'r3' }, { ...L(30, 'ROC 4'), k: 'r4' }, { ...L(10, 'SMA 1'), k: 's1' }, { ...L(10, 'SMA 2'), k: 's2' }, { ...L(10, 'SMA 3'), k: 's3' }, { ...L(15, 'SMA 4'), k: 's4' }, { ...L(9, 'Signal'), k: 'g' }],
    lines: ['KST', 'Signal'], colors: ['#009688', '#f44336'], levels: zero, decimals: 2,
    calc: (b, [r1, r2, r3, r4, s1, s2, s3, s4, g]) => { const c = close(b), a = sma(rocOf(c, r1), s1), bb = sma(rocOf(c, r2), s2), cc = sma(rocOf(c, r3), s3), dd = sma(rocOf(c, r4), s4); const k = a.map((v, i) => v + 2 * bb[i] + 3 * cc[i] + 4 * dd[i]); return [k, sma(k, g)]; } },
  { id: 'smiei', name: 'SMI Ergodic Indicator', short: 'SMII', desc: 'TSI-based momentum with a signal line', pane: true,
    inputs: [{ ...L(5, 'Short'), k: 's' }, { ...L(20, 'Long'), k: 'l' }, { ...L(5, 'Signal'), k: 'g' }], lines: ['SMI', 'Signal'], colors: ['#2962ff', '#ff6d00'], levels: zero, decimals: 4,
    calc: (b, [sh, l, g]) => { const e = tsiOf(close(b), sh, l); return [e, ema(e, g)]; } },
  { id: 'smieo', name: 'SMI Ergodic Oscillator', short: 'SMIO', desc: 'SMI minus its signal line, as columns', pane: true,
    inputs: [{ ...L(5, 'Short'), k: 's' }, { ...L(20, 'Long'), k: 'l' }, { ...L(5, 'Signal'), k: 'g' }], lines: ['SMIO'], colors: ['#26a69a'], bars: 0, barsBy: 'sign', levels: zero, decimals: 4,
    calc: (b, [sh, l, g]) => { const e = tsiOf(close(b), sh, l), sg = ema(e, g); return [e.map((v, i) => v - sg[i])]; } },
  { id: 'crsi', name: 'Connors RSI', short: 'CRSI', desc: 'Short RSI + streak RSI + percent rank — catches short-term extremes', pane: true,
    inputs: [{ ...L(3, 'RSI length'), k: 'r' }, { ...L(2, 'Up/down length'), k: 'u' }, { ...L(100, 'ROC length'), k: 'p' }], lines: ['CRSI'], colors: ['#2962ff'], levels: [70, 30], fixed: [0, 100], decimals: 2,
    calc: (b, [r, u, pl]) => {
      const c = close(b), n = c.length, st = new Float64Array(n), pr = nan(n), ch = diff(c);
      for (let i = 1; i < n; i++) st[i] = c[i] === c[i - 1] ? 0 : c[i] > c[i - 1] ? (st[i - 1] <= 0 ? 1 : st[i - 1] + 1) : (st[i - 1] >= 0 ? -1 : st[i - 1] - 1);
      for (let i = pl + 1; i < n; i++) { let k = 0; for (let j = i - pl; j < i; j++) if (ch[j] <= ch[i]) k++; pr[i] = 100 * k / pl; }
      const a = rsiOf(c, r), z = rsiOf(st, u); return [a.map((v, i) => (v + z[i] + pr[i]) / 3)];
    } },
  { id: 'bbpb', name: 'Bollinger Bands %b', short: '%b', desc: 'Where price sits inside the Bollinger Bands (1 = upper, 0 = lower)', pane: true,
    inputs: [L(20), { k: 'm', label: 'StdDev', def: 2, min: 0.1, max: 10, step: 0.1 }], lines: ['%b'], colors: ['#22ab94'], levels: [1, 0.5, 0], decimals: 2,
    calc: (b, [len, m]) => { const c = close(b), mid = sma(c, len), sd = stdev(c, mid, len); return [Float64Array.from(c, (v, i) => sd[i] ? (v - (mid[i] - m * sd[i])) / (2 * m * sd[i]) : NaN)]; } },
  { id: 'bbw', name: 'Bollinger BandWidth', short: 'BBW', desc: 'Width of the Bollinger Bands — low values come before big moves', pane: true,
    inputs: [L(20), { k: 'm', label: 'StdDev', def: 2, min: 0.1, max: 10, step: 0.1 }], lines: ['BBW'], colors: ['#2962ff'], decimals: 2,
    calc: (b, [len, m]) => { const c = close(b), mid = sma(c, len), sd = stdev(c, mid, len); return [mid.map((v, i) => 100 * 2 * m * sd[i] / v)]; } },
  { id: 'bbtrend', name: 'BBTrend', short: 'BBTrend', desc: 'Compares a short and a long Bollinger Band to show trend direction and strength', pane: true,
    inputs: [{ ...L(20, 'Short'), k: 's' }, { ...L(50, 'Long'), k: 'l' }, { k: 'm', label: 'StdDev', def: 2, min: 0.1, max: 10, step: 0.1 }], lines: ['BBTrend'], colors: ['#26a69a'], bars: 0, barsBy: 'sign', levels: zero, decimals: 2,
    calc: (b, [sh, lg, m]) => { const c = close(b), sm = sma(c, sh), ss = stdev(c, sm, sh), lm = sma(c, lg), ls = stdev(c, lm, lg);
      return [sm.map((v, i) => (Math.abs((v - m * ss[i]) - (lm[i] - m * ls[i])) - Math.abs((v + m * ss[i]) - (lm[i] + m * ls[i]))) / v * 100)]; } },
  { id: 'bbp', name: 'Bull Bear Power', short: 'BBP', desc: 'High and low compared with a 13 EMA — who is stronger, bulls or bears', pane: true,
    inputs: [L(13)], lines: ['BBP'], colors: ['#26a69a'], bars: 0, barsBy: 'sign', levels: zero,
    calc: (b, [len]) => { const e = ema(close(b), len); return [Float64Array.from(b, (x, i) => x.h - e[i] + x.l - e[i])]; } },
  { id: 'cmo', name: 'Chande Momentum Oscillator', short: 'ChandeMO', desc: 'Up moves minus down moves, scaled −100…100', pane: true,
    inputs: [L(9)], lines: ['ChandeMO'], colors: ['#2962ff'], levels: [50, 0, -50], decimals: 2,
    calc: (b, [len]) => { const d = diff(close(b)), u = sum(d.map(v => v > 0 ? v : 0), len), dn = sum(d.map(v => v < 0 ? -v : 0), len); return [u.map((v, i) => v + dn[i] ? 100 * (v - dn[i]) / (v + dn[i]) : isNaN(v + dn[i]) ? NaN : 0)]; } },
  { id: 'chop', name: 'Choppiness Index', short: 'CHOP', desc: 'High = sideways chop, low = strong trend', pane: true,
    inputs: [L(14)], lines: ['CHOP'], colors: ['#2962ff'], levels: [61.8, 50, 38.2], decimals: 2,
    calc: (b, [len]) => { const tr = sum(atrOf(b, 1), len), hh = highest(b.map(x => x.h), len), ll = lowest(b.map(x => x.l), len); return [tr.map((v, i) => 100 * Math.log10(v / (hh[i] - ll[i])) / Math.log10(len))]; } },
  { id: 'dpo', name: 'Detrended Price Oscillator', short: 'DPO', desc: 'Price with the trend removed, to show cycles', pane: true,
    inputs: [L(21)], lines: ['DPO'], colors: ['#43a047'], levels: zero,
    calc: (b, [len]) => { const c = close(b), m = sma(c, len), bk = Math.floor(len / 2) + 1; return [Float64Array.from(c, (v, i) => i >= bk ? v - m[i - bk] : NaN)]; } },
  { id: 'hv', name: 'Historical Volatility', short: 'HV', desc: 'Annualised standard deviation of returns, in %', pane: true,
    inputs: [L(10)], lines: ['HV'], colors: ['#2962ff'], decimals: 2,
    calc: (b, [len]) => { const r = b.map((x, i) => i ? Math.log(x.c / b[i - 1].c) : NaN), iv = step(b), per = iv <= 864e5 ? 1 : 7; return [stdevS(r, len).map(v => 100 * v * Math.sqrt(365 / per))]; } },
  { id: 'massi', name: 'Mass Index', short: 'Mass', desc: 'Range expansion — a bulge above 27 then back below 26.5 hints at a reversal', pane: true,
    inputs: [L(10)], lines: ['Mass'], colors: ['#2962ff'], decimals: 2,
    calc: (b, [len]) => { const sp = b.map(x => x.h - x.l), e1 = ema(sp, 9), e2 = ema(e1, 9); return [sum(e1.map((v, i) => v / e2[i]), len)]; } },
  { id: 'netvol', name: 'Net Volume', short: 'Net Vol', desc: 'Volume counted positive on up closes and negative on down closes', pane: true,
    inputs: [], lines: ['Net Vol'], colors: ['#2962ff'], levels: zero, calc: b => [Float64Array.from(b, (x, i) => i ? Math.sign(x.c - b[i - 1].c) * x.v : NaN)] },
  { id: 'pvo', name: 'Percentage Volume Oscillator', short: 'PVO', desc: 'MACD for volume: fast vs slow volume average, in %', pane: true,
    inputs: [{ ...L(12, 'Fast'), k: 'f' }, { ...L(26, 'Slow'), k: 's' }, { ...L(9, 'Signal'), k: 'g' }], lines: ['Histogram', 'PVO', 'Signal'], colors: ['#26a69a', '#2962ff', '#ff6d00'], hist: 0, levels: zero, decimals: 2,
    calc: (b, [f, sl, g]) => { const v = b.map(x => x.v), a = ema(v, f), z = ema(v, sl), p2 = a.map((x, i) => (x - z[i]) / z[i] * 100), sg = ema(p2, g); return [p2.map((x, i) => x - sg[i]), p2, sg]; } },
  { id: 'po', name: 'Price Oscillator', short: 'PO', desc: 'Fast vs slow average of price, in %', pane: true,
    inputs: [{ ...L(10, 'Short'), k: 's' }, { ...L(21, 'Long'), k: 'l' }, { k: 'e', label: 'Exponential (0/1)', def: 0, min: 0, max: 1, step: 1 }], lines: ['PO'], colors: ['#089981'], levels: zero, decimals: 2,
    calc: (b, [sh, lg, e]) => { const c = close(b), f = e >= 1 ? ema : sma, a = f(c, sh), z = f(c, lg); return [a.map((v, i) => (v - z[i]) / z[i] * 100)]; } },
  { id: 'pmo', name: 'Price Momentum Oscillator', short: 'PMO', desc: 'DecisionPoint’s double-smoothed rate of change with a signal line', pane: true,
    inputs: [{ ...L(35, 'First smoothing'), k: 'a' }, { ...L(20, 'Second smoothing'), k: 'z' }, { ...L(10, 'Signal'), k: 'g' }], lines: ['PMO', 'Signal'], colors: ['#2962ff', '#ff6d00'], levels: zero, decimals: 3,
    calc: (b, [a, z, g]) => { const csf = (src: ArrayLike<number>, len: number) => { const o = nan(src.length); let sm = NaN; for (let i = 0; i < src.length; i++) { const v = src[i]; if (isNaN(v)) continue; sm = isNaN(sm) ? v : (v - sm) * (2 / len) + sm; o[i] = sm; } return o; };
      const pm = csf(csf(rocOf(close(b), 1), a).map(v => v * 10), z); return [pm, ema(pm, g)]; } },
  { id: 'rvgi', name: 'Relative Vigor Index', short: 'RVGI', desc: 'Close vs open compared with the range — conviction of the move', pane: true,
    inputs: [L(10)], lines: ['RVGI', 'Signal'], colors: ['#008f00', '#ff0000'], levels: zero, decimals: 4,
    calc: (b, [len]) => { const nu = sum(swma(b.map(x => x.c - x.o)), len), de = sum(swma(b.map(x => x.h - x.l)), len), r = nu.map((v, i) => de[i] ? v / de[i] : NaN); return [r, swma(r)]; } },
  { id: 'rvi', name: 'Relative Volatility Index', short: 'RVI', desc: 'RSI built on volatility instead of price change', pane: true,
    inputs: [{ ...L(10, 'StdDev length'), k: 's' }, { ...L(14, 'Smoothing'), k: 'l' }], lines: ['RVI'], colors: ['#7e57c2'], levels: [80, 50, 20], fixed: [0, 100], decimals: 2,
    calc: (b, [sl, l]) => { const c = close(b), sd = stdevS(c, sl), up = ema(c.map((v, i) => i && v - c[i - 1] > 0 ? sd[i] : 0), l), dn = ema(c.map((v, i) => i && v - c[i - 1] <= 0 ? sd[i] : 0), l); return [up.map((v, i) => v + dn[i] ? 100 * v / (v + dn[i]) : NaN)]; } },
  { id: 'smi', name: 'Stochastic Momentum Index', short: 'SMI', desc: 'Close vs the middle of the recent range, smoothed: above 40 overbought, below −40 oversold', pane: true,
    inputs: [{ ...L(10, '%K length'), k: 'k' }, { ...L(3, '%D length'), k: 'd' }, { ...L(3, 'EMA length'), k: 'e' }], lines: ['SMI', 'Signal'], colors: ['#2962ff', '#ff6d00'], levels: [40, 0, -40], decimals: 2,
    calc: (b, [k, d, e]) => { const hh = highest(b.map(x => x.h), k), ll = lowest(b.map(x => x.l), k), rel = ema(ema(b.map((x, i) => x.c - (hh[i] + ll[i]) / 2), d), d), rg = ema(ema(hh.map((v, i) => v - ll[i]), d), d); const sm = rel.map((v, i) => rg[i] ? v / (rg[i] / 2) * 100 : isNaN(rg[i]) ? NaN : 0); return [sm, ema(sm, e)]; } },
  { id: 'trendstr', name: 'Trend Strength Index', short: 'TSI', desc: 'How straight the recent price path is: +1 clean up-trend, −1 clean down-trend', pane: true,
    inputs: [L(14)], lines: ['Trend strength'], colors: ['#2962ff'], fixed: [-1, 1], levels: [0.5, 0, -0.5], decimals: 3, calc: (b, [len]) => [corrIdx(close(b), len)] },
  { id: 'ulcer', name: 'Ulcer Index', short: 'Ulcer', desc: 'Depth and length of drawdowns from the recent high', pane: true,
    inputs: [L(14)], lines: ['Ulcer'], colors: ['#2962ff'], decimals: 2,
    calc: (b, [len]) => { const c = close(b), hh = highest(c, len); return [sma(c.map((v, i) => (100 * (v - hh[i]) / hh[i]) ** 2), len).map(v => Math.sqrt(Math.max(0, v)))]; } },
  { id: 'woodies', name: 'Woodies CCI', short: 'Woodies', desc: 'CCI 14 as columns with a fast 6-period CCI line', pane: true,
    inputs: [{ ...L(14, 'CCI length'), k: 'c' }, { ...L(6, 'Turbo length'), k: 't' }], lines: ['CCI', 'Turbo'], colors: ['#26a69a', '#ffeb3b'], bars: 0, barsBy: 'sign', levels: [100, 0, -100], decimals: 2,
    calc: (b, [cl, tl]) => [DEF.cci.calc(b, [cl])[0], DEF.cci.calc(b, [tl])[0]] },
  { id: 'nvi', name: 'Negative Volume Index', short: 'NVI', desc: 'Tracks price on quiet (lower-volume) days — where smart money acts', pane: true,
    inputs: [{ ...L(255, 'EMA length'), k: 'e' }], lines: ['NVI', 'EMA'], colors: ['#2962ff', '#ff6d00'],
    calc: (b, [e]) => { const o = new Float64Array(b.length); o[0] = 1000; for (let i = 1; i < b.length; i++) o[i] = b[i].v < b[i - 1].v ? o[i - 1] * (b[i].c / b[i - 1].c) : o[i - 1]; return [o, ema(o, e)]; } },
  { id: 'pvi', name: 'Positive Volume Index', short: 'PVI', desc: 'Tracks price on busy (higher-volume) days — where the crowd acts', pane: true,
    inputs: [{ ...L(255, 'EMA length'), k: 'e' }], lines: ['PVI', 'EMA'], colors: ['#2962ff', '#ff6d00'],
    calc: (b, [e]) => { const o = new Float64Array(b.length); o[0] = 1000; for (let i = 1; i < b.length; i++) o[i] = b[i].v > b[i - 1].v ? o[i - 1] * (b[i].c / b[i - 1].c) : o[i - 1]; return [o, ema(o, e)]; } },
  { id: 'adr', name: 'Average Daily Range', short: 'ADR', desc: 'Average high-to-low range of the last N days', pane: true,
    inputs: [L(14)], lines: ['ADR'], colors: ['#2962ff'],
    calc: (b, [len]) => {
      const n = b.length, o = nan(n); if (step(b) >= 864e5) return [sma(b.map(x => x.h - x.l), len)];
      const ranges: number[] = []; let day = -1, h = -Infinity, l = Infinity;
      for (let i = 0; i < n; i++) { const d = Math.floor(b[i].t / 864e5); if (d !== day) { if (day >= 0) ranges.push(h - l); day = d; h = -Infinity; l = Infinity; } h = Math.max(h, b[i].h); l = Math.min(l, b[i].l); if (ranges.length >= len) { let s3 = 0; for (let k = ranges.length - len; k < ranges.length; k++) s3 += ranges[k]; o[i] = s3 / len; } }
      return [o];
    } },
  { id: 'vol24', name: '24-hour Volume', short: '24h Vol', desc: 'Volume traded over the last 24 hours, at each candle', pane: true,
    inputs: [], lines: ['24h Vol'], colors: ['#2962ff'],
    calc: b => { const n = b.length, o = nan(n); if (step(b) >= 864e5) return [Float64Array.from(b, x => x.v)]; let j = 0, t = 0; for (let i = 0; i < n; i++) { t += b[i].v; while (b[i].t - b[j].t >= 864e5) { t -= b[j].v; j++; } if (b[i].t - b[0].t >= 864e5 - step(b)) o[i] = t; } return [o]; } },
  { id: 'rci', name: 'Rank Correlation Index', short: 'RCI', desc: 'How orderly the recent rise or fall is: +100 every candle higher, −100 every candle lower', pane: true,
    inputs: [L(9)], lines: ['RCI'], colors: ['#2962ff'], levels: [80, 0, -80], fixed: [-100, 100], decimals: 2, calc: (b, [len]) => [rci(close(b), len)] },
  { id: 'rciribbon', name: 'RCI Ribbon', short: 'RCI Ribbon', desc: 'Short, middle and long RCI together', pane: true,
    inputs: [{ ...L(10, 'Short'), k: 's' }, { ...L(30, 'Middle'), k: 'm' }, { ...L(50, 'Long'), k: 'l' }], lines: ['Short', 'Middle', 'Long'], colors: ['#f23645', '#2962ff', '#089981'], levels: [80, 0, -80], fixed: [-100, 100], decimals: 2,
    calc: (b, ls) => { const c = close(b); return ls.map(l => rci(c, l)); } },
  { id: 'pringk', name: "Pring's Special K", short: 'Special K', desc: 'Long-cycle momentum blended from 12 rates of change', pane: true,
    inputs: [], lines: ['Special K', 'Signal'], colors: ['#f23645', '#089981'], levels: zero, decimals: 2,
    calc: b => { const c = close(b), P = [[10, 10, 1], [15, 10, 2], [20, 10, 3], [30, 15, 4], [40, 50, 1], [65, 65, 2], [75, 75, 3], [100, 100, 4], [195, 130, 1], [265, 130, 2], [390, 130, 3], [530, 195, 4]];
      const k = new Float64Array(c.length); P.forEach(([r, s4, w]) => { const x = sma(rocOf(c, r), s4); for (let i = 0; i < c.length; i++) k[i] += x[i] * w; }); return [k, sma(k, 100)]; } },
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

  /** where each window's ✕ is drawn (by instance) */
  private xBtn = new Map<string, { x: number; y: number; s: number }>();
  constructor(private chart: Chart, saved: Inst[]) {
    chart.tapHit = (p, touch) => {
      const pad = touch ? 9 : 3;
      for (const [u, r] of this.xBtn) if (this.list.some(i => i.u === u) && p.x >= r.x - pad && p.x <= r.x + r.s + pad && p.y >= r.y - pad && p.y <= r.y + r.s + pad) { this.xBtn.delete(u); this.remove(u); return true; }
      return false;
    };
    this.list = saved.filter(x => DEF[x.id]).map(x => ({ ...x, inp: DEF[x.id].inputs.map((d, i) => x.inp?.[i] ?? d.def), col: DEF[x.id].colors.map((c, i) => x.col?.[i] ?? c) }));
    chart.mains.push(ctx => this.drawMain(ctx));
    chart.candleColor = i => this.list.some(x => x.id.startsWith('ps_') && !x.hide) ? this.candleAt(i) : undefined;
    this.syncPanes();
  }
  /** a user script was edited: recompute its values, take its new colours and windows */
  refresh(id: string) { for (const x of this.list) if (x.id === id) { this.cache.delete(x.u); x.col = [...DEF[id].colors]; const ins = DEF[id].inputs; x.inp = ins.length === x.inp.length ? x.inp.map((v, i) => Math.min(ins[i].max, Math.max(ins[i].min, v))) : ins.map(d => d.def); } this.list = this.list.filter(x => DEF[x.id]); this.changed(); }
  /** new outside data arrived (order flow): recompute these indicators */
  recalc(pick: (id: string) => boolean) { let any = false; for (const x of this.list) if (pick(x.id)) { this.cache.delete(x.u); any = true; } if (any) this.chart.invalidate(); }
  /** candle colour from scripts that recolour candles (last one wins) */
  candleAt(i: number): string | undefined {
    let c: string | undefined;
    for (const x of this.list) { if (x.hide || !x.id.startsWith('ps_')) continue; const cc = (this.values(x) as Out).cc; const v = cc?.get(i); if (v) c = v; }
    return c;
  }
  add(id: string) { const d = DEF[id]; const u = id + Date.now().toString(36); this.list.push({ u, id, inp: d.inputs.map(i => i.def), col: [...d.colors] }); this.changed(); return u; }
  remove(u: string) { this.list = this.list.filter(x => x.u !== u); this.cache.delete(u); this.xBtn.delete(u); this.changed(); }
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
  label(x: Inst) { const d = DEF[x.id]; if (d.tag) return d.tag(x.inp); return d.short + (x.inp.length && !d.hideInputs ? ' ' + x.inp.join(' ') : ''); }
  /** values at a candle, formatted */
  valuesAt(x: Inst, i: number) {
    const d = DEF[x.id], v = this.values(x), b = this.chart.bars; if (i < 0 || i >= b.length) i = b.length - 1;
    return v.map((s, k) => ({ c: x.col[k], t: d.valueText ? d.valueText(k, i, v) : isNaN(s[i]) ? '—' : d.pane ? fmtV(s[i], d.decimals) : this.chart.fmtP(s[i]) }));
  }

  private drawMain(ctx: CanvasRenderingContext2D) {
    const ch = this.chart; const pw = ch.plotWidth;
    const from = Math.max(0, Math.floor(ch.xToIndex(0)) - 1), to = Math.min(ch.bars.length - 1, Math.ceil(ch.xToIndex(pw)) + 1);
    for (const x of this.list) {
      const d = DEF[x.id]; if (x.hide || (d.pane && !x.id.startsWith('ps_'))) continue;
      const v = this.values(x), end = Math.ceil(ch.xToIndex(pw)) + 1, X = (i: number) => ch.indexToX(i), Y = (y: number) => ch.py(y);
      if (d.paint && !d.pane) { d.paint(ctx, ch, x.col, x.inp); continue; }
      if (d.vp) { this.drawVP(ctx, x, Math.max(0, Math.floor(ch.xToIndex(0))), Math.min(ch.bars.length - 1, Math.floor(ch.xToIndex(pw)))); continue; }
      // a script in its own window still puts its buy/sell marks on the price chart
      if (!d.pane) {
      if (d.fill) fillBetween(ctx, v[d.fill[0]], v[d.fill[1]], from, to, X, Y, hexA(x.col[d.fill[0]], 0.07));
      if (d.cloud) cloud(ctx, v[d.cloud[0]], v[d.cloud[1]], from, Math.min(end, v[d.cloud[0]].length - 1), X, Y);
      v.forEach((s, k) => {
        const t2 = Math.min(end, s.length - 1);
        if (d.dots?.includes(k)) { ctx.fillStyle = x.col[k]; const r = Math.max(1, Math.min(2.2, ch.spacing * 0.22)); ctx.beginPath(); for (let i = from; i <= t2; i++) { const val = s[i]; if (isNaN(val)) continue; const px = X(i), py = Y(val); ctx.moveTo(px + r, py); ctx.arc(px, py, r, 0, Math.PI * 2); } ctx.fill(); }
        else if (d.step) stepLine(ctx, s, from, t2, X, Y, x.col[k], 1.2, ch.spacing);
        else line(ctx, s, from, t2, X, Y, x.col[k], 1.3);
      });
      }
      const o = v as Out;
      if (o.zones && !d.pane) for (const z of o.zones) {
        if (z.i2 < from - 1 || z.i1 > end + 1) continue;
        const x1 = X(z.i1), x2 = X(z.i2), y1 = Y(z.hi), y2 = Y(z.lo);
        ctx.fillStyle = hexA(z.col, 0.16); ctx.fillRect(x1, y1, x2 - x1, Math.max(2, y2 - y1));
        ctx.strokeStyle = hexA(z.col, 0.55); ctx.lineWidth = 1; ctx.strokeRect(x1, y1, x2 - x1, Math.max(2, y2 - y1));
        if (z.label) { ctx.font = '10px Inter, system-ui, sans-serif'; ctx.fillStyle = z.col; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(z.label, Math.max(2, x1) + 2, y1 - 1); }
      }
      if (o.lns && !d.pane) for (const g of o.lns) {
        if (g.i2 < from - 1 || g.i1 > end + 1) continue;
        const x1 = X(g.i1), y1 = Y(g.v1), x2 = X(g.i2), y2 = Y(g.v2);
        ctx.strokeStyle = g.col; ctx.lineWidth = g.w ?? 1.4; ctx.setLineDash(g.dash ? [6, 4] : []); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
        if (g.label) { ctx.font = '10px Inter, system-ui, sans-serif'; ctx.fillStyle = g.col; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(g.label, Math.max(2, x1) + 2, y1 - 1); }
      }
      if (o.mks) {
        ctx.font = '10px Inter, system-ui, sans-serif'; ctx.textAlign = 'center';
        for (const m of o.mks) {
          if (m.i < from || m.i > to) continue;
          const px = X(m.i), py = Y(m.v);
          if (m.text && !m.pos) { ctx.fillStyle = m.col; ctx.textBaseline = m.up ? 'bottom' : 'top'; ctx.fillText(m.text, px, m.up ? py - 4 : py + 4); continue; }
          const above = m.pos ? m.pos === 'above' : m.up, a = Math.max(2.5, Math.min(4.5, ch.spacing * 0.35)), yy = above ? py - 6 - a : py + 6 + a;
          if (m.text) { ctx.fillStyle = m.col; ctx.textBaseline = above ? 'bottom' : 'top'; ctx.fillText(m.text, px, above ? yy - a - 2 : yy + a + 2); }
          ctx.fillStyle = m.col; ctx.beginPath();
          if (m.up) { ctx.moveTo(px, yy - a); ctx.lineTo(px + a, yy + a); ctx.lineTo(px - a, yy + a); }
          else { ctx.moveTo(px, yy + a); ctx.lineTo(px + a, yy - a); ctx.lineTo(px - a, yy - a); }
          ctx.closePath(); ctx.fill();
        }
      }
    }
  }

  /** last computed profile (for the legend) */
  vpInfo = new Map<string, { poc: number; vah: number; val: number }>();
  private drawVP(ctx: CanvasRenderingContext2D, x: Inst, from: number, to: number) {
    const ch = this.chart, b = ch.bars; if (to - from < 2) return;
    const [rowsIn, wPct, vaPct] = x.inp, rows = Math.round(rowsIn);
    let lo = Infinity, hi = -Infinity;
    for (let i = from; i <= to; i++) { if (b[i].l < lo) lo = b[i].l; if (b[i].h > hi) hi = b[i].h; }
    if (!(hi > lo)) return;
    const step = (hi - lo) / rows, up = new Float64Array(rows), dn = new Float64Array(rows);
    for (let i = from; i <= to; i++) {
      const c = b[i], vol = c.v; if (!(vol > 0)) continue;
      const tgt = c.c >= c.o ? up : dn, span = c.h - c.l;
      const r0 = Math.min(rows - 1, Math.floor((c.l - lo) / step)), r1 = Math.min(rows - 1, Math.floor((c.h - lo) / step));
      if (span <= 0 || r0 === r1) { tgt[r0] += vol; continue; }
      // spread the candle's volume over the rows it covers, by how much of its range falls in each
      for (let r = r0; r <= r1; r++) { const a = Math.max(c.l, lo + r * step), z = Math.min(c.h, lo + (r + 1) * step); if (z > a) tgt[r] += vol * (z - a) / span; }
    }
    const tot = new Float64Array(rows); let max = 0, poc = 0, all = 0;
    for (let r = 0; r < rows; r++) { tot[r] = up[r] + dn[r]; all += tot[r]; if (tot[r] > max) { max = tot[r]; poc = r; } }
    if (!max) return;
    // value area: grow from the POC toward the busier neighbour until it holds va% of the volume
    let a = poc, z = poc, inVa = tot[poc]; const goal = all * vaPct / 100;
    while (inVa < goal && (a > 0 || z < rows - 1)) {
      const below = a > 0 ? tot[a - 1] : -1, above = z < rows - 1 ? tot[z + 1] : -1;
      if (above >= below) inVa += tot[++z]; else inVa += tot[--a];
    }
    const pw = ch.plotWidth, W = pw * wPct / 100, Y = (p: number) => ch.py(p);
    for (let r = 0; r < rows; r++) {
      if (!tot[r]) continue;
      const y1 = Y(lo + (r + 1) * step), y2 = Y(lo + r * step), h = Math.max(1, y2 - y1 - 1), inside = r >= a && r <= z;
      const wu = W * up[r] / max, wd = W * dn[r] / max, al = inside ? 0.42 : 0.18;
      ctx.fillStyle = hexA(x.col[0], al); ctx.fillRect(pw - wu - wd, y1, wu, h);
      ctx.fillStyle = hexA(x.col[1], al); ctx.fillRect(pw - wd, y1, wd, h);
    }
    const pocP = lo + (poc + 0.5) * step, vah = lo + (z + 1) * step, val = lo + a * step;
    this.vpInfo.set(x.u, { poc: pocP, vah, val });
    ctx.lineWidth = 1;
    ctx.strokeStyle = x.col[2]; ctx.beginPath(); const yp = Math.round(Y(pocP)) + 0.5; ctx.moveTo(0, yp); ctx.lineTo(pw, yp); ctx.stroke();
    ctx.setLineDash([3, 4]); ctx.strokeStyle = hexA(x.col[2], 0.55); ctx.beginPath();
    for (const p of [vah, val]) { const yy = Math.round(Y(p)) + 0.5; ctx.moveTo(0, yy); ctx.lineTo(pw, yy); }
    ctx.stroke(); ctx.setLineDash([]);
    ctx.font = '10px Inter, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillStyle = x.col[2]; ctx.fillText('POC', 4, yp - 2);
    ctx.fillStyle = hexA(x.col[2], 0.8); ctx.fillText('VAH', 4, Y(vah) - 2); ctx.textBaseline = 'top'; ctx.fillText('VAL', 4, Y(val) + 2);
  }

  private pane(x: Inst): Pane {
    const d = DEF[x.id];
    return {
      id: x.u,
      fmt: v => Math.abs(v) >= 1e4 ? compact(v) : Math.abs(v - Math.round(v)) < 1e-9 && Math.abs(v) >= 1 ? String(Math.round(v)) : fmtV(v, d.decimals),
      range: (from, to) => {
        if (d.fixed) return { min: d.fixed[0], max: d.fixed[1] };
        let lo = Infinity, hi = -Infinity;
        for (const s of this.values(x)) for (let i = from; i <= to; i++) { const v = s[i]; if (isNaN(v)) continue; if (v < lo) lo = v; if (v > hi) hi = v; }
        if (d.levels) for (const l of d.levels) { lo = Math.min(lo, l); hi = Math.max(hi, l); }
        if ((d.bars != null || d.cols) && isFinite(lo)) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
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
      } else if (d.cols?.includes(k)) {
        const sp = Math.max(1, (pv.x(1) - pv.x(0)) * 0.7), y0 = pv.y(0);
        for (let i = from; i <= to; i++) {
          const val = s[i]; if (isNaN(val) || val === 0) continue;
          ctx.fillStyle = hexA(val > 0 ? x.col[k] : x.col[k], 0.85);
          const y = pv.y(val); ctx.fillRect(pv.x(i) - sp / 2, Math.min(y, y0), sp, Math.max(1, Math.abs(y - y0)));
        }
      } else if (k === d.bars) {
        const sp = Math.max(1, (pv.x(1) - pv.x(0)) * 0.7), y0 = pv.y(0), bs = this.chart.bars;
        for (let i = from; i <= to; i++) {
          const val = s[i]; if (isNaN(val) || !bs[i]) continue;
          const pos = d.barsBy === 'sign' ? val >= 0 : d.barsBy === 'rise' ? !(val < s[i - 1]) : bs[i].c >= bs[i].o;
          ctx.fillStyle = hexA(pos ? '#26a69a' : '#ef5350', d.barsBy === 'candle' || !d.barsBy ? 0.55 : 0.85);
          const y = pv.y(val); ctx.fillRect(pv.x(i) - sp / 2, Math.min(y, y0), sp, Math.max(1, Math.abs(y - y0)));
        }
      } else line(ctx, s, from, to, pv.x, pv.y, x.col[k], 1.3);
    });
    const segs = (v as Out).segs;
    if (segs) for (const g of segs) {
      if (g.i2 < from || g.i1 > to) continue;
      const x1 = pv.x(g.i1), y1 = pv.y(g.v1), x2 = pv.x(g.i2), y2 = pv.y(g.v2);
      ctx.strokeStyle = g.col; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.font = '10px Inter, system-ui, sans-serif'; const tw = ctx.measureText(g.tag).width + 8, th = 15;
      const ty = g.up ? y2 - th - 6 : y2 + 6;
      ctx.fillStyle = g.col; ctx.beginPath(); ctx.roundRect(x2 - tw / 2, ty, tw, th, 3); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(g.tag, x2, ty + th / 2);
    }
    // name + values at the crosshair, top-left of the window
    const at = this.valuesAt(x, pv.ci);
    ctx.font = '11px Inter, system-ui, sans-serif'; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    let tx = 8; const ty = pv.top + 5;
    ctx.fillStyle = '#9598a1'; const name = this.label(x); ctx.fillText(name, tx, ty); tx += ctx.measureText(name).width + 8;
    // small round ✕ in the window's top-right corner to remove the indicator
    const S = 14, bx = pv.w - S - 6, by = pv.top + 4, cx = bx + S / 2, cy = by + S / 2, a = 2.6;
    ctx.fillStyle = 'rgba(120,123,134,.22)'; ctx.beginPath(); ctx.arc(cx, cy, S / 2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#b2b5be'; ctx.lineWidth = 1.2; ctx.lineCap = 'round'; ctx.beginPath();
    ctx.moveTo(cx - a, cy - a); ctx.lineTo(cx + a, cy + a); ctx.moveTo(cx + a, cy - a); ctx.lineTo(cx - a, cy + a); ctx.stroke(); ctx.lineCap = 'butt';
    this.xBtn.set(x.u, { x: bx, y: by, s: S });
    at.forEach(a => { ctx.fillStyle = a.c; ctx.fillText(a.t, tx, ty); tx += ctx.measureText(a.t).width + 7; });
  }
}

function stepLine(ctx: CanvasRenderingContext2D, s: Float64Array, from: number, to: number, X: (i: number) => number, Y: (v: number) => number, col: string, w: number, sp: number) {
  ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); let prev = NaN;
  for (let i = from; i <= to; i++) { const v = s[i]; if (isNaN(v)) { prev = NaN; continue; } const x = X(i), y = Y(v); if (v !== prev) ctx.moveTo(x - sp / 2, y); else ctx.lineTo(x - sp / 2, y); ctx.lineTo(x + sp / 2, y); prev = v; }
  ctx.stroke();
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
/** filled cloud between a and b, green where a ≥ b and red where a < b */
function cloud(ctx: CanvasRenderingContext2D, a: Float64Array, b: Float64Array, from: number, to: number, X: (i: number) => number, Y: (v: number) => number) {
  for (let i = Math.max(from, 1); i <= to; i++) {
    const a0 = a[i - 1], b0 = b[i - 1], a1 = a[i], b1 = b[i]; if (isNaN(a0) || isNaN(b0) || isNaN(a1) || isNaN(b1)) continue;
    ctx.fillStyle = a1 >= b1 ? 'rgba(67,160,71,.16)' : 'rgba(244,67,54,.16)';
    ctx.beginPath(); ctx.moveTo(X(i - 1), Y(a0)); ctx.lineTo(X(i), Y(a1)); ctx.lineTo(X(i), Y(b1)); ctx.lineTo(X(i - 1), Y(b0)); ctx.closePath(); ctx.fill();
  }
}
/** 1.2M, −350K, 4.1B for big axis numbers */
function compact(v: number) { const a = Math.abs(v), s = v < 0 ? '−' : ''; return s + (a >= 1e9 ? +(a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? +(a / 1e6).toFixed(2) + 'M' : +(a / 1e3).toFixed(1) + 'K'); }
export function hexA(hex: string, a: number) { const h = hex.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }
export function fmtV(v: number, dec?: number) {
  if (dec != null) return v.toFixed(dec);
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(2) + 'B'; if (a >= 1e6) return (v / 1e6).toFixed(2) + 'M'; if (a >= 1e4) return (v / 1e3).toFixed(2) + 'K';
  if (a >= 100) return v.toFixed(2); if (a >= 1) return v.toFixed(3); if (a === 0) return '0'; return v.toPrecision(4);
}
