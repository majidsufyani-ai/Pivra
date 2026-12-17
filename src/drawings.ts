import type { Chart, Overlay } from './engine';

// ---------- model ----------
export interface Pt { t: number; p: number }
export interface Style { c: string; w: number; d: 0 | 1 | 2; /** opacity 0–1 */ o?: number }
export interface Dwg { id: string; type: string; pts: Pt[]; s: Style; lock?: boolean; hide?: boolean; text?: string; x?: any }
type XY = [number, number];

type Prim =
  | { k: 'line'; a: XY; b: XY; dash?: number[]; w?: number; c?: string; alpha?: number; nohit?: boolean }
  | { k: 'poly'; pts: XY[]; close?: boolean; fill?: string; stroke?: boolean; dash?: number[]; c?: string; w?: number; hitFill?: boolean; nohit?: boolean }
  | { k: 'ell'; cx: number; cy: number; rx: number; ry: number; fill?: string; a0?: number; a1?: number; stroke?: boolean; hitFill?: boolean; nohit?: boolean; c?: string; dash?: number[] }
  | { k: 'text'; x: number; y: number; s: string; al?: CanvasTextAlign; bl?: CanvasTextBaseline; c?: string; bg?: string; font?: string }
  | { k: 'box'; x: number; y: number; lines: string[]; bg: string; lh: number }
  /** text block: anchored by (x,y) with al (l|c|r) and va (t|m|b); optional background, border and tail to a point */
  | { k: 'label'; x: number; y: number; lines: string[]; fg: string; bg?: string; border?: string; font?: string; al?: 'l' | 'c' | 'r'; va?: 't' | 'm' | 'b'; pad?: number; radius?: number; tail?: XY; grid?: boolean }
  | { k: 'img'; x: number; y: number; w: number; h: number; src: string }
  | { k: 'glyph'; x: number; y: number; s: string; size: number; c?: string; ring?: boolean };

export interface View {
  ch: Chart; w: number; h: number;
  X(t: number): number; Y(p: number): number; P(y: number): number;
  I(t: number): number; XI(i: number): number;
}

export interface Tool {
  id: string; name: string; cat: string; n: number; icon: string; ready?: boolean;
  /** default colour */ c?: string;
  geom?(P: XY[], d: Dwg, v: View): Prim[];
  /** tools placed with one tap that create more points (positions) */
  init?(pt: Pt, v: View): Pt[];
  /** called once when the drawing is finished (e.g. copy bars) */
  finish?(d: Dwg, v: View): void;
  /** drawn with the finger directly (brush, highlighter) */
  free?: boolean;
  /** has editable text; default text */
  text?: string;
  /** needs a choice before placing (emoji, icon, sticker, image) */
  pick?: 'emoji' | 'sticker' | 'icon' | 'image';
  handles?(P: XY[], d: Dwg, v: View): XY[];
  setHandle?(d: Dwg, i: number, pt: Pt, v: View): void;
}

export const CATS: [string, string][] = [
  ['trend', 'Trend tools'], ['fib', 'Gann and Fibonacci'], ['pattern', 'Patterns'], ['forecast', 'Forecasting and measurement'],
  ['shape', 'Geometric shapes'], ['note', 'Annotation'], ['visual', 'Visuals'],
];

/** Pivra's colour: default for every drawing and for the drawing crosshair */
const BLUE = '#7b6cff';
const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618, 3.618, 4.236];
const FIBC = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#787b86', '#2962ff', '#f23645', '#9c27b0', '#e91e63'];
const FIBTIME = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144];

