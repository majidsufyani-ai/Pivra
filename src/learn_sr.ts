// Learn › Support & resistance: lessons, their animated scenes, and the auto-levels finder used on the chart.
// All lesson text lives here so it can be translated in one place later.
import type { Bar } from './engine';
import type { Out, Ln, Mk, Zone } from './indicators';

/** something drawn on a lesson scene once candle `at` has appeared */
export type Note =
  | { t: 'line'; at: number; v: number; from: number; to?: number; col: string; label: string; dash?: boolean }
  | { t: 'zone'; at: number; lo: number; hi: number; from: number; to?: number; col: string; label: string }
  | { t: 'mark'; at: number; i: number; v: number; col: string; text: string; up: boolean }
  /** straight line between two candles (trendlines, necklines, wave legs); `ext` carries it on to the right edge */
  | { t: 'seg'; at: number; i1: number; v1: number; i2: number; v2: number; col: string; label?: string; dash?: boolean; ext?: boolean; w?: number }
  /** a series drawn along with the candles (moving averages, bands) */
  | { t: 'poly'; at: number; vals: number[]; col: string; label?: string; w?: number; dash?: boolean }
  /** text label at a price, no arrow (wave numbers) */
  | { t: 'lbl'; at: number; i: number; v: number; col: string; text: string; up: boolean }
  /** shaded time range behind the candles (sessions, cycles) */
  | { t: 'vband'; at: number; from: number; to: number; col: string; label?: string }
  /** an indicator in its own panel under the price (RSI, MACD) */
  | { t: 'osc'; at: number; vals: number[]; col: string; lo?: number; hi?: number; levels?: number[]; label?: string; hist?: boolean; vals2?: number[]; col2?: string; colors?: string[] };
export interface SRScene { bars: Bar[]; notes: Note[]; pauses: number[]; noCandles?: boolean }
export interface SRLesson { id: string; name: string; sum: string; secs: [string, string][]; scene: () => SRScene }

const G = '#0a9f77', R = '#e5384c', P = '#5b4bff', O = '#f59e0b', GR = '#8a90a0';

/** candles walking from price to price: legs = [target, candles]; `wick` lets single candles poke beyond a level */
export function walk(start: number, legs: [number, number][], seed = 3): Bar[] {
  let s = seed; const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const out: Bar[] = []; let px = start;
  for (const [to, n] of legs) for (let k = 0; k < n; k++) {
    const step = (to - px) / (n - k), o = px, c = px + step + (rnd() - 0.5) * 0.5;
    out.push({ t: out.length, o, h: Math.max(o, c) + 0.15 + rnd() * 0.45, l: Math.min(o, c) - 0.15 - rnd() * 0.45, c, v: 1 }); px = c;
  }
  return out;
}
/** make candle i touch a price with its wick (and close back) */
export function touch(b: Bar[], i: number, v: number) { const x = b[i]; if (v < x.l) x.l = v; if (v > x.h) x.h = v; }
/** the candles whose low (or high) comes within `tol` of a price */
export function touches(b: Bar[], v: number, tol: number, low: boolean) { const r: number[] = []; b.forEach((x, i) => { if (Math.abs((low ? x.l : x.h) - v) <= tol && (!r.length || i - r[r.length - 1] > 2)) r.push(i); }); return r; }

export const SR_INTRO = 'Prices remember. Levels where buyers stepped in before (support) or sellers stepped in before (resistance) tend to matter again, because traders watch them and place orders there.';

