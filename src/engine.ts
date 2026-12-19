// Pivra chart engine — Canvas 2D, built for smooth touch and mouse interaction.

export interface Bar { t: number; o: number; h: number; l: number; c: number; v: number }

export interface Theme {
  bg: string; grid: string; text: string; axisLine: string;
  up: string; down: string; volUp: string; volDown: string;
  cross: string; crossLabel: string; crossLabelText: string;
}

export const darkTheme: Theme = {
  bg: '#0b0f14', grid: '#151c25', text: '#9aa4b2', axisLine: '#222b36',
  up: '#1fbf8f', down: '#f0505f', volUp: 'rgba(31,191,143,.28)', volDown: 'rgba(240,80,95,.28)',
  cross: 'rgba(160,172,188,.55)', crossLabel: '#2a3441', crossLabelText: '#e8edf3',
};

const PRICE_AXIS_W = 68;
const TIME_AXIS_H = 26;
const MIN_SPACING = 0.5; // same zoom-out limit as TradingView (half a pixel per candle)
const MAX_SPACING = 60;
const LONG_PRESS_MS = 380;
const TAP_SLOP = 8;

type DragMode = 'none' | 'pan' | 'priceAxis' | 'paneAxis' | 'sep' | 'timeAxis' | 'cross' | 'pinch' | 'overlay';

/** A layer drawn above the candles that can take pointer input first (drawing tools). */
/** an indicator window under the price chart (RSI, MACD…), sharing the time axis */
export interface PaneView { x(i: number): number; y(v: number): number; from: number; to: number; w: number; h: number; top: number; ci: number }
export interface Pane {
  id: string;
  /** value range of the visible bars (null = nothing to show) */
  range(from: number, to: number): { min: number; max: number } | null;
  draw(ctx: CanvasRenderingContext2D, v: PaneView): void;
  fmt?(v: number): string;
}

export interface Overlay {
  draw(ctx: CanvasRenderingContext2D): void;
  /** return true to take this gesture */
  down(p: { x: number; y: number }, e: PointerEvent): boolean;
  move(p: { x: number; y: number }, e: PointerEvent): void;
  up(p: { x: number; y: number }, e: PointerEvent): void;
  cancel(): void;
  hover?(p: { x: number; y: number } | null): void;
}

interface PointerInfo { id: number; x: number; y: number; type: string }

export interface ChartEvents {
  onCrosshair?: (bar: Bar | null, index: number) => void;
  onNeedHistory?: (oldestTime: number) => void;
  onViewChange?: () => void;
  /** right-click (or long press) on the price scale: open its menu */
  onAxisMenu?: (clientX: number, clientY: number) => void;
}

export class Chart {
  readonly el: HTMLElement;
  private base: HTMLCanvasElement;
  private top: HTMLCanvasElement;
  private bctx: CanvasRenderingContext2D;
  private tctx: CanvasRenderingContext2D;
  private dpr = 1;
  private w = 0; private h = 0;
  theme: Theme = darkTheme;

  bars: Bar[] = [];
  intervalMs = 3600_000;
  pricePrecision = 2;

  // view state
  spacing = 8;            // px per bar
  /** a colour for a candle that a user indicator recolours (Pivra Script "color candles") */
  candleColor: ((i: number) => string | undefined) | null = null;
  rightOffset = 6;        // empty bars to the right of the last bar
  priceAuto = true;
  pMin = 0; pMax = 1;     // manual price range (used when priceAuto=false)
  private lastAuto: { min: number; max: number } | null = null;

  // interaction
  private pointers = new Map<number, PointerInfo>();
  private mode: DragMode = 'none';
  private start = { x: 0, y: 0, offset: 0, spacing: 0, pMin: 0, pMax: 0, dist: 0, cx: 0 };
  private samples: { x: number; t: number }[] = [];
  private inertiaV = 0;
  private inertiaRaf = 0;
  private longTimer = 0;
  private moved = false;
  private lastTap = { t: 0, x: 0, y: 0 };
  private justActivated = false;
  private crossAnchor = { cx: 0, cy: 0, fx: 0, fy: 0 };

  // crosshair
  private cross: { x: number; y: number } | null = null;
  private crossSticky = false; // touch crosshair stays until tap

  private dirtyBase = true; private dirtyTop = true; private raf = 0;
  private historyAsked = 0;
  events: ChartEvents = {};
  overlay: Overlay | null = null;
  /** drawn behind the candles (inside the plot) */
  underlays: ((ctx: CanvasRenderingContext2D) => void)[] = [];
  /** drawn above the candles, below drawings and the crosshair */
  layers: ((ctx: CanvasRenderingContext2D) => void)[] = [];
  /** drawn on the price chart above the candles (moving averages, bands…) */
  mains: ((ctx: CanvasRenderingContext2D, ci: number) => void)[] = [];
  /** extra lines on the price chart that the auto scale must keep in view (compared symbols) */
  rangeHooks: ((from: number, to: number) => [number, number] | null)[] = [];
  /** indicator windows under the chart */
  panes: Pane[] = [];
  setPanes(p: Pane[]) { this.panes = p; this.invalidate(); }
  /** height of each indicator window */
  private get paneEach() { const n = this.panes.length; if (!n) return 0; const avail = this.h - TIME_AXIS_H; return Math.floor(Math.min(Math.max(70, avail * 0.2), avail * 0.55 / n)); }
  /** heights the user set by dragging a separator line (by pane id) */
  private paneHs = new Map<string, number>();
  private paneH(k: number) { const pn = this.panes[k]; return pn ? Math.round(this.paneHs.get(pn.id) ?? this.paneEach) : 0; }
  private paneTop(k: number) { let t = this.plotHRaw; for (let i = 0; i < k; i++) t += this.paneH(i); return t; }
  private get paneTotal() {
    let t = 0; for (let i = 0; i < this.panes.length; i++) t += this.paneH(i);
    return t;
  }
  /** top of the time axis */
  private get axisY() { return this.plotH + this.paneTotal; }
  /** crosshair colour while a drawing tool is active (null = theme) */
  crossColor: string | null = null;
  private clockTimer = 0;

  constructor(el: HTMLElement) {
    this.el = el;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.style.touchAction = 'none';
    el.style.userSelect = 'none';
    this.base = document.createElement('canvas');
    this.top = document.createElement('canvas');
    for (const c of [this.base, this.top]) {
      c.style.position = 'absolute'; c.style.left = '0'; c.style.top = '0';
      c.style.width = '100%'; c.style.height = '100%';
      el.appendChild(c);
    }
    this.bctx = this.base.getContext('2d')!;
    this.tctx = this.top.getContext('2d')!;
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(el);
    this.resize();
    this.bindEvents();
    this.clockTimer = window.setInterval(() => { this.dirtyTop = true; this.schedule(); }, 1000);
  }

  // ---------- public API ----------
  /** ask again for older candles on the next frame that needs them (after a busy or failed request) */
  retryHistory() { this.historyAsked = 0; }

  setData(bars: Bar[], intervalMs: number) {
    this.bars = bars;
    this.intervalMs = intervalMs;
    this.rightOffset = 6;
    // after zooming far out on a small timeframe, don't leave the new timeframe's candles squeezed on one side
    if (bars.length && this.spacing * (bars.length + 6) < this.plotW) this.spacing = clamp(this.plotW / Math.min(bars.length + 6, 200), MIN_SPACING, 12); // few candles (a new pair): normal width, not giant
    this.priceAuto = true; this.lastAuto = null;
    this.historyAsked = 0;
    this.cross = null; this.crossSticky = false;
    this.invalidate();
  }

  prependHistory(older: Bar[]) {
    if (!older.length) return;
    const first = this.bars[0]?.t ?? Infinity;
    const add = older.filter(b => b.t < first);
    this.bars = add.concat(this.bars);
    this.historyAsked = 0;
    this.invalidate();
  }

  /** merge freshly fetched recent candles without touching the view (no reload, no jump) */
  mergeRecent(fresh: Bar[]) {
    if (!fresh.length || !this.bars.length) { if (fresh.length) this.setData(fresh, this.intervalMs); return; }
    const n0 = this.bars.length, first = fresh[0].t;
    let cut = this.bars.length; while (cut > 0 && this.bars[cut - 1].t >= first) cut--;
    if (cut === 0 && this.bars[0].t < first) cut = this.bars.length;
    this.bars = this.bars.slice(0, cut).concat(fresh);
    // stay on the latest candle if we were there; otherwise keep the same candles on screen
    if (!this.isAtLatest()) this.rightOffset -= this.bars.length - n0;
    this.clampOffset(); this.invalidate();
  }