// ---------- geometry helpers ----------
const mid = (a: XY, b: XY): XY => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const add = (a: XY, d: XY): XY => [a[0] + d[0], a[1] + d[1]];
/** extend a→b: 'r' past b, 'b' both ways (long enough to leave any screen) */
function ext(a: XY, b: XY, mode: 'r' | 'b'): [XY, XY] {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  if (L < 1e-6) return [a, b];
  const k = 30000 / L;
  const far: XY = [a[0] + dx * k, a[1] + dy * k];
  return mode === 'r' ? [a, far] : [[a[0] - dx * k, a[1] - dy * k], far];
}
const yOn = (a: XY, b: XY, x: number) => (b[0] === a[0] ? a[1] : a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]));
function alpha(c: string, a: number) {
  const m = /^#([0-9a-f]{6})$/i.exec(c); if (!m) return c;
  const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
function arrowHead(from: XY, to: XY, size = 10): XY[] {
  const a = Math.atan2(to[1] - from[1], to[0] - from[0]);
  return [[to[0] - size * Math.cos(a - 0.45), to[1] - size * Math.sin(a - 0.45)], to, [to[0] - size * Math.cos(a + 0.45), to[1] - size * Math.sin(a + 0.45)]];
}
function distSeg(px: number, py: number, a: XY, b: XY) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  let t = L ? ((px - a[0]) * dx + (py - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}
function inPoly(x: number, y: number, pts: XY[]) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
export function fmtDur(ms: number) {
  const m = Math.round(Math.abs(ms) / 60000), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60), mm = m % 60;
  if (d >= 1) return d + 'd' + (h ? ' ' + h + 'h' : '');
  if (h >= 1) return h + 'h' + (mm ? ' ' + mm + 'm' : '');
  return mm + 'm';
}
const compact = (v: number) => v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(2) + 'K' : v.toFixed(2);
const pctTxt = (a: number, b: number) => (a ? ((b - a) / a * 100) : 0).toFixed(2) + '%';
const sgn = (v: number, s: string) => (v >= 0 ? '+' : '−') + s.replace(/^-/, '');

// ---------- icons (28×28, stroke) ----------
const L = (x1: number, y1: number, x2: number, y2: number) => `M${x1} ${y1}L${x2} ${y2}`;
const O = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="2"/>`;
const ic = (d: string, extra = '') => `<path d="${d}"/>${extra}`;
const T = (x: number, y: number, s: string) => `<text x="${x}" y="${y}" font-size="7" text-anchor="middle" stroke="none" fill="currentColor" font-weight="700">${s}</text>`;

// ---------- tool geometry ----------
function lineTool(mode: '' | 'r' | 'b'): Tool['geom'] {
  return (P) => { const [a, b] = mode ? ext(P[0], P[1], mode) : [P[0], P[1]]; return [{ k: 'line', a, b }]; };
}
function channel(P: XY[]): { l2: [XY, XY]; off: number } {
  const off = P[2] ? P[2][1] - yOn(P[0], P[1], P[2][0]) : 0;
  return { l2: [[P[0][0], P[0][1] + off], [P[1][0], P[1][1] + off]], off };
}
function pitchfork(kind: 'std' | 'schiff' | 'mschiff' | 'inside'): Tool['geom'] {
  return (P, d) => {
    const [p1, p2, p3] = P; const out: Prim[] = [];
    if (!p2) return [{ k: 'line', a: p1, b: p1 }];
    if (!p3) return [{ k: 'line', a: p1, b: p2 }];
    const M = mid(p2, p3);
    const O: XY = kind === 'schiff' ? [p1[0], (p1[1] + p2[1]) / 2] : kind === 'mschiff' ? mid(p1, p2) : p1;
    const dir: XY = [M[0] - O[0], M[1] - O[1]];
    const ray = (s: XY) => ext(s, add(s, dir), 'r');
    const med = ray(O), t1 = ray(p2), t2 = ray(p3);
    out.push({ k: 'poly', pts: [t1[0], t1[1], med[1], M], close: true, fill: alpha(d.s.c, 0.08), stroke: false, nohit: true });
    out.push({ k: 'poly', pts: [M, med[1], t2[1], t2[0]], close: true, fill: alpha('#f23645', 0.06), stroke: false, nohit: true });
    out.push({ k: 'line', a: med[0], b: med[1], c: '#f23645' }, { k: 'line', a: t1[0], b: t1[1] }, { k: 'line', a: t2[0], b: t2[1] }, { k: 'line', a: p2, b: p3 });
    if (kind !== 'std') out.push({ k: 'line', a: p1, b: O, dash: [4, 4] });
    if (kind === 'inside') { const q1 = ray(mid(p2, M)), q2 = ray(mid(M, p3)); out.push({ k: 'line', a: q1[0], b: q1[1], dash: [4, 4] }, { k: 'line', a: q2[0], b: q2[1], dash: [4, 4] }); }
    return out;
  };
}
function rangeGeom(kind: 'price' | 'date' | 'both', d: Dwg, P: XY[], v: View): Prim[] {
  const [a, b] = P; if (!b) return [];
  const up = d.pts[1].p >= d.pts[0].p, fwd = b[0] >= a[0];
  const c = kind === 'date' ? (fwd ? BLUE : '#f23645') : up ? BLUE : '#f23645';
  const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
  const out: Prim[] = [{ k: 'poly', pts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], close: true, fill: alpha(c, 0.2), stroke: false, hitFill: true }];
  const edge = kind !== 'both';
  const lines: string[] = [];
  if (kind !== 'date') {
    const mx = (x0 + x1) / 2;
    if (edge) out.push({ k: 'line', a: [x0, a[1]], b: [x1, a[1]], c }, { k: 'line', a: [x0, b[1]], b: [x1, b[1]], c });
    out.push({ k: 'line', a: [mx, a[1]], b: [mx, b[1]], c }, { k: 'poly', pts: arrowHead([mx, a[1]], [mx, b[1]], 7), c });
    const dp = d.pts[1].p - d.pts[0].p;
    lines.push(`${sgn(dp, v.ch.fmtP(dp))} (${sgn(dp, pctTxt(d.pts[0].p, d.pts[1].p))})`);
  }
  if (kind !== 'price') {
    const my = (y0 + y1) / 2;
    if (edge) out.push({ k: 'line', a: [a[0], y0], b: [a[0], y1], c }, { k: 'line', a: [b[0], y0], b: [b[0], y1], c });
    out.push({ k: 'line', a: [a[0], my], b: [b[0], my], c }, { k: 'poly', pts: arrowHead([a[0], my], [b[0], my], 7), c });
    const i0 = Math.round(v.I(d.pts[0].t)), i1 = Math.round(v.I(d.pts[1].t));
    let vol = 0; for (let i = Math.max(0, Math.min(i0, i1)); i <= Math.min(v.ch.bars.length - 1, Math.max(i0, i1)); i++) vol += v.ch.bars[i].v;
    lines.push(`${i1 - i0} bars, ${fmtDur(d.pts[1].t - d.pts[0].t)}`);
    if (vol) lines.push('Vol ' + compact(vol));
  }
  const lh = 17, bh = lines.length * lh + 8;
  const top = (kind !== 'date' && up) ? y0 - 6 - bh : y1 + 6;
  out.push({ k: 'box', x: (x0 + x1) / 2, y: top, lines, bg: c, lh });
  return out;
}
function fibLevels(d: Dwg, v: View, price: (l: number) => number, xa: number, xb: number, extra: Prim[] = []): Prim[] {
  const out: Prim[] = [];
  const ys = FIB.map(l => v.Y(price(l)));
  for (let i = 0; i < FIB.length - 1; i++) out.push({ k: 'poly', pts: [[xa, ys[i]], [xb, ys[i]], [xb, ys[i + 1]], [xa, ys[i + 1]]], close: true, fill: alpha(FIBC[i + 1], 0.1), stroke: false, nohit: i > 5 });
  FIB.forEach((l, i) => {
    out.push({ k: 'line', a: [xa, ys[i]], b: [xb, ys[i]], c: FIBC[i] });
    out.push({ k: 'text', x: Math.min(xa, xb) - 4, y: ys[i], s: `${l} (${v.ch.fmtP(price(l))})`, al: 'right', bl: 'middle', c: FIBC[i] });
  });
  return out.concat(extra);
}
function position(long: boolean): Partial<Tool> {
  return {
    n: 1,
    init(pt, v) {
      const span = Math.abs(v.P(0) - v.P(v.h)) * 0.06;
      const t1 = v.ch.indexToTime(Math.round(v.I(pt.t)) + 24);
      return [pt, { t: t1, p: pt.p }, { t: pt.t, p: pt.p + (long ? 2 : -2) * span }, { t: pt.t, p: pt.p - (long ? 1 : -1) * span }];
    },
    handles(P) { return [P[0], P[1], P[2], P[3]]; },
    setHandle(d, i, pt) {
      const q = d.pts;
      if (i === 0) { q[0] = { ...pt }; q[2].t = q[3].t = pt.t; q[1].p = pt.p; }
      else if (i === 1) q[1] = { t: pt.t, p: q[0].p };
      else q[i] = { t: q[0].t, p: pt.p };
    },
    geom(P, d, v) {
      const [e, r, tp, sl] = P; if (!tp) return [];
      const x0 = Math.min(e[0], r[0]), x1 = Math.max(e[0], r[0]);
      const box = (y0: number, y1: number, c: string): Prim => ({ k: 'poly', pts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], close: true, fill: alpha(c, 0.22), stroke: false, hitFill: true });
      const pe = d.pts[0].p, pt = d.pts[2].p, ps = d.pts[3].p;
      const rr = Math.abs(pe - ps) ? Math.abs(pt - pe) / Math.abs(pe - ps) : 0;
      const cx = (x0 + x1) / 2;
      const tpTop = tp[1] < e[1];
      return [
        box(e[1], tp[1], '#089981'), box(e[1], sl[1], '#f23645'),
        { k: 'line', a: [x0, e[1]], b: [x1, e[1]], c: '#b2b5be' },
        { k: 'text', x: cx, y: tp[1] + (tpTop ? -12 : 12), s: `Target: ${v.ch.fmtP(pt)} (${pctTxt(pe, pt).replace('-', '')}) ${v.ch.fmtP(Math.abs(pt - pe))}`, al: 'center', c: '#fff', bg: '#089981' },
        { k: 'text', x: cx, y: sl[1] + (tpTop ? 12 : -12), s: `Stop: ${v.ch.fmtP(ps)} (${pctTxt(pe, ps).replace('-', '')}) ${v.ch.fmtP(Math.abs(pe - ps))}`, al: 'center', c: '#fff', bg: '#f23645' },
        { k: 'text', x: cx, y: e[1] + (tpTop ? 12 : -12), s: `Risk/Reward ratio: ${rr.toFixed(2)}`, al: 'center', c: '#fff', bg: '#3a414d' },
      ];
    },
  };
}

const t = (id: string, name: string, cat: string, n: number, icon: string, more: Partial<Tool> = {}): Tool => ({ id, name, cat, n, icon, ...more });

export const TOOLS: Tool[] = [
  // ---- trend ----
  t('trendline', 'Trendline', 'trend', 2, ic(L(7, 21, 21, 7), O(7, 21) + O(21, 7)), { ready: true, geom: lineTool('') }),
  t('ray', 'Ray', 'trend', 2, ic(L(7, 21, 24, 4), O(7, 21) + O(14, 14)), { ready: true, geom: lineTool('r') }),
  t('infoline', 'Info Line', 'trend', 2, ic(L(6, 21, 18, 9) + 'M17 17h7v5h-7z', O(6, 21) + O(18, 9)), {
    ready: true,
    geom(P, d, v) {
      const out: Prim[] = [{ k: 'line', a: P[0], b: P[1] }]; if (!d.pts[1]) return out;
      const dp = d.pts[1].p - d.pts[0].p, bars = Math.round(v.I(d.pts[1].t) - v.I(d.pts[0].t));
      const ang = Math.atan2(P[0][1] - P[1][1], P[1][0] - P[0][0]) * 180 / Math.PI;
      const lines = [`${sgn(dp, v.ch.fmtP(dp))} (${sgn(dp, pctTxt(d.pts[0].p, d.pts[1].p))})`, `${bars} bars, ${fmtDur(d.pts[1].t - d.pts[0].t)}`, `${ang.toFixed(2)}°`];
      lines.forEach((s, i) => out.push({ k: 'text', x: P[1][0] + 10, y: P[1][1] + 14 + i * 15, s, al: 'left', c: '#e8edf3', bg: '#1e2530' }));
      return out;
    },
  }),
  t('extended', 'Extended line', 'trend', 2, ic(L(4, 24, 24, 4), O(10, 18) + O(18, 10)), { ready: true, geom: lineTool('b') }),
  t('trendangle', 'Trend angle', 'trend', 2, ic(L(7, 21, 20, 8) + L(7, 21, 24, 21) + 'M13 21a6 6 0 0 0-1.8-4.2', O(7, 21) + O(20, 8)), {
    ready: true,
    geom(P) {
      const [a, b] = P; const out: Prim[] = [{ k: 'line', a, b }]; if (!b) return out;
      const ang = Math.atan2(a[1] - b[1], b[0] - a[0]);
      out.push({ k: 'line', a, b: [a[0] + 70, a[1]], dash: [4, 4], nohit: true });
      out.push({ k: 'ell', cx: a[0], cy: a[1], rx: 40, ry: 40, a0: Math.min(0, -ang), a1: Math.max(0, -ang), nohit: true });
      out.push({ k: 'text', x: a[0] + 46, y: a[1] - (ang > 0 ? 10 : -10), s: (ang * 180 / Math.PI).toFixed(2) + '°', al: 'left' });
      return out;
    },
  }),
  t('hline', 'Horizontal line', 'trend', 1, ic(L(3, 14, 25, 14), O(14, 14)), { ready: true, geom: (P, d, v) => [{ k: 'line', a: [0, P[0][1]], b: [v.w, P[0][1]] }] }),
  t('hray', 'Horizontal ray', 'trend', 1, ic(L(8, 14, 25, 14), O(6, 14)), { ready: true, geom: (P, d, v) => [{ k: 'line', a: P[0], b: [v.w + 10, P[0][1]] }] }),
  t('vline', 'Vertical line', 'trend', 1, ic(L(14, 3, 14, 25), O(14, 14)), { ready: true, geom: (P, d, v) => [{ k: 'line', a: [P[0][0], 0], b: [P[0][0], v.h] }] }),
  t('crossline', 'Crossline', 'trend', 1, ic(L(14, 3, 14, 25) + L(3, 14, 25, 14), O(14, 14)), { ready: true, geom: (P, d, v) => [{ k: 'line', a: [P[0][0], 0], b: [P[0][0], v.h] }, { k: 'line', a: [0, P[0][1]], b: [v.w, P[0][1]] }] }),
  t('pchannel', 'Parallel channel', 'trend', 3, ic(L(5, 17, 17, 5) + L(11, 23, 23, 11), O(5, 17) + O(17, 5) + O(17, 17)), {
    ready: true,
    geom(P, d) {
      if (!P[1]) return [];
      const { l2 } = channel(P); const m: [XY, XY] = [mid(P[0], l2[0]), mid(P[1], l2[1])];
      return [{ k: 'poly', pts: [P[0], P[1], l2[1], l2[0]], close: true, fill: alpha(d.s.c, 0.1), stroke: false, hitFill: true },
        { k: 'line', a: P[0], b: P[1] }, { k: 'line', a: l2[0], b: l2[1] }, { k: 'line', a: m[0], b: m[1], dash: [5, 5], alpha: 0.6 }];
    },
    handles(P) { if (!P[2]) return P; const { l2 } = channel(P); return [P[0], P[1], mid(l2[0], l2[1])]; },
    setHandle(d, i, pt, v) {
      if (i < 2) { d.pts[i] = pt; return; }
      // the third handle sits in the middle of the second line: only its vertical offset matters
      d.pts[2] = { t: v.ch.indexToTime((v.I(d.pts[0].t) + v.I(d.pts[1].t)) / 2), p: pt.p };
    },
  }),
  t('regression', 'Regression trend', 'trend', 2, ic('M5 12l17-6v8L5 20z' + L(5, 16, 22, 10), O(5, 16) + O(22, 10)), {
    ready: true,
    geom(P, d, v) {
      const r = regression(d, v); if (!r) return [{ k: 'line', a: P[0], b: P[1] ?? P[0] }];
      return [{ k: 'poly', pts: [r.up[0], r.up[1], r.dn[1], r.dn[0]], close: true, fill: alpha(d.s.c, 0.1), stroke: false, hitFill: true },
        { k: 'line', a: r.mid[0], b: r.mid[1], c: '#f23645' }, { k: 'line', a: r.up[0], b: r.up[1] }, { k: 'line', a: r.dn[0], b: r.dn[1] }];
    },
    handles(P, d, v) { const r = regression(d, v); return r ? r.mid : P; },
  }),
  t('flattop', 'Flat top/bottom', 'trend', 3, ic(L(5, 11, 20, 6) + L(5, 20, 20, 20), O(5, 11) + O(20, 6) + O(12, 20)), {
    ready: true,
    geom(P, d) {
      if (!P[1]) return []; const y = P[2] ? P[2][1] : P[1][1];
      return [{ k: 'poly', pts: [P[0], P[1], [P[1][0], y], [P[0][0], y]], close: true, fill: alpha(d.s.c, 0.1), stroke: false, hitFill: true },
        { k: 'line', a: P[0], b: P[1] }, { k: 'line', a: [P[0][0], y], b: [P[1][0], y] }];
    },
    handles(P) { return P[2] ? [P[0], P[1], [(P[0][0] + P[1][0]) / 2, P[2][1]]] : P; },
    setHandle(d, i, pt, v) { d.pts[i] = i < 2 ? pt : { t: v.ch.indexToTime((v.I(d.pts[0].t) + v.I(d.pts[1].t)) / 2), p: pt.p }; },
  }),
  t('disjoint', 'Disjoint channel', 'trend', 3, ic(L(6, 10, 20, 5) + L(6, 18, 20, 23), O(6, 10) + O(20, 5) + O(6, 18)), {
    ready: true,
    geom(P, d) {
      if (!P[1]) return []; const s = P[2] ?? P[0];
      const e: XY = [s[0] + P[1][0] - P[0][0], s[1] - (P[1][1] - P[0][1])];
      return [{ k: 'poly', pts: [P[0], P[1], e, s], close: true, fill: alpha(d.s.c, 0.1), stroke: false, hitFill: true }, { k: 'line', a: P[0], b: P[1] }, { k: 'line', a: s, b: e }];
    },
  }),
  t('pitchfork', 'Pitchfork', 'trend', 3, ic(L(5, 20, 16, 9) + L(9, 6, 24, 20) + L(13, 4, 25, 14) + L(7, 10, 21, 23), O(5, 20)), { ready: true, geom: pitchfork('std') }),
  t('schiff', 'Schiff pitchfork', 'trend', 3, ic(L(5, 22, 23, 22) + L(9, 6, 24, 20) + L(13, 4, 25, 14) + L(7, 12, 21, 23), O(5, 22)), { ready: true, geom: pitchfork('schiff') }),
  t('mschiff', 'Modified Schiff pitchfork', 'trend', 3, ic(L(4, 22, 24, 22) + L(8, 7, 24, 20) + L(13, 4, 25, 14) + L(6, 13, 21, 23), O(8, 22)), { ready: true, geom: pitchfork('mschiff') }),
  t('insidepf', 'Inside pitchfork', 'trend', 3, ic(L(5, 22, 23, 22) + L(11, 6, 14, 22) + L(16, 5, 18, 20) + L(20, 7, 22, 19), O(5, 22)), { ready: true, geom: pitchfork('inside') }),

  // ---- gann & fibonacci ----
  t('fibret', 'Fib retracement', 'fib', 2, ic(L(5, 7, 23, 7) + L(5, 12, 23, 12) + L(5, 17, 23, 17) + L(5, 22, 23, 22), O(5, 22) + O(23, 7)), {
    ready: true, c: '#787b86',
    geom(P, d, v) {
      if (!P[1]) return [];
      const p0 = d.pts[0].p, p1 = d.pts[1].p;
      return fibLevels(d, v, l => p1 + (p0 - p1) * l, Math.min(P[0][0], P[1][0]), Math.max(P[0][0], P[1][0]), [{ k: 'line', a: P[0], b: P[1], dash: [4, 4], c: '#787b86' }]);
    },
  }),
  t('fibext', 'Trend-based fib extension', 'fib', 3, ic(L(8, 10, 23, 10) + L(8, 15, 23, 15) + L(8, 20, 23, 20) + 'M6 12l8-6 4 3', O(6, 12) + O(14, 6) + O(18, 9)), {
    ready: true, c: '#787b86',
    geom(P, d, v) {
      if (!P[1]) return [];
      const extra: Prim[] = [{ k: 'line', a: P[0], b: P[1], dash: [4, 4], c: '#787b86' }];
      if (!P[2]) return extra;
      extra.push({ k: 'line', a: P[1], b: P[2], dash: [4, 4], c: '#787b86' });
      const dp = d.pts[1].p - d.pts[0].p, base = d.pts[2].p;
      const w = Math.max(40, Math.abs(P[1][0] - P[0][0]));
      return fibLevels(d, v, l => base + dp * l, P[2][0], P[2][0] + w, extra);
    },
  }),
  t('fibchannel', 'Fib channel', 'fib', 3, ic(L(5, 13, 20, 5) + L(5, 18, 22, 9) + L(6, 23, 24, 14), O(5, 13) + O(20, 5)), {
    ready: true, c: '#787b86',
    geom(P, d) {
      if (!P[1]) return [];
      const off = channel(P).off; const out: Prim[] = [];
      const sh = (l: number): [XY, XY] => [[P[0][0], P[0][1] + off * l], [P[1][0], P[1][1] + off * l]];
      for (let i = 0; i < FIB.length - 1 && P[2]; i++) { const a = sh(FIB[i]), b = sh(FIB[i + 1]); out.push({ k: 'poly', pts: [a[0], a[1], b[1], b[0]], close: true, fill: alpha(FIBC[i + 1], 0.08), stroke: false, nohit: true }); }
      (P[2] ? FIB : [0]).forEach((l, i) => { const [a, b] = sh(l); out.push({ k: 'line', a, b, c: FIBC[i] }, { k: 'text', x: a[0] - 4, y: a[1], s: String(l), al: 'right', c: FIBC[i] }); });
      return out;
    },
  }),
  t('fibtime', 'Fib time zone', 'fib', 2, ic(L(6, 4, 6, 24) + L(11, 4, 11, 24) + L(16, 4, 16, 24) + L(23, 4, 23, 24), O(6, 14) + O(11, 20)), {
    ready: true, c: BLUE,
    geom(P, d, v) {
      if (!P[1]) return [{ k: 'line', a: [P[0][0], 0], b: [P[0][0], v.h] }];
      const i0 = v.I(d.pts[0].t), di = v.I(d.pts[1].t) - i0; const out: Prim[] = [{ k: 'line', a: P[0], b: P[1], dash: [4, 4], c: '#787b86' }];
      for (const k of FIBTIME) { const x = v.XI(i0 + di * k); if (x < -50 || x > v.w + 50) continue; out.push({ k: 'line', a: [x, 0], b: [x, v.h] }, { k: 'text', x: x + 4, y: v.h - 10, s: String(k), al: 'left' }); }
      return out;
    },
  }),
  t('fibfan', 'Fib speed resistance fan', 'fib', 2, ic(L(5, 23, 23, 5) + L(5, 23, 24, 12) + L(5, 23, 14, 4) + L(5, 4, 5, 23) + L(5, 23, 24, 23))),
  t('fibtimetrend', 'Trend-based fib time', 'fib', 3, ic(L(14, 5, 14, 24) + L(19, 5, 19, 24) + L(24, 5, 24, 24) + 'M5 8l4 14 4-8', O(5, 8) + O(9, 22))),
  t('fibcircles', 'Fib circles', 'fib', 2, '<circle cx="14" cy="14" r="10"/><circle cx="14" cy="14" r="6.5"/><circle cx="14" cy="14" r="3"/>'),
  t('fibspiral', 'Fib spiral', 'fib', 2, ic('M14 14a3 3 0 1 1 3 3 6 6 0 1 1 6-6' + L(8, 20, 23, 7), O(14, 14))),
  t('fibarcs', 'Fib speed resistance arcs', 'fib', 2, ic('M5 9a9 9 0 0 0 18 0M8 9a6 6 0 0 0 12 0M11 9a3 3 0 0 0 6 0', O(14, 9))),
  t('fibwedge', 'Fib wedge', 'fib', 3, ic(L(6, 5, 6, 23) + L(6, 23, 23, 23) + 'M6 9a14 14 0 0 1 14 14M6 15a8 8 0 0 1 8 8', O(6, 5) + O(6, 23) + O(23, 23))),
  t('pitchfan', 'Pitchfan', 'fib', 3, ic(L(5, 23, 24, 6) + L(5, 23, 24, 13) + L(5, 23, 17, 4) + L(10, 6, 24, 18), O(5, 23))),
  t('gannbox', 'Gann box', 'fib', 2, ic('M5 5h18v18H5zM5 11h18M5 17h18M11 5v18M17 5v18', O(5, 23) + O(23, 5))),
  t('gannfixed', 'Gann fixed square', 'fib', 2, ic('M5 5h18v18H5zM5 14h18M14 5v18' + L(5, 23, 23, 5) + L(5, 5, 23, 23))),
  t('gannsquare', 'Gann square', 'fib', 2, ic('M5 5h18v18H5zM5 11h18M5 17h18M11 5v18M17 5v18' + L(5, 23, 23, 5), O(23, 5))),
  t('gannfan', 'Gann fan', 'fib', 2, ic(L(5, 23, 24, 5) + L(5, 23, 24, 14) + L(5, 23, 14, 4) + L(5, 23, 24, 20) + L(5, 23, 9, 4), O(5, 23))),

  // ---- patterns ----
  t('xabcd', 'XABCD pattern', 'pattern', 5, ic('M4 22l5-17 6 10 6-11 3 17L9 5M15 15l9 6', O(4, 22) + O(9, 5) + O(15, 15) + O(21, 4) + O(24, 21))),
  t('cypher', 'Cypher pattern', 'pattern', 5, ic('M4 22l5-17 6 10 6-11 3 17L9 5', O(4, 22) + O(9, 5) + O(15, 15) + O(21, 4) + O(24, 21) + T(15, 24, 'C'))),
  t('hs', 'Head and shoulders', 'pattern', 7, ic('M3 20l4-8 3 5 4-12 4 12 3-5 4 8M5 17h18', O(7, 12) + O(14, 5) + O(21, 12))),
  t('abcd', 'ABCD pattern', 'pattern', 4, ic('M5 22l4-16 15 4-4 13zM5 22l15-3M9 6l11 13', O(5, 22) + O(9, 6) + O(24, 10) + O(20, 23))),
  t('trianglepat', 'Triangle pattern', 'pattern', 4, ic('M5 4v20l20-10zM5 4l8 16M5 24l8-15', O(5, 4) + O(5, 24) + O(13, 9))),
  t('threedrives', 'Three drives pattern', 'pattern', 7, ic('M3 20l4-9 3 6 4-10 3 7 4-11 3 13', O(7, 11) + O(14, 7) + O(21, 3))),
  t('ewimpulse', 'Elliott impulse wave (1·2·3·4·5)', 'pattern', 6, ic('M3 22l5-6 3 4 5-8 3 4 5-7', O(8, 16) + O(16, 12) + O(24, 9) + T(8, 8, '1') + T(23, 6, '5'))),
  t('ewcorrection', 'Elliott correction wave (A·B·C)', 'pattern', 4, ic('M4 10l7 9 5-6 8 9', O(11, 19) + O(16, 13) + O(24, 22) + T(11, 7, 'A') + T(20, 7, 'C'))),
  t('ewtriangle', 'Elliott triangle wave (A·B·C·D·E)', 'pattern', 6, ic('M3 8l5 12 5-9 4 7 4-5 4 3', O(8, 20) + O(13, 11) + O(17, 18) + T(9, 6, 'A') + T(21, 6, 'E'))),
  t('ewdouble', 'Elliott double combo wave (W·X·Y)', 'pattern', 4, ic('M4 20l6-8 5 5 9-10', O(10, 12) + O(15, 17) + O(24, 7) + T(10, 6, 'W') + T(22, 4, 'Y'))),
  t('ewtriple', 'Elliott triple combo wave (W·X·Y·X·Z)', 'pattern', 6, ic('M3 20l5-8 4 5 4-6 4 4 5-7', O(8, 12) + O(16, 11) + O(25, 8) + T(9, 6, 'W') + T(22, 4, 'Z'))),
  t('cyclic', 'Cyclic lines', 'pattern', 2, ic(L(6, 4, 6, 24) + L(11, 4, 11, 24) + L(16, 4, 16, 24) + L(21, 4, 21, 24), O(6, 14) + O(11, 14))),
  t('timecycles', 'Time cycles', 'pattern', 2, ic('M3 16a5 5 0 0 1 10 0M13 16a5 5 0 0 1 10 0', O(8, 18) + O(18, 18))),
  t('sine', 'Sine line', 'pattern', 2, ic('M4 16c3-14 7-14 10 0s7 14 10 0', O(4, 16) + O(14, 16))),

  // ---- forecasting & measurement ----
  t('long', 'Long position', 'forecast', 1, ic(L(5, 6, 23, 6) + L(5, 14, 23, 14) + L(5, 22, 23, 22), O(5, 6) + O(5, 22) + T(14, 12, 'L')), { ready: true, ...position(true) }),
  t('short', 'Short position', 'forecast', 1, ic(L(5, 6, 23, 6) + L(5, 14, 23, 14) + L(5, 22, 23, 22), O(5, 6) + O(5, 22) + T(14, 20, 'S')), { ready: true, ...position(false) }),
  t('posforecast', 'Position forecast', 'forecast', 2, ic('M6 10h3v8H6zM6 8v12M13 8h3v8h-3zM14 6v12M22 5v8M22 16v1')),
  t('barspattern', 'Bars pattern', 'forecast', 2, ic('M5 10h3v8H5zM6 7v14M12 9h3v6h-3zM13 6v12M19 8h3v9h-3zM20 5v14')),
  t('ghost', 'Ghost feed', 'forecast', 2, ic('M5 20l4-3M10 12h3v6h-3zM11 10v10M16 8h3v6h-3zM17 6v10', O(23, 8))),
  t('sector', 'Sector', 'forecast', 3, ic('M7 5v17h15A15 15 0 0 0 7 5', O(7, 5) + O(7, 22) + O(22, 22))),
  t('avwap', 'Anchored VWAP', 'forecast', 1, ic('M8 9h3v9H8zM9 6v15M15 8h3v9h-3zM16 5v15M4 17l20-6', O(4, 17))),
  t('frvp', 'Fixed range volume profile', 'forecast', 2, ic('M7 5v18M7 8h7M7 12h10M7 16h5M22 5v18', O(7, 23) + O(22, 5))),
  t('avp', 'Anchored volume profile', 'forecast', 1, ic('M22 5v18M22 8h-7M22 12h-10M22 16h-5M4 14h6', O(4, 14))),
  t('pricerange', 'Price range', 'forecast', 2, ic(L(5, 5, 21, 5) + L(5, 23, 21, 23) + L(13, 5, 13, 23), O(21, 5) + O(5, 23)), { ready: true, geom: (P, d, v) => rangeGeom('price', d, P, v) }),
  t('daterange', 'Date range', 'forecast', 2, ic(L(5, 5, 5, 23) + L(23, 5, 23, 23) + L(5, 14, 23, 14), O(5, 23) + O(23, 5)), { ready: true, geom: (P, d, v) => rangeGeom('date', d, P, v) }),
  t('dprange', 'Date and price range', 'forecast', 2, ic('M5 5h18v18H5zM14 9v10M9 14h10', O(5, 23) + O(23, 5)), { ready: true, geom: (P, d, v) => rangeGeom('both', d, P, v) }),

  // ---- geometric shapes ----
  t('brush', 'Brush', 'shape', 0, ic('M5 22c3 0 4-2 4-4s3-3 4-1-1 5-8 5zM13 15l9-9')),
  t('highlighter', 'Highlighter', 'shape', 0, ic('M8 23l-3-3 9-9 4 4-9 9zM14 11l4-6 5 5-6 4')),
  t('arrowmarker', 'Arrow marker', 'shape', 2, ic('M6 22l11-11-3-3h9v9l-3-3L9 25z'), {
    ready: true,
    geom(P, d) {
      const [a, b] = P; if (!b) return [];
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), L2 = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const hw = 5, hh = Math.min(22, L2 * 0.45), hwid = 13;
      const R = (x: number, y: number): XY => [a[0] + x * Math.cos(ang) - y * Math.sin(ang), a[1] + x * Math.sin(ang) + y * Math.cos(ang)];
      return [{ k: 'poly', pts: [R(0, -hw), R(L2 - hh, -hw), R(L2 - hh, -hwid), R(L2, 0), R(L2 - hh, hwid), R(L2 - hh, hw), R(0, hw)], close: true, fill: d.s.c, hitFill: true }];
    },
  }),
  t('arrow', 'Arrow', 'shape', 2, ic(L(6, 22, 21, 7) + 'M15 7h6v6', O(6, 22)), { ready: true, geom: (P) => P[1] ? [{ k: 'line', a: P[0], b: P[1] }, { k: 'poly', pts: arrowHead(P[0], P[1], 12) }] : [] }),
  t('arrowup', 'Arrow mark up', 'shape', 1, ic('M14 5l8 9h-5v9h-6v-9H6z'), {
    ready: true, c: '#089981',
    geom: (P, d) => { const [x, y] = P[0]; return [{ k: 'poly', pts: [[x, y], [x + 11, y + 12], [x + 5, y + 12], [x + 5, y + 26], [x - 5, y + 26], [x - 5, y + 12], [x - 11, y + 12]], close: true, fill: d.s.c, hitFill: true }]; },
  }),
  t('arrowdown', 'Arrow mark down', 'shape', 1, ic('M14 23l8-9h-5V5h-6v9H6z'), {
    ready: true, c: '#f23645',
    geom: (P, d) => { const [x, y] = P[0]; return [{ k: 'poly', pts: [[x, y], [x + 11, y - 12], [x + 5, y - 12], [x + 5, y - 26], [x - 5, y - 26], [x - 5, y - 12], [x - 11, y - 12]], close: true, fill: d.s.c, hitFill: true }]; },
  }),
  t('rect', 'Rectangle', 'shape', 2, ic('M6 6h16v16H6z', O(6, 6) + O(22, 6) + O(6, 22) + O(22, 22)), {
    ready: true,
    geom(P, d) { const [a, b] = P; if (!b) return []; return [{ k: 'poly', pts: [a, [b[0], a[1]], b, [a[0], b[1]]], close: true, fill: alpha(d.s.c, 0.15), hitFill: true }]; },
  }),
  t('rotrect', 'Rotated rectangle', 'shape', 3, ic('M14 4l10 10-10 10L4 14z', O(14, 4) + O(24, 14) + O(4, 14))),
  t('path', 'Path', 'shape', 0, ic('M4 18l6-6 5 4 9-8M20 8h4v4', O(10, 12) + O(15, 16))),
  t('circle', 'Circle', 'shape', 2, '<circle cx="14" cy="14" r="9"/>' + O(14, 14) + O(23, 14), {
    ready: true,
    geom(P, d) { const [a, b] = P; if (!b) return []; const r = Math.hypot(b[0] - a[0], b[1] - a[1]); return [{ k: 'ell', cx: a[0], cy: a[1], rx: r, ry: r, fill: alpha(d.s.c, 0.15), hitFill: true }]; },
  }),
  t('ellipse', 'Ellipse', 'shape', 2, '<ellipse cx="14" cy="14" rx="10" ry="6.5"/>' + O(4, 14) + O(24, 14), {
    ready: true,
    geom(P, d) { const [a, b] = P; if (!b) return []; return [{ k: 'ell', cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, rx: Math.abs(b[0] - a[0]) / 2, ry: Math.abs(b[1] - a[1]) / 2, fill: alpha(d.s.c, 0.15), hitFill: true }]; },
  }),
  t('polyline', 'Polyline', 'shape', 0, ic('M6 20l3-12 9-2 4 9-8 6z', O(6, 20) + O(9, 8) + O(18, 6) + O(22, 15))),
  t('triangle', 'Triangle', 'shape', 3, ic('M6 5v18h17z', O(6, 5) + O(6, 23) + O(23, 23)), {
    ready: true,
    geom(P, d) { if (!P[1]) return []; return [{ k: 'poly', pts: P[2] ? P : [P[0], P[1]], close: !!P[2], fill: P[2] ? alpha(d.s.c, 0.15) : undefined, hitFill: true }]; },
  }),
  t('arc', 'Arc', 'shape', 3, ic('M6 20a12 12 0 0 1 16-14', O(6, 20) + O(22, 6))),
  t('curve', 'Curve', 'shape', 3, ic('M6 22C6 12 12 7 22 6', O(6, 22) + O(22, 6))),
  t('doublecurve', 'Double curve', 'shape', 4, ic('M8 23c-6-3 2-8 6-9s8-6 3-9', O(8, 23) + O(17, 5))),

  // ---- annotation ----
  t('text', 'Text', 'note', 1, ic('M7 6h14M14 6v17M11 23h6')),
  t('note', 'Note', 'note', 1, ic('M6 5h16v12H6zM14 17v4M11 9h6M14 9v6', O(14, 23))),
  t('pricenote', 'Price note', 'note', 2, ic('M6 5h16v12H6zM14 17v4', O(14, 23) + T(14, 14, '$'))),
  t('pin', 'Pin', 'note', 1, ic('M14 24s-7-7-7-12a7 7 0 0 1 14 0c0 5-7 12-7 12z', '<circle cx="14" cy="12" r="2.5"/>')),
  t('table', 'Table', 'note', 1, ic('M5 6h18v16H5zM5 11h18M5 16h18M11 11v11')),
  t('callout', 'Callout', 'note', 2, ic('M5 6h18v12h-11l-5 4v-4H5z')),
  t('comment', 'Comment', 'note', 1, ic('M9 8h10a5 5 0 0 1 0 10H6v-5a5 5 0 0 1 3-5z')),
  t('pricelabel', 'Price label', 'note', 1, ic('M9 6h14v11H13l-4 4z', O(8, 22))),
  t('signpost', 'Signpost', 'note', 1, ic('M14 18v7', '<circle cx="14" cy="11" r="7"/>' + ic('M14 7l1.3 2.7 3 .4-2.2 2 .6 3-2.7-1.5-2.7 1.5.6-3-2.2-2 3-.4z'))),
  t('flag', 'Flag mark', 'note', 1, ic('M7 24V5h15l-4 5 4 5H7')),
  t('image', 'Image', 'note', 1, ic('M5 6h18v16H5zM5 19l6-6 5 5 3-3 4 4', '<circle cx="10" cy="11" r="1.7"/>')),
  t('post', 'Post', 'note', 1, ic('M6 5l16 18M22 5L6 23')),
  t('idea', 'Idea', 'note', 1, ic('M11 19c0-3-4-4-4-9a7 7 0 0 1 14 0c0 5-4 6-4 9zM11 22h6')),

  // ---- visuals ----
  t('emoji', 'Emojis', 'visual', 1, '<circle cx="14" cy="14" r="10"/>' + ic('M10 17c2 2 6 2 8 0', O(11, 11) + O(17, 11))),
  t('sticker', 'Stickers', 'visual', 1, ic('M6 6h16v10l-6 6H6zM22 16h-6v6M11 16c1.5 1 4 1 5 0', O(11, 11) + O(17, 11))),
  t('icon', 'Icons', 'visual', 1, ic('M14 23S5 17 5 11a4.5 4.5 0 0 1 9-1 4.5 4.5 0 0 1 9 1c0 6-9 12-9 12z')),
];
export const TOOL: Record<string, Tool> = Object.fromEntries(TOOLS.map(x => [x.id, x]));
/** the temporary ruler from the Tools tab */
const MEASURE: Tool = t('measure', 'Measure', 'tools', 2, '', { ready: true, geom: (P, d, v) => rangeGeom('both', d, P, v) });

function regression(d: Dwg, v: View) {
  if (!d.pts[1]) return null;
  const bars = v.ch.bars; const i0 = Math.max(0, Math.round(Math.min(v.I(d.pts[0].t), v.I(d.pts[1].t))));
  const i1 = Math.min(bars.length - 1, Math.round(Math.max(v.I(d.pts[0].t), v.I(d.pts[1].t))));
  const n = i1 - i0 + 1; if (n < 2) return null;
  let sx = 0, sy = 0, sxy = 0, sxx = 0;
  for (let i = i0; i <= i1; i++) { const y = bars[i].c, x = i - i0; sx += x; sy += y; sxy += x * y; sxx += x * x; }
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1), a = (sy - b * sx) / n;
  let ss = 0; for (let i = i0; i <= i1; i++) { const r = bars[i].c - (a + b * (i - i0)); ss += r * r; }
  const dev = 2 * Math.sqrt(ss / n);
  const pt = (i: number, off: number): XY => [v.XI(i), v.Y(a + b * (i - i0) + off)];
  return { mid: [pt(i0, 0), pt(i1, 0)] as XY[], up: [pt(i0, dev), pt(i1, dev)] as XY[], dn: [pt(i0, -dev), pt(i1, -dev)] as XY[] };
}

// ---------- the overlay ----------
type Gesture =
  | { k: 'none' }
  | { k: 'place'; a: { cx: number; cy: number; fx: number; fy: number }; moved: boolean }
  | { k: 'placeMouse'; sx: number; sy: number; moved: boolean }
  | { k: 'handle'; i: number; ox: number; oy: number; fx: number; fy: number; touch: boolean; moved: boolean }
  | { k: 'body'; orig: Pt[]; fx: number; fy: number; moved: boolean }
  | { k: 'free' };

export interface Store { get<T>(k: string, d: T): T; set(k: string, v: unknown): void }

export class Drawings implements Overlay {
  list: Dwg[] = [];
  sym = '';
  tool: string | null = null;
  keep = false; eraser = false; hidden = false; lockAll = false;
  magnet: 0 | 1 | 2 = 0;
  sel: string | null = null;
  draft: Dwg | null = null; placed = 0;
  measure: Dwg | null = null;
  touchUI = matchMedia('(pointer: coarse)').matches;
  private g: Gesture = { k: 'none' };
  private undoStack: string[] = []; private redoStack: string[] = [];
  onChange: () => void = () => {};
  onRemoved: (n: number) => void = () => {};
  styles: Record<string, Style>;

  constructor(private ch: Chart, private store: Store) {
    imgRedraw = () => ch.redraw();
    this.magnet = store.get<0 | 1 | 2>('magnet', 0);
    this.keep = store.get('keepDraw', false);
    this.styles = store.get<Record<string, Style>>('dstyles', {});
    // tools still on the old default blue move to Pivra's colour
    for (const st of Object.values(this.styles)) if (st && st.c === '#2962ff') st.c = BLUE;
    // one-time: drawings made before the thin-line update were 2px; make them 1px like TradingView
    if (!store.get('thin2', false)) {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i)!; if (!k.startsWith('pivra_dw_')) continue;
          const list: Dwg[] = JSON.parse(localStorage.getItem(k) || '[]'); list.forEach(d => { if (d.s && d.s.w > 1) d.s.w = 1; });
          localStorage.setItem(k, JSON.stringify(list));
        }
      } catch { /* ignore */ }
      for (const k in this.styles) this.styles[k].w = 1;
      store.set('dstyles', this.styles); store.set('thin2', true);
    }
  }

  // ----- persistence -----
  setSymbol(sym: string) {
    if (sym === this.sym) return;
    this.sym = sym; this.list = this.store.get<Dwg[]>('dw_' + sym, []).filter(d => TOOL[d.type]);
    this.sel = null; this.draft = null; this.undoStack = []; this.redoStack = [];
    this.ch.redraw(); this.onChange();
  }
  private save() { this.store.set('dw_' + this.sym, this.list); }
  private snapshot() { this.undoStack.push(JSON.stringify(this.list)); if (this.undoStack.length > 60) this.undoStack.shift(); this.redoStack = []; }
  canUndo() { return this.undoStack.length > 0; }
  undo() { const s = this.undoStack.pop(); if (s == null) return; this.redoStack.push(JSON.stringify(this.list)); this.list = JSON.parse(s); this.after(); }
  redo() { const s = this.redoStack.pop(); if (s == null) return; this.undoStack.push(JSON.stringify(this.list)); this.list = JSON.parse(s); this.after(); }
  private after() { if (this.sel && !this.list.find(d => d.id === this.sel)) this.sel = null; this.save(); this.ch.redraw(); this.onChange(); }

  // ----- commands -----
  selected() { return this.list.find(d => d.id === this.sel) ?? null; }
  startTool(id: string | null) {
    this.cancelDraft();
    this.tool = id; this.eraser = false; this.sel = null; this.hidden = false;
    if (id && this.touchUI && !(TOOL[id]?.free)) { const c = this.ch.getCross(); this.ch.setCross(c ?? { x: this.ch.plotWidth * 0.55, y: this.ch.plotHeight * 0.5 }); }
    this.syncCross(); this.ch.redraw(); this.onChange();
  }
  /** chosen emoji / icon / image for the next placement */
  glyph = '';
  /** finish an open-ended drawing (Path, Polyline, Ghost feed) */
  canFinish() { const d = this.draft; return !!d && this.toolOf(d).n === 0 && this.placed >= 2; }
  finishOpen() { if (this.canFinish()) this.finalize(this.draft!, this.placed); this.ch.redraw(); }
  setText(id: string, text: string) { const d = this.list.find(x => x.id === id); if (!d) return; this.snapshot(); d.text = text; this.after(); }
  onNeedText: (d: Dwg, fresh: boolean) => void = () => {};
  cancelDraft() { this.draft = null; this.placed = 0; this.g = { k: 'none' }; if (this.touchUI) this.ch.setCross(null); }
  private syncCross() { const tl = this.tool ? (this.tool === 'measure' ? MEASURE : TOOL[this.tool]) : null; this.ch.crossColor = tl ? (this.styles[tl.id]?.c ?? tl.c ?? BLUE) : null; }
  setEraser(on: boolean) { this.cancelDraft(); this.tool = null; this.ch.crossColor = null; this.eraser = on; this.sel = null; this.ch.redraw(); this.onChange(); }
  setMagnet(m: 0 | 1 | 2) { this.magnet = m; this.store.set('magnet', m); this.onChange(); }
  setKeep(on: boolean) { this.keep = on; this.store.set('keepDraw', on); this.onChange(); }
  setHidden(on: boolean) { this.hidden = on; if (on) { this.sel = null; this.cancelDraft(); this.tool = null; this.ch.crossColor = null; } this.ch.redraw(); this.onChange(); }
  setLockAll(on: boolean) { this.lockAll = on; this.onChange(); }
  removeAll() { if (!this.list.length) return; const n = this.list.length; this.snapshot(); this.list = []; this.sel = null; this.after(); this.onRemoved(n); }
  remove(id: string) { this.snapshot(); this.list = this.list.filter(d => d.id !== id); this.after(); this.onRemoved(1); }
  styleSel(s: Partial<Style>) {
    const d = this.selected(); if (!d) return; this.snapshot(); Object.assign(d.s, s);
    this.styles[d.type] = { ...d.s }; this.store.set('dstyles', this.styles); this.after();
  }
  /** object tree: act on one drawing by id */
  toggleHide(id: string) { const d = this.list.find(x => x.id === id); if (!d) return; this.snapshot(); d.hide = !d.hide; if (d.hide && this.sel === id) this.sel = null; this.after(); }
  toggleLock(id: string) { const d = this.list.find(x => x.id === id); if (!d) return; this.snapshot(); d.lock = !d.lock; this.after(); }
  select(id: string) { const d = this.list.find(x => x.id === id); if (!d || d.hide) return; this.sel = id; this.ch.redraw(); this.onChange(); }
  toggleLockSel() { const d = this.selected(); if (!d) return; this.snapshot(); d.lock = !d.lock; this.after(); }
  cloneSel() {
    const d = this.selected(); if (!d) return; this.snapshot();
    const c: Dwg = JSON.parse(JSON.stringify(d)); c.id = uid(); c.lock = false;
    const sh = 4; c.pts = c.pts.map(p => ({ t: this.ch.indexToTime(Math.round(this.ch.timeToIndex(p.t)) + sh), p: p.p }));
    this.list.push(c); this.sel = c.id; this.after();
  }
  hintText() {
    if (this.eraser) return 'Eraser: tap a drawing to remove it';
    if (!this.tool) return '';
    const tl = this.tool === 'measure' ? MEASURE : TOOL[this.tool];
    if (tl.free) return `${tl.name} · draw with your finger`;
    if (tl.n === 0) return `${tl.name} · point ${this.placed + 1}` + (this.placed >= 2 ? ' · tap Done to finish' : '');
    const n = Math.max(1, tl.n);
    return `${tl.name} · point ${Math.min(this.placed + 1, n)} of ${n}`;
  }

  // ----- view -----
  private view(): View {
    const ch = this.ch;
    return { ch, w: ch.plotWidth, h: ch.plotHeight, X: t => ch.timeToX(t), Y: p => ch.py(p), P: y => ch.yp(y), I: t => ch.timeToIndex(t), XI: i => ch.indexToX(i) };
  }
  private toolOf(d: Dwg) { return d.type === 'measure' ? MEASURE : TOOL[d.type]; }
  private prims(d: Dwg, v: View): Prim[] {
    const tl = this.toolOf(d); const P = d.pts.map(p => [v.X(p.t), v.Y(p.p)] as XY);
    if (!tl.geom || (tl.n >= 2 && P.length < 2)) return [];
    return tl.geom(P, d, v);
  }
  private handlesOf(d: Dwg, v: View): XY[] {
    const tl = this.toolOf(d); const P = d.pts.map(p => [v.X(p.t), v.Y(p.p)] as XY);
    return tl.handles ? tl.handles(P, d, v) : P;
  }

  // ----- render -----
  draw(ctx: CanvasRenderingContext2D) {
    if (!this.ch.bars.length) return;
    const v = this.view();
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, v.w, v.h); ctx.clip();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (!this.hidden) for (const d of this.list) if (!d.hide) this.paint(ctx, d, v, d.id === this.sel);
    if (this.draft) this.paint(ctx, this.draft, v, true);
    if (this.measure) this.paint(ctx, this.measure, v, false);
    ctx.restore();
    // labels on the axes: horizontal lines always, other drawings while selected or being drawn
    ctx.font = '11px Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle';
    const marks = (d: Dwg, all: boolean) => {
      const H = this.handlesOf(d, v);
      if (['hline', 'hray', 'crossline'].includes(d.type) || all) for (const [, y] of H) this.axisPrice(ctx, v, y, d.s.c);
      if (['vline', 'crossline'].includes(d.type) || (all && H.length <= 2)) for (const [x] of H) this.axisTime(ctx, v, x, d.s.c);
      else if (all) {
        // many points: shade the time span on the axis and label only its two ends (no pile of dates)
        const xs = H.map(h => h[0]), x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(v.w, Math.max(...xs));
        if (x1 > x0) { ctx.fillStyle = alpha(d.s.c, 0.25); ctx.fillRect(x0, v.h + 1, x1 - x0, 26); }
        this.axisTime(ctx, v, Math.min(...xs), d.s.c); this.axisTime(ctx, v, Math.max(...xs), d.s.c);
      }
    };
    if (!this.hidden) for (const d of this.list) if (!d.hide) marks(d, d.id === this.sel);
    if (this.draft) marks(this.draft, true);
  }
  private axisPrice(ctx: CanvasRenderingContext2D, v: View, y: number, c: string) {
    if (y < 0 || y > v.h) return;
    ctx.fillStyle = c; rr(ctx, v.w + 1, y - 10, this.ch.el.clientWidth - v.w - 2, 20, 3); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(this.ch.fmtP(v.P(y)), v.w + 6, y);
  }
  private axisTime(ctx: CanvasRenderingContext2D, v: View, x: number, c: string) {
    if (x < 0 || x > v.w) return;
    const s = this.ch.fmtT(this.ch.indexToTime(Math.round(this.ch.xToIndex(x)))); const tw = ctx.measureText(s).width + 14;
    const lx = Math.min(Math.max(x - tw / 2, 0), v.w - tw);
    ctx.fillStyle = c; rr(ctx, lx, v.h + 3, tw, 22, 3); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(s, lx + tw / 2, v.h + 14);
  }
  private paint(ctx: CanvasRenderingContext2D, d: Dwg, v: View, sel: boolean) {
    const ps = this.prims(d, v);
    const dash = d.s.d === 1 ? [7, 5] : d.s.d === 2 ? [2, 4] : [];
    const op = d.s.o ?? 1; ctx.save(); ctx.globalAlpha = op;
    for (const p of ps) {
      ctx.strokeStyle = (p.k === 'line' || p.k === 'poly' || p.k === 'ell') && p.c ? p.c : d.s.c; ctx.lineWidth = (p.k === 'line' || p.k === 'poly') && p.w ? p.w : d.s.w;
      ctx.globalAlpha = op * (p.k === 'line' && p.alpha != null ? p.alpha : 1);
      if (p.k === 'line') { ctx.setLineDash(p.dash ?? dash); ctx.beginPath(); ctx.moveTo(p.a[0], p.a[1]); ctx.lineTo(p.b[0], p.b[1]); ctx.stroke(); }
      else if (p.k === 'poly') {
        ctx.setLineDash(p.dash ?? dash); ctx.beginPath(); p.pts.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); if (p.close) ctx.closePath();
        if (p.fill) { ctx.fillStyle = p.fill; ctx.fill(); }
        if (p.stroke !== false) ctx.stroke();
      } else if (p.k === 'ell') {
        ctx.setLineDash(p.dash ?? dash); ctx.beginPath(); ctx.ellipse(p.cx, p.cy, Math.max(0.5, p.rx), Math.max(0.5, p.ry), 0, p.a0 ?? 0, p.a1 ?? Math.PI * 2);
        if (p.fill) { ctx.fillStyle = p.fill; ctx.fill(); } if (p.stroke !== false) ctx.stroke();
      } else if (p.k === 'label') { this.paintLabel(ctx, p);
      } else if (p.k === 'img') {
        const im = imgCache(p.src); if (im.complete && im.naturalWidth) ctx.drawImage(im, p.x, p.y, p.w, p.h); else { ctx.strokeStyle = '#787b86'; ctx.strokeRect(p.x, p.y, p.w, p.h); }
      } else if (p.k === 'glyph') {
        ctx.setLineDash([]); ctx.font = `${p.size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",Inter,system-ui,sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        if (p.ring) { ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 0.72, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.stroke(); }
        ctx.fillStyle = p.c ?? '#fff'; ctx.fillText(p.s, p.x, p.y + p.size * 0.05);
      } else if (p.k === 'box') {
        ctx.setLineDash([]); ctx.font = '12px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const w = Math.max(...p.lines.map(l => ctx.measureText(l).width)) + 20, h = p.lines.length * p.lh + 8;
        ctx.fillStyle = p.bg; rr(ctx, p.x - w / 2, p.y, w, h, 5); ctx.fill(); ctx.fillStyle = '#fff';
        p.lines.forEach((l, i) => ctx.fillText(l, p.x, p.y + 4 + p.lh * (i + 0.5)));
      } else {
        ctx.setLineDash([]); ctx.font = p.font ?? '12px Inter, system-ui, sans-serif'; ctx.textAlign = p.al ?? 'left'; ctx.textBaseline = p.bl ?? 'middle';
        if (p.bg) {
          const w = ctx.measureText(p.s).width + 12; const x0 = p.al === 'center' ? p.x - w / 2 : p.al === 'right' ? p.x - w : p.x;
          ctx.fillStyle = p.bg; rr(ctx, x0, p.y - 10, w, 20, 4); ctx.fill(); ctx.fillStyle = p.c ?? '#fff';
          ctx.fillText(p.s, p.al === 'center' ? p.x : p.al === 'right' ? p.x - 6 : p.x + 6, p.y);
        } else { ctx.fillStyle = p.c ?? d.s.c; ctx.fillText(p.s, p.x, p.y); }
      }
    }
    ctx.setLineDash([]); ctx.restore(); ctx.globalAlpha = 1;
    if (sel) {
      const r = this.touchUI ? 5 : 4;
      // while placing, no ring at the crosshair: the blue crosshair already marks the point
      const lp = d === this.draft ? d.pts[this.placed] : undefined, cx = lp ? { x: v.X(lp.t), y: v.Y(lp.p) } : null;
      for (const [x, y] of this.handlesOf(d, v)) { if (cx && Math.abs(x - cx.x) < 1.5 && Math.abs(y - cx.y) < 1.5) continue; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = '#0b0f14'; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = d.s.c; ctx.stroke(); }
    }
  }

  private paintLabel(ctx: CanvasRenderingContext2D, p: Extract<Prim, { k: 'label' }>) {
    const b = labelBox(p), pad = p.pad ?? 8, r = p.radius ?? 4;
    ctx.setLineDash([]); ctx.font = p.font ?? '13px Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle';
    if (p.bg || p.border) {
      if (p.tail) {
        // speech-bubble tail toward the anchor point
        const cx = clamp(p.tail[0], b.x + 10, b.x + b.w - 10), below = p.tail[1] > b.y + b.h, above = p.tail[1] < b.y;
        if (below || above) { const by = below ? b.y + b.h : b.y; ctx.beginPath(); ctx.moveTo(cx - 6, by); ctx.lineTo(p.tail[0], p.tail[1]); ctx.lineTo(cx + 6, by); ctx.closePath(); ctx.fillStyle = p.bg ?? '#000'; ctx.fill(); if (p.border) { ctx.strokeStyle = p.border; ctx.lineWidth = 1; ctx.stroke(); } }
      }
      rr(ctx, b.x, b.y, b.w, b.h, r);
      if (p.bg) { ctx.fillStyle = p.bg; ctx.fill(); }
      if (p.border) { ctx.strokeStyle = p.border; ctx.lineWidth = 1; ctx.stroke(); }
    }
    ctx.fillStyle = p.fg;
    if (p.grid) {
      // table: rows split by new lines, cells by |
      const rows = p.lines.map(l => l.split('|')), cols = Math.max(...rows.map(r2 => r2.length)), cw = b.w / cols, rh = b.h / rows.length;
      ctx.strokeStyle = p.border ?? '#787b86'; ctx.lineWidth = 1; ctx.beginPath();
      for (let i = 1; i < cols; i++) { ctx.moveTo(b.x + i * cw, b.y); ctx.lineTo(b.x + i * cw, b.y + b.h); }
      for (let j = 1; j < rows.length; j++) { ctx.moveTo(b.x, b.y + j * rh); ctx.lineTo(b.x + b.w, b.y + j * rh); }
      ctx.stroke(); ctx.textAlign = 'center';
      rows.forEach((r2, j) => r2.forEach((c, i) => ctx.fillText(c.trim(), b.x + (i + 0.5) * cw, b.y + (j + 0.5) * rh)));
      return;
    }
    ctx.textAlign = p.al === 'c' ? 'center' : p.al === 'r' ? 'right' : 'left';
    const tx = p.al === 'c' ? b.x + b.w / 2 : p.al === 'r' ? b.x + b.w - pad : b.x + pad;
    p.lines.forEach((l, i) => ctx.fillText(l, tx, b.y + pad + LH * (i + 0.5)));
  }

  // ----- hit testing -----
  private hit(x: number, y: number, tol: number): Dwg | null {
    if (this.hidden) return null;
    const v = this.view();
    for (let k = this.list.length - 1; k >= 0; k--) {
      const d = this.list[k]; if (d.hide) continue;
      for (const p of this.prims(d, v)) {
        if ('nohit' in p && p.nohit) continue;
        if (p.k === 'line' && distSeg(x, y, p.a, p.b) <= tol) return d;
        if (p.k === 'poly') {
          if (p.hitFill && p.close && inPoly(x, y, p.pts)) return d;
          if (p.stroke !== false || !p.hitFill) for (let i = 0; i < p.pts.length - (p.close ? 0 : 1); i++) if (distSeg(x, y, p.pts[i], p.pts[(i + 1) % p.pts.length]) <= tol) return d;
        }
        if (p.k === 'ell') {
          const nx = (x - p.cx) / Math.max(1, p.rx), ny = (y - p.cy) / Math.max(1, p.ry), r = Math.hypot(nx, ny);
          if ((p.hitFill && r <= 1) || Math.abs(r - 1) * Math.min(p.rx, p.ry) <= tol) return d;
        }
        if (p.k === 'text' && Math.abs(y - p.y) < 10 && Math.abs(x - p.x) < 60) return d;
        if (p.k === 'box' && y >= p.y && y <= p.y + p.lines.length * p.lh + 8 && Math.abs(x - p.x) < 80) return d;
        if (p.k === 'label') { const b = labelBox(p); if (x >= b.x - 4 && x <= b.x + b.w + 4 && y >= b.y - 4 && y <= b.y + b.h + 4) return d; }
        if (p.k === 'img' && x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h) return d;
        if (p.k === 'glyph' && Math.hypot(x - p.x, y - p.y) <= p.size * 0.7 + tol) return d;
      }
    }
    return null;
  }

  // ----- snapping -----
  private snap(x: number, y: number, touch: boolean): Pt {
    const ch = this.ch; const i = Math.round(ch.xToIndex(x));
    let p = ch.yp(y);
    if (this.magnet) {
      const b = ch.bars[i];
      if (b) {
        let best = b.c, bd = Infinity;
        for (const q of [b.o, b.h, b.l, b.c]) { const dd = Math.abs(ch.py(q) - y); if (dd < bd) { bd = dd; best = q; } }
        if (this.magnet === 2 || bd < (touch ? 28 : 16)) p = best;
      }
    }
    return { t: ch.indexToTime(i), p };
  }

  // ----- pointer handling -----
  down(pt: { x: number; y: number }, e: PointerEvent): boolean {
    const touch = e.pointerType !== 'mouse';
    if (this.measure && !(this.tool === 'measure')) { this.measure = null; this.ch.redraw(); }
    if (this.eraser) {
      const h = this.hit(pt.x, pt.y, touch ? 16 : 6);
      if (h) { this.remove(h.id); return true; }
      return false;
    }
    if (this.tool) {
      const tl = this.tool === 'measure' ? MEASURE : TOOL[this.tool];
      if (tl.free) { this.draft = null; this.ensureDraft(tl, this.raw(pt.x, pt.y)); this.g = { k: 'free' }; this.ch.redraw(); return true; }
      if (touch) {
        const c = this.ch.getCross() ?? { x: pt.x, y: pt.y };
        this.g = { k: 'place', a: { cx: c.x, cy: c.y, fx: pt.x, fy: pt.y }, moved: false };
        this.ensureDraft(tl, this.snap(c.x, c.y, true));
      } else {
        const live = this.snap(pt.x, pt.y, false);
        this.ensureDraft(tl, live);
        this.draft!.pts[this.placed] = live;
        this.commitPoint();
        if (this.draft) this.g = { k: 'placeMouse', sx: pt.x, sy: pt.y, moved: false };
      }
      this.ch.redraw(); return true;
    }
    if (this.lockAll || this.hidden) return false;
    const v = this.view();
    const sel = this.selected();
    if (sel && !sel.lock) {
      const H = this.handlesOf(sel, v); const tol = touch ? 26 : 8;
      let bi = -1, bd = Infinity; H.forEach(([hx, hy], i) => { const dd = Math.hypot(hx - pt.x, hy - pt.y); if (dd < bd) { bd = dd; bi = i; } });
      if (bi >= 0 && bd <= tol) {
        this.snapshot();
        this.g = { k: 'handle', i: bi, ox: H[bi][0], oy: H[bi][1], fx: pt.x, fy: pt.y, touch, moved: false };
        return true;
      }
    }
    const h = this.hit(pt.x, pt.y, touch ? 14 : 6);
    if (h) {
      this.sel = h.id; this.ch.redraw(); this.onChange();
      this.g = h.lock ? { k: 'none' } : { k: 'body', orig: h.pts.map(p => ({ ...p })), fx: pt.x, fy: pt.y, moved: false };
      if (!h.lock) this.snapshot();
      return true;
    }
    if (this.sel) { this.sel = null; this.ch.redraw(); this.onChange(); }
    return false;
  }

  move(pt: { x: number; y: number }, e: PointerEvent) {
    const g = this.g; const ch = this.ch;
    if (g.k === 'free') {
      const d = this.draft; if (!d) return; const lp = d.pts[d.pts.length - 1];
      if (Math.hypot(ch.timeToX(lp.t) - pt.x, ch.py(lp.p) - pt.y) > 2) d.pts.push(this.raw(pt.x, pt.y));
    } else if (g.k === 'place') {
      const c = { x: clamp(g.a.cx + pt.x - g.a.fx, 0, ch.plotWidth - 1), y: clamp(g.a.cy + pt.y - g.a.fy, 0, ch.plotHeight - 1) };
      if (Math.hypot(pt.x - g.a.fx, pt.y - g.a.fy) > 4) g.moved = true;
      ch.setCross(c);
      if (this.draft) this.draft.pts[this.placed] = this.snap(c.x, c.y, true);
    } else if (g.k === 'placeMouse') {
      if (Math.hypot(pt.x - g.sx, pt.y - g.sy) > 8) g.moved = true;
      if (this.draft) this.draft.pts[this.placed] = this.snap(pt.x, pt.y, false);
    } else if (g.k === 'handle') {
      const d = this.selected(); if (!d) return; g.moved = true;
      const x = g.touch ? g.ox + pt.x - g.fx : pt.x, y = g.touch ? g.oy + pt.y - g.fy : pt.y;
      const p = this.snap(x, y, g.touch); const tl = this.toolOf(d);
      if (tl.setHandle) tl.setHandle(d, g.i, p, this.view()); else d.pts[g.i] = p;
      if (g.touch) ch.setCross({ x: clamp(x, 0, ch.plotWidth - 1), y: clamp(y, 0, ch.plotHeight - 1) });
    } else if (g.k === 'body') {
      const d = this.selected(); if (!d) return;
      const dx = pt.x - g.fx, dy = pt.y - g.fy; if (Math.hypot(dx, dy) > 3) g.moved = true; if (!g.moved) return;
      const di = Math.round(dx / ch.spacing), dp = ch.yp(g.fy + dy) - ch.yp(g.fy);
      d.pts = g.orig.map(p => ({ t: ch.indexToTime(Math.round(ch.timeToIndex(p.t)) + di), p: p.p + dp }));
    }
    void e; ch.redraw();
  }

  up(pt: { x: number; y: number }, e: PointerEvent) {
    const g = this.g; this.g = { k: 'none' };
    if (g.k === 'free') { const d = this.draft; if (d && d.pts.length >= 2) this.finalize(d, d.pts.length); else this.draft = null; }
    else if (g.k === 'place') {
      // a tap places a point at the crosshair (never under the finger);
      // dragging between taps only moves the cursor, so the drawing follows until the last tap
      if (!g.moved) {
        this.commitPoint();
        if (this.draft && this.touchUI) { const c = this.ch.getCross(); if (c) this.draft.pts[this.placed] = this.snap(c.x, c.y, true); }
      }
    }
    else if (g.k === 'placeMouse') { if (g.moved) this.commitPoint(); }
    else if (g.k === 'handle' || g.k === 'body') {
      if (!g.moved) this.undoStack.pop();
      if (g.k === 'handle' && g.touch) this.ch.setCross(null);
      this.save(); this.onChange();
    }
    void pt; void e; this.ch.redraw();
  }
  cancel() { if (this.g.k === 'handle' || this.g.k === 'body') this.save(); this.g = { k: 'none' }; }
  hover(p: { x: number; y: number } | null) {
    if (this.tool && this.draft && p) { this.draft.pts[this.placed] = this.snap(p.x, p.y, false); }
  }

  private ensureDraft(tl: Tool, live: Pt) {
    if (this.draft) return;
    const s = this.styles[tl.id] ?? { c: tl.c ?? BLUE, w: 1, d: 0 as const };
    this.draft = { id: uid(), type: tl.id, pts: [live], s: { ...s } }; this.placed = 0;
    if (tl.pick) this.draft.text = this.glyph; else if (tl.text != null) this.draft.text = tl.text;
  }
  /** an exact point under the finger (freehand: no snapping to candles) */
  private raw(x: number, y: number): Pt { return { t: this.ch.indexToTime(this.ch.xToIndex(x)), p: this.ch.yp(y) }; }
  private commitPoint() {
    const d = this.draft; if (!d) return;
    const tl = this.toolOf(d);
    // a point dropped exactly on the previous one: ignored — or, for open-ended tools, it finishes the drawing
    if (this.placed > 0) {
      const p0 = d.pts[this.placed - 1], p1 = d.pts[this.placed];
      if (p0 && p1 && p0.t === p1.t && Math.abs(this.ch.py(p0.p) - this.ch.py(p1.p)) < 3) { if (tl.n === 0 && this.placed >= 2) this.finalize(d, this.placed); return; }
    }
    this.placed++;
    if (tl.n > 0 && this.placed >= tl.n) this.finalize(d, tl.n);
    else { d.pts.push({ ...d.pts[this.placed - 1] }); this.onChange(); }
  }
  private finalize(d: Dwg, count: number) {
    const tl = this.toolOf(d);
    d.pts = d.pts.slice(0, Math.max(1, count));
    if (tl.init) d.pts = tl.init(d.pts[0], this.view());
    if (tl.finish) tl.finish(d, this.view());
    this.draft = null; this.placed = 0; this.g = { k: 'none' };
    if (d.type === 'measure') this.measure = d;
    else { this.snapshot(); this.list.push(d); this.sel = d.id; this.save(); }
    if (!this.keep || d.type === 'measure' || tl.pick) { this.tool = null; this.syncCross(); if (this.touchUI) this.ch.setCross(null); }
    else this.sel = null;
    this.onChange();
    if (tl.text != null && d.type !== 'measure') this.onNeedText(d, true);
  }
}

