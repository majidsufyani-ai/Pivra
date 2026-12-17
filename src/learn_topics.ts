// Learn › every topic after candles and support/resistance: trends, indicators, Fibonacci, chart patterns,
// Elliott waves, time analysis and risk management. Each lesson = short sections + an animated scene.
// All lesson text lives here so it can be translated in one place later.
import type { Bar } from './engine';
import { walk, touch, type Note, type SRLesson, type SRScene } from './learn_sr';

const G = '#0a9f77', R = '#e5384c', P = '#5b4bff', O = '#f59e0b', GR = '#8a90a0', B = '#2f80ed';

// ---------- helpers ----------
/** index of the last candle of each leg */
function ends(legs: [number, number][]) { const r: number[] = []; let k = -1; for (const [, n] of legs) { k += n; r.push(k); } return r; }
const hiAt = (b: Bar[], i: number) => b[i].h, loAt = (b: Bar[], i: number) => b[i].l;
function sma(b: Bar[], n: number) { return b.map((_, i) => i < n - 1 ? NaN : b.slice(i - n + 1, i + 1).reduce((s, x) => s + x.c, 0) / n); }
function ema(src: number[], n: number) { const k = 2 / (n + 1); const r: number[] = []; src.forEach((v, i) => r.push(i === 0 ? v : v * k + r[i - 1] * (1 - k))); return r; }
function rsi(b: Bar[], n: number) {
  const r: number[] = [NaN]; let ag = 0, al = 0;
  for (let i = 1; i < b.length; i++) {
    const d = b[i].c - b[i - 1].c, g = Math.max(d, 0), l = Math.max(-d, 0);
    if (i <= n) { ag += g / n; al += l / n; r.push(i < n ? NaN : 100 - 100 / (1 + ag / (al || 1e-9))); continue; }
    ag = (ag * (n - 1) + g) / n; al = (al * (n - 1) + l) / n; r.push(100 - 100 / (1 + ag / (al || 1e-9)));
  }
  return r;
}
function bands(b: Bar[], n: number, k: number) {
  const mid = sma(b, n), up: number[] = [], dn: number[] = [];
  b.forEach((_, i) => { if (i < n - 1) { up.push(NaN); dn.push(NaN); return; } const xs = b.slice(i - n + 1, i + 1).map(x => x.c), m = mid[i], sd = Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / n); up.push(m + k * sd); dn.push(m - k * sd); });
  return { mid, up, dn };
}
/** first candle after `from` whose close is past the line through (i1,v1)-(i2,v2) */
function crossLine(b: Bar[], i1: number, v1: number, i2: number, v2: number, from: number, below: boolean) {
  const k = (v2 - v1) / (i2 - i1);
  for (let i = from; i < b.length; i++) { const lv = v1 + k * (i - i1); if (below ? b[i].c < lv : b[i].c > lv) return i; }
  return b.length - 1;
}
/** flat bars so a scene can show only lines (equity curves) */
const blank = (n: number): Bar[] => Array.from({ length: n }, (_, t) => ({ t, o: 0, h: 0, l: 0, c: 0, v: 0 }));