export const SR_LESSONS: SRLesson[] = [
  {
    id: 'what', name: 'What support & resistance are', sum: 'Floors and ceilings in price',
    secs: [
      ['Support', 'A price area below the market where buying has been strong enough to stop a fall — a floor. Each time the price came down to it, buyers stepped in.'],
      ['Resistance', 'A price area above the market where selling has been strong enough to stop a rise — a ceiling. Each time the price came up to it, sellers took profit or went short.'],
      ['Why they work', 'Many traders see the same levels and act on them: buyers who missed the last bounce wait there, sellers who were caught want to get out at break-even. Their orders create the reaction.'],
    ],
    scene: () => {
      const b = walk(104, [[100, 5], [109.5, 5], [100.3, 5], [109.6, 5], [100.2, 5], [107, 3]]);
      for (const i of touches(b, 100, 0.8, true)) touch(b, i, 99.7);
      for (const i of touches(b, 110, 0.8, false)) touch(b, i, 110.3);
      return { bars: b, pauses: [9, 14], notes: [
        { t: 'line', at: 9, v: 110, from: 0, col: R, label: 'Resistance — sellers stop the rise' },
        { t: 'line', at: 14, v: 100, from: 0, col: G, label: 'Support — buyers stop the fall' },
        ...touches(b, 99.7, 0.35, true).map(i => ({ t: 'mark' as const, at: i, i, v: b[i].l, col: G, text: '', up: true })),
        ...touches(b, 110.3, 0.35, false).map(i => ({ t: 'mark' as const, at: i, i, v: b[i].h, col: R, text: '', up: false })),
      ] };
    },
  },
  {
    id: 'draw', name: 'How to draw a level', sum: 'Zones, not exact lines',
    secs: [
      ['Find the touches', 'Look for at least two clear turning points at about the same price. Three or more makes the level much more reliable.'],
      ['Draw a zone, not a line', 'Price rarely turns at the exact same number. Wicks poke a little beyond, closes stop a little short. Draw a band that covers the wicks and the bodies of the turns.'],
      ['Use the bigger timeframe', 'Levels from the daily and weekly chart matter more than levels from a 5-minute chart. Draw them first, then zoom in.'],
    ],
    scene: () => {
      const b = walk(112, [[100.8, 6], [108, 4], [100.2, 5], [107.5, 4], [101, 5], [110, 4]], 11);
      const t = touches(b, 100.5, 0.9, true); t.forEach((i, k) => touch(b, i, [99.6, 100.4, 99.9][k % 3]));
      return { bars: b, pauses: t.slice(1, 3), notes: [
        ...t.map((i, k) => ({ t: 'mark' as const, at: i, i, v: b[i].l, col: P, text: String(k + 1), up: true })),
        { t: 'zone', at: t[1] ?? 10, lo: 99.5, hi: 101.2, from: 0, col: G, label: 'Support zone (covers the wicks)' },
      ] };
    },
  },
  {
    id: 'flip', name: 'Role reversal', sum: 'Old resistance becomes new support',
    secs: [
      ['What happens', 'When the price breaks through a resistance and holds above it, that level often becomes support. The same works the other way: broken support often becomes resistance.'],
      ['Why', 'Traders who sold at resistance are now losing and want to buy back near their price. Traders who missed the breakout wait for a return to the level to buy. Both put buy orders there.'],
      ['How to use it', 'The retest — the return to the broken level — is often a calmer entry than chasing the breakout candle itself.'],
    ],
    scene: () => {
      const b = walk(103, [[109.6, 4], [104, 4], [109.7, 4], [104.5, 3], [114, 4], [110.4, 4], [117, 5]], 5);
      return { bars: b, pauses: [8, 18, 22], notes: [
        { t: 'line', at: 4, v: 110, from: 0, to: 15, col: R, label: 'Resistance' },
        { t: 'mark', at: 18, i: 17, v: b[17].h, col: G, text: 'Breakout', up: false },
        { t: 'line', at: 22, v: 110, from: 15, col: G, label: 'Now support', dash: true },
        { t: 'mark', at: 22, i: 22, v: b[22].l, col: G, text: 'Retest', up: true },
      ] };
    },
  },
  {
    id: 'break', name: 'Breakout or fakeout', sum: 'Wait for the close',
    secs: [
      ['The trap', 'Price often pokes through a level with a wick and then closes back inside. Traders who bought the poke are trapped — this is a fakeout.'],
      ['The rule', 'A breakout counts when a candle closes beyond the level, not when a wick touches beyond it. Stronger still: the next candles stay beyond, or the price retests the level and holds.'],
      ['Volume helps', 'Real breakouts usually come with higher volume than the candles before them. A quiet breakout is more likely to fail.'],
    ],
    scene: () => {
      const b = walk(104, [[109.5, 5], [106, 3], [109.2, 3], [105.5, 3], [109.6, 4], [114, 4], [111, 2], [116, 4]], 9);
      const fake = 10; b[fake].h = 112.2; b[fake].c = Math.min(b[fake].c, 109.3); b[fake].o = Math.min(b[fake].o, 109.4);
      const real = 18;
      return { bars: b, pauses: [fake, real, real + 3], notes: [
        { t: 'line', at: 0, v: 110, from: 0, col: R, label: 'Resistance' },
        { t: 'mark', at: fake, i: fake, v: b[fake].h, col: GR, text: 'Wick only — fakeout ✗', up: false },
        { t: 'mark', at: real, i: real, v: b[real].h, col: G, text: 'Closes above — breakout ✓', up: false },
      ] };
    },
  },
  {
    id: 'strength', name: 'What makes a level strong', sum: 'Touches, timeframe, volume',
    secs: [
      ['More touches', 'Each clean reaction adds traders who remember the level. But careful: a level tested again and again also gets weaker, because the orders defending it get used up.'],
      ['Bigger timeframe and round numbers', 'A weekly level beats a 15-minute level. Round prices like 40,000 or 100 attract orders because people like round numbers.'],
      ['Strong reaction', 'A sharp bounce with high volume shows big orders sit there. A slow, tired drift into the level says it may give way.'],
    ],
    scene: () => {
      const b = walk(108, [[100.4, 4], [106, 3], [100.3, 3], [105, 3], [100.5, 3], [104, 3], [100.2, 3], [98.5, 2], [96, 3]], 17);
      const t = touches(b, 100.3, 0.7, true).filter(i => i < 21);
      return { bars: b, pauses: [t[1] ?? 7, t[3] ?? 19, b.length - 3], notes: [
        { t: 'line', at: 0, v: 100, from: 0, col: G, label: 'Support at 100' },
        ...t.map((i, k) => ({ t: 'mark' as const, at: i, i, v: b[i].l, col: k < 2 ? G : O, text: String(k + 1), up: true })),
        { t: 'mark', at: b.length - 3, i: b.length - 3, v: b[b.length - 3].h, col: R, text: 'Bounces got weaker — it broke', up: false },
      ] };
    },
  },
  {
    id: 'trade', name: 'Trading a level', sum: 'Entry, stop and target',
    secs: [
      ['Entry', 'At support, wait for a sign that buyers are there — a bullish candle pattern or a strong green close — instead of buying blindly into a falling price.'],
      ['Stop-loss', 'Put the stop just beyond the zone, not inside it. If the price closes clearly through the level, the idea was wrong and the loss stays small.'],
      ['Target', 'Aim for the next level on the other side. Take the trade only if the distance to the target is at least about twice the distance to the stop.'],
    ],
    scene: () => {
      const b = walk(109, [[101, 5], [100.5, 2], [103, 2], [109.4, 6]], 23);
      const e = 7; touch(b, 6, 99.6);
      return { bars: b, pauses: [e, b.length - 1], notes: [
        { t: 'zone', at: 0, lo: 99.8, hi: 101.2, from: 0, col: G, label: 'Support' },
        { t: 'line', at: 0, v: 110, from: 0, col: R, label: 'Next resistance = target' },
        { t: 'mark', at: e, i: e, v: b[e].l, col: P, text: 'Entry after a strong green close', up: true },
        { t: 'line', at: e, v: 99.2, from: e, col: R, label: 'Stop — just below the zone', dash: true },
      ] };
    },
  },
];
export const SR_TRY = 'Find levels on the chart';