function clamp(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)); }
const LH = 18;
let MC: CanvasRenderingContext2D | null = null;
function measure(s: string, font: string) { MC ??= document.createElement('canvas').getContext('2d')!; MC.font = font; return MC.measureText(s).width; }
/** box of a label in screen pixels */
function labelBox(p: Extract<Prim, { k: 'label' }>) {
  const pad = p.pad ?? 8, font = p.font ?? '13px Inter, system-ui, sans-serif';
  let w: number;
  if (p.grid) { const rows = p.lines.map(l => l.split('|')); const cols = Math.max(...rows.map(r => r.length)); let cw = 0; for (const r of rows) for (const c of r) cw = Math.max(cw, measure(c.trim(), font)); w = cols * (cw + 2 * pad); }
  else w = Math.max(...p.lines.map(l => measure(l, font)), 4) + 2 * pad;
  const h = p.lines.length * LH + 2 * pad - (p.grid ? 0 : 0);
  const x = p.al === 'c' ? p.x - w / 2 : p.al === 'r' ? p.x - w : p.x;
  const y = p.va === 'b' ? p.y - h : p.va === 'm' ? p.y - h / 2 : p.y;
  return { x, y, w, h };
}
const IMGS = new Map<string, HTMLImageElement>();
let imgRedraw: (() => void) | null = null;
function imgCache(src: string) {
  let im = IMGS.get(src);
  if (!im) { im = new Image(); im.onload = () => imgRedraw?.(); im.src = src; IMGS.set(src, im); }
  return im;
}
function uid() { return Math.random().toString(36).slice(2, 10); }
function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// =====================================================================
// Gann & Fibonacci and Patterns tabs (TradingView styling and colours)
// =====================================================================
const FANC = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#787b86'];
const lerp = (a: XY, b: XY, k: number): XY => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const lbl = (x: number, y: number, s: string, c: string, al: CanvasTextAlign = 'center'): Prim => ({ k: 'text', x, y, s, al, c, font: '11px Inter, system-ui, sans-serif' });
/** label above a peak / below a trough */
function ptLabel(P: XY[], i: number, s: string, c: string): Prim {
  const p = P[i], nb = [P[i - 1], P[i + 1]].filter(Boolean) as XY[];
  const avg = nb.length ? nb.reduce((t, q) => t + q[1], 0) / nb.length : p[1] + 1;
  const peak = p[1] <= avg; // higher on screen than its neighbours
  return { k: 'text', x: p[0], y: p[1] + (peak ? -12 : 13), s, al: 'center', c, font: 'bold 12px Inter, system-ui, sans-serif' };
}
const ratio = (a: number, b: number) => (b ? Math.abs(a / b) : 0).toFixed(3);
function patch(id: string, more: Partial<Tool>) { Object.assign(TOOL[id], { ready: true }, more); }