  update(bar: Bar) {
    const last = this.bars[this.bars.length - 1];
    if (last && last.t === bar.t) this.bars[this.bars.length - 1] = bar;
    else if (!last || bar.t > last.t) this.bars.push(bar);
    else return;
    this.invalidate();
  }

  resetPriceScale() { this.priceAuto = true; this.invalidate(); }
  /** true when the price or any window scale was set by hand */
  isManualScale() { return !this.priceAuto || this.paneManual.size > 0; }
  resetAllScales() { this.priceAuto = true; this.paneManual.clear(); this.invalidate(); }
  scrollToLatest() { this.stopInertia(); this.animateOffset(6); }

  isAtLatest() { return this.rightOffset > -2; }

  destroy() { clearInterval(this.clockTimer); }

  // ---------- API for overlays ----------
  get plotWidth() { return this.plotW; }
  get plotHeight() { return this.plotH; }
  redraw() { this.dirtyTop = true; this.schedule(); }
  getCross() { return this.cross; }
  setCross(c: { x: number; y: number } | null) { this.cross = c; this.crossSticky = false; this.emitCross(); this.redraw(); }
  /** fractional bar index of a time (extrapolates before the first and after the last bar) */
  timeToIndex(t: number) {
    const b = this.bars, n = b.length; if (!n) return 0;
    if (t <= b[0].t) return (t - b[0].t) / this.intervalMs;
    if (t >= b[n - 1].t) return n - 1 + (t - b[n - 1].t) / this.intervalMs;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (b[m].t <= t) lo = m; else hi = m; }
    return lo + (t - b[lo].t) / (b[hi].t - b[lo].t);
  }
  indexToTime(i: number) {
    const b = this.bars, n = b.length; if (!n) return 0;
    if (i <= 0) return b[0].t + i * this.intervalMs;
    if (i >= n - 1) return b[n - 1].t + (i - n + 1) * this.intervalMs;
    const lo = Math.floor(i); return b[lo].t + (i - lo) * (b[lo + 1].t - b[lo].t);
  }
  timeToX(t: number) { return this.indexToX(this.timeToIndex(t)); }
  py(p: number) { return this.priceToY(p); }
  yp(y: number) { return this.yToPrice(y); }
  fmtP(p: number) { return this.fmtPrice(p); }
  fmtT(t: number) { return fmtFull(t, this.intervalMs); }
  /** fit the time range [from, to] on screen */
  showRange(from: number, to: number) {
    if (!this.bars.length) return;
    const i0 = Math.max(0, this.timeToIndex(from)), i1 = this.timeToIndex(to);
    const n = Math.max(2, i1 - i0 + 1) + 4;
    this.stopInertia(); this.spacing = clamp(this.plotW / n, MIN_SPACING, MAX_SPACING);
    this.rightOffset = i1 + 4 - (this.bars.length - 1); this.clampOffset(); this.priceAuto = true; this.invalidate();
  }
  /** centre a time on screen */
  scrollToTime(t: number) {
    if (!this.bars.length) return;
    this.stopInertia(); this.rightOffset = this.timeToIndex(t) + this.plotW / this.spacing / 2 - (this.bars.length - 1);
    this.clampOffset(); this.priceAuto = true; this.invalidate();
  }
  zoomBy(f: number) { this.zoomAt(this.plotW, clamp(this.spacing * f, MIN_SPACING, MAX_SPACING), this.rightOffset, this.spacing); }

  // ---------- geometry ----------
  private get plotW() { return this.w - PRICE_AXIS_W; }
  private get plotH() { return this.plotHRaw; }
  private get plotHRaw() { return this.h - TIME_AXIS_H - this.padBottom - this.paneTotal; }
  /** space under the time axis covered by a translucent toolbar (the chart shows through it) */
  padBottom = 0;
  setPadBottom(px: number) { px = Math.max(0, Math.round(px)); if (px !== this.padBottom) { this.padBottom = px; this.invalidate(); } }
  private get rightEdge() { return this.bars.length - 1 + this.rightOffset; }

  indexToX(i: number) { return this.plotW - (this.rightEdge - i) * this.spacing - this.spacing / 2; }
  xToIndex(x: number) { return this.rightEdge - (this.plotW - x - this.spacing / 2) / this.spacing; }

  private visibleRange() {
    const n = this.bars.length;
    const to = Math.min(n - 1, Math.ceil(this.rightEdge));
    const from = Math.max(0, Math.floor(this.rightEdge - this.plotW / this.spacing) - 1);
    return { from, to };
  }

  private priceRange(): { min: number; max: number } {
    if (!this.priceAuto) return { min: this.pMin, max: this.pMax };
    const { from, to } = this.visibleRange();
    let lo = Infinity, hi = -Infinity;
    for (let i = from; i <= to; i++) { const b = this.bars[i]; if (!b) continue; if (b.l < lo) lo = b.l; if (b.h > hi) hi = b.h; }
    if (isFinite(lo)) for (const h of this.rangeHooks) { const r = h(from, to); if (r) { if (r[0] < lo) lo = r[0]; if (r[1] > hi) hi = r[1]; } }
    if (!isFinite(lo)) {
      // no candles on screen (scrolled into the future): keep the last price range
      if (this.lastAuto) return this.lastAuto;
      const lb = this.bars[this.bars.length - 1];
      if (lb) { lo = lb.l * 0.95; hi = lb.h * 1.05; } else { lo = 0; hi = 1; }
    }
    if (this.scaleMode === 'log' && lo > 0) {
      const L = Math.log(lo), H = Math.log(hi > lo ? hi : lo * 1.01), span = H - L, pad = span * 0.1;
      this.lastAuto = { min: Math.exp(L - pad - span * 0.18), max: Math.exp(H + pad) };
      return this.lastAuto;
    }
    if (hi === lo) { hi += hi * 0.01 || 1; lo -= lo * 0.01 || 1; }
    const pad = (hi - lo) * 0.1;
    // keep room at the bottom for volume
    this.lastAuto = { min: lo - pad - (hi - lo) * 0.18, max: hi + pad };
    return this.lastAuto;
  }

  /** how the price is drawn */
  chartType: 'candles' | 'hollow' | 'bars' | 'line' | 'area' | 'ha' = 'candles';
  setChartType(t: 'candles' | 'hollow' | 'bars' | 'line' | 'area' | 'ha') { this.chartType = t; this.invalidate(); }
  private haCache: { src: Bar[]; n: number; out: Bar[] } | null = null;
  /** Heikin Ashi candles (recomputed only where the candles changed) */
  private haBars(): Bar[] {
    const b = this.bars, n = b.length, c = this.haCache;
    const one = (i: number, prev: Bar | undefined): Bar => {
      const x = b[i], hc = (x.o + x.h + x.l + x.c) / 4, ho = prev ? (prev.o + prev.c) / 2 : (x.o + x.c) / 2;
      return { t: x.t, o: ho, h: Math.max(x.h, ho, hc), l: Math.min(x.l, ho, hc), c: hc, v: x.v };
    };
    if (c && c.src === b && c.n === n && n) { c.out[n - 1] = one(n - 1, c.out[n - 2]); return c.out; }
    if (c && c.src === b && c.n === n - 1 && n > 1) { c.out[n - 2] = one(n - 2, c.out[n - 3]); c.out.push(one(n - 1, c.out[n - 2])); c.n = n; return c.out; }
    const out: Bar[] = []; for (let i = 0; i < n; i++) out.push(one(i, out[i - 1]));
    this.haCache = { src: b, n, out }; return out;
  }
  private drawLine(ctx: CanvasRenderingContext2D, from: number, to: number, r: { min: number; max: number }, ph: number) {
    const pts: [number, number][] = [];
    for (let i = from; i <= to; i++) { const b = this.bars[i]; if (b) pts.push([this.indexToX(i), this.priceToY(b.c, r)]); }
    if (!pts.length) return;
    const col = '#7b6cff';
    if (this.chartType === 'area') {
      ctx.beginPath(); ctx.moveTo(pts[0][0], ph); for (const [x, y] of pts) ctx.lineTo(x, y); ctx.lineTo(pts[pts.length - 1][0], ph); ctx.closePath();
      const g = ctx.createLinearGradient(0, 0, 0, ph); g.addColorStop(0, 'rgba(123,108,255,.34)'); g.addColorStop(1, 'rgba(123,108,255,0)'); ctx.fillStyle = g; ctx.fill();
    }
    ctx.beginPath(); pts.forEach(([x, y], k) => k ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.strokeStyle = col; ctx.lineWidth = 1.8; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
  }

  /** price scale: regular, percent / indexed to 100 (same spacing, other labels), or logarithmic; can be turned upside down */
  scaleMode: 'reg' | 'pct' | 'idx' | 'log' = 'reg';
  invert = false;
  setScale(mode: 'reg' | 'pct' | 'idx' | 'log', invert: boolean) { this.scaleMode = mode; this.invert = invert; this.priceAuto = true; this.lastAuto = null; this.invalidate(); }
  get isAutoScale() { return this.priceAuto; }
  private S(p: number) { return this.scaleMode === 'log' ? Math.log(Math.max(p, 1e-12)) : p; }
  private iS(v: number) { return this.scaleMode === 'log' ? Math.exp(v) : v; }
  priceToY(p: number, r = this.priceRange()) {
    const a = this.S(r.min), b = this.S(r.max); let t = (this.S(p) - a) / (b - a); if (this.invert) t = 1 - t;
    return this.plotH * (1 - t);
  }
  yToPrice(y: number, r = this.priceRange()) {
    const a = this.S(r.min), b = this.S(r.max); let t = 1 - y / this.plotH; if (this.invert) t = 1 - t;
    return this.iS(a + t * (b - a));
  }
  /** first bar on screen: the base of the percent and indexed scales */
  private scaleBase() { const { from } = this.visibleRange(); return this.bars[from]?.c || this.bars[this.bars.length - 1]?.c || 1; }
  private conv(p: number, base: number) { return this.scaleMode === 'pct' ? (p / base - 1) * 100 : p / base * 100; }
  /** text for a price on the scale (axis ticks use their own rounding) */
  axisText(p: number) {
    if (this.scaleMode === 'pct' || this.scaleMode === 'idx') { const v = this.conv(p, this.scaleBase()); return (this.scaleMode === 'pct' && v > 0 ? '+' : '') + v.toFixed(2) + (this.scaleMode === 'pct' ? '%' : ''); }
    return this.fmtPrice(p);
  }
  private scaleTicks(r: { min: number; max: number }, n: number): number[] {
    const k = this.axisFactor;
    if (this.scaleMode === 'log' && r.min > 0) {
      const a = Math.log(r.min), b = Math.log(r.max), out: number[] = [];
      for (let i = 0; i < n; i++) { const v = +((Math.exp(a + (b - a) * (i + 0.5) / n) * k).toPrecision(2)) / k; if (!out.includes(v)) out.push(v); }
      return out;
    }
    if (this.scaleMode === 'pct' || this.scaleMode === 'idx') {
      const base = this.scaleBase(), inv = (v: number) => this.scaleMode === 'pct' ? base * (1 + v / 100) : base * v / 100;
      return niceTicks(this.conv(r.min, base), this.conv(r.max, base), n).map(inv);
    }
    return niceTicks(r.min * k, r.max * k, n).map(v => v / k);
  }
  private tickText(p: number, ticks: number[]) {
    if (this.scaleMode === 'pct' || this.scaleMode === 'idx') { const base = this.scaleBase(), v = this.conv(p, base), st = ticks.length > 1 ? Math.abs(this.conv(ticks[1], base) - this.conv(ticks[0], base)) : 1, s = v.toFixed(st >= 0.999 ? 0 : st >= 0.0999 ? 1 : 2); return (this.scaleMode === 'pct' && v > 0.0001 ? '+' : '') + s + (this.scaleMode === 'pct' ? '%' : ''); }
    return this.fmtTick(p, ticks);
  }

  // ---------- rendering ----------
  /** pixel ratio forced for a sharp snapshot (0 = the screen's own) */
  private forceDpr = 0;
  /** draw the chart at k× pixels right now (for a shared image); call endHiRes() afterwards */
  hiRes(k: number) { this.forceDpr = k; this.resize(); this.render(); }
  endHiRes() { this.forceDpr = 0; this.resize(); }
  private resize() {
    const r = this.el.getBoundingClientRect();
    this.dpr = this.forceDpr || Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const w = Math.max(50, Math.floor(r.width)), h = Math.max(50, Math.floor(r.height));
    const pw = Math.round(w * this.dpr), ph = Math.round(h * this.dpr);
    if (w === this.w && h === this.h && this.base.width === pw && this.base.height === ph) return;
    this.w = w; this.h = h;
    for (const c of [this.base, this.top]) { c.width = pw; c.height = ph; }
    // a new size wipes the canvas: draw again in the same moment, so resizing never shows an empty frame
    this.dirtyBase = true; this.dirtyTop = true;
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    this.render();
  }

  invalidate() { this.dirtyBase = true; this.dirtyTop = true; this.schedule(); }
  private schedule() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); }); }

  /** price scale on the left side of the chart */
  axisLeft = false;
  setAxisLeft(on: boolean) { this.axisLeft = on; this.invalidate(); }
  private swapTmp: HTMLCanvasElement | null = null;
  /** the plot is drawn with its scale on the right; with the scale on the left the two strips change places */
  private swapAxis(c: HTMLCanvasElement) {
    const W = c.width, H = c.height, pwD = Math.round(this.plotW * this.dpr), axD = W - pwD; if (axD <= 0) return;
    const t = this.swapTmp ??= document.createElement('canvas'); if (t.width !== W || t.height !== H) { t.width = W; t.height = H; }
    const tc = t.getContext('2d')!; tc.setTransform(1, 0, 0, 1, 0, 0); tc.clearRect(0, 0, W, H); tc.drawImage(c, 0, 0);
    const cx = c.getContext('2d')!; cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, W, H);
    cx.drawImage(t, 0, 0, pwD, H, axD, 0, pwD, H); cx.drawImage(t, pwD, 0, axD, H, 0, 0, axD, H); cx.restore();
  }
  private render() {
    if (this.dirtyBase) { this.dirtyBase = false; this.drawBase(); if (this.axisLeft) this.swapAxis(this.base); this.maybeAskHistory(); this.events.onViewChange?.(); }
    if (this.dirtyTop) { this.dirtyTop = false; this.drawTop(); if (this.axisLeft) this.swapAxis(this.top); }
  }

  private maybeAskHistory() {
    if (!this.bars.length || !this.events.onNeedHistory) return;
    const { from } = this.visibleRange();
    if (from < 60 && this.historyAsked !== this.bars[0].t) { this.historyAsked = this.bars[0].t; this.events.onNeedHistory(this.bars[0].t); }
  }

  /** Price-axis multiplier: 1 = price, circulating supply = market cap */
  axisFactor = 1;
  private fmtPrice(p: number) {
    if (this.axisFactor !== 1) return fmtCompact(p * this.axisFactor);
    return p.toLocaleString('en-US', { minimumFractionDigits: this.pricePrecision, maximumFractionDigits: this.pricePrecision });
  }
  setAxisFactor(k: number) { this.axisFactor = k > 0 ? k : 1; this.invalidate(); }

  private drawBase() {
    const ctx = this.bctx, th = this.theme, d = this.dpr;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.fillStyle = th.bg; ctx.fillRect(0, 0, this.w, this.h);
    if (!this.bars.length) return;
    const r = this.priceRange();
    const pw = this.plotW, ph = this.plotH;
    const { from, to } = this.visibleRange();

    // price grid + labels
    const ticks = this.scaleTicks(r, Math.max(3, Math.floor(ph / 56)));
    ctx.font = '11px Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle';
    ctx.strokeStyle = th.grid; ctx.lineWidth = 1; ctx.beginPath();
    for (const p of ticks) { const y = Math.round(this.priceToY(p, r)) + 0.5; if (y < 0 || y > ph) continue; ctx.moveTo(0, y); ctx.lineTo(pw, y); }
    // time grid
    const tticks = this.timeTicks(from, to);
    for (const tk of tticks) { const x = Math.round(this.indexToX(tk.i)) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, ph); }
    ctx.stroke();

    // clip plot
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    for (const u of this.underlays) { ctx.save(); u(ctx); ctx.restore(); }

    // volume (bottom 18% of plot)
    let vmax = 0; for (let i = from; i <= to; i++) { const b = this.bars[i]; if (b && b.v > vmax) vmax = b.v; }
    const vh = ph * 0.16;
    // snap to the device pixel grid (not whole CSS pixels): on 2x/3x screens this removes the shimmer while panning
    const D = d, snap = (v: number) => Math.round(v * D) / D;
    const bw = Math.max(1, Math.floor(this.spacing * 0.78 * D)) / D;
    const lineLike = this.chartType === 'line' || this.chartType === 'area';
    if (this.spacing < 1 && !lineLike) this.drawDense(ctx, from, to, r, vmax, vh, ph);
    else {
    if (vmax > 0) {
      for (const up of [true, false]) {
        ctx.fillStyle = up ? th.volUp : th.volDown; ctx.beginPath();
        for (let i = from; i <= to; i++) { const b = this.bars[i]; if (!b || (b.c >= b.o) !== up) continue;
          const x = snap(this.indexToX(i) - bw / 2); const hh = Math.max(1 / D, snap(b.v / vmax * vh)); ctx.rect(x, ph - hh, bw, hh); }
        ctx.fill();
      }
    }

    if (lineLike) this.drawLine(ctx, from, to, r, ph); else {
    // candles: wicks then bodies, batched by color
    // wick thinner than the body at every zoom (in device pixels), so the tails stay visible when zoomed out, like TradingView
    const bwD = Math.round(bw * D);
    const wick = (bwD >= 3 * D ? Math.max(1, Math.round(D)) : Math.max(1, Math.min(Math.round(D), bwD - 2))) / D;
    const bodies = bwD >= 3;
    const recol: [number, string][] = [];
    const B = this.chartType === 'ha' ? this.haBars() : this.bars;
    for (const up of [true, false]) {
      ctx.fillStyle = up ? th.up : th.down; ctx.beginPath();
      for (let i = from; i <= to; i++) {
        const b = B[i]; if (!b || (b.c >= b.o) !== up) continue;
        const rc = this.candleColor?.(i); if (rc) { recol.push([i, rc]); continue; }
        const cx = snap(this.indexToX(i));
        const yh = snap(this.priceToY(b.h, r)), yl = snap(this.priceToY(b.l, r));
        ctx.rect(snap(cx - wick / 2), yh, wick, Math.max(1 / D, yl - yh));
        if (this.chartType === 'bars') {
          const yo = snap(this.priceToY(b.o, r)), yc = snap(this.priceToY(b.c, r)), tw = Math.max(1 / D, wick), half = Math.max(1 / D, snap(bw / 2));
          ctx.rect(cx - half, yo - tw / 2, half, tw); ctx.rect(cx, yc - tw / 2, half, tw);
        } else if (bodies) {
          const yo = snap(this.priceToY(b.o, r)), yc = snap(this.priceToY(b.c, r));
          const top = Math.min(yo, yc), bh = Math.max(1 / D, Math.abs(yc - yo));
          ctx.rect(snap(cx - bw / 2), top, bw, bh);
        }
      }
      ctx.fill();
    }
    for (const [i, col] of recol) {
      const b = B[i], cx = snap(this.indexToX(i)), yh = snap(this.priceToY(b.h, r)), yl = snap(this.priceToY(b.l, r));
      ctx.fillStyle = col; ctx.beginPath(); ctx.rect(snap(cx - wick / 2), yh, wick, Math.max(1 / D, yl - yh));
      if (bodies) { const yo = snap(this.priceToY(b.o, r)), yc = snap(this.priceToY(b.c, r)); ctx.rect(snap(cx - bw / 2), Math.min(yo, yc), bw, Math.max(1 / D, Math.abs(yc - yo))); }
      ctx.fill();
    }
    // hollow candles: rising bodies are outlined only
    if (this.chartType === 'hollow' && bodies && bw * D >= 4) {
      ctx.fillStyle = th.bg; ctx.beginPath();
      for (let i = from; i <= to; i++) {
        const b = B[i]; if (!b || b.c < b.o) continue;
        const cx = snap(this.indexToX(i)), yo = snap(this.priceToY(b.o, r)), yc = snap(this.priceToY(b.c, r)), top = Math.min(yo, yc), bh = Math.abs(yc - yo);
        if (bh > 2 / D) ctx.rect(snap(cx - bw / 2) + 1 / D, top + 1 / D, bw - 2 / D, bh - 2 / D);
      }
      ctx.fill();
    }
    }
    }

    // high / low marks of visible range
    let hiI = -1, loI = -1;
    for (let i = from; i <= to; i++) { const b = this.bars[i]; if (!b) continue; if (hiI < 0 || b.h > this.bars[hiI].h) hiI = i; if (loI < 0 || b.l < this.bars[loI].l) loI = i; }
    ctx.fillStyle = th.text; ctx.font = '10px Inter, system-ui, sans-serif';
    if (hiI >= 0) this.markText(ctx, hiI, this.bars[hiI].h, r, true);
    if (loI >= 0) this.markText(ctx, loI, this.bars[loI].l, r, false);

    // indicators on the price chart
    const ci = this.cross ? Math.round(this.xToIndex(this.cross.x)) : this.bars.length - 1;
    for (const m of this.mains) { ctx.save(); m(ctx, ci); ctx.restore(); }

    // last price line
    const last = this.bars[this.bars.length - 1];
    const lc = last.c >= last.o ? th.up : th.down;
    const ly = Math.round(this.priceToY(last.c, r)) + 0.5;
    ctx.strokeStyle = lc; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(pw, ly); ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();

    // axes background + lines
    const ay = this.axisY;
    ctx.fillStyle = th.bg; ctx.fillRect(pw, 0, PRICE_AXIS_W, this.h); ctx.fillRect(0, ph, this.w, this.h - ph);
    this.drawPanes(ctx, from, to, tticks, ci);
    ctx.strokeStyle = th.axisLine; ctx.beginPath(); ctx.moveTo(pw + 0.5, 0); ctx.lineTo(pw + 0.5, ay); ctx.moveTo(0, ph + 0.5); ctx.lineTo(this.w, ph + 0.5); ctx.moveTo(0, ay + 0.5); ctx.lineTo(this.w, ay + 0.5); ctx.stroke();

    // price labels
    ctx.fillStyle = th.text; ctx.font = '11px Inter, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (const p of ticks) {
      const y = this.priceToY(p, r); if (y < 8 || y > ph - 8) continue;
      // the 0 label in bold so it stands out when the scale goes below zero
      if (Math.abs(p) < 1e-12) { const f = ctx.font; ctx.font = 'bold ' + f; ctx.fillText(this.tickText(p, ticks), pw + 7, y); ctx.font = f; } else ctx.fillText(this.tickText(p, ticks), pw + 7, y);
    }
    // time labels
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let lastRight = -Infinity;
    for (const tk of tticks) { const x = this.indexToX(tk.i); const tw = ctx.measureText(tk.label).width; if (x - tw / 2 < lastRight + 8 || x + tw / 2 > pw) continue; ctx.fillStyle = tk.major ? th.crossLabelText : th.text; ctx.fillText(tk.label, x, ay + TIME_AXIS_H / 2); lastRight = x + tw / 2; }
  }

  /** value range of each window for the visible bars (kept for the crosshair label) */
  private paneRanges: { min: number; max: number }[] = [];
  /** indicator windows the user scaled by hand (by pane id); others scale automatically */
  /** buttons drawn on the canvas (indicator ✕) — return true when the press was used */
  tapHit?: (p: { x: number; y: number }, touch: boolean) => boolean;
  private paneManual = new Map<string, { min: number; max: number }>();
  private dragPane = -1; private dragPaneR = { min: 0, max: 1 };
  /** which indicator window a y position is in (-1 = price chart / time axis) */
  private paneAt(y: number) {
    const ph = this.plotH; if (!this.panes.length || y <= ph || y > this.axisY) return -1;
    for (let k = 0; k < this.panes.length; k++) if (y <= this.paneTop(k) + this.paneH(k)) return k;
    return this.panes.length - 1;
  }
  /** separator line near y (index of the window under it), -1 if none */
  private sepAt(y: number, touch: boolean) {
    const tol = touch ? 12 : 4;
    for (let k = 0; k < this.panes.length; k++) if (Math.abs(y - this.paneTop(k)) <= tol) return k;
    return -1;
  }
  private sepK = -1; private sepStart: number[] = [];
  resetPaneScale(k: number) { const pn = this.panes[k]; if (pn && this.paneManual.delete(pn.id)) this.invalidate(); }
  private drawPanes(ctx: CanvasRenderingContext2D, from: number, to: number, tticks: { i: number }[], ci: number) {
    const th = this.theme, pw = this.plotW; this.paneRanges = [];
    this.panes.forEach((pane, k) => {
      const H = this.paneH(k), top = this.paneTop(k), ih = H - 8;
      let r = this.paneManual.get(pane.id);
      if (!r) {
        r = pane.range(from, to) ?? { min: 0, max: 1 };
        if (!(r.max > r.min)) r = { min: r.min - 1, max: r.max + 1 };
        const pad = (r.max - r.min) * 0.08; r = { min: r.min - pad, max: r.max + pad };
      }
      this.paneRanges.push(r);
      const y = (v: number) => top + 6 + ih * (1 - (v - r.min) / (r.max - r.min));
      // separator + grid
      ctx.strokeStyle = th.axisLine; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, Math.round(top) + 0.5); ctx.lineTo(this.w, Math.round(top) + 0.5); ctx.stroke();
      const ticks = niceTicks(r.min, r.max, Math.max(2, Math.floor(ih / 34)));
      ctx.strokeStyle = th.grid; ctx.beginPath();
      for (const t of tticks) { const x = Math.round(this.indexToX(t.i)) + 0.5; ctx.moveTo(x, top + 1); ctx.lineTo(x, top + H); }
      for (const v of ticks) { const yy = Math.round(y(v)) + 0.5; if (yy < top + 4 || yy > top + H - 2) continue; ctx.moveTo(0, yy); ctx.lineTo(pw, yy); }
      ctx.stroke();
      ctx.save(); ctx.beginPath(); ctx.rect(0, top + 1, pw, H - 1); ctx.clip();
      pane.draw(ctx, { x: i => this.indexToX(i), y, from, to, w: pw, h: H, top, ci });
      ctx.restore();
      ctx.fillStyle = th.text; ctx.font = '11px Inter, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      const f = pane.fmt ?? fmtInd;
      for (const v of ticks) { const yy = y(v); if (yy < top + 9 || yy > top + H - 7) continue; ctx.fillText(f(v), pw + 7, yy); }
    });
  }

  /** zoomed far out (less than 1px per candle): merge candles per device-pixel column, like TradingView */
  private drawDense(ctx: CanvasRenderingContext2D, from: number, to: number, r: { min: number; max: number }, vmax: number, vh: number, ph: number) {
    const th = this.theme, D = this.dpr, cw = 1 / D;
    type Col = { x: number; o: number; c: number; h: number; l: number; v: number };
    const cols: Col[] = []; let cur: Col | null = null;
    for (let i = from; i <= to; i++) {
      const b = this.bars[i]; if (!b) continue;
      const x = Math.round(this.indexToX(i) * D) / D;
      if (!cur || cur.x !== x) { cur = { x, o: b.o, c: b.c, h: b.h, l: b.l, v: b.v }; cols.push(cur); }
      else { cur.c = b.c; if (b.h > cur.h) cur.h = b.h; if (b.l < cur.l) cur.l = b.l; cur.v += b.v; }
    }
    let cv = 0; for (const c of cols) if (c.v > cv) cv = c.v;
    void vmax;
    for (const up of [true, false]) {
      if (cv > 0) { ctx.fillStyle = up ? th.volUp : th.volDown; ctx.beginPath(); for (const c of cols) if ((c.c >= c.o) === up) { const hh = Math.max(cw, c.v / cv * vh); ctx.rect(c.x, ph - hh, cw, hh); } ctx.fill(); }
      ctx.fillStyle = up ? th.up : th.down; ctx.beginPath();
      for (const c of cols) if ((c.c >= c.o) === up) { const yh = Math.round(this.priceToY(c.h, r) * D) / D, yl = Math.round(this.priceToY(c.l, r) * D) / D; ctx.rect(c.x, yh, cw, Math.max(cw, yl - yh)); }
      ctx.fill();
    }
  }

  private markText(ctx: CanvasRenderingContext2D, i: number, price: number, r: { min: number; max: number }, high: boolean) {
    const x = this.indexToX(i), y = this.priceToY(price, r) + (high ? -8 : 9);
    const txt = this.fmtPrice(price);
    const leftSide = x > this.plotW * 0.6;
    ctx.textAlign = leftSide ? 'right' : 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(leftSide ? txt + ' —' : '— ' + txt, x + (leftSide ? -2 : 2), y);
  }

  private fmtTick(p: number, ticks: number[]) {
    if (this.axisFactor !== 1) return fmtCompact(p * this.axisFactor);
    const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
    const dec = Math.max(0, Math.min(10, Math.ceil(-Math.log10(step)) + (step < 1 ? 1 : 0)));
    return p.toLocaleString('en-US', { minimumFractionDigits: Math.min(dec, this.pricePrecision), maximumFractionDigits: Math.max(Math.min(dec, this.pricePrecision), 0) });
  }

  private timeTicks(from: number, to: number) {
    const out: { i: number; label: string; major: boolean }[] = [];
    if (!this.bars.length) return out;
    const msPerPx = this.intervalMs / this.spacing;
    const want = msPerPx * 90;
    const steps = [60e3, 300e3, 900e3, 1800e3, 3600e3, 7200e3, 10800e3, 14400e3, 21600e3, 43200e3, 86400e3, 172800e3, 604800e3, 2629800e3, 7889400e3, 31557600e3];
    const step = steps.find(s => s >= want && s >= this.intervalMs) ?? steps[steps.length - 1];
    let prevKey = -1;
    const last = Math.max(to, Math.ceil(this.rightEdge) + 1);
    // start at the left edge of the screen even where the coin has no history yet, so the grid and dates continue
    const first = Math.min(from - 1, Math.floor(this.rightEdge - this.plotW / this.spacing) - 1);
    for (let i = first; i <= last; i++) {
      const bt = this.indexTime(i); if (bt == null) continue;
      const b = { t: bt };
      const dt = new Date(b.t);
      let key: number;
      if (step >= 7889400e3) key = dt.getFullYear() * 12 + Math.floor(dt.getMonth() / (step >= 31557600e3 ? 12 : 3));
      else if (step >= 2629800e3) key = dt.getFullYear() * 12 + dt.getMonth();
      else { const off = -dt.getTimezoneOffset() * 60000; key = Math.floor((b.t + off) / step); }
      if (key !== prevKey && prevKey !== -1) out.push({ i, ...this.timeLabel(b.t, step) });
      prevKey = key;
    }
    return out;
  }

  private timeLabel(t: number, step: number) {
    const d = new Date(t);
    const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const p2 = (n: number) => String(n).padStart(2, '0');
    const year = { label: String(d.getFullYear()), major: true };
    // monthly / quarterly / yearly steps: January becomes the year, other months their name
    if (step >= 2629800e3) return d.getMonth() === 0 ? year : { label: M[d.getMonth()], major: false };
    const dayStart = step >= 86400e3 || (d.getHours() === 0 && d.getMinutes() === 0);
    if (dayStart) {
      if (d.getDate() === 1) return d.getMonth() === 0 ? year : { label: M[d.getMonth()], major: true };
      return { label: String(d.getDate()), major: step < 86400e3 };
    }
    return { label: `${p2(d.getHours())}:${p2(d.getMinutes())}`, major: false };
  }

  private drawTop() {
    const ctx = this.tctx, th = this.theme, d = this.dpr;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    if (!this.bars.length) return;
    const r = this.priceRange();
    const pw = this.plotW, ph = this.plotH;
    ctx.font = '11px Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle';

    // last price label with countdown
    const last = this.bars[this.bars.length - 1];
    const lc = last.c >= last.o ? th.up : th.down;
    const ly = this.priceToY(last.c, r);
    const left = Math.max(0, last.t + this.intervalMs - Date.now());
    const cd = fmtCountdown(left);
    const showCd = this.intervalMs <= 86400e3 * 7;
    const lh = showCd ? 32 : 18;
    const yy = Math.min(Math.max(ly, 9), ph - (showCd ? 23 : 9));
    ctx.fillStyle = lc; roundRect(ctx, pw + 1, yy - 9, PRICE_AXIS_W - 2, lh, 3); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left';
    ctx.fillText(this.axisText(last.c), pw + 6, yy);
    if (showCd) { ctx.globalAlpha = .85; ctx.fillText(cd, pw + 6, yy + 14); ctx.globalAlpha = 1; }

    if (this.layers.length) { ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip(); for (const l of this.layers) { ctx.save(); l(ctx); ctx.restore(); } ctx.restore(); }
    if (this.overlay) { ctx.save(); this.overlay.draw(ctx); ctx.restore(); ctx.font = '11px Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle'; }
    // magnifier: copy the area around the crosshair now (candles + drawings, before the crosshair lines)
    const showLoupe = this.loupeOn && this.cross && this.pointers.size > 0;
    if (showLoupe) { this.grabLoupe(); this.drawLoupe(ctx); }

    // crosshair
    if (this.cross) {
      const { x, y } = this.cross;
      const idx = Math.round(this.xToIndex(x));
      const sx = Math.round(this.indexToX(idx)) + 0.5;
      const cc = this.crossColor; ctx.strokeStyle = cc ?? th.cross; ctx.setLineDash(cc ? [6, 5] : [4, 4]); ctx.lineWidth = 1; ctx.beginPath();
      const ay = this.axisY;
      if (sx >= 0 && sx <= pw) { ctx.moveTo(sx, 0); ctx.lineTo(sx, ay); }
      if (y >= 0 && y <= ay) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(pw, Math.round(y) + 0.5); }
      ctx.stroke(); ctx.setLineDash([]);
      if (y >= 0 && y <= ph) {
        ctx.fillStyle = cc ?? th.crossLabel; roundRect(ctx, pw + 1, y - 10, PRICE_AXIS_W - 2, 20, 3); ctx.fill();
        ctx.fillStyle = cc ? '#fff' : th.crossLabelText; ctx.textAlign = 'left'; ctx.fillText(this.axisText(this.yToPrice(y, r)), pw + 6, y);
      } else if (y > ph && y <= ay && this.panes.length) {
        const k = this.paneAt(y), pr = this.paneRanges[k];
        if (pr) {
          const top = this.paneTop(k), v = pr.min + (1 - (y - top - 6) / (this.paneH(k) - 8)) * (pr.max - pr.min);
          ctx.fillStyle = cc ?? th.crossLabel; roundRect(ctx, pw + 1, y - 10, PRICE_AXIS_W - 2, 20, 3); ctx.fill();
          ctx.fillStyle = cc ? '#fff' : th.crossLabelText; ctx.textAlign = 'left'; ctx.fillText((this.panes[k].fmt ?? fmtInd)(v), pw + 6, y);
        }
      }
      const t = this.indexTime(idx);
      if (t != null && sx >= 0 && sx <= pw) {
        const label = fmtFull(t, this.intervalMs);
        const tw = ctx.measureText(label).width + 14;
        const lx = Math.min(Math.max(sx - tw / 2, 0), pw - tw);
        ctx.fillStyle = cc ?? th.crossLabel; roundRect(ctx, lx, this.axisY + 3, tw, TIME_AXIS_H - 6, 3); ctx.fill();
        ctx.fillStyle = cc ? '#fff' : th.crossLabelText; ctx.textAlign = 'center'; ctx.fillText(label, lx + tw / 2, this.axisY + TIME_AXIS_H / 2);
      }
    }
  }

  // ---------- magnifier (Pivra): hold the finger still while aiming and a loupe magnifies the crosshair spot ----------
  private loupeOn = false;
  private loupeTimer = 0;
  private loupeAnchor = { x: 0, y: 0 };
  private loupeCanvas: HTMLCanvasElement | null = null;
  private static LOUPE_R = 42; private static LOUPE_ZOOM = 2.4;
  /** called on every finger move while aiming: show the loupe once the finger rests ~0.3s */
  private loupeTrack(p: { x: number; y: number }, touch: boolean) {
    if (!touch) return;
    if (this.loupeOn) return;
    if (Math.hypot(p.x - this.loupeAnchor.x, p.y - this.loupeAnchor.y) < 4 && this.loupeTimer) return;
    this.loupeAnchor = { x: p.x, y: p.y }; clearTimeout(this.loupeTimer);
    this.loupeTimer = window.setTimeout(() => { this.loupeTimer = 0; if (this.pointers.size && this.cross && (this.mode === 'cross' || this.mode === 'overlay')) { this.loupeOn = true; navigator.vibrate?.(5); this.redraw(); } }, 300);
  }
  private loupeEnd() { clearTimeout(this.loupeTimer); this.loupeTimer = 0; if (this.loupeOn) { this.loupeOn = false; this.redraw(); } }
  /** the crosshair point as drawn: x snapped to the candle centre */
  private loupePoint() { const c = this.cross!; return { x: Math.round(this.indexToX(Math.round(this.xToIndex(c.x)))) + 0.5, y: Math.round(c.y) + 0.5 }; }
  private grabLoupe() {
    const R = Chart.LOUPE_R, z = Chart.LOUPE_ZOOM, d = this.dpr, c = this.loupePoint();
    const size = Math.round(2 * R * d);
    if (!this.loupeCanvas) this.loupeCanvas = document.createElement('canvas');
    const lc = this.loupeCanvas; if (lc.width !== size) { lc.width = size; lc.height = size; }
    const g = lc.getContext('2d')!; g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = this.theme.bg; g.fillRect(0, 0, size, size);
    const r = R / z, sx = (c.x - r) * d, sy = (c.y - r) * d, sw = 2 * r * d;
    g.imageSmoothingEnabled = true;
    g.drawImage(this.base, sx, sy, sw, sw, 0, 0, size, size);
    g.drawImage(this.top, sx, sy, sw, sw, 0, 0, size, size);
  }
  private drawLoupe(ctx: CanvasRenderingContext2D) {
    const R = Chart.LOUPE_R, c = this.loupePoint(), lc = this.loupeCanvas!;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 18; ctx.fillStyle = this.theme.bg;
    ctx.beginPath(); ctx.arc(c.x, c.y, R, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.arc(c.x, c.y, R, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(lc, c.x - R, c.y - R, 2 * R, 2 * R);
    // glass: a soft sheen on the upper half and a faint rim, no hard ring
    const sheen = ctx.createLinearGradient(c.x, c.y - R, c.x, c.y + R);
    sheen.addColorStop(0, 'rgba(255,255,255,.22)'); sheen.addColorStop(0.45, 'rgba(255,255,255,.04)'); sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen; ctx.fillRect(c.x - R, c.y - R, 2 * R, 2 * R);
    const rim = ctx.createRadialGradient(c.x, c.y, R * 0.78, c.x, c.y, R);
    rim.addColorStop(0, 'rgba(0,0,0,0)'); rim.addColorStop(1, 'rgba(0,0,0,.28)');
    ctx.fillStyle = rim; ctx.fillRect(c.x - R, c.y - R, 2 * R, 2 * R);
    ctx.restore();
    ctx.beginPath(); ctx.arc(c.x, c.y, R - 0.5, 0, Math.PI * 2); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.stroke();
  }

  private indexTime(i: number): number | null {
    const n = this.bars.length; if (!n) return null;
    if (i >= 0 && i < n) return this.bars[i].t;
    if (i >= n) return this.bars[n - 1].t + (i - n + 1) * this.intervalMs;
    return this.bars[0].t + i * this.intervalMs;
  }

  // ---------- interaction ----------
  private zone(x: number, y: number): 'plot' | 'price' | 'time' {
    if (x > this.plotW) return 'price';
    if (y > this.axisY) return 'time';
    return 'plot';
  }

  private local(e: PointerEvent | WheelEvent) {
    const r = this.el.getBoundingClientRect(); let x = e.clientX - r.left;
    if (this.axisLeft) { const ax = this.w - this.plotW; x = x < ax ? x + this.plotW : x - ax; }
    return { x, y: e.clientY - r.top };
  }

  private bindEvents() {
    const el = this.el;
    el.addEventListener('pointerdown', e => this.onDown(e));
    el.addEventListener('pointermove', e => this.onMove(e));
    el.addEventListener('pointerup', e => this.onUp(e));
    el.addEventListener('pointercancel', e => this.onUp(e));
    el.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !this.pointers.size) { this.cross = null; this.emitCross(); this.dirtyTop = true; this.schedule(); } });
    el.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    el.addEventListener('dblclick', e => { const p = this.local(e as any); if (this.zone(p.x, p.y) === 'price') { const k = this.paneAt(p.y); if (k >= 0) this.resetPaneScale(k); else this.resetPriceScale(); } });
    el.addEventListener('contextmenu', e => { e.preventDefault(); const p = this.local(e as any); if (this.zone(p.x, p.y) === 'price' && this.paneAt(p.y) < 0) this.events.onAxisMenu?.(e.clientX, e.clientY); });
  }

  private freezePrice() { if (this.priceAuto) { const r = this.priceRange(); this.pMin = r.min; this.pMax = r.max; } }

  private onDown(e: PointerEvent) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.el.setPointerCapture(e.pointerId);
    const p = this.local(e);
    this.pointers.set(e.pointerId, { id: e.pointerId, x: p.x, y: p.y, type: e.pointerType });
    this.stopInertia();
    this.moved = false; this.justActivated = false;
    clearTimeout(this.longTimer);

    if (this.pointers.size === 2) {
      if (this.mode === 'overlay') this.overlay?.cancel();
      this.loupeEnd();
      // pinch zoom
      const [a, b] = [...this.pointers.values()];
      this.mode = 'pinch';
      this.start.dist = Math.max(10, Math.abs(a.x - b.x));
      this.start.spacing = this.spacing;
      this.start.cx = (a.x + b.x) / 2;
      this.start.offset = this.rightOffset;
      this.cross = null; this.crossSticky = false; this.emitCross();
      return;
    }

    const z = this.zone(p.x, p.y);
    Object.assign(this.start, { x: p.x, y: p.y, offset: this.rightOffset, spacing: this.spacing });
    this.samples = [{ x: p.x, t: performance.now() }];

    if (this.tapHit?.(p, e.pointerType !== 'mouse')) { this.mode = 'none'; this.moved = true; return; }
    const sk = this.sepAt(p.y, e.pointerType !== 'mouse');
    if (sk >= 0) { this.mode = 'sep'; this.sepK = sk; this.sepStart = this.panes.map((_, i) => this.paneH(i)); this.cross = null; this.crossSticky = false; this.emitCross(); return; }
    const pk = this.paneAt(p.y); this.dragPane = pk;
    if (pk >= 0 && this.paneRanges[pk]) this.dragPaneR = { ...this.paneRanges[pk] };
    if (z === 'price' && pk >= 0) { this.mode = 'paneAxis'; return; }
    if (z === 'price') {
      this.freezePrice(); this.start.pMin = this.pMin; this.start.pMax = this.pMax; this.mode = 'priceAxis';
      if (e.pointerType !== 'mouse') { const cx = e.clientX, cy = e.clientY; this.longTimer = window.setTimeout(() => { if (!this.moved && this.mode === 'priceAxis') this.events.onAxisMenu?.(cx, cy); }, 550); }
      return;
    }
    if (z === 'time') { this.mode = 'timeAxis'; return; }
    if (this.overlay && this.overlay.down(p, e)) { this.mode = 'overlay'; this.crossSticky = false; if (this.cross) this.loupeTrack(p, e.pointerType !== 'mouse'); return; }

    if (e.pointerType !== 'mouse' && this.crossSticky) {
      // touch: dragging while crosshair is shown moves the crosshair
      // relative control: the crosshair stays where it is and follows the finger's movement
      this.mode = 'cross'; const c = this.cross ?? { x: p.x, y: p.y }; this.crossAnchor = { cx: c.x, cy: c.y, fx: p.x, fy: p.y }; this.loupeTrack(p, true); return;
    }
    this.mode = 'pan';
    this.start.pMin = this.pMin; this.start.pMax = this.pMax;
    if (e.pointerType !== 'mouse') {
      this.longTimer = window.setTimeout(() => {
        if (!this.moved && this.mode === 'pan') { this.mode = 'cross'; this.crossSticky = true; this.justActivated = true; this.cross = { x: p.x, y: p.y }; const pi = this.pointers.get(e.pointerId); this.crossAnchor = { cx: p.x, cy: p.y, fx: pi?.x ?? p.x, fy: pi?.y ?? p.y }; this.emitCross(); this.dirtyTop = true; this.schedule(); navigator.vibrate?.(8); this.loupeTrack(pi ?? p, true); }
      }, LONG_PRESS_MS);
    }
  }

  private onMove(e: PointerEvent) {
    const p = this.local(e);
    const info = this.pointers.get(e.pointerId);
    if (!info) {
      // hover (mouse)
      if (e.pointerType === 'mouse') this.el.style.cursor = this.sepAt(p.y, false) >= 0 ? 'ns-resize' : '';
      if (e.pointerType === 'mouse') { const inPlot = this.zone(p.x, p.y) === 'plot'; this.cross = inPlot ? p : null; this.overlay?.hover?.(inPlot ? p : null); this.emitCross(); this.dirtyTop = true; this.schedule(); }
      return;
    }
    info.x = p.x; info.y = p.y;
    const dx = p.x - this.start.x, dy = p.y - this.start.y;
    if (Math.abs(dx) > TAP_SLOP || Math.abs(dy) > TAP_SLOP) this.moved = true;

    switch (this.mode) {
      case 'overlay': this.overlay?.move(p, e); if (this.cross) this.loupeTrack(p, e.pointerType !== 'mouse'); break;
      case 'pinch': {
        const [a, b] = [...this.pointers.values()];
        const dist = Math.max(10, Math.abs(a.x - b.x));
        this.zoomAt(this.start.cx, clamp(this.start.spacing * dist / this.start.dist, MIN_SPACING, MAX_SPACING), this.start.offset, this.start.spacing);
        break;
      }
      case 'pan': {
        if (!this.moved) return;
        clearTimeout(this.longTimer);
        this.rightOffset = this.start.offset - dx / this.spacing;
        this.clampOffset();
        const pn = this.panes[this.dragPane];
        if (pn) { if (this.paneManual.has(pn.id)) { const r0 = this.dragPaneR, dv = dy / (this.paneH(this.dragPane) - 8) * (r0.max - r0.min); this.paneManual.set(pn.id, { min: r0.min + dv, max: r0.max + dv }); } }
        else if (!this.priceAuto) { const a = this.S(this.start.pMin), b = this.S(this.start.pMax), dp = dy / this.plotH * (b - a) * (this.invert ? -1 : 1); this.pMin = this.iS(a + dp); this.pMax = this.iS(b + dp); }
        this.samples.push({ x: p.x, t: performance.now() }); if (this.samples.length > 6) this.samples.shift();
        if (e.pointerType === 'mouse') this.cross = p;
        this.invalidate(); this.emitCross();
        break;
      }
      case 'priceAxis': {
        const f = Math.exp(dy / 180);
        const a = this.S(this.start.pMin), b = this.S(this.start.pMax), mid = (a + b) / 2, half = (b - a) / 2 * f;
        this.priceAuto = false; this.pMin = this.iS(mid - half); this.pMax = this.iS(mid + half);
        this.invalidate();
        break;
      }
      case 'sep': {
        const k = this.sepK, st = this.sepStart, MIN = 30, avail = this.h - TIME_AXIS_H - this.padBottom;
        if (k === 0) {
          // line between the price chart and the first window: the window grows when dragged up
          const others = st.reduce((a, b) => a + b, 0) - st[0];
          const nh = clamp(st[0] - dy, MIN, Math.max(MIN, avail - 80 - others));
          this.paneHs.set(this.panes[0].id, nh);
        } else {
          // line between two windows: one grows, the other shrinks
          const sum = st[k - 1] + st[k], a = clamp(st[k - 1] + dy, MIN, sum - MIN);
          this.paneHs.set(this.panes[k - 1].id, a); this.paneHs.set(this.panes[k].id, sum - a);
        }
        this.invalidate();
        break;
      }
      case 'paneAxis': {
        const pn = this.panes[this.dragPane]; if (!pn) break;
        const f = Math.exp(dy / 180), r0 = this.dragPaneR, mid = (r0.min + r0.max) / 2, half = (r0.max - r0.min) / 2 * f;
        this.paneManual.set(pn.id, { min: mid - half, max: mid + half }); this.invalidate();
        break;
      }
      case 'timeAxis': {
        const ns = clamp(this.start.spacing * Math.exp(dx / 160), MIN_SPACING, MAX_SPACING);
        this.zoomAt(this.plotW, ns, this.start.offset, this.start.spacing);
        break;
      }
      case 'cross': {
        this.loupeTrack(p, e.pointerType !== 'mouse');
        const a = this.crossAnchor;
        this.cross = { x: clamp(a.cx + p.x - a.fx, 0, this.plotW - 1), y: clamp(a.cy + p.y - a.fy, 0, this.axisY - 1) };
        this.emitCross(); this.dirtyTop = true; this.schedule();
        break;
      }
    }
  }

  private onUp(e: PointerEvent) {
    const info = this.pointers.get(e.pointerId);
    if (!info) return;
    this.pointers.delete(e.pointerId);
    clearTimeout(this.longTimer);
    const p = this.local(e);
    this.loupeEnd();

    if (this.mode === 'overlay') { this.overlay?.up(p, e); if (!this.pointers.size) this.mode = 'none'; return; }
    if (this.mode === 'pinch') {
      if (this.pointers.size === 1) {
        // continue as pan with the remaining finger
        const rest = [...this.pointers.values()][0];
        Object.assign(this.start, { x: rest.x, y: rest.y, offset: this.rightOffset, pMin: this.pMin, pMax: this.pMax });
        this.mode = 'pan'; this.moved = true; this.samples = [];
      } else this.mode = 'none';
      return;
    }

    if (this.mode === 'pan' && this.moved && e.pointerType !== 'mouse') {
      // inertia
      const s = this.samples; if (s.length >= 2) {
        const a = s[0], b = s[s.length - 1]; const dt = b.t - a.t;
        if (dt > 0 && performance.now() - b.t < 80) { const v = (b.x - a.x) / dt; if (Math.abs(v) > 0.25) this.startInertia(v * 16); }
      }
    }

    if (!this.moved && e.pointerType !== 'mouse') {
      const now = performance.now();
      const z = this.zone(p.x, p.y);
      const dbl = now - this.lastTap.t < 300 && Math.hypot(p.x - this.lastTap.x, p.y - this.lastTap.y) < 30;
      this.lastTap = { t: now, x: p.x, y: p.y };
      if (dbl && z === 'price') { const k = this.paneAt(p.y); if (k >= 0) this.resetPaneScale(k); else this.resetPriceScale(); }
      else if (this.mode === 'pan' && this.crossSticky) { this.crossSticky = false; this.cross = null; this.emitCross(); this.dirtyTop = true; this.schedule(); }
    }
    if (this.mode === 'cross' && e.pointerType !== 'mouse' && !this.moved && !this.justActivated) { this.crossSticky = false; this.cross = null; this.emitCross(); this.dirtyTop = true; this.schedule(); }
    if (!this.pointers.size) this.mode = 'none';
  }

  private onWheel(e: WheelEvent) {
    e.preventDefault();
    const p = this.local(e);
    this.stopInertia();
    const z = this.zone(p.x, p.y);
    const wk = this.paneAt(p.y);
    if (z === 'price' && wk >= 0) {
      const pn = this.panes[wk], r0 = this.paneRanges[wk]; if (!pn || !r0) return;
      const f = Math.exp(e.deltaY / 400), mid = (r0.min + r0.max) / 2, half = (r0.max - r0.min) / 2 * f;
      this.paneManual.set(pn.id, { min: mid - half, max: mid + half }); this.invalidate(); return;
    }
    if (z === 'price') {
      this.freezePrice(); const f = Math.exp(e.deltaY / 400); const a = this.S(this.pMin), b = this.S(this.pMax), mid = (a + b) / 2, half = (b - a) / 2 * f;
      this.priceAuto = false; this.pMin = this.iS(mid - half); this.pMax = this.iS(mid + half); this.invalidate(); return;
    }
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
      const d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY);
      this.rightOffset += d / this.spacing; this.clampOffset(); this.invalidate(); return;
    }
    const ns = clamp(this.spacing * Math.exp(-e.deltaY / 500), MIN_SPACING, MAX_SPACING);
    this.zoomAt(z === 'plot' ? p.x : this.plotW, ns, this.rightOffset, this.spacing);
  }

  /** zoom keeping the bar under anchorX fixed */
  private zoomAt(anchorX: number, newSpacing: number, baseOffset: number, baseSpacing: number) {
    const n = this.bars.length;
    const rightEdge0 = n - 1 + baseOffset;
    const idx = rightEdge0 - (this.plotW - anchorX - baseSpacing / 2) / baseSpacing;
    this.spacing = newSpacing;
    const rightEdge1 = idx + (this.plotW - anchorX - newSpacing / 2) / newSpacing;
    this.rightOffset = rightEdge1 - (n - 1);
    this.clampOffset();
    this.invalidate(); this.emitCross();
  }

  private clampOffset() {
    const n = this.bars.length; const visible = this.plotW / this.spacing;
    // allow scrolling up to 10 years into the future (for projections and drawings)
    const futureBars = Math.ceil((10 * 365.25 * 86400e3) / this.intervalMs);
    const maxRight = Math.max(visible - 3, futureBars);
    const minLeft = -(n - 3);
    this.rightOffset = clamp(this.rightOffset, minLeft, maxRight);
  }

  private startInertia(v: number) {
    this.inertiaV = v;
    const step = () => {
      this.inertiaV *= 0.94;
      if (Math.abs(this.inertiaV) < 0.4) { this.inertiaRaf = 0; return; }
      this.rightOffset -= this.inertiaV / this.spacing; this.clampOffset(); this.invalidate();
      this.inertiaRaf = requestAnimationFrame(step);
    };
    this.inertiaRaf = requestAnimationFrame(step);
  }
  private stopInertia() { if (this.inertiaRaf) cancelAnimationFrame(this.inertiaRaf); this.inertiaRaf = 0; }

  private animateOffset(target: number) {
    const from = this.rightOffset, t0 = performance.now(), dur = 280;
    const step = () => { const k = Math.min(1, (performance.now() - t0) / dur); const e = 1 - Math.pow(1 - k, 3); this.rightOffset = from + (target - from) * e; this.invalidate(); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  private emitCross() {
    // indicator values follow the crosshair (they are painted with the candles)
    if (this.panes.length || this.mains.length > 0) this.dirtyBase = true;
    if (!this.events.onCrosshair) return;
    if (!this.cross) { this.events.onCrosshair(null, -1); return; }
    const i = Math.round(this.xToIndex(this.cross.x));
    const b = this.bars[i] ?? null;
    this.events.onCrosshair(b, i);
  }
}

// ---------- helpers ----------
function clamp(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)); }