/** draw a lesson scene up to candle `upto` */
export function drawSR(cv: HTMLCanvasElement, sc: SRScene, upto: number, text = true) {
  const dpr = Math.min(3, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const ctx = cv.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  const b = sc.bars, n = b.length; let lo = Infinity, hi = -Infinity;
  const take = (v: number) => { if (isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } };
  if (!sc.noCandles) for (const x of b) { take(x.l); take(x.h); }
  for (const t of sc.notes) {
    if (t.t === 'line') take(t.v); else if (t.t === 'zone') { take(t.lo); take(t.hi); }
    else if (t.t === 'seg') { take(t.v1); take(t.v2); } else if (t.t === 'poly') t.vals.forEach(take);
  }
  const osc = sc.notes.filter(t => t.t === 'osc') as Extract<Note, { t: 'osc' }>[];
  const pad = (hi - lo) * 0.16, top = 34, bot = osc.length ? H * 0.64 : H - 12;
  const Y = (v: number) => top + (hi + pad - v) / (hi - lo + 2 * pad) * (bot - top);
  const sp = (W - 8) / (n + 1), X = (i: number) => 4 + sp * (i + 1), bw = Math.max(3, sp * 0.6);
  ctx.font = '600 11px Manrope, system-ui, sans-serif';
  const bg = getComputedStyle(cv).getPropertyValue('--s-card').trim() || '#ffffff';
  const texts: [string, number, number, string, CanvasTextAlign][] = [];
  const put = (s: string, x: number, y: number, col: string, al: CanvasTextAlign) => texts.push([s, x, y, col, al]);
  const seen = (at: number) => at <= upto;
  for (const t of sc.notes) {
    if (!seen(t.at)) continue;
    if (t.t === 'vband') {
      ctx.fillStyle = t.col + '1f'; ctx.fillRect(X(t.from) - sp / 2, 0, X(t.to) - X(t.from) + sp, bot);
      if (t.label) put(t.label, X(t.from) - sp / 2 + 3, bot - 4, t.col, 'left');
    } else if (t.t === 'zone') {
      const x2 = t.to != null ? X(t.to) + sp / 2 : W;
      ctx.fillStyle = t.col + '26'; ctx.fillRect(X(t.from) - sp / 2, Y(t.hi), x2 - X(t.from) + sp / 2, Y(t.lo) - Y(t.hi));
      if (t.label) put(t.label, Math.max(8, X(t.from)), Y(t.lo) - Y(t.hi) > 22 ? Y(t.hi) + 14 : Y(t.lo) + 14, t.col, 'left');
    } else if (t.t === 'line') {
      const x1 = X(t.from) - sp / 2, x2 = t.to != null ? X(t.to) + sp / 2 : W; ctx.strokeStyle = t.col; ctx.lineWidth = 1.6; ctx.setLineDash(t.dash ? [6, 4] : []);
      ctx.beginPath(); ctx.moveTo(x1, Y(t.v)); ctx.lineTo(x2, Y(t.v)); ctx.stroke(); ctx.setLineDash([]);
      if (t.label) put(t.label, Math.max(6, x1 + 4), Y(t.v) - 6, t.col, 'left');
    }
  }
  if (!sc.noCandles) for (let i = 0; i <= Math.min(upto, n - 1); i++) {
    const x = b[i], c = x.c >= x.o ? G : R, cx = X(i);
    ctx.strokeStyle = c; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(cx, Y(x.h)); ctx.lineTo(cx, Y(x.l)); ctx.stroke();
    const yt = Y(Math.max(x.o, x.c)), yb = Y(Math.min(x.o, x.c)); ctx.fillStyle = c; ctx.fillRect(cx - bw / 2, yt, bw, Math.max(1.2, yb - yt));
  }
  for (const t of sc.notes) {
    if (!seen(t.at)) continue;
    if (t.t === 'poly') {
      ctx.strokeStyle = t.col; ctx.lineWidth = t.w ?? 1.8; ctx.setLineDash(t.dash ? [5, 4] : []); ctx.beginPath(); let on = false, li = -1;
      for (let i = 0; i <= Math.min(upto, t.vals.length - 1); i++) { const v = t.vals[i]; if (!isFinite(v)) { on = false; continue; } on ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v)); on = true; li = i; }
      ctx.stroke(); ctx.setLineDash([]);
      if (t.label && li >= 0) put(t.label, X(li), Y(t.vals[li]) - 7, t.col, 'right');
    } else if (t.t === 'seg') {
      let x2 = X(t.i2), y2 = Y(t.v2);
      if (t.ext) { const k = (t.v2 - t.v1) / Math.max(1, t.i2 - t.i1); x2 = X(n - 1) + sp / 2; y2 = Y(t.v1 + k * (n - 1 + 0.5 - t.i1)); }
      ctx.strokeStyle = t.col; ctx.lineWidth = t.w ?? 1.8; ctx.setLineDash(t.dash ? [6, 4] : []);
      ctx.beginPath(); ctx.moveTo(X(t.i1), Y(t.v1)); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
      if (t.label) put(t.label, (X(t.i1) + x2) / 2, (Y(t.v1) + y2) / 2 - 8, t.col, 'center');
    }
  }
  for (const t of sc.notes) {
    if (!seen(t.at)) continue;
    if (t.t === 'mark') {
      const cx = X(t.i), y = Y(t.v) + (t.up ? 10 : -10), a = 4;
      ctx.fillStyle = t.col; ctx.beginPath();
      if (t.up) { ctx.moveTo(cx, y - a); ctx.lineTo(cx + a, y + a); ctx.lineTo(cx - a, y + a); } else { ctx.moveTo(cx, y + a); ctx.lineTo(cx + a, y - a); ctx.lineTo(cx - a, y - a); }
      ctx.fill();
      if (t.text) put(t.text, cx, t.up ? y + a + 13 : y - a - 6, t.col, cx > W * 0.7 ? 'right' : cx < W * 0.3 ? 'left' : 'center');
    } else if (t.t === 'lbl') {
      const cx = X(t.i), y = Y(t.v) + (t.up ? 16 : -8);
      ctx.save(); ctx.font = '700 12px Manrope, system-ui, sans-serif'; ctx.fillStyle = t.col; ctx.textAlign = 'center'; ctx.fillText(t.text, cx, y); ctx.restore();
    }
  }
  // indicator panel
  if (osc.length) {
    const pt = H * 0.68, pb = H - 8;
    ctx.strokeStyle = GR + '55'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, pt - 2); ctx.lineTo(W, pt - 2); ctx.stroke();
    for (const o of osc) {
      if (!seen(o.at)) continue;
      const all = [...o.vals, ...(o.vals2 ?? [])].filter(isFinite);
      const olo = o.lo ?? Math.min(...all, 0), ohi = o.hi ?? Math.max(...all, 0), OY = (v: number) => pt + (ohi - v) / ((ohi - olo) || 1) * (pb - pt);
      for (const l of o.levels ?? []) { ctx.strokeStyle = GR + '88'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(0, OY(l)); ctx.lineTo(W, OY(l)); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = GR; ctx.textAlign = 'right'; ctx.font = '10px Manrope, system-ui, sans-serif'; ctx.fillText(String(l), W - 2, OY(l) - 2); }
      if (o.hist) for (let i = 0; i <= Math.min(upto, o.vals.length - 1); i++) { const v = o.vals[i]; if (!isFinite(v)) continue; ctx.fillStyle = (o.colors?.[i] ?? (v >= 0 ? G : R)) + 'aa'; const y0 = OY(0), y1 = OY(v); ctx.fillRect(X(i) - bw / 2, Math.min(y0, y1), bw, Math.abs(y1 - y0)); }
      const draw = (vals: number[], col: string) => { ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.beginPath(); let on = false; for (let i = 0; i <= Math.min(upto, vals.length - 1); i++) { const v = vals[i]; if (!isFinite(v)) { on = false; continue; } on ? ctx.lineTo(X(i), OY(v)) : ctx.moveTo(X(i), OY(v)); on = true; } ctx.stroke(); };
      if (!o.hist) draw(o.vals, o.col);
      if (o.vals2) draw(o.vals2, o.col2 ?? O);
      if (o.label) put(o.label, 6, pb - 4, o.col, 'left');
    }
  }
  ctx.font = '600 11px Manrope, system-ui, sans-serif';
  if (text) for (const [s, x0, y, col, al] of texts) {
    const w = ctx.measureText(s).width; let x = al === 'right' ? x0 - w : al === 'center' ? x0 - w / 2 : x0;
    x = Math.max(4, Math.min(W - w - 4, x));
    ctx.globalAlpha = 0.88; ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(x - 3, y - 11, w + 6, 15, 4); ctx.fill(); ctx.globalAlpha = 1;
    ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.fillText(s, x, y);
  }
}