// ---------- Gann & Fibonacci ----------
patch('fibfan', {
  c: '#787b86',
  geom(P) {
    const [a, b] = P; if (!b) return [];
    const L = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1], out: Prim[] = [];
    // box grid
    out.push({ k: 'poly', pts: [a, [b[0], a[1]], b, [a[0], b[1]]], close: true, nohit: true, c: '#787b86', dash: [2, 3] });
    L.forEach((l, i) => {
      const py: XY = [b[0], a[1] + (b[1] - a[1]) * l], px: XY = [a[0] + (b[0] - a[0]) * l, b[1]];
      const r1 = ext(a, py, 'r'), r2 = ext(a, px, 'r');
      if (l > 0) out.push({ k: 'line', a: r1[0], b: r1[1], c: FANC[i] }, lbl(b[0] + 4, py[1], String(l), FANC[i], 'left'));
      if (l > 0 && l < 1) out.push({ k: 'line', a: r2[0], b: r2[1], c: FANC[i] }, lbl(px[0], b[1] + (b[1] > a[1] ? 12 : -12), String(l), FANC[i]));
      out.push({ k: 'line', a: [a[0], py[1]], b: py, c: FANC[i], alpha: 0.35, nohit: true }, { k: 'line', a: [px[0], a[1]], b: px, c: FANC[i], alpha: 0.35, nohit: true });
    });
    for (let i = 1; i < L.length; i++) {
      const p0: XY = [b[0], a[1] + (b[1] - a[1]) * L[i - 1]], p1: XY = [b[0], a[1] + (b[1] - a[1]) * L[i]];
      out.unshift({ k: 'poly', pts: [a, ext(a, p0, 'r')[1], ext(a, p1, 'r')[1]], close: true, fill: alpha(FANC[i], 0.08), stroke: false, nohit: true });
    }
    return out;
  },
});
patch('fibtimetrend', {
  c: BLUE,
  geom(P, d, v) {
    if (!P[1]) return [];
    const out: Prim[] = [{ k: 'line', a: P[0], b: P[1], dash: [4, 4], c: '#787b86' }];
    if (!P[2]) return out;
    out.push({ k: 'line', a: P[1], b: P[2], dash: [4, 4], c: '#787b86' });
    const L = [0, 0.382, 0.5, 0.618, 1, 1.382, 1.618, 2, 2.382, 2.618, 3, 3.618, 4.236];
    const C = ['#787b86', '#f23645', '#4caf50', '#089981', '#787b86', '#00bcd4', '#2962ff', '#f23645', '#9c27b0', '#e91e63', '#ff9800', '#673ab7', '#795548'];
    const i0 = v.I(d.pts[2].t), di = v.I(d.pts[1].t) - v.I(d.pts[0].t);
    L.forEach((l, k) => { const x = v.XI(i0 + di * l); if (x < -20 || x > v.w + 20) return; out.push({ k: 'line', a: [x, 0], b: [x, v.h], c: C[k] }, lbl(x + 3, v.h - 12, String(l), C[k], 'left')); });
    return out;
  },
});
const FCIRC = [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618, 3.618, 4.236];
const FCC = ['#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#787b86', '#2962ff', '#f23645', '#9c27b0', '#e91e63'];
patch('fibcircles', {
  c: '#787b86',
  geom(P) {
    const [a, b] = P; if (!b) return [];
    // as in TradingView: the line between the two points is the diameter of the "1" circle, centred in the middle;
    // circles live on the chart's scale, so they are perfectly round only when that line is at 45 degrees
    const m = mid(a, b), rx = Math.abs(b[0] - a[0]) / Math.SQRT2, ry = Math.abs(b[1] - a[1]) / Math.SQRT2;
    const out: Prim[] = [{ k: 'line', a, b, dash: [4, 4], c: '#787b86' }];
    FCIRC.forEach((l, i) => out.push({ k: 'ell', cx: m[0], cy: m[1], rx: Math.max(0.5, rx * l), ry: Math.max(0.5, ry * l), c: FCC[i] }, lbl(m[0] + rx * l + 3, m[1] - 6, String(l), FCC[i], 'left')));
    return out;
  },
});
patch('fibspiral', {
  c: '#f23645',
  geom(P) {
    const [a, b] = P; if (!b) return [];
    const r0 = Math.hypot(b[0] - a[0], b[1] - a[1]), a0 = Math.atan2(b[1] - a[1], b[0] - a[0]), phi = 1.6180339887;
    const pts: XY[] = [];
    // golden spiral: radius grows by phi every quarter turn, passing through the second point
    for (let th = -6 * Math.PI; th <= 2.5 * Math.PI; th += 0.05) { const r = r0 * Math.pow(phi, th / (Math.PI / 2)); if (r > 6000) break; pts.push([a[0] + r * Math.cos(a0 + th), a[1] + r * Math.sin(a0 + th)]); }
    return [{ k: 'line', a, b, dash: [4, 4], c: '#787b86' }, { k: 'poly', pts }];
  },
});
patch('fibarcs', {
  c: '#787b86',
  geom(P) {
    const [a, b] = P; if (!b) return [];
    const r = Math.hypot(b[0] - a[0], b[1] - a[1]), out: Prim[] = [{ k: 'line', a, b, dash: [4, 4], c: '#787b86' }];
    const up = b[1] < a[1];
    // arcs centred on the second point, opening back toward the first (as in TradingView)
    [0.236, 0.382, 0.5, 0.618, 0.786, 1].forEach((l, i) => {
      out.push({ k: 'ell', cx: b[0], cy: b[1], rx: r * l, ry: r * l, a0: up ? 0 : Math.PI, a1: up ? Math.PI : 2 * Math.PI, c: FCC[i] });
      out.push(lbl(b[0], b[1] + (up ? r * l + 11 : -r * l - 8), String(l), FCC[i]));
    });
    return out;
  },
});
patch('fibwedge', {
  c: '#787b86',
  geom(P) {
    const [a, b, c3] = P; if (!b) return [];
    const r = Math.hypot(b[0] - a[0], b[1] - a[1]), out: Prim[] = [{ k: 'line', a, b }];
    if (!c3) return out;
    const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]); let a2 = Math.atan2(c3[1] - a[1], c3[0] - a[0]);
    let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; a2 = a1 + d;
    out.push({ k: 'line', a, b: [a[0] + r * Math.cos(a2), a[1] + r * Math.sin(a2)] });
    [0.236, 0.382, 0.5, 0.618, 0.786, 1].forEach((l, i) => {
      out.push({ k: 'ell', cx: a[0], cy: a[1], rx: r * l, ry: r * l, a0: Math.min(a1, a2), a1: Math.max(a1, a2), c: FCC[i] });
      const am = (a1 + a2) / 2; out.push(lbl(a[0] + r * l * Math.cos(am), a[1] + r * l * Math.sin(am) - 6, String(l), FCC[i]));
    });
    return out;
  },
  handles(P, d, v) { void d; void v; return P; },
});
patch('pitchfan', {
  c: BLUE,
  geom(P) {
    const [a, b, c3] = P; if (!b) return [];
    if (!c3) return [{ k: 'line', a, b }];
    const L = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1], out: Prim[] = [{ k: 'line', a: b, b: c3, c: '#787b86' }];
    L.forEach((l, i) => { const t = lerp(b, c3, l), r = ext(a, t, 'r'); out.push({ k: 'line', a: r[0], b: r[1], c: l === 0.5 ? '#f23645' : FANC[Math.min(i, FANC.length - 1)] }); });
    return out;
  },
});
function gannGrid(a: XY, b: XY, L: number[], C: string[], diag: boolean, fan: boolean, d: Dwg): Prim[] {
  const out: Prim[] = [{ k: 'poly', pts: [a, [b[0], a[1]], b, [a[0], b[1]]], close: true, fill: alpha(d.s.c, 0.05), hitFill: true, c: '#787b86' }];
  L.forEach((l, i) => {
    const x = a[0] + (b[0] - a[0]) * l, y = a[1] + (b[1] - a[1]) * l;
    out.push({ k: 'line', a: [x, a[1]], b: [x, b[1]], c: C[i % C.length], nohit: true }, { k: 'line', a: [a[0], y], b: [b[0], y], c: C[i % C.length], nohit: true });
    out.push(lbl(x, a[1] + (a[1] < b[1] ? -8 : 10), String(l), C[i % C.length]), lbl(a[0] - 4, y, String(l), C[i % C.length], 'right'));
  });
  if (diag) out.push({ k: 'line', a, b, c: '#f23645', nohit: true }, { k: 'line', a: [a[0], b[1]], b: [b[0], a[1]], c: '#f23645', nohit: true });
  if (fan) for (const l of L) { out.push({ k: 'line', a, b: [b[0], a[1] + (b[1] - a[1]) * l], c: BLUE, alpha: 0.6, nohit: true }, { k: 'line', a, b: [a[0] + (b[0] - a[0]) * l, b[1]], c: BLUE, alpha: 0.6, nohit: true }); }
  return out;
}
const GBOX = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1], GBC = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#787b86'];
patch('gannbox', { c: '#787b86', geom: (P, d) => P[1] ? gannGrid(P[0], P[1], GBOX, GBC, false, false, d) : [] });
patch('gannfixed', { c: '#787b86', geom: (P, d) => P[1] ? gannGrid(P[0], P[1], [0, 0.25, 0.5, 0.75, 1], GBC, true, false, d) : [] });
patch('gannsquare', { c: '#787b86', geom: (P, d) => P[1] ? gannGrid(P[0], P[1], [0, 0.25, 0.333, 0.5, 0.667, 0.75, 1], GBC, true, true, d) : [] });
patch('gannfan', {
  c: '#787b86',
  geom(P) {
    const [a, b] = P; if (!b) return [];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const F: [number, string, string][] = [[1 / 8, '1/8', '#f23645'], [1 / 4, '1/4', '#ff9800'], [1 / 3, '1/3', '#4caf50'], [1 / 2, '1/2', '#089981'], [1, '1/1', '#2962ff'], [2, '2/1', '#00bcd4'], [3, '3/1', '#9c27b0'], [4, '4/1', '#e91e63'], [8, '8/1', '#795548']];
    const out: Prim[] = [];
    F.forEach(([k, s, c], i) => {
      const t: XY = [a[0] + dx, a[1] + dy * k], r = ext(a, t, 'r');
      if (i < F.length - 1) { const k2 = F[i + 1][0]; out.push({ k: 'poly', pts: [a, ext(a, t, 'r')[1], ext(a, [a[0] + dx, a[1] + dy * k2], 'r')[1]], close: true, fill: alpha(c, 0.07), stroke: false, nohit: true }); }
      out.push({ k: 'line', a: r[0], b: r[1], c }, lbl(t[0] + 4, t[1], s, c, 'left'));
    });
    return out;
  },
});