function niceTicks(min: number, max: number, count: number) {
  const span = max - min; if (span <= 0) return [min];
  const raw = span / count; const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag; const step = (norm < 1.5 ? 1 : norm < 2.25 ? 2 : norm < 3.5 ? 2.5 : norm < 7.5 ? 5 : 10) * mag;
  const out: number[] = []; for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(+v.toFixed(12));
  return out;
}

function fmtCompact(v: number) {
  const a = Math.abs(v), sg = v < 0 ? '-' : '';
  const f = (x: number, u: string) => sg + (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)) + u;
  if (a >= 1e12) return f(a / 1e12, 'T');
  if (a >= 1e9) return f(a / 1e9, 'B');
  if (a >= 1e6) return f(a / 1e6, 'M');
  if (a >= 1e3) return f(a / 1e3, 'K');
  return sg + a.toFixed(2);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function fmtCountdown(ms: number) {
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), ss = s % 60;
  const p2 = (n: number) => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${p2(h)}h`;
  return h > 0 ? `${p2(h)}:${p2(m)}:${p2(ss)}` : `${p2(m)}:${p2(ss)}`;
}

function fmtFull(t: number, interval: number) {
  const d = new Date(t); const p2 = (n: number) => String(n).padStart(2, '0');
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const date = `${p2(d.getDate())} ${M[d.getMonth()]} '${String(d.getFullYear()).slice(2)}`;
  return interval >= 86400e3 ? date : `${date}  ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

/** short numbers for indicator axes: 1.2K, 3.4M, 0.0012 */
export function fmtInd(v: number) {
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(2) + 'B'; if (a >= 1e6) return (v / 1e6).toFixed(2) + 'M'; if (a >= 1e4) return (v / 1e3).toFixed(1) + 'K';
  if (a >= 100) return v.toFixed(0); if (a >= 1) return v.toFixed(2); if (a === 0) return '0';
  return v.toPrecision(3);
}