// ---------- Trends ----------
const TREND: SRLesson[] = [
  {
    id: 'up', name: 'What an uptrend is', sum: 'Higher highs and higher lows',
    secs: [
      ['The rule', 'An uptrend is a staircase going up: every high is higher than the one before (higher high, HH) and every pullback stops higher than the last one (higher low, HL).'],
      ['What it tells you', 'Buyers are in control. Each dip gets bought sooner, at a higher price, because more people want in.'],
      ['How long it lasts', 'The uptrend is alive as long as the higher lows hold. The first time price makes a lower low, the staircase is broken.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[106, 5], [103, 3], [110, 5], [106.5, 3], [114, 5], [110.5, 3], [118, 5]], b = walk(100, legs, 5), e = ends(legs);
      return { bars: b, pauses: [e[2], e[3], e[4]], notes: [
        { t: 'lbl', at: e[0], i: e[0], v: hiAt(b, e[0]), col: GR, text: 'H', up: false },
        { t: 'lbl', at: e[1], i: e[1], v: loAt(b, e[1]), col: GR, text: 'L', up: true },
        ...[e[2], e[4]].map(i => ({ t: 'lbl' as const, at: i, i, v: hiAt(b, i), col: G, text: 'HH', up: false })),
        ...[e[3], e[5]].map(i => ({ t: 'lbl' as const, at: i, i, v: loAt(b, i), col: G, text: 'HL', up: true })),
      ] };
    },
  },
  {
    id: 'down', name: 'What a downtrend is', sum: 'Lower highs and lower lows',
    secs: [
      ['The rule', 'A downtrend is the staircase going down: every low is lower than the one before (lower low, LL) and every bounce stops lower than the last one (lower high, LH).'],
      ['What it tells you', 'Sellers are in control. Each bounce is used to sell, at a lower price than before.'],
      ['The trap', 'Buying a coin just because it "fell a lot" fights the trend. Wait until the lower highs stop — a higher high is the first sign the sellers are tired.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[112, 5], [115, 3], [108, 5], [111.5, 3], [104, 5], [107.5, 3], [100, 5]], b = walk(118, legs, 8), e = ends(legs);
      return { bars: b, pauses: [e[2], e[3], e[4]], notes: [
        ...[e[2], e[4]].map(i => ({ t: 'lbl' as const, at: i, i, v: loAt(b, i), col: R, text: 'LL', up: true })),
        ...[e[1], e[3], e[5]].map(i => ({ t: 'lbl' as const, at: i, i, v: hiAt(b, i), col: R, text: 'LH', up: false })),
      ] };
    },
  },
  {
    id: 'line', name: 'Drawing a trendline', sum: 'Connect the lows, wait for a third touch',
    secs: [
      ['How', 'In an uptrend, connect two clear higher lows with a straight line and extend it to the right. In a downtrend, connect two lower highs.'],
      ['Confirmation', 'Two points always make a line — the third touch is what shows other traders are watching it too. The more touches, the more it matters.'],
      ['Don\'t force it', 'Draw through the wicks or the bodies, but be consistent. If you have to bend the rules to make the line fit, it is not a real trendline.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[106, 5], [103, 3], [110, 5], [106.5, 3], [114, 5], [110.5, 3], [118, 5]], b = walk(100, legs, 5), e = ends(legs);
      const v1 = loAt(b, e[1]), v2 = loAt(b, e[3]), k = (v2 - v1) / (e[3] - e[1]); touch(b, e[5], v1 + k * (e[5] - e[1]));
      return { bars: b, pauses: [e[3], e[5]], notes: [
        { t: 'mark', at: e[1], i: e[1], v: v1, col: P, text: '1', up: true },
        { t: 'mark', at: e[3], i: e[3], v: v2, col: P, text: '2', up: true },
        { t: 'seg', at: e[3], i1: e[1], v1, i2: e[3], v2, col: G, ext: true, label: 'Trendline' },
        { t: 'mark', at: e[5], i: e[5], v: loAt(b, e[5]), col: G, text: '3rd touch confirms it', up: true },
      ] };
    },
  },
  {
    id: 'change', name: 'When a trend changes', sum: 'Break of the line, then a lower high',
    secs: [
      ['First warning', 'Price closes below the trendline. That alone is a warning, not proof — trends often break their line and continue more slowly.'],
      ['The proof', 'After the break, the bounce fails below the last high (a lower high) and price then breaks the last higher low. Now the staircase points down.'],
      ['How to use it', 'Take profit or tighten your stop at the first warning. Only think about the other direction after the proof.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[106, 5], [103, 3], [110, 5], [106.5, 3], [114, 4], [104.5, 5], [109, 3], [100, 5]], b = walk(100, legs, 12), e = ends(legs);
      const v1 = loAt(b, e[1]), v2 = loAt(b, e[3]), br = crossLine(b, e[1], v1, e[3], v2, e[4], true);
      return { bars: b, pauses: [br, e[6], b.length - 3], notes: [
        { t: 'seg', at: e[3], i1: e[1], v1, i2: e[3], v2, col: G, ext: true },
        { t: 'mark', at: br, i: br, v: loAt(b, br), col: O, text: 'Break = warning', up: true },
        { t: 'mark', at: e[6], i: e[6], v: hiAt(b, e[6]), col: R, text: 'Lower high = proof', up: false },
        { t: 'line', at: e[6], v: v2, from: 0, col: R, label: 'Last higher low', dash: true },
      ] };
    },
  },
  {
    id: 'channel', name: 'Trend channels', sum: 'A parallel line on the other side',
    secs: [
      ['What it is', 'Copy the trendline and move it to the highs. Price often moves between the two lines like a river between its banks.'],
      ['How to use it', 'Near the lower line is the better place to buy in an uptrend; near the upper line is where to take some profit, not to buy.'],
      ['A strong signal', 'When price stops reaching the upper line, the buyers are getting weaker — often before the trend breaks.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[106, 5], [103, 3], [110, 5], [106.5, 3], [114, 5], [110.5, 3], [117, 4], [114, 3]], b = walk(100, legs, 21), e = ends(legs);
      const v1 = loAt(b, e[1]), v2 = loAt(b, e[3]), k = (v2 - v1) / (e[3] - e[1]), off = hiAt(b, e[2]) - (v1 + k * (e[2] - e[1]));
      return { bars: b, pauses: [e[3], e[4]], notes: [
        { t: 'seg', at: e[3], i1: e[1], v1, i2: e[3], v2, col: G, ext: true, label: 'Lower line: buy zone' },
        { t: 'seg', at: e[4], i1: e[1], v1: v1 + off, i2: e[3], v2: v2 + off, col: R, ext: true, dash: true, label: 'Upper line: take profit' },
      ] };
    },
  },
  {
    id: 'range', name: 'No trend: the range', sum: 'Sideways markets need a different plan',
    secs: [
      ['What it looks like', 'Highs at about the same price and lows at about the same price. Neither side is winning.'],
      ['How to trade it', 'Either buy near the floor and sell near the ceiling, or stay out and wait for a close outside the range.'],
      ['The mistake', 'Using trend tools here. Moving-average crosses and breakout entries keep giving false signals inside a range.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[100.3, 4], [107.7, 4], [100.4, 4], [107.6, 4], [100.2, 4], [107.8, 4], [113, 4]], b = walk(104, legs, 33);
      return { bars: b, pauses: [12, 24], notes: [
        { t: 'zone', at: 4, lo: 99.6, hi: 100.8, from: 0, col: G, label: 'Floor' },
        { t: 'zone', at: 8, lo: 107.2, hi: 108.4, from: 0, col: R, label: 'Ceiling' },
        { t: 'mark', at: 26, i: 26, v: hiAt(b, 26), col: G, text: 'Close outside = new trend', up: false },
      ] };
    },
  },
];

// ---------- Indicators ----------
const IND: SRLesson[] = [
  {
    id: 'ma', name: 'Moving averages', sum: 'The average price of the last N candles',
    secs: [
      ['What it is', 'A moving average (MA) is the average closing price of the last N candles, redrawn on every new candle. It smooths the noise so you see the direction.'],
      ['SMA and EMA', 'A simple MA (SMA) weighs every candle the same. An exponential MA (EMA) gives more weight to recent candles, so it reacts faster.'],
      ['How traders use it', 'Price above a rising MA = uptrend; below a falling MA = downtrend. In trends, the MA often acts like moving support or resistance.'],
    ],
    scene: () => {
      const b = walk(100, [[96, 8], [108, 14], [104.5, 5], [113, 10], [104, 12]], 41), m = sma(b, 10);
      return { bars: b, pauses: [20, 26, b.length - 2], notes: [
        { t: 'poly', at: 9, vals: m, col: B, label: 'MA 10' },
        { t: 'mark', at: 26, i: 26, v: loAt(b, 26), col: G, text: 'Pullback holds at the MA', up: true },
        { t: 'mark', at: b.length - 2, i: b.length - 2, v: hiAt(b, b.length - 2), col: R, text: 'Below a falling MA', up: false },
      ] };
    },
  },
  {
    id: 'cross', name: 'Moving-average crosses', sum: 'Golden cross and death cross',
    secs: [
      ['What it is', 'Use a fast MA and a slow MA. When the fast one crosses above the slow one it is called a golden cross; crossing below is a death cross.'],
      ['The catch: lag', 'Averages are made of past prices, so crosses come late — often after a big part of the move is over.'],
      ['Best use', 'As a filter for direction, not as an entry button. In sideways markets the lines cross again and again and every signal fails.'],
    ],
    scene: () => {
      const b = walk(110, [[100, 12], [104, 4], [99, 5], [114, 14], [111, 4], [100, 12]], 44), f = sma(b, 5), s = sma(b, 15);
      const cr: { i: number; up: boolean }[] = [];
      for (let i = 16; i < b.length; i++) if (isFinite(s[i - 1]) && (f[i - 1] - s[i - 1]) * (f[i] - s[i]) < 0) cr.push({ i, up: f[i] > s[i] });
      return { bars: b, pauses: cr.map(c => c.i), notes: [
        { t: 'poly', at: 4, vals: f, col: O, label: 'Fast MA 5' },
        { t: 'poly', at: 14, vals: s, col: P, label: 'Slow MA 15' },
        ...cr.slice(0, 3).map(c => ({ t: 'mark' as const, at: c.i, i: c.i, v: c.up ? loAt(b, c.i) : hiAt(b, c.i), col: c.up ? G : R, text: c.up ? 'Golden cross' : 'Death cross', up: c.up })),
      ] };
    },
  },
  {
    id: 'rsi', name: 'RSI', sum: 'How strong the recent moves were, from 0 to 100',
    secs: [
      ['What it is', 'The Relative Strength Index compares the size of recent up-moves with recent down-moves. It runs from 0 to 100.'],
      ['70 and 30', 'Above 70 the move up has been very strong and may be stretched ("overbought"). Below 30 the fall has been very strong ("oversold").'],
      ['The mistake', 'Overbought is not a sell signal by itself. In strong trends RSI can stay above 70 for a long time while the price keeps rising.'],
    ],
    scene: () => {
      const b = walk(100, [[112, 9], [109, 3], [118, 7], [104, 12], [98, 5], [106, 8]], 52), r = rsi(b, 7);
      let mx = 8, mn = 8; r.forEach((v, i) => { if (v > r[mx] || !isFinite(r[mx])) mx = i; if (v < r[mn] || !isFinite(r[mn])) mn = i; });
      return { bars: b, pauses: [mx, mn], notes: [
        { t: 'osc', at: 0, vals: r, col: P, lo: 0, hi: 100, levels: [30, 70], label: 'RSI 7' },
        { t: 'mark', at: mx, i: mx, v: hiAt(b, mx), col: R, text: 'RSI above 70: stretched', up: false },
        { t: 'mark', at: mn, i: mn, v: loAt(b, mn), col: G, text: 'RSI below 30: oversold', up: true },
      ] };
    },
  },
  {
    id: 'div', name: 'Divergence', sum: 'Price and indicator disagree',
    secs: [
      ['What it is', 'Price makes a higher high but the RSI makes a lower high. The new high was made with less force — the buyers are getting tired.'],
      ['Bullish divergence', 'The mirror image: price makes a lower low while RSI makes a higher low. Sellers are running out of strength.'],
      ['How to use it', 'Divergence is a warning, not a trigger. Wait for price to confirm — a break of the trendline or of the last swing low.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[97, 6], [111, 5], [106, 4], [109, 3], [107.5, 3], [110.5, 3], [109.5, 3], [112.5, 3], [103, 7]], b = walk(100, legs, 61), e0 = ends(legs), e = [e0[1], 0, e0[7]], r = rsi(b, 7);
      return { bars: b, pauses: [e[0], e[2]], notes: [
        { t: 'osc', at: 0, vals: r, col: P, lo: 0, hi: 100, levels: [30, 70], label: 'RSI 7: lower high' },
        { t: 'seg', at: e[2], i1: e[0], v1: hiAt(b, e[0]), i2: e[2], v2: hiAt(b, e[2]), col: R, label: 'Price: higher high' },
        { t: 'mark', at: e[2], i: e[2], v: hiAt(b, e[2]), col: R, text: 'Weaker push', up: false },
      ] };
    },
  },
  {
    id: 'macd', name: 'MACD', sum: 'Momentum from two moving averages',
    secs: [
      ['What it is', 'MACD is the gap between a fast EMA (12) and a slow EMA (26). A signal line (9-EMA of MACD) is drawn on top, and the histogram shows the gap between the two.'],
      ['Reading it', 'Histogram above zero and growing: upward momentum is increasing. Shrinking bars mean the move is slowing, even while price still rises.'],
      ['The mistake', 'Like all averages it lags. Use it to judge momentum, and combine it with levels and trend.'],
    ],
    scene: () => {
      const b = walk(100, [[99, 6], [112, 14], [110, 5], [113, 6], [101, 14]], 72), c = b.map(x => x.c);
      const m = ema(c, 6).map((v, i) => v - ema(c, 13)[i]), sg = ema(m, 5), h = m.map((v, i) => i < 6 ? NaN : v - sg[i]);
      return { bars: b, pauses: [14, 27, 36], notes: [
        { t: 'osc', at: 0, vals: h, hist: true, vals2: m.map((v, i) => i < 6 ? NaN : v), col: P, col2: B, label: 'MACD' },
        { t: 'mark', at: 27, i: 27, v: hiAt(b, 27), col: O, text: 'Price up, bars shrinking', up: false },
      ] };
    },
  },
  {
    id: 'bb', name: 'Bollinger Bands', sum: 'Quiet periods come before big moves',
    secs: [
      ['What it is', 'A 20-period MA with a band above and below, two standard deviations away. When the price swings more, the bands widen; when it is calm, they tighten.'],
      ['The squeeze', 'Very narrow bands mean a quiet market. Quiet periods rarely last — they are often followed by a strong move.'],
      ['The mistake', 'A squeeze does not tell you the direction. Wait for a close outside the band, and use the trend to pick the side.'],
    ],
    scene: () => {
      const b = walk(100, [[103, 6], [99, 6], [101, 5], [100, 4], [100.6, 4], [100.2, 3], [109, 7], [107, 4]], 83), bb = bands(b, 10, 2);
      let sq = 15, w = Infinity; for (let i = 12; i < 32; i++) { const d = bb.up[i] - bb.dn[i]; if (d < w) { w = d; sq = i; } }
      return { bars: b, pauses: [sq, 33], notes: [
        { t: 'poly', at: 9, vals: bb.up, col: B, w: 1.2 },
        { t: 'poly', at: 9, vals: bb.mid, col: O, w: 1, dash: true },
        { t: 'poly', at: 9, vals: bb.dn, col: B, w: 1.2 },
        { t: 'mark', at: sq, i: sq, v: loAt(b, sq) - 1, col: P, text: 'Squeeze', up: true },
        { t: 'mark', at: 33, i: 33, v: hiAt(b, 33), col: G, text: 'Close outside the band', up: false },
      ] };
    },
  },
  {
    id: 'vol', name: 'Volume', sum: 'How many people took part',
    secs: [
      ['What it is', 'Volume is how much was traded during each candle. It shows how many people agreed with the move.'],
      ['Moves you can trust', 'A breakout on high volume has real buyers behind it. A breakout on low volume is more likely to fail.'],
      ['Warning signs', 'Price rising while volume keeps falling means fewer people are buying each new high — the trend is getting tired.'],
    ],
    scene: () => {
      const b = walk(100, [[104, 5], [100.5, 5], [104, 5], [100.5, 4], [112, 5], [116, 8], [117, 6]], 91);
      const v = b.map((x, i) => i >= 19 && i < 24 ? 3 + i % 2 : i >= 24 ? Math.max(0.6, 2.4 - (i - 24) * 0.14) : 1 + (i % 3) * 0.25);
      return { bars: b, pauses: [21, 35], notes: [
        { t: 'osc', at: 0, vals: v, hist: true, colors: b.map(x => x.c >= x.o ? G : R), col: GR, lo: 0, label: 'Volume' },
        { t: 'line', at: 4, v: 104.3, from: 0, to: 18, col: R, label: 'Resistance' },
        { t: 'mark', at: 21, i: 21, v: hiAt(b, 21), col: G, text: 'Breakout on big volume', up: false },
        { t: 'mark', at: 35, i: 35, v: hiAt(b, 35), col: O, text: 'New highs, less volume', up: false },
      ] };
    },
  },
];

// ---------- Fibonacci ----------
const FIBS: [number, string][] = [[0.236, GR], [0.382, B], [0.5, O], [0.618, G], [0.786, P]];
const fibLines = (low: number, high: number, from: number, at: number): Note[] => FIBS.map(([f, col]) => ({ t: 'line' as const, at, v: high - (high - low) * f, from, col, label: `${f}`, dash: f !== 0.618 }));
const FIB: SRLesson[] = [
  {
    id: 'retr', name: 'Retracement levels', sum: 'Where a pullback often stops',
    secs: [
      ['What it is', 'After a strong move, price usually gives back part of it before continuing. Fibonacci levels — 23.6%, 38.2%, 50%, 61.8% and 78.6% of the move — are where those pullbacks often pause.'],
      ['The golden zone', 'The area between 50% and 61.8% is where many traders wait to buy in an uptrend, so reactions there are common.'],
      ['Why it works', 'Mostly because so many people use the same levels. Treat them as areas to watch, not exact prices.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[120, 10], [107.8, 7], [126, 9]], b = walk(100, legs, 7), e = ends(legs), lo = loAt(b, 0), hi = hiAt(b, e[0]);
      touch(b, e[1], hi - (hi - lo) * 0.618);
      return { bars: b, pauses: [e[0], e[1]], notes: [
        ...fibLines(lo, hi, e[0], e[0]),
        { t: 'mark', at: e[1], i: e[1], v: loAt(b, e[1]), col: G, text: 'Bounce at 0.618', up: true },
      ] };
    },
  },
  {
    id: 'draw', name: 'How to draw it', sum: 'From the swing low to the swing high',
    secs: [
      ['In an uptrend', 'Pick the clear starting low of the move and drag to the top of the move. The levels appear between them.'],
      ['In a downtrend', 'Drag from the swing high down to the swing low. The levels then show where a bounce may stop.'],
      ['Pick clear swings', 'Use obvious turning points that anyone would choose. If you keep moving the tool until it "fits", you are fooling yourself.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[118, 9], [109, 6], [123, 7]], b = walk(100, legs, 17), e = ends(legs), lo = loAt(b, 0), hi = hiAt(b, e[0]);
      return { bars: b, pauses: [e[0], e[0] + 1], notes: [
        { t: 'mark', at: e[0], i: 0, v: lo, col: P, text: '1. Swing low', up: true },
        { t: 'mark', at: e[0], i: e[0], v: hi, col: P, text: '2. Swing high', up: false },
        { t: 'seg', at: e[0], i1: 0, v1: lo, i2: e[0], v2: hi, col: P, dash: true },
        ...fibLines(lo, hi, e[0], e[0] + 1),
      ] };
    },
  },
  {
    id: 'ext', name: 'Extensions as targets', sum: '1.272 and 1.618 of the first move',
    secs: [
      ['What it is', 'Extensions measure the first move and project it beyond the top: 1.272 and 1.618 times the move, counted from the pullback low.'],
      ['How to use it', 'They are common places to take profit. They are not guarantees — use them as targets to plan, then watch how price reacts.'],
      ['Combine', 'A target is stronger when an extension lines up with an old resistance or a round number.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[110, 8], [104, 5], [120, 10], [117, 4]], b = walk(100, legs, 27), e = ends(legs), m = hiAt(b, e[0]) - loAt(b, 0), pl = loAt(b, e[1]);
      return { bars: b, pauses: [e[1], e[2]], notes: [
        { t: 'seg', at: e[0], i1: 0, v1: loAt(b, 0), i2: e[0], v2: hiAt(b, e[0]), col: P, label: 'First move', dash: true },
        { t: 'line', at: e[1], v: pl + m * 1.272, from: e[1], col: B, label: '1.272 target', dash: true },
        { t: 'line', at: e[1], v: pl + m * 1.618, from: e[1], col: G, label: '1.618 target' },
        { t: 'mark', at: e[2], i: e[2], v: hiAt(b, e[2]), col: G, text: 'Target reached', up: false },
      ] };
    },
  },
  {
    id: 'conf', name: 'Confluence', sum: 'When Fibonacci meets another level',
    secs: [
      ['What it is', 'Confluence means several reasons at the same price: a Fibonacci level, an old resistance turned support, a trendline, a round number.'],
      ['Why it matters', 'Each tool alone is weak. When two or three line up, more traders act at the same place and the reaction is more likely.'],
      ['How to use it', 'Plan entries only at confluence zones, and skip pullbacks that stop at a lonely Fibonacci line.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[109.8, 6], [106, 4], [109.7, 4], [120, 8], [110.2, 6], [118, 6]], b = walk(100, legs, 37), e = ends(legs), lo = loAt(b, 0), hi = hiAt(b, e[3]);
      return { bars: b, pauses: [e[3], e[4]], notes: [
        { t: 'line', at: e[0], v: 110, from: 0, to: e[2] + 2, col: R, label: 'Old resistance' },
        { t: 'line', at: e[3], v: hi - (hi - lo) * 0.5, from: e[3], col: O, label: 'Fib 0.5', dash: true },
        { t: 'zone', at: e[4], lo: 109, hi: 111, from: e[3], col: G, label: 'Two reasons at one price' },
        { t: 'mark', at: e[4], i: e[4], v: loAt(b, e[4]), col: G, text: '', up: true },
      ] };
    },
  },
];

// ---------- Chart patterns ----------
const CHART: SRLesson[] = [
  {
    id: 'dtop', name: 'Double top', sum: 'Two failed tries at the same high',
    secs: [
      ['What it looks like', 'Price reaches a high, pulls back, rises to about the same high again and fails. The low between the two tops is the neckline.'],
      ['Confirmation', 'The pattern is complete only when price closes below the neckline. Before that, it is just two tops.'],
      ['Target', 'Measure from the tops down to the neckline and project that distance below the neckline.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[115, 8], [108, 5], [114.8, 6], [105, 6], [100, 5]], b = walk(100, legs, 3), e = ends(legs), nk = loAt(b, e[1]), h = hiAt(b, e[0]) - nk;
      const br = crossLine(b, e[1], nk, e[1] + 1, nk, e[2], true);
      return { bars: b, pauses: [e[2], br], notes: [
        { t: 'lbl', at: e[0], i: e[0], v: hiAt(b, e[0]), col: R, text: 'Top 1', up: false },
        { t: 'lbl', at: e[2], i: e[2], v: hiAt(b, e[2]), col: R, text: 'Top 2', up: false },
        { t: 'line', at: e[2], v: nk, from: e[1] - 3, col: O, label: 'Neckline' },
        { t: 'mark', at: br, i: br, v: loAt(b, br), col: R, text: 'Close below = confirmed', up: true },
        { t: 'line', at: br, v: nk - h, from: br, col: R, label: 'Target = height of the pattern', dash: true },
      ] };
    },
  },
  {
    id: 'dbot', name: 'Double bottom', sum: 'Two failed tries at the same low',
    secs: [
      ['What it looks like', 'Price drops to a low, bounces, falls to about the same low again and holds. The high between the two bottoms is the neckline.'],
      ['Confirmation', 'A close above the neckline completes it. Volume rising on the second bounce makes it more convincing.'],
      ['Target', 'The height from the bottoms to the neckline, projected above the neckline.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[105, 8], [112, 5], [105.2, 6], [115, 6], [120, 5]], b = walk(120, legs, 4), e = ends(legs), nk = hiAt(b, e[1]), h = nk - loAt(b, e[0]);
      const br = crossLine(b, e[1], nk, e[1] + 1, nk, e[2], false);
      return { bars: b, pauses: [e[2], br], notes: [
        { t: 'lbl', at: e[0], i: e[0], v: loAt(b, e[0]), col: G, text: 'Bottom 1', up: true },
        { t: 'lbl', at: e[2], i: e[2], v: loAt(b, e[2]), col: G, text: 'Bottom 2', up: true },
        { t: 'line', at: e[2], v: nk, from: e[1] - 3, col: O, label: 'Neckline' },
        { t: 'mark', at: br, i: br, v: hiAt(b, br), col: G, text: 'Close above = confirmed', up: false },
        { t: 'line', at: br, v: nk + h, from: br, col: G, label: 'Target', dash: true },
      ] };
    },
  },
  {
    id: 'hs', name: 'Head and shoulders', sum: 'A top in three pushes',
    secs: [
      ['What it looks like', 'A high (left shoulder), a higher high (head), then a lower high (right shoulder). The lows between them form the neckline.'],
      ['What it means', 'The right shoulder is the first failure to make a new high — the uptrend is losing strength.'],
      ['Confirmation and target', 'A close below the neckline confirms it. Target: the height from the head to the neckline, projected down.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[110, 5], [105, 4], [115, 6], [105.2, 5], [110, 4], [103.5, 4], [96, 5]], b = walk(100, legs, 9), e = ends(legs);
      const n1 = loAt(b, e[1]), n2 = loAt(b, e[3]), br = crossLine(b, e[1], n1, e[3], n2, e[4], true), h = hiAt(b, e[2]) - (n1 + n2) / 2;
      return { bars: b, pauses: [e[4], br], notes: [
        { t: 'lbl', at: e[0], i: e[0], v: hiAt(b, e[0]), col: GR, text: 'Left shoulder', up: false },
        { t: 'lbl', at: e[2], i: e[2], v: hiAt(b, e[2]), col: R, text: 'Head', up: false },
        { t: 'lbl', at: e[4], i: e[4], v: hiAt(b, e[4]), col: GR, text: 'Right shoulder', up: false },
        { t: 'seg', at: e[4], i1: e[1], v1: n1, i2: e[3], v2: n2, col: O, ext: true, label: 'Neckline' },
        { t: 'mark', at: br, i: br, v: loAt(b, br), col: R, text: 'Confirmed', up: true },
        { t: 'line', at: br, v: (n1 + n2) / 2 - h, from: br, col: R, label: 'Target', dash: true },
      ] };
    },
  },
  {
    id: 'ihs', name: 'Inverse head and shoulders', sum: 'A bottom in three pushes',
    secs: [
      ['What it looks like', 'The mirror image at the bottom of a downtrend: a low, a lower low (head), then a higher low.'],
      ['What it means', 'The right shoulder is the first time sellers fail to make a new low.'],
      ['Confirmation and target', 'A close above the neckline, ideally on higher volume. Target: head-to-neckline height projected up.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[105, 5], [110, 4], [100, 6], [109.8, 5], [105, 4], [111.5, 4], [119, 5]], b = walk(115, legs, 10), e = ends(legs);
      const n1 = hiAt(b, e[1]), n2 = hiAt(b, e[3]), br = crossLine(b, e[1], n1, e[3], n2, e[4], false), h = (n1 + n2) / 2 - loAt(b, e[2]);
      return { bars: b, pauses: [e[4], br], notes: [
        { t: 'lbl', at: e[0], i: e[0], v: loAt(b, e[0]), col: GR, text: 'Shoulder', up: true },
        { t: 'lbl', at: e[2], i: e[2], v: loAt(b, e[2]), col: G, text: 'Head', up: true },
        { t: 'lbl', at: e[4], i: e[4], v: loAt(b, e[4]), col: GR, text: 'Shoulder', up: true },
        { t: 'seg', at: e[4], i1: e[1], v1: n1, i2: e[3], v2: n2, col: O, ext: true, label: 'Neckline' },
        { t: 'mark', at: br, i: br, v: hiAt(b, br), col: G, text: 'Confirmed', up: false },
        { t: 'line', at: br, v: (n1 + n2) / 2 + h, from: br, col: G, label: 'Target', dash: true },
      ] };
    },
  },
  {
    id: 'tri', name: 'Triangles', sum: 'Price gets squeezed before a breakout',
    secs: [
      ['Ascending triangle', 'A flat top and rising lows. Buyers keep paying more while sellers defend one price — it usually breaks upward.'],
      ['Descending and symmetrical', 'A flat bottom with falling highs usually breaks down. A symmetrical triangle (both lines sloping in) can break either way.'],
      ['Trading it', 'Wait for a close outside the triangle. The target is the height of the triangle at its widest part, added at the breakout.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[110, 5], [103, 3], [110, 4], [105.5, 3], [110, 3], [107.5, 2], [117, 5]], b = walk(100, legs, 13), e = ends(legs);
      for (const i of [e[0], e[2], e[4]]) touch(b, i, 110.3);
      const br = crossLine(b, e[0], 110.4, e[4], 110.4, e[5], false);
      return { bars: b, pauses: [e[3], br], notes: [
        { t: 'seg', at: e[2], i1: e[0], v1: 110.4, i2: e[4], v2: 110.4, col: R, label: 'Flat top' },
        { t: 'seg', at: e[3], i1: e[1], v1: loAt(b, e[1]), i2: e[3], v2: loAt(b, e[3]), col: G, ext: true, label: 'Rising lows' },
        { t: 'mark', at: br, i: br, v: hiAt(b, br), col: G, text: 'Breakout', up: false },
      ] };
    },
  },
  {
    id: 'flag', name: 'Flags', sum: 'A short rest inside a strong move',
    secs: [
      ['What it looks like', 'A sharp move (the pole) followed by a small channel sloping against it (the flag). The market is catching its breath.'],
      ['What it means', 'A continuation pattern: after the pause, the move usually goes on in the same direction.'],
      ['Target', 'The length of the pole, added at the point where price breaks out of the flag.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[102, 3], [114, 5], [112, 3], [113, 2], [111, 3], [112, 2], [110.5, 2], [122, 6]], b = walk(100, legs, 19), e = ends(legs);
      const pole = hiAt(b, e[1]) - loAt(b, e[0]), br = crossLine(b, e[1], hiAt(b, e[1]), e[3], hiAt(b, e[3]), e[6], false);
      return { bars: b, pauses: [e[1], br], notes: [
        { t: 'seg', at: e[1], i1: e[0], v1: loAt(b, e[0]), i2: e[1], v2: hiAt(b, e[1]), col: P, label: 'Pole', dash: true },
        { t: 'seg', at: e[4], i1: e[1], v1: hiAt(b, e[1]), i2: e[3], v2: hiAt(b, e[3]), col: R, ext: false },
        { t: 'seg', at: e[4], i1: e[2], v1: loAt(b, e[2]), i2: e[4], v2: loAt(b, e[4]), col: R, label: 'Flag' },
        { t: 'mark', at: br, i: br, v: loAt(b, br), col: G, text: 'Breakout', up: true },
        { t: 'line', at: br, v: b[br].c + pole, from: br, col: G, label: 'Target = pole length', dash: true },
      ] };
    },
  },
];

// ---------- Elliott waves ----------
const IMP: [number, number][] = [[108, 5], [104, 3], [118, 7], [113, 3], [121, 5]];
const waveNotes = (b: Bar[], e: number[], names: string[], up: boolean[], start = 0): Note[] => {
  const pts = [start, ...e];
  return names.flatMap((nm, k) => {
    const i = e[k], v = up[k] ? hiAt(b, i) : loAt(b, i), p0 = pts[k], v0 = k === 0 ? loAt(b, start) : (up[k - 1] ? hiAt(b, p0) : loAt(b, p0));
    return [
      { t: 'seg' as const, at: i, i1: p0, v1: v0, i2: i, v2: v, col: P, w: 1.2 },
      { t: 'lbl' as const, at: i, i, v, col: P, text: nm, up: !up[k] },
    ];
  });
};
const ELL: SRLesson[] = [
  {
    id: 'imp', name: 'The five-wave move', sum: '1, 2, 3, 4, 5 in the direction of the trend',
    secs: [
      ['The idea', 'Elliott noticed that trends often move in five waves: three pushes in the trend direction (1, 3, 5) with two pullbacks between them (2, 4).'],
      ['Wave 3', 'Usually the longest and strongest wave — when the crowd joins the move.'],
      ['Keep it in proportion', 'Elliott wave counts are subjective: two traders often count the same chart differently. Use it as a map of possibilities, not a forecast.'],
    ],
    scene: () => { const b = walk(100, IMP, 6), e = ends(IMP); return { bars: b, pauses: e.slice(0, 4), notes: waveNotes(b, e, ['1', '2', '3', '4', '5'], [true, false, true, false, true]) }; },
  },
  {
    id: 'rules', name: 'The three rules', sum: 'What a valid count can never break',
    secs: [
      ['Rule 1', 'Wave 2 never goes below the start of wave 1.'],
      ['Rule 2', 'Wave 3 is never the shortest of waves 1, 3 and 5.'],
      ['Rule 3', 'Wave 4 does not drop into the price area of wave 1. If any rule breaks, the count is wrong — start again.'],
    ],
    scene: () => {
      const b = walk(100, IMP, 6), e = ends(IMP);
      return { bars: b, pauses: [e[1], e[2], e[3]], notes: [
        ...waveNotes(b, e, ['1', '2', '3', '4', '5'], [true, false, true, false, true]),
        { t: 'line', at: e[1], v: loAt(b, 0), from: 0, col: R, label: 'Wave 2 stays above here', dash: true },
        { t: 'line', at: e[3], v: hiAt(b, e[0]), from: e[0], col: O, label: 'Wave 4 stays above wave 1', dash: true },
      ] };
    },
  },
  {
    id: 'abc', name: 'The A-B-C correction', sum: 'Three waves against the trend',
    secs: [
      ['What it is', 'After five waves, the market usually corrects in three: A down, B a bounce, C down again.'],
      ['The trap', 'Wave B often looks like the trend restarting. Many traders buy it and get caught by wave C.'],
      ['After the correction', 'When A-B-C ends, a new five-wave move can begin — often around a Fibonacci level of the whole previous move.'],
    ],
    scene: () => {
      const legs: [number, number][] = [...IMP, [114, 4], [118, 3], [110, 5], [114, 3]], b = walk(100, legs, 6), e = ends(legs);
      return { bars: b, pauses: [e[4], e[6], e[7]], notes: [
        ...waveNotes(b, e.slice(0, 8), ['1', '2', '3', '4', '5', 'A', 'B', 'C'], [true, false, true, false, true, false, true, false]),
      ] };
    },
  },
  {
    id: 'fibell', name: 'Elliott and Fibonacci', sum: 'Typical sizes of the waves',
    secs: [
      ['Wave 2', 'Often pulls back 50% to 61.8% of wave 1.'],
      ['Wave 3', 'Often reaches 1.618 times the length of wave 1, measured from the end of wave 2.'],
      ['Use with care', 'These are tendencies, not rules. They help you set targets and decide where a count would become wrong.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[110, 5], [103.8, 4], [120, 8], [115, 3], [123, 4]], b = walk(100, legs, 15), e = ends(legs);
      const w1 = hiAt(b, e[0]) - loAt(b, 0);
      return { bars: b, pauses: [e[1], e[2]], notes: [
        ...waveNotes(b, e, ['1', '2', '3', '4', '5'], [true, false, true, false, true]),
        { t: 'line', at: e[0], v: hiAt(b, e[0]) - w1 * 0.618, from: e[0], to: e[1] + 3, col: G, label: 'Wave 2 at 0.618', dash: true },
        { t: 'line', at: e[1], v: loAt(b, e[1]) + w1 * 1.618, from: e[1], col: B, label: 'Wave 3 = 1.618 × wave 1', dash: true },
      ] };
    },
  },
];

// ---------- Time analysis ----------
const TIME: SRLesson[] = [
  {
    id: 'tf', name: 'Timeframes', sum: 'The bigger chart decides the direction',
    secs: [
      ['What it is', 'Every candle size tells a different story. A pullback on the 1-hour chart can be a tiny wiggle inside an uptrend on the daily chart.'],
      ['Top-down', 'Start with the big timeframe (weekly or daily) to find the trend, then use a smaller one (4H, 1H) only to time the entry.'],
      ['The mistake', 'Selling a "downtrend" on the 15-minute chart while the daily chart is rising — trading against the bigger players.'],
    ],
    scene: () => {
      const b = walk(100, [[104, 6], [101.5, 5], [108, 7], [104.5, 6], [112, 7], [109, 6], [116, 6]], 26), m = sma(b, 14);
      return { bars: b, pauses: [24, 30], notes: [
        { t: 'poly', at: 13, vals: m, col: B, label: 'Big-timeframe trend', w: 2.4 },
        { t: 'vband', at: 31, from: 25, to: 31, col: R, label: 'Small chart: "downtrend"' },
        { t: 'mark', at: 31, i: 31, v: loAt(b, 31), col: G, text: 'Just a dip in the bigger trend', up: true },
      ] };
    },
  },
  {
    id: 'cycle', name: 'Cycles', sum: 'Lows that come at regular intervals',
    secs: [
      ['What it is', 'Some markets make important lows at roughly regular intervals. Counting the candles between past lows (+10 on the chart) gives a time window for the next one.'],
      ['How to use it', 'When a cycle window arrives at the same time as price reaches support, the chance of a turn is higher.'],
      ['Keep it loose', 'Cycles stretch and shrink. Think of a window of a few candles, never an exact day.'],
    ],
    scene: () => {
      const legs: [number, number][] = [[100, 5], [108, 5], [100.5, 5], [109, 5], [101, 5], [110, 5], [101.5, 5], [108, 5], [102, 5], [107, 3]], b = walk(105, legs, 31), e = ends(legs);
      const lows = [e[0], e[2], e[4], e[6]];
      return { bars: b, pauses: [...lows.slice(1), e[8]], notes: [
        ...lows.map((i, k) => ({ t: 'mark' as const, at: i, i, v: loAt(b, i), col: P, text: k ? `+${i - lows[k - 1]}` : 'Low', up: true })),
        { t: 'vband', at: e[6], from: e[6] + 9, to: e[6] + 11, col: P, label: 'Next window' },
        { t: 'mark', at: e[8], i: e[8], v: loAt(b, e[8]), col: G, text: 'Turn', up: true },
      ] };
    },
  },
  {
    id: 'sessions', name: 'Trading sessions', sum: 'When the big moves happen in the day',
    secs: [
      ['Three sessions', 'Crypto trades 24/7, but activity follows the world\'s working hours: Asia, then London, then New York.'],
      ['Quiet and busy', 'The Asian hours are often quieter. Moves and volume usually grow when London opens and peak when New York overlaps with it.'],
      ['How to use it', 'Breakouts during busy hours have more fuel. A "breakout" in the quietest hour is more likely to fade.'],
    ],
    scene: () => {
      const b = walk(100, [[100.8, 4], [100.2, 4], [101, 4], [103.5, 4], [102.4, 3], [106, 4], [104.5, 3], [105, 4]], 47);
      const v = b.map((_, i) => i < 12 ? 0.7 + (i % 3) * 0.1 : i < 19 ? 1.6 + (i % 2) * 0.3 : i < 26 ? 2.6 + (i % 3) * 0.3 : 1.2);
      return { bars: b, pauses: [11, 18, 25], notes: [
        { t: 'vband', at: 0, from: 0, to: 11, col: GR, label: 'Asia' },
        { t: 'vband', at: 12, from: 12, to: 18, col: B, label: 'London' },
        { t: 'vband', at: 19, from: 19, to: 25, col: O, label: 'New York' },
        { t: 'osc', at: 0, vals: v, hist: true, colors: b.map(x => x.c >= x.o ? G : R), col: GR, lo: 0, label: 'Volume' },
      ] };
    },
  },
  {
    id: 'base', name: 'Time builds the move', sum: 'Long sideways bases, bigger breakouts',
    secs: [
      ['What it is', 'The longer price moves sideways, the more orders build up on both sides of the range.'],
      ['Why it matters', 'When that range finally breaks, all those orders are triggered at once — so long bases often lead to big moves.'],
      ['Patience', 'Watching a flat chart is boring, which is exactly why many traders give up just before the move starts.'],
    ],
    scene: () => {
      const b = walk(100, [[103, 4], [100, 4], [103, 4], [100.5, 4], [103, 4], [100, 4], [102.8, 3], [115, 6], [113, 3]], 53);
      return { bars: b, pauses: [26, 32], notes: [
        { t: 'vband', at: 26, from: 0, to: 26, col: P, label: 'Long sideways base' },
        { t: 'mark', at: 29, i: 29, v: hiAt(b, 29), col: G, text: 'Big breakout', up: false },
      ] };
    },
  },
];

// ---------- Risk management ----------
const equity = (n: number, step: (k: number, eq: number) => number, start = 100) => { const r = [start]; for (let k = 1; k < n; k++) r.push(step(k, r[k - 1])); return r; };
const RISK: SRLesson[] = [
  {
    id: 'pct', name: 'Risk a small part per trade', sum: 'Why 1–2% keeps you in the game',
    secs: [
      ['The rule', 'Decide how much of your account you are willing to lose on one trade — most professionals use 1% to 2%.'],
      ['Why', 'Losing streaks happen to everyone. Ten losses in a row at 2% leaves you with about 82% of the account. At 10% per trade you are left with about 35%.'],
      ['The math of getting back', 'A 50% loss needs a 100% gain just to break even. Small losses are easy to recover; big ones are not.'],
    ],
    scene: () => ({ bars: blank(11), noCandles: true, pauses: [5, 10], notes: [
      { t: 'poly', at: 0, vals: equity(11, (_, e) => e * 0.98), col: G, label: '2% per trade: 82' },
      { t: 'poly', at: 0, vals: equity(11, (_, e) => e * 0.9), col: R, label: '10% per trade: 35' },
      { t: 'line', at: 0, v: 100, from: 0, col: GR, label: 'Start: 100 — then 10 losses in a row', dash: true },
    ] }),
  },
  {
    id: 'size', name: 'Position size', sum: 'Let the stop decide how much to buy',
    secs: [
      ['The formula', 'Position size = amount you will risk ÷ distance from entry to stop.'],
      ['Example', 'Account $10,000, risk 1% = $100. Entry $50, stop $45 — $5 away. $100 ÷ $5 = 20 coins.'],
      ['Why it matters', 'A wide stop means a smaller position, a tight stop a bigger one — but the loss if you are wrong is always the same $100.'],
    ],
    scene: () => {
      const b = walk(54, [[50, 6], [49.2, 3], [51, 3], [50, 2], [56, 8]], 63);
      return { bars: b, pauses: [12, 20], notes: [
        { t: 'line', at: 12, v: 50, from: 12, col: P, label: 'Entry $50' },
        { t: 'line', at: 12, v: 45, from: 12, col: R, label: 'Stop $45 → $5 risk per coin', dash: true },
        { t: 'zone', at: 12, lo: 45, hi: 50, from: 12, col: R, label: '$100 ÷ $5 = 20 coins' },
      ] };
    },
  },
  {
    id: 'rr', name: 'Risk-to-reward', sum: 'Win more when right than you lose when wrong',
    secs: [
      ['What it is', 'Compare the distance to your target with the distance to your stop. Risking $1 to make $3 is a 1:3 risk-to-reward.'],
      ['Why it matters', 'With 1:3 you can be wrong more often than right and still make money. With 1:0.5 you need to be right almost every time.'],
      ['Before you enter', 'If the nearest resistance is too close to give at least 1:2, skip the trade. There will be another one.'],
    ],
    scene: () => {
      const b = walk(104, [[100, 6], [101.5, 3], [100.4, 2], [110, 10], [109, 3]], 67);
      return { bars: b, pauses: [10, 21], notes: [
        { t: 'zone', at: 10, lo: 97, hi: 100.5, from: 10, to: 24, col: R, label: 'Risk: 1' },
        { t: 'zone', at: 10, lo: 100.5, hi: 111, from: 10, to: 24, col: G, label: 'Reward: 3' },
        { t: 'line', at: 10, v: 100.5, from: 10, to: 24, col: P, label: 'Entry' },
        { t: 'mark', at: 21, i: 21, v: hiAt(b, 21), col: G, text: 'Target hit', up: false },
      ] };
    },
  },
  {
    id: 'stop', name: 'Where to put the stop', sum: 'Beyond the level, not inside the noise',
    secs: [
      ['The rule', 'Put the stop where your idea is proven wrong — just beyond the support, the swing low or the pattern — not at a random round number.'],
      ['Too tight', 'A stop inside the normal wiggles gets hit by a wick, and then the price goes your way without you.'],
      ['Too wide', 'A stop far away means a small position. Use the position-size formula so the dollar risk stays the same.'],
    ],
    scene: () => {
      const b = walk(106, [[101, 6], [102.5, 3], [101.5, 2], [110, 9]], 71); touch(b, 10, 100.2);
      return { bars: b, pauses: [10, 18], notes: [
        { t: 'zone', at: 0, lo: 99.8, hi: 101.2, from: 0, col: G, label: 'Support' },
        { t: 'line', at: 8, v: 100.9, from: 8, col: R, label: 'Tight stop ✗ (hit by a wick)', dash: true },
        { t: 'line', at: 8, v: 99.2, from: 8, col: G, label: 'Stop beyond support ✓', dash: true },
        { t: 'mark', at: 10, i: 10, v: 100.2, col: R, text: 'Wick', up: true },
      ] };
    },
  },
  {
    id: 'math', name: 'Win rate vs reward', sum: 'Being right often is not enough',
    secs: [
      ['Two traders', 'Trader A wins only 40% of trades but makes 3 for every 1 risked. Trader B wins 60% but makes only 0.5 for every 1 risked.'],
      ['The result', 'After 30 trades, A is up and B is down — B was right more often and still lost money.'],
      ['The lesson', 'Cut losses quickly and let winners reach their targets. Your edge is the combination of win rate and risk-to-reward.'],
    ],
    scene: () => {
      const wA = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0], wB = [1, 1, 0, 1, 0, 1, 1, 0, 1, 0];
      const A = equity(31, (k, e) => e + (wA[(k - 1) % 10] ? 3 : -1), 0), Bq = equity(31, (k, e) => e + (wB[(k - 1) % 10] ? 0.5 : -1), 0);
      return { bars: blank(31), noCandles: true, pauses: [15, 30], notes: [
        { t: 'poly', at: 0, vals: A, col: G, label: 'A: 40% wins, 1:3 → +18' },
        { t: 'poly', at: 0, vals: Bq, col: R, label: 'B: 60% wins, 1:0.5 → −3' },
        { t: 'line', at: 0, v: 0, from: 0, col: GR, label: 'Start', dash: true },
      ] };
    },
  },
];

export const LESSON_SETS: Record<string, { title: string; intro: string; lessons: SRLesson[] }> = {
  trend: { title: 'Trends & trendlines', intro: 'The trend is the direction most of the money is moving. Trading with it is like swimming with the current.', lessons: TREND },
  ind: { title: 'Indicators', intro: 'Indicators are formulas built from price and volume. They do not predict — they summarise what price already did, so read them together with the chart.', lessons: IND },
  fib: { title: 'Fibonacci', intro: 'Fibonacci ratios mark where pullbacks and targets often land. They work best together with support, resistance and the trend.', lessons: FIB },
  chartpat: { title: 'Chart patterns', intro: 'Chart patterns are shapes that many candles make together. Each one counts only after its confirmation — and each comes with a way to measure a target.', lessons: CHART },
  elliott: { title: 'Elliott waves', intro: 'Elliott wave theory describes the rhythm of trends: five waves with the trend and three against it. It is a way of thinking, not a precise tool.', lessons: ELL },
  time: { title: 'Time analysis', intro: 'Price tells you where; time tells you when. Timeframes, cycles and sessions help you pick the moment.', lessons: TIME },
  risk: { title: 'Risk management', intro: 'No analysis is right every time. Risk management decides how much you lose when you are wrong — and that decides whether you survive.', lessons: RISK },
};
export type { SRScene };