// ---------- Patterns ----------
const PATC = BLUE;
function harmonic(P: XY[], d: Dwg, v: View, names: string[]): Prim[] {
  const c = d.s.c, out: Prim[] = [];
  const pr = (i: number) => d.pts[i].p;
  if (P[2]) out.push({ k: 'poly', pts: [P[0], P[1], P[2]], close: true, fill: alpha(c, 0.18), stroke: false, nohit: true });
  if (P[4]) out.push({ k: 'poly', pts: [P[2], P[3], P[4]], close: true, fill: alpha(c, 0.18), stroke: false, nohit: true });
  out.push({ k: 'poly', pts: P });
  const dashed = (i: number, j: number, r: string) => { if (!P[i] || !P[j]) return; out.push({ k: 'line', a: P[i], b: P[j], dash: [4, 4], nohit: true }); const m = mid(P[i], P[j]); out.push({ k: 'text', x: m[0], y: m[1], s: r, al: 'center', c: '#fff', bg: alpha(c, 0.85), font: '11px Inter, system-ui, sans-serif' }); };
  if (P[2]) dashed(0, 2, ratio(pr(2) - pr(1), pr(1) - pr(0)));
  if (P[3]) dashed(1, 3, ratio(pr(3) - pr(2), pr(2) - pr(1)));
  if (P[4]) { dashed(2, 4, ratio(pr(4) - pr(3), pr(3) - pr(2))); dashed(0, 4, ratio(pr(4) - pr(1), pr(1) - pr(0))); }
  P.forEach((_, i) => out.push(ptLabel(P, i, names[i], c)));
  void v; return out;
}
patch('xabcd', { c: PATC, geom: (P, d, v) => harmonic(P, d, v, ['X', 'A', 'B', 'C', 'D']) });
patch('cypher', { c: PATC, geom: (P, d, v) => harmonic(P, d, v, ['X', 'A', 'B', 'C', 'D']) });
patch('abcd', {
  c: '#089981',
  geom(P, d) {
    const c = d.s.c, out: Prim[] = [{ k: 'poly', pts: P }];
    const pr = (i: number) => d.pts[i].p;
    const dashed = (i: number, j: number, r: string) => { out.push({ k: 'line', a: P[i], b: P[j], dash: [4, 4], nohit: true }); const m = mid(P[i], P[j]); out.push({ k: 'text', x: m[0], y: m[1], s: r, al: 'center', c: '#fff', bg: alpha(c, 0.85), font: '11px Inter, system-ui, sans-serif' }); };
    if (P[2]) dashed(0, 2, ratio(pr(2) - pr(1), pr(1) - pr(0)));
    if (P[3]) dashed(1, 3, ratio(pr(3) - pr(2), pr(2) - pr(1)));
    P.forEach((_, i) => out.push(ptLabel(P, i, 'ABCD'[i], c)));
    return out;
  },
});
patch('hs', {
  c: '#089981',
  geom(P, d) {
    const c = d.s.c, out: Prim[] = [];
    if (P.length >= 7) out.push({ k: 'poly', pts: P, close: true, fill: alpha(c, 0.15), stroke: false, nohit: true });
    out.push({ k: 'poly', pts: P });
    // neckline through the two troughs (points 2 and 4), extended
    if (P[4]) { const r = ext(P[2], P[4], 'b'); out.push({ k: 'line', a: r[0], b: r[1], dash: [5, 4] }); }
    const names: Record<number, string> = { 1: 'Left Shoulder', 3: 'Head', 5: 'Right Shoulder' };
    for (const i of [1, 3, 5]) if (P[i]) out.push({ k: 'text', x: P[i][0], y: P[i][1] - 14, s: names[i], al: 'center', c: '#fff', bg: alpha(c, 0.85), font: '11px Inter, system-ui, sans-serif' });
    return out;
  },
});
patch('trianglepat', {
  c: '#9c27b0',
  geom(P, d) {
    const c = d.s.c, out: Prim[] = [];
    if (P[3]) {
      // the two sides (A-C and B-D) meet at the apex
      const [A, B, C, D] = P; const x1 = A[0], y1 = A[1], x2 = C[0], y2 = C[1], x3 = B[0], y3 = B[1], x4 = D[0], y4 = D[1];
      const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
      const apex: XY | null = Math.abs(den) > 1e-6 ? [((x1 * y2 - y1 * x2) * (x3 - x4) - (x1 - x2) * (x3 * y4 - y3 * x4)) / den, ((x1 * y2 - y1 * x2) * (y3 - y4) - (y1 - y2) * (x3 * y4 - y3 * x4)) / den] : null;
      if (apex && apex[0] > Math.max(C[0], D[0])) out.push({ k: 'poly', pts: [A, apex, B], close: true, fill: alpha(c, 0.15), stroke: false, nohit: true }, { k: 'line', a: C, b: apex, dash: [4, 4] }, { k: 'line', a: D, b: apex, dash: [4, 4] });
      out.push({ k: 'line', a: A, b: C }, { k: 'line', a: B, b: D });
    }
    out.push({ k: 'poly', pts: P });
    P.forEach((_, i) => out.push(ptLabel(P, i, 'ABCD'[i], c)));
    return out;
  },
});
patch('threedrives', {
  c: BLUE,
  geom(P, d) {
    const c = d.s.c, out: Prim[] = [{ k: 'poly', pts: P }];
    const pr = (i: number) => d.pts[i].p;
    const dashed = (i: number, j: number, r: string) => { if (!P[i] || !P[j]) return; out.push({ k: 'line', a: P[i], b: P[j], dash: [4, 4], nohit: true }); const m = mid(P[i], P[j]); out.push({ k: 'text', x: m[0], y: m[1], s: r, al: 'center', c: '#fff', bg: alpha(c, 0.85), font: '11px Inter, system-ui, sans-serif' }); };
    if (P[3]) dashed(1, 3, ratio(pr(3) - pr(2), pr(1) - pr(2)));
    if (P[5]) dashed(3, 5, ratio(pr(5) - pr(4), pr(3) - pr(4)));
    if (P[2]) dashed(0, 2, ratio(pr(2) - pr(1), pr(1) - pr(0)));
    if (P[4]) dashed(2, 4, ratio(pr(4) - pr(3), pr(3) - pr(2)));
    if (P[6]) dashed(4, 6, ratio(pr(6) - pr(5), pr(5) - pr(4)));
    return out;
  },
});
function elliott(names: string[]): Partial<Tool> {
  return {
    c: BLUE,
    geom(P, d) {
      const c = d.s.c, out: Prim[] = [{ k: 'poly', pts: P }];
      P.forEach((_, i) => { if (i > 0) out.push(ptLabel(P, i, names[i - 1], c)); });
      return out;
    },
  };
}
patch('ewimpulse', elliott(['(1)', '(2)', '(3)', '(4)', '(5)']));
patch('ewcorrection', elliott(['(A)', '(B)', '(C)']));
patch('ewtriangle', elliott(['(A)', '(B)', '(C)', '(D)', '(E)']));
patch('ewdouble', elliott(['(W)', '(X)', '(Y)']));
patch('ewtriple', elliott(['(W)', '(X)', '(Y)', '(X)', '(Z)']));
patch('cyclic', {
  c: BLUE,
  geom(P, d, v) {
    const out: Prim[] = [];
    const i0 = v.I(d.pts[0].t), di = d.pts[1] ? v.I(d.pts[1].t) - i0 : 0;
    if (Math.abs(di) < 0.5) return [{ k: 'line', a: [P[0][0], 0], b: [P[0][0], v.h] }];
    const step = Math.abs(di);
    const kFrom = Math.floor((v.ch.xToIndex(0) - i0) / step) - 1, kTo = Math.ceil((v.ch.xToIndex(v.w) - i0) / step) + 1;
    for (let k = Math.max(kFrom, 0); k <= kTo && k - kFrom < 400; k++) { const x = v.XI(i0 + step * k); out.push({ k: 'line', a: [x, 0], b: [x, v.h] }); }
    return out;
  },
});
patch('timecycles', {
  c: BLUE,
  geom(P, d, v) {
    if (!P[1]) return [];
    const i0 = v.I(d.pts[0].t), di = Math.abs(v.I(d.pts[1].t) - i0); if (di < 0.5) return [];
    const w = Math.abs(v.XI(i0 + di) - v.XI(i0)), y = P[0][1], out: Prim[] = [];
    const kTo = Math.ceil((v.ch.xToIndex(v.w) - i0) / di) + 1;
    for (let k = 0; k <= kTo && k < 400; k++) {
      const x0 = v.XI(i0 + di * k);
      out.push({ k: 'ell', cx: x0 + w / 2, cy: y, rx: w / 2, ry: Math.min(w / 2, v.h), a0: Math.PI, a1: 2 * Math.PI, fill: alpha(d.s.c, 0.08) });
    }
    return out;
  },
});
patch('sine', {
  c: BLUE,
  geom(P, d, v) {
    if (!P[1]) return [];
    const [a, b] = P, half = b[0] - a[0]; if (Math.abs(half) < 2) return [{ k: 'line', a, b }];
    const amp = (b[1] - a[1]) / 2, midY = (a[1] + b[1]) / 2, pts: XY[] = [];
    // a peak (or trough) at the first point and the opposite at the second; repeats across the chart
    for (let x = -20; x <= v.w + 20; x += 2) pts.push([x, midY - amp * Math.cos(Math.PI * (x - a[0]) / half)]);
    return [{ k: 'poly', pts }];
  },
});