export interface Level { v: number; lo: number; hi: number; touches: number; first: number; last: number; pts: { i: number; v: number }[]; edge?: boolean }
/** how close two prices must be to count as the same level */
export function srTol(b: Bar[]) {
  const n = b.length; let atr = 0;
  for (let i = Math.max(1, n - 100); i < n; i++) atr += Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c));
  atr /= Math.max(1, Math.min(99, n - 1));
  return Math.max(atr * 0.5, (b[n - 1]?.c ?? 0) * 0.003);
}
/** key support and resistance levels near the current price: turning points (pivots) at about the same price grouped into one level.
 *  Levels closer than a minimum gap are merged so lines never stack; split between levels below (support) and above (resistance). */
export function findLevels(b: Bar[], side = 4, max = 6, look = 500): Level[] {
  const n = b.length; if (n < side * 2 + 5) return [];
  const start = Math.max(1, n - look), last = b[n - 1].c, tol = srTol(b), gap = Math.max(tol * 3, last * 0.03);
  const piv: { i: number; v: number }[] = [];
  for (let i = Math.max(side, start); i < n - side; i++) {
    let ph = true, pl = true;
    for (let k = 1; k <= side; k++) { if (b[i - k].h >= b[i].h || b[i + k].h > b[i].h) ph = false; if (b[i - k].l <= b[i].l || b[i + k].l < b[i].l) pl = false; }
    if (ph) piv.push({ i, v: b[i].h }); if (pl) piv.push({ i, v: b[i].l });
  }
  piv.sort((x, y) => x.v - y.v);
  const groups: (Level & { score: number })[] = [];
  let cur: { i: number; v: number }[] = [];
  const flush = () => {
    if (cur.length >= 2) {
      const pts = [...cur].sort((x, y) => x.i - y.i), lastI = pts[pts.length - 1].i;
      groups.push({ v: cur.reduce((s, p) => s + p.v, 0) / cur.length, lo: cur[0].v, hi: cur[cur.length - 1].v, touches: cur.length, first: pts[0].i, last: lastI, pts,
        score: cur.length * (1 + (lastI - start) / Math.max(1, n - start)) });
    }
    cur = [];
  };
  for (const p of piv) { if (cur.length && p.v - cur[0].v > tol) flush(); cur.push(p); }
  flush();
  groups.sort((x, y) => y.score - x.score);
  const keep: typeof groups = [];
  for (const g of groups) if (keep.every(k => Math.abs(k.v - g.v) >= gap)) keep.push(g);
  // price at a new low (or high): no old level on that side, so the recent extreme is the level to watch
  const ext = (lo: boolean) => { let k = start; for (let i = start; i < n; i++) if (lo ? b[i].l < b[k].l : b[i].h > b[k].h) k = i; const v = lo ? b[k].l : b[k].h; return { v, lo: v, hi: v, touches: 1, first: k, last: k, pts: [{ i: k, v }], score: 0, edge: true }; };
  if (!keep.some(g => g.v <= last)) keep.push(ext(true));
  if (!keep.some(g => g.v > last)) keep.push(ext(false));
  const below = keep.filter(g => g.v <= last).sort((x, y) => y.v - x.v), above = keep.filter(g => g.v > last).sort((x, y) => x.v - y.v);
  const half = Math.ceil(max / 2), nb = Math.min(below.length, Math.max(half, max - above.length)), na = Math.min(above.length, max - nb);
  return [...below.slice(0, nb), ...above.slice(0, na)].map(({ score, ...g }) => g);
}