// =====================================================================
// Forecasting & measurement, Geometric shapes, Annotation, Visuals
// =====================================================================
const UPC = '#089981', DNC = '#f23645';
const bez2 = (a: XY, c: XY, b: XY, n = 40): XY[] => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]] as XY; });
const bez3 = (a: XY, c1: XY, c2: XY, b: XY, n = 60): XY[] => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * u * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * b[0], u * u * u * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * b[1]] as XY; });
const lines = (d: Dwg, def = 'Text') => (d.text ?? def).split('\n');

// ---------- forecasting & measurement ----------
patch('posforecast', {
  c: BLUE,
  geom(P, d, v) {
    const [a, b] = P; if (!b) return [];
    const dp = d.pts[1].p - d.pts[0].p, c = dp >= 0 ? UPC : DNC, bars = Math.round(v.I(d.pts[1].t) - v.I(d.pts[0].t));
    return [
      { k: 'line', a, b, c, dash: [5, 4] }, { k: 'poly', pts: arrowHead(a, b, 9), c },
      { k: 'ell', cx: a[0], cy: a[1], rx: 3, ry: 3, fill: c, c, nohit: true },
      { k: 'label', x: b[0], y: b[1] + (dp >= 0 ? -10 : 10), va: dp >= 0 ? 'b' : 't', al: 'c', fg: '#fff', bg: c, lines: [`${sgn(dp, v.ch.fmtP(dp))} (${sgn(dp, pctTxt(d.pts[0].p, d.pts[1].p))})`, `${bars} bars, ${fmtDur(d.pts[1].t - d.pts[0].t)}`] },
    ];
  },
});
patch('barspattern', {
  c: BLUE,
  // copy the candles between the two points; the copy can then be dragged anywhere
  finish(d, v) {
    const i0 = Math.round(Math.min(v.I(d.pts[0].t), v.I(d.pts[1].t))), i1 = Math.round(Math.max(v.I(d.pts[0].t), v.I(d.pts[1].t)));
    const src = v.ch.bars.slice(Math.max(0, i0), Math.min(v.ch.bars.length, i1 + 1)); if (!src.length) return;
    const base = src[0].o; d.x = { bars: src.map(b => [b.o - base, b.h - base, b.l - base, b.c - base]) };
    d.pts = [{ t: v.ch.indexToTime(i0), p: base }, { t: v.ch.indexToTime(i0 + src.length - 1), p: base }];
  },
  geom(P, d, v) {
    if (!d.x?.bars) { const [a, b] = P; return b ? [{ k: 'poly', pts: [a, [b[0], a[1]], b, [a[0], b[1]]], close: true, fill: alpha(d.s.c, 0.12), hitFill: true }] : []; }
    const i0 = v.I(d.pts[0].t), base = d.pts[0].p, out: Prim[] = [], bw = Math.max(1, v.ch.spacing * 0.6);
    (d.x.bars as number[][]).forEach(([o, h, l, c], k) => {
      const x = v.XI(i0 + k), yo = v.Y(base + o), yc = v.Y(base + c), yh = v.Y(base + h), yl = v.Y(base + l);
      out.push({ k: 'line', a: [x, yh], b: [x, yl], alpha: 0.7 }, { k: 'poly', pts: [[x - bw / 2, yo], [x + bw / 2, yo], [x + bw / 2, yc], [x - bw / 2, yc]], close: true, fill: alpha(d.s.c, c >= o ? 0.15 : 0.6), hitFill: true });
    });
    return out;
  },
  handles(P) { return [P[0]]; },
  setHandle(d, i, pt, v) { void i; const dt = Math.round(v.I(pt.t) - v.I(d.pts[0].t)), dp = pt.p - d.pts[0].p; d.pts = d.pts.map(q => ({ t: v.ch.indexToTime(Math.round(v.I(q.t)) + dt), p: q.p + dp })); },
});
patch('ghost', {
  n: 0, c: BLUE,
  // imagined candles along the path you draw
  geom(P, d, v) {
    if (P.length < 2) return [];
    const out: Prim[] = [{ k: 'poly', pts: P, c: '#787b86', dash: [3, 4], nohit: true }];
    const bw = Math.max(1, v.ch.spacing * 0.6);
    let prev = d.pts[0].p;
    for (let s = 0; s < d.pts.length - 1; s++) {
      const a = d.pts[s], b = d.pts[s + 1], ia = Math.round(v.I(a.t)), ib = Math.round(v.I(b.t)); if (ib <= ia) continue;
      for (let i = ia + 1; i <= ib; i++) {
        const c = a.p + (b.p - a.p) * (i - ia) / (ib - ia), o = prev, wig = Math.abs(c - o) * 0.6 + Math.abs(c) * 0.0015 * (1 + ((i * 7919) % 5) / 5);
        const h = Math.max(o, c) + wig * 0.5, l = Math.min(o, c) - wig * 0.5, x = v.XI(i), col = c >= o ? UPC : DNC;
        out.push({ k: 'line', a: [x, v.Y(h)], b: [x, v.Y(l)], c: col, alpha: 0.6, nohit: true }, { k: 'poly', pts: [[x - bw / 2, v.Y(o)], [x + bw / 2, v.Y(o)], [x + bw / 2, v.Y(c)], [x - bw / 2, v.Y(c)]], close: true, fill: alpha(col, 0.55), stroke: false, hitFill: true });
        prev = c;
      }
    }
    return out;
  },
});
patch('sector', {
  c: BLUE,
  geom(P, d) {
    const [a, b, c3] = P; if (!b) return [];
    const r = Math.hypot(b[0] - a[0], b[1] - a[1]); const out: Prim[] = [{ k: 'line', a, b }];
    if (!c3) return out;
    const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]); let a2 = Math.atan2(c3[1] - a[1], c3[0] - a[0]);
    let dd = a2 - a1; while (dd > Math.PI) dd -= 2 * Math.PI; while (dd < -Math.PI) dd += 2 * Math.PI; a2 = a1 + dd;
    const pts: XY[] = [a]; for (let k = 0; k <= 40; k++) { const t = a1 + (a2 - a1) * k / 40; pts.push([a[0] + r * Math.cos(t), a[1] + r * Math.sin(t)]); }
    out.push({ k: 'poly', pts, close: true, fill: alpha(d.s.c, 0.15), hitFill: true });
    return out;
  },
});
patch('avwap', {
  c: BLUE,
  geom(P, d, v) {
    const bars = v.ch.bars, i0 = Math.max(0, Math.round(v.I(d.pts[0].t))); if (i0 >= bars.length) return [];
    let pv = 0, vv = 0; const pts: XY[] = [];
    const from = Math.max(i0, Math.floor(v.ch.xToIndex(0)) - 1), to = Math.min(bars.length - 1, Math.ceil(v.ch.xToIndex(v.w)) + 1);
    for (let i = i0; i <= to; i++) { const b = bars[i], tp = (b.h + b.l + b.c) / 3; pv += tp * b.v; vv += b.v; if (i >= from && vv > 0) pts.push([v.XI(i), v.Y(pv / vv)]); }
    const out: Prim[] = [{ k: 'line', a: [P[0][0], P[0][1] - 10], b: [P[0][0], P[0][1] + 10], c: d.s.c, nohit: true }];
    if (pts.length > 1) out.push({ k: 'poly', pts, w: 2 });
    return out;
  },
});
/** volume profile of the candles between two bar indexes, drawn from x0 to the right */
function profile(d: Dwg, v: View, i0: number, i1: number, x0: number, width: number): Prim[] {
  const bars = v.ch.bars; i0 = Math.max(0, i0); i1 = Math.min(bars.length - 1, i1); if (i1 < i0) return [];
  let lo = Infinity, hi = -Infinity; for (let i = i0; i <= i1; i++) { lo = Math.min(lo, bars[i].l); hi = Math.max(hi, bars[i].h); }
  if (!(hi > lo)) return [];
  const N = 24, step = (hi - lo) / N, up = new Array(N).fill(0), dn = new Array(N).fill(0);
  for (let i = i0; i <= i1; i++) {
    const b = bars[i], a = Math.max(0, Math.floor((b.l - lo) / step)), z = Math.min(N - 1, Math.floor((b.h - lo) / step)), share = b.v / (z - a + 1);
    for (let k = a; k <= z; k++) (b.c >= b.o ? up : dn)[k] += share;
  }
  const tot = up.map((u, k) => u + dn[k]), max = Math.max(...tot), poc = tot.indexOf(max);
  // value area: 70% of the volume around the point of control
  const all = tot.reduce((x, y) => x + y, 0); let va = tot[poc], lo2 = poc, hi2 = poc;
  while (va < all * 0.7 && (lo2 > 0 || hi2 < N - 1)) { const dnv = lo2 > 0 ? tot[lo2 - 1] : -1, upv = hi2 < N - 1 ? tot[hi2 + 1] : -1; if (upv >= dnv) va += tot[++hi2]; else va += tot[--lo2]; }
  const out: Prim[] = [];
  for (let k = 0; k < N; k++) {
    const y0 = v.Y(lo + k * step), y1 = v.Y(lo + (k + 1) * step), h = Math.max(1, Math.abs(y0 - y1) - 1), yt = Math.min(y0, y1) + 0.5, inVA = k >= lo2 && k <= hi2;
    const wu = up[k] / max * width, wd = dn[k] / max * width;
    out.push({ k: 'poly', pts: [[x0, yt], [x0 + wu, yt], [x0 + wu, yt + h], [x0, yt + h]], close: true, fill: alpha('#2196f3', inVA ? 0.7 : 0.3), stroke: false, hitFill: true });
    out.push({ k: 'poly', pts: [[x0 + wu, yt], [x0 + wu + wd, yt], [x0 + wu + wd, yt + h], [x0 + wu, yt + h]], close: true, fill: alpha('#fbc02d', inVA ? 0.7 : 0.3), stroke: false, hitFill: true });
  }
  const yp = v.Y(lo + (poc + 0.5) * step);
  out.push({ k: 'line', a: [x0, yp], b: [v.XI(i1), yp], c: '#f23645', w: 1.5, nohit: true });
  void d; return out;
}
patch('frvp', {
  c: BLUE,
  geom(P, d, v) {
    if (!P[1]) return [];
    const i0 = Math.round(Math.min(v.I(d.pts[0].t), v.I(d.pts[1].t))), i1 = Math.round(Math.max(v.I(d.pts[0].t), v.I(d.pts[1].t)));
    const x0 = Math.min(P[0][0], P[1][0]), x1 = Math.max(P[0][0], P[1][0]);
    return [{ k: 'poly', pts: [[x0, 0], [x1, 0], [x1, v.h], [x0, v.h]], close: true, fill: alpha(BLUE, 0.05), stroke: false, nohit: true }, ...profile(d, v, i0, i1, x0, Math.max(30, (x1 - x0) * 0.35))];
  },
});
patch('avp', {
  c: BLUE,
  geom(P, d, v) {
    const i0 = Math.round(v.I(d.pts[0].t)), i1 = v.ch.bars.length - 1, x1 = v.XI(i1);
    return [{ k: 'line', a: [P[0][0], 0], b: [P[0][0], v.h], dash: [4, 4], nohit: true }, ...profile(d, v, i0, i1, P[0][0], Math.max(30, (x1 - P[0][0]) * 0.35))];
  },
});

// ---------- geometric shapes ----------
patch('brush', { n: 0, free: true, c: BLUE, geom: (P) => P.length > 1 ? [{ k: 'poly', pts: P }] : [] });
patch('highlighter', { n: 0, free: true, c: '#ffeb3b', geom: (P, d) => P.length > 1 ? [{ k: 'poly', pts: P, w: 14, c: alpha(d.s.c, 0.35) }] : [] });
patch('rotrect', {
  c: BLUE,
  geom(P, d) {
    const [a, b, c3] = P; if (!b) return [];
    if (!c3) return [{ k: 'line', a, b }];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    const w = (c3[0] - a[0]) * nx + (c3[1] - a[1]) * ny;
    return [{ k: 'poly', pts: [a, b, [b[0] + nx * w, b[1] + ny * w], [a[0] + nx * w, a[1] + ny * w]], close: true, fill: alpha(d.s.c, 0.15), hitFill: true }];
  },
});
patch('path', { n: 0, c: BLUE, geom: (P) => P.length > 1 ? [{ k: 'poly', pts: P }, { k: 'poly', pts: arrowHead(P[P.length - 2], P[P.length - 1], 11) }] : [] });
patch('polyline', {
  n: 0, c: BLUE,
  geom(P, d) {
    if (P.length < 2) return [];
    const closed = P.length > 2 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 10;
    return [{ k: 'poly', pts: P, close: closed, fill: closed ? alpha(d.s.c, 0.15) : undefined, hitFill: closed }];
  },
});
patch('arc', {
  c: BLUE,
  // circular arc from the first point to the second, bulging through the third
  geom(P, d) {
    const [a, b, c3] = P; if (!b) return [];
    if (!c3) return [{ k: 'line', a, b }];
    const ax = a[0], ay = a[1], bx = b[0], by = b[1], cx = c3[0], cy = c3[1];
    const D = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(D) < 1e-6) return [{ k: 'line', a, b }];
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / D;
    const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / D;
    const r = Math.hypot(ax - ux, ay - uy), t1 = Math.atan2(ay - uy, ax - ux), t3 = Math.atan2(cy - uy, cx - ux);
    let t2 = Math.atan2(by - uy, bx - ux);
    // go from a to b the way that passes through c
    const norm = (t: number) => { while (t < t1) t += 2 * Math.PI; while (t >= t1 + 2 * Math.PI) t -= 2 * Math.PI; return t; };
    let e = norm(t2); if (norm(t3) > e) e -= 2 * Math.PI; t2 = e;
    const pts: XY[] = []; for (let k = 0; k <= 60; k++) { const t = t1 + (t2 - t1) * k / 60; pts.push([ux + r * Math.cos(t), uy + r * Math.sin(t)]); }
    return [{ k: 'poly', pts, close: true, fill: alpha(d.s.c, 0.12), stroke: false, hitFill: true, nohit: false }, { k: 'poly', pts }];
  },
});
patch('curve', { c: BLUE, geom: (P) => !P[1] ? [] : !P[2] ? [{ k: 'line', a: P[0], b: P[1] }] : [{ k: 'poly', pts: bez2(P[0], P[2], P[1]) }] });
patch('doublecurve', {
  c: BLUE,
  geom: (P) => !P[1] ? [] : !P[2] ? [{ k: 'line', a: P[0], b: P[1] }] : !P[3] ? [{ k: 'poly', pts: bez2(P[0], P[2], P[1]) }] : [{ k: 'poly', pts: bez3(P[0], P[2], P[3], P[1]) }],
});