/** what each lesson's "try it" shows on the real chart (input `mode` of the auto S/R indicator) */
export const SR_MODES = ['Support & resistance', 'S/R zones', 'Role reversal', 'Breakouts & fakeouts', 'Level strength', 'Trade plan'];
export const SR_TRY_TOAST = [
  'Key support (green) and resistance (red) levels are drawn on the chart',
  'Each level is drawn as a zone covering the wicks of its turning points',
  'Levels that flipped are marked: where they broke, and where price came back to test them',
  'At each level: ✓ = a close beyond it (breakout), ✗ = only a wick beyond it (fakeout)',
  'Each touch of a level is numbered; thicker line = stronger level',
  'A trade plan from the nearest levels: entry, stop below support, target at resistance',
];
const SG = '#089981', SR = '#f23645', SP = '#7c6cff', SGR = '#9598a1';
const fmt = (v: number) => v >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : v >= 1 ? v.toFixed(2) : v.toPrecision(4);

export function srView(b: Bar[], mode: number, side: number, max: number): Out {
  const out: Out = [], n = b.length; if (n < 20) return out;
  const last = b[n - 1].c, tol = srTol(b), lv = findLevels(b, side, max), end = n - 1 + 12;
  const lns: Ln[] = [], mks: Mk[] = [], zones: Zone[] = [];
  const isSup = (l: Level) => l.v <= last, col = (l: Level) => isSup(l) ? SG : SR, kind = (l: Level) => isSup(l) ? 'Support' : 'Resistance';
  const tag = (l: Level) => l.edge ? (isSup(l) ? 'recent low' : 'recent high') : `${l.touches} touches`;
  if (mode === 1) for (const l of lv) lns.push({ i1: l.first, v1: l.v, i2: end, v2: l.v, col: col(l), w: 1.2 + Math.min(1.6, (l.touches - 2) * 0.4), label: `${kind(l)} · ${tag(l)}` });
  if (mode === 2) for (const l of lv) {
    const pad = tol * 0.25; zones.push({ i1: l.first, i2: end, lo: Math.min(l.lo, l.v - tol / 2) - pad, hi: Math.max(l.hi, l.v + tol / 2) + pad, col: col(l), label: `${kind(l)} zone · ${fmt(l.lo)} – ${fmt(l.hi)}` });
  }
  if (mode === 3 || mode === 4) for (const l of lv) {
    if (l.edge) continue;
    let brk = -1, up = false; const flips: { brk: number; ret: number; up: boolean }[] = [], ev: Mk[] = [];
    for (let i = Math.max(1, l.first + 1); i < n; i++) {
      const p = b[i - 1].c, c = b[i].c;
      const crossUp = p <= l.v && c > l.v + tol * 0.2, crossDn = p >= l.v && c < l.v - tol * 0.2;
      if (mode === 4) {
        if (crossUp || crossDn) ev.push({ i, v: crossUp ? b[i].h : b[i].l, up: crossUp, col: SG, text: '✓', pos: crossUp ? 'above' : 'below' });
        else if (p <= l.v && c <= l.v && b[i].h > l.v + tol * 0.4) ev.push({ i, v: b[i].h, up: false, col: SGR, text: '✗', pos: 'above' });
        else if (p >= l.v && c >= l.v && b[i].l < l.v - tol * 0.4) ev.push({ i, v: b[i].l, up: true, col: SGR, text: '✗', pos: 'below' });
        continue;
      }
      if (crossUp || crossDn) { brk = i; up = crossUp; continue; }
      // after a break, price comes back to the level and holds on the new side = retest
      if (brk >= 0 && i - brk >= 2 && (up ? b[i].l <= l.v + tol && c > l.v : b[i].h >= l.v - tol && c < l.v)) { flips.push({ brk, ret: i, up }); brk = -1; }
    }
    if (mode === 4) { mks.push(...ev.slice(-4)); lns.push({ i1: l.first, v1: l.v, i2: end, v2: l.v, col: col(l), w: 1.3, label: kind(l) }); continue; }
    // only the latest flip of each level, so lines never pile up
    const f = flips[flips.length - 1];
    if (!f) { lns.push({ i1: l.first, v1: l.v, i2: end, v2: l.v, col: hexA2(col(l)), w: 1, label: `${kind(l)} · not flipped yet` }); continue; }
    const from = flips.length > 1 ? flips[flips.length - 2].ret : l.first;
    lns.push({ i1: from, v1: l.v, i2: f.brk, v2: l.v, col: f.up ? SR : SG, w: 1.6, label: f.up ? 'Was resistance' : 'Was support' });
    lns.push({ i1: f.brk, v1: l.v, i2: end, v2: l.v, col: f.up ? SG : SR, w: 1.6, dash: true });
    mks.push({ i: f.brk, v: f.up ? b[f.brk].h : b[f.brk].l, up: f.up, col: f.up ? SG : SR, text: 'Break', pos: f.up ? 'above' : 'below' });
    mks.push({ i: f.ret, v: f.up ? b[f.ret].l : b[f.ret].h, up: f.up, col: f.up ? SG : SR, text: f.up ? 'Retest → support' : 'Retest → resistance', pos: f.up ? 'below' : 'above' });
  }
  if (mode === 5) for (const l of lv) {
    const st = l.touches >= 4 ? 'strong' : l.touches === 3 ? 'medium' : 'weak';
    lns.push({ i1: l.first, v1: l.v, i2: end, v2: l.v, col: col(l), w: l.touches >= 4 ? 3 : l.touches === 3 ? 2 : 1, label: `${kind(l)} · ${l.edge ? tag(l) : `${l.touches} touches · ${st}`}` });
    if (!l.edge) l.pts.forEach((p, k) => { const low = Math.abs(b[p.i].l - p.v) <= Math.abs(b[p.i].h - p.v); mks.push({ i: p.i, v: p.v, up: low, col: col(l), text: String(k + 1), pos: low ? 'below' : 'above' }); });
  }
  if (mode === 6) {
    const s = lv.filter(isSup).sort((x, y) => y.v - x.v)[0], r = lv.filter(l => !isSup(l)).sort((x, y) => x.v - y.v)[0];
    if (s) {
      const stop = Math.min(s.lo, s.v) - tol * 0.5, risk = last - stop;
      zones.push({ i1: s.first, i2: end, lo: Math.min(s.lo, s.v - tol / 2), hi: Math.max(s.hi, s.v + tol / 2), col: SG, label: 'Support' });
      lns.push({ i1: Math.max(0, n - 40), v1: last, i2: end, v2: last, col: SP, w: 1.6, label: `Entry ${fmt(last)}` });
      lns.push({ i1: Math.max(0, n - 40), v1: stop, i2: end, v2: stop, col: SR, w: 1.4, dash: true, label: `Stop ${fmt(stop)} (−${(risk / last * 100).toFixed(1)}%)` });
      if (r) {
        const rr = (r.v - last) / Math.max(1e-12, risk);
        lns.push({ i1: Math.max(0, n - 40), v1: r.v, i2: end, v2: r.v, col: SG, w: 1.6, label: `Target ${fmt(r.v)} · reward/risk ${rr.toFixed(1)} ${rr >= 2 ? '✓' : '✗ under 2'}` });
      }
    }
  }
  out.lns = lns; out.mks = mks; out.zones = zones;
  return out;
}
function hexA2(c: string) { return c + '99'; }