// ---------- annotation ----------
const NOTE_BG = '#1e2530', NOTE_FG = '#e8edf3';
patch('text', { c: BLUE, text: 'Text', geom: (P, d) => [{ k: 'label', x: P[0][0], y: P[0][1], va: 'm', lines: lines(d), fg: d.s.c, font: '14px Inter, system-ui, sans-serif', pad: 2 }] });
patch('note', {
  c: BLUE, text: 'Note',
  geom: (P, d) => [{ k: 'ell', cx: P[0][0], cy: P[0][1], rx: 3.5, ry: 3.5, fill: d.s.c, nohit: true }, { k: 'label', x: P[0][0], y: P[0][1] - 12, al: 'c', va: 'b', lines: lines(d, 'Note'), fg: NOTE_FG, bg: NOTE_BG, border: d.s.c, tail: P[0] }],
});
patch('pricenote', {
  c: BLUE, text: '',
  geom(P, d, v) {
    const [a, b] = P; const pos = b ?? [a[0] + 40, a[1] - 40] as XY;
    const t = [v.ch.fmtP(d.pts[0].p), ...(d.text ? d.text.split('\n') : [])];
    return [{ k: 'line', a, b: pos, nohit: true }, { k: 'ell', cx: a[0], cy: a[1], rx: 3, ry: 3, fill: d.s.c, nohit: true }, { k: 'label', x: pos[0], y: pos[1], al: 'c', va: pos[1] < a[1] ? 'b' : 't', lines: t, fg: '#fff', bg: d.s.c }];
  },
});
patch('pin', {
  c: '#f23645', text: '',
  geom(P, d) {
    const [x, y] = P[0];
    const head: XY[] = []; for (let k = 0; k <= 24; k++) { const t = Math.PI * 0.8 + k / 24 * Math.PI * 1.4; head.push([x + 9 * Math.cos(t), y - 22 + 9 * Math.sin(t)]); }
    const out: Prim[] = [{ k: 'poly', pts: [[x, y], ...head], close: true, fill: d.s.c, hitFill: true, c: d.s.c }, { k: 'ell', cx: x, cy: y - 22, rx: 3.5, ry: 3.5, fill: '#fff', stroke: false, nohit: true }];
    if (d.text) out.push({ k: 'label', x, y: y - 36, al: 'c', va: 'b', lines: d.text.split('\n'), fg: NOTE_FG, bg: NOTE_BG, border: d.s.c });
    return out;
  },
});
patch('table', { c: '#787b86', text: 'Header 1 | Header 2\nValue 1 | Value 2', geom: (P, d) => [{ k: 'label', x: P[0][0], y: P[0][1], lines: lines(d), fg: NOTE_FG, bg: alpha('#1e2530', 0.95), border: d.s.c, grid: true, radius: 2, pad: 7 }] });
patch('callout', {
  c: BLUE, text: 'Callout',
  geom(P, d) { const [a, b] = P; const pos = b ?? [a[0] + 50, a[1] - 60] as XY; return [{ k: 'label', x: pos[0], y: pos[1], al: 'c', va: 'm', lines: lines(d, 'Callout'), fg: '#fff', bg: d.s.c, tail: a }]; },
});
patch('comment', {
  c: BLUE, text: 'Comment',
  geom: (P, d) => [{ k: 'label', x: P[0][0] - 10, y: P[0][1] - 10, al: 'l', va: 'b', lines: lines(d, 'Comment'), fg: '#fff', bg: d.s.c, tail: P[0], radius: 12 }],
});
patch('pricelabel', {
  c: BLUE, text: '',
  geom: (P, d, v) => [{ k: 'label', x: P[0][0], y: P[0][1] - 10, al: 'c', va: 'b', lines: [v.ch.fmtP(d.pts[0].p), ...(d.text ? d.text.split('\n') : [])], fg: '#fff', bg: d.s.c, tail: P[0] }],
});
patch('signpost', {
  c: BLUE, text: 'Signpost',
  geom(P, d) {
    const [x, y] = P[0];
    return [{ k: 'line', a: [x, y], b: [x, y - 34] }, { k: 'ell', cx: x, cy: y, rx: 3, ry: 3, fill: d.s.c, nohit: true },
      { k: 'label', x, y: y - 34, al: 'c', va: 'b', lines: lines(d, 'Signpost'), fg: '#fff', bg: d.s.c, radius: 11 }];
  },
});
patch('flag', {
  c: '#f23645',
  geom(P, d) { const [x, y] = P[0]; return [{ k: 'line', a: [x, y], b: [x, y - 30], w: 2 }, { k: 'poly', pts: [[x, y - 30], [x + 20, y - 30], [x + 14, y - 24], [x + 20, y - 18], [x, y - 18]], close: true, fill: d.s.c, hitFill: true }]; },
});
patch('image', {
  c: '#787b86', pick: 'image',
  geom(P, d) {
    if (!d.text) return [];
    const im = imgCache(d.text), w = 180, h = im.naturalWidth ? w * im.naturalHeight / im.naturalWidth : 120;
    return [{ k: 'img', x: P[0][0], y: P[0][1], w, h, src: d.text }];
  },
});
patch('post', {
  c: '#000000', text: 'Paste a link or write your post',
  geom(P, d) {
    const t = lines(d, '');
    return [{ k: 'label', x: P[0][0], y: P[0][1], lines: ['𝕏', ...t], fg: '#fff', bg: '#000', border: '#3a3d44', radius: 10, pad: 10, font: '13px Inter, system-ui, sans-serif' }];
  },
});
patch('idea', {
  c: '#ffeb3b', text: 'Idea',
  geom: (P, d) => [{ k: 'glyph', x: P[0][0], y: P[0][1], s: '💡', size: 24 }, { k: 'label', x: P[0][0] + 16, y: P[0][1], va: 'm', lines: lines(d, 'Idea'), fg: '#111', bg: d.s.c, radius: 8 }],
});

// ---------- visuals ----------
/** emoji / sticker / icon: one point, with a corner handle that resizes the glyph (size kept in d.x.size) */
function glyphTool(base: number, def: string, ring: boolean, tint: boolean): Partial<Tool> {
  const sz = (d: Dwg) => d.x?.size ?? base;
  return {
    geom: (P, d) => [{ k: 'glyph', x: P[0][0], y: P[0][1], s: d.text || def, size: sz(d), ring, c: tint ? d.s.c : undefined }],
    handles: (P, d) => { const o = sz(d) * (ring ? 0.51 : 0.5); return [[P[0][0] + o, P[0][1] + o]]; },
    setHandle: (d, i, pt, v) => {
      void i; const cx = v.X(d.pts[0].t), cy = v.Y(d.pts[0].p);
      const r = Math.max(Math.abs(v.X(pt.t) - cx), Math.abs(v.Y(pt.p) - cy)) / (ring ? 0.51 : 0.5);
      d.x = { ...(d.x ?? {}), size: Math.round(Math.max(12, Math.min(320, r))) };
    },
  };
}
patch('emoji', { c: '#ffffff', pick: 'emoji', ...glyphTool(30, '🙂', false, false) });
patch('sticker', { c: '#ffffff', pick: 'sticker', ...glyphTool(44, '🚀', true, false) });
patch('icon', { c: BLUE, pick: 'icon', ...glyphTool(28, '★', false, true) });
