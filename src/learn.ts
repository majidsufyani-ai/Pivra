// Learn: lessons inside Pivra. All lesson text lives in this file so it can be translated in one place later.
import type { Bar } from './engine';

export type Kind = 'bull' | 'bear' | 'neutral';
/** a candle in a lesson scene: open, high, low, close in "units" around the price where the pattern starts */
type C4 = [number, number, number, number];
export interface Pattern {
  id: string; name: string; short: string; kind: Kind; n: number;
  /** the pattern's own candles, for a scene in the right trend */
  bars: C4[];
  /** the trend before it in the scene: 'down' for bullish reversals, 'up' for bearish ones */
  before: 'down' | 'up';
  look: string; means: string; confirm: string; mistake: string;
  detect(b: Bar[], i: number): boolean;
}

// ---------- shape helpers ----------
const body = (x: Bar) => Math.abs(x.c - x.o), rng = (x: Bar) => x.h - x.l;
const upW = (x: Bar) => x.h - Math.max(x.o, x.c), loW = (x: Bar) => Math.min(x.o, x.c) - x.l;
const green = (x: Bar) => x.c > x.o, red = (x: Bar) => x.c < x.o;
/** average candle size over the 10 candles before i, to tell a big body from a small one */
function avgBody(b: Bar[], i: number) { let s = 0, n = 0; for (let k = Math.max(0, i - 10); k < i; k++) { s += body(b[k]); n++; } return n ? s / n : body(b[i]); }
/** trend over the 5 candles that end just before the pattern starts */
function trend(b: Bar[], start: number): 'up' | 'down' | '' {
  if (start < 6) return ''; const a = b[start - 6].c, z = b[start - 1].c, move = (z - a) / a;
  return move < -0.004 ? 'down' : move > 0.004 ? 'up' : '';
}
const hammerShape = (x: Bar) => rng(x) > 0 && body(x) > rng(x) * 0.05 && loW(x) >= body(x) * 2 && upW(x) <= Math.max(body(x) * 0.5, rng(x) * 0.12);
const invShape = (x: Bar) => rng(x) > 0 && body(x) > rng(x) * 0.05 && upW(x) >= body(x) * 2 && loW(x) <= Math.max(body(x) * 0.5, rng(x) * 0.12);
const mirror = (bars: C4[]): C4[] => bars.map(([o, h, l, c]) => [-o, -l, -h, -c]);

const BULL_ENG: C4[] = [[0.2, 0.3, -0.6, -0.5], [-0.65, 0.75, -0.7, 0.65]];
const PIERCE: C4[] = [[0.6, 0.7, -0.9, -0.8], [-1.0, 0.15, -1.1, 0.05]];
const HARAMI: C4[] = [[0.6, 0.7, -0.9, -0.8], [-0.45, 0.0, -0.55, -0.05]];
const MSTAR: C4[] = [[0.6, 0.7, -0.9, -0.8], [-1.0, -0.85, -1.25, -1.05], [-0.9, 0.3, -0.95, 0.2]];
const SOLDIERS: C4[] = [[0, 0.75, -0.05, 0.7], [0.5, 1.45, 0.45, 1.4], [1.2, 2.15, 1.15, 2.1]];

export const PATTERNS: Pattern[] = [
  {
    id: 'hammer', name: 'Hammer', short: 'H', kind: 'bull', n: 1, before: 'down', bars: [[-0.1, 0.32, -1.7, 0.3]],
    look: 'A small body at the top of the candle and a long lower wick, at least twice the body. Little or no upper wick. It appears after a fall.',
    means: 'Sellers pushed the price far down during the candle, but buyers pushed it all the way back up before it closed. Selling is losing strength.',
    confirm: 'Wait for the next candle to close above the hammer’s high. Volume higher than usual on the hammer makes it stronger.',
    mistake: 'Buying every hammer. In a strong downtrend many hammers fail — without the confirmation candle it is only a warning, not a signal.',
    detect: (b, i) => hammerShape(b[i]) && trend(b, i) === 'down',
  },
  {
    id: 'invhammer', name: 'Inverted Hammer', short: 'IH', kind: 'bull', n: 1, before: 'down', bars: [[-0.1, 1.6, -0.15, 0.25]],
    look: 'A small body at the bottom of the candle and a long upper wick. It appears after a fall.',
    means: 'Buyers tried to lift the price for the first time in a while. They were pushed back, but the attempt shows sellers are getting tired.',
    confirm: 'The next candle should open above the body and close higher. Without that, the attempt simply failed.',
    mistake: 'Confusing it with a Shooting Star — the shape is the same, but a Shooting Star comes after a rise, not a fall.',
    detect: (b, i) => invShape(b[i]) && trend(b, i) === 'down',
  },
  {
    id: 'hanging', name: 'Hanging Man', short: 'HM', kind: 'bear', n: 1, before: 'up', bars: [[0.3, 0.35, -1.4, 0.0]],
    look: 'The same shape as a Hammer — small body on top, long lower wick — but it appears after a rise.',
    means: 'During the candle sellers managed a big drop. Buyers recovered it, but the market just showed it can fall fast.',
    confirm: 'The next candle should close below the Hanging Man’s body. A red body on the Hanging Man itself is a little stronger.',
    mistake: 'Selling on the shape alone. In a healthy uptrend the Hanging Man often fails; it needs the confirmation.',
    detect: (b, i) => hammerShape(b[i]) && trend(b, i) === 'up',
  },
  {
    id: 'shooting', name: 'Shooting Star', short: 'SS', kind: 'bear', n: 1, before: 'up', bars: mirror([[-0.1, 0.32, -1.7, 0.3]]),
    look: 'A small body at the bottom of the candle and a long upper wick, at least twice the body. It appears after a rise.',
    means: 'Buyers pushed the price up during the candle, but sellers took over and closed it near the low. Buying is running out.',
    confirm: 'The next candle should close below the Shooting Star’s body.',
    mistake: 'Ignoring where it appears: a Shooting Star at a resistance level is far stronger than one in the middle of nowhere.',
    detect: (b, i) => invShape(b[i]) && trend(b, i) === 'up',
  },
  {
    id: 'doji', name: 'Doji', short: 'D', kind: 'neutral', n: 1, before: 'up', bars: [[0, 0.9, -0.9, 0.02]],
    look: 'The open and the close are almost the same, so the body is a thin line. The wicks can be short or long.',
    means: 'Indecision: buyers and sellers ended the candle in balance. After a long move it warns the move may be tiring.',
    confirm: 'The candle after it decides: a strong close in the other direction turns the warning into a reversal.',
    mistake: 'Treating a Doji as a reversal signal on its own. In a sideways market Dojis are everywhere and mean very little.',
    detect: (b, i) => rng(b[i]) > 0 && body(b[i]) <= rng(b[i]) * 0.08 && rng(b[i]) >= avgBody(b, i) * 0.8,
  },
  {
    id: 'bulleng', name: 'Bullish Engulfing', short: 'BE', kind: 'bull', n: 2, before: 'down', bars: BULL_ENG,
    look: 'A red candle followed by a green candle whose body completely covers the red body. It appears after a fall.',
    means: 'Buyers didn’t just stop the fall — they wiped out the whole previous candle. Control has changed hands.',
    confirm: 'A close above the green candle’s high, or a retest of its middle that holds, confirms it.',
    mistake: 'Counting the wicks: only the bodies matter. Also, a tiny red candle swallowed by a green one says little.',
    detect: (b, i) => { const p = b[i - 1], x = b[i]; return !!p && red(p) && green(x) && x.o <= p.c && x.c >= p.o && body(x) > body(p) && trend(b, i - 1) === 'down'; },
  },
  {
    id: 'beareng', name: 'Bearish Engulfing', short: 'BrE', kind: 'bear', n: 2, before: 'up', bars: mirror(BULL_ENG),
    look: 'A green candle followed by a red candle whose body completely covers the green body. It appears after a rise.',
    means: 'Sellers wiped out the whole previous candle. Buyers have lost control.',
    confirm: 'A close below the red candle’s low confirms it.',
    mistake: 'Selling at the very bottom of a range — engulfing patterns matter most at the top of a move or at resistance.',
    detect: (b, i) => { const p = b[i - 1], x = b[i]; return !!p && green(p) && red(x) && x.o >= p.c && x.c <= p.o && body(x) > body(p) && trend(b, i - 1) === 'up'; },
  },
  {
    id: 'piercing', name: 'Piercing Line', short: 'PL', kind: 'bull', n: 2, before: 'down', bars: PIERCE,
    look: 'A big red candle, then a green candle that opens lower but closes above the middle of the red body.',
    means: 'The market opened weak, but buyers recovered more than half of the previous drop.',
    confirm: 'The next candle should keep closing higher. The deeper the green candle closes into the red one, the stronger it is.',
    mistake: 'Accepting a close below the middle of the red body — that is a much weaker pattern.',
    detect: (b, i) => { const p = b[i - 1], x = b[i]; return !!p && red(p) && green(x) && body(p) >= avgBody(b, i - 1) && x.o <= p.c && x.c > (p.o + p.c) / 2 && x.c < p.o && trend(b, i - 1) === 'down'; },
  },
  {
    id: 'darkcloud', name: 'Dark Cloud Cover', short: 'DC', kind: 'bear', n: 2, before: 'up', bars: mirror(PIERCE),
    look: 'A big green candle, then a red candle that opens higher but closes below the middle of the green body.',
    means: 'The market opened strong, but sellers erased more than half of the previous rise.',
    confirm: 'The next candle should close lower.',
    mistake: 'Calling it when the red candle closes only slightly into the green body.',
    detect: (b, i) => { const p = b[i - 1], x = b[i]; return !!p && green(p) && red(x) && body(p) >= avgBody(b, i - 1) && x.o >= p.c && x.c < (p.o + p.c) / 2 && x.c > p.o && trend(b, i - 1) === 'up'; },
  },
  {
    id: 'bullharami', name: 'Bullish Harami', short: 'BH', kind: 'bull', n: 2, before: 'down', bars: HARAMI,
    look: 'A big red candle followed by a small green candle that sits completely inside the red body.',
    means: 'The selling momentum suddenly shrank. It is a pause that can turn into a reversal.',
    confirm: 'A close above the big red candle’s open is a strong confirmation.',
    mistake: 'Treating it like an engulfing pattern — the Harami is weaker and needs confirmation more.',
    detect: (b, i) => { const p = b[i - 1], x = b[i]; return !!p && red(p) && green(x) && body(p) >= avgBody(b, i - 1) && x.o > p.c && x.c < p.o && body(x) < body(p) * 0.6 && trend(b, i - 1) === 'down'; },
  },
  {
    id: 'bearharami', name: 'Bearish Harami', short: 'BrH', kind: 'bear', n: 2, before: 'up', bars: mirror(HARAMI),
    look: 'A big green candle followed by a small red candle that sits completely inside the green body.',
    means: 'The buying momentum suddenly shrank — the rise is pausing.',
    confirm: 'A close below the big green candle’s open confirms it.',
    mistake: 'Selling a strong uptrend on a Harami alone.',
    detect: (b, i) => { const p = b[i - 1], x = b[i]; return !!p && green(p) && red(x) && body(p) >= avgBody(b, i - 1) && x.o < p.c && x.c > p.o && body(x) < body(p) * 0.6 && trend(b, i - 1) === 'up'; },
  },
  {
    id: 'morning', name: 'Morning Star', short: 'MS', kind: 'bull', n: 3, before: 'down', bars: MSTAR,
    look: 'Three candles: a big red one, a small one that gaps or sits lower, then a big green one that closes above the middle of the first.',
    means: 'Selling, then indecision, then buyers take over — a complete story of a bottom in three candles.',
    confirm: 'It already contains its confirmation (the third candle). Higher volume on the third candle makes it stronger.',
    mistake: 'Accepting a weak third candle that closes low inside the first one.',
    detect: (b, i) => { const a = b[i - 2], m = b[i - 1], z = b[i]; return !!a && red(a) && body(a) >= avgBody(b, i - 2) && body(m) < body(a) * 0.4 && Math.max(m.o, m.c) < a.c + body(a) * 0.3 && green(z) && z.c > (a.o + a.c) / 2 && trend(b, i - 2) === 'down'; },
  },
  {
    id: 'evening', name: 'Evening Star', short: 'ES', kind: 'bear', n: 3, before: 'up', bars: mirror(MSTAR),
    look: 'Three candles: a big green one, a small one higher up, then a big red one that closes below the middle of the first.',
    means: 'Buying, then indecision, then sellers take over — a top in three candles.',
    confirm: 'The third candle is the confirmation. Watch for higher volume on it.',
    mistake: 'Ignoring the trend: an Evening Star in a sideways range is much less reliable.',
    detect: (b, i) => { const a = b[i - 2], m = b[i - 1], z = b[i]; return !!a && green(a) && body(a) >= avgBody(b, i - 2) && body(m) < body(a) * 0.4 && Math.min(m.o, m.c) > a.c - body(a) * 0.3 && red(z) && z.c < (a.o + a.c) / 2 && trend(b, i - 2) === 'up'; },
  },
  {
    id: 'soldiers', name: 'Three White Soldiers', short: '3W', kind: 'bull', n: 3, before: 'down', bars: SOLDIERS,
    look: 'Three green candles in a row, each opening inside the previous body and closing higher, with small upper wicks.',
    means: 'Steady, determined buying over three candles — often the start of an uptrend.',
    confirm: 'Small upper wicks matter: they show buyers held their gains into each close.',
    mistake: 'Buying after a long rise — three green candles at the top of a big move can mean exhaustion, not strength.',
    detect: (b, i) => { const a = b[i - 2], m = b[i - 1], z = b[i]; if (!a) return false; const ok = (p: Bar, x: Bar) => green(x) && x.c > p.c && x.o >= p.o && x.o <= p.c && upW(x) <= body(x) * 0.35; return green(a) && ok(a, m) && ok(m, z) && body(a) >= avgBody(b, i - 2) * 0.6 && trend(b, i - 2) === 'down'; },
  },
  {
    id: 'crows', name: 'Three Black Crows', short: '3B', kind: 'bear', n: 3, before: 'up', bars: mirror(SOLDIERS),
    look: 'Three red candles in a row, each opening inside the previous body and closing lower, with small lower wicks.',
    means: 'Steady selling over three candles — often the start of a downtrend.',
    confirm: 'Closes near the lows of each candle show sellers stayed in control.',
    mistake: 'Selling after a long fall, when the move may already be exhausted.',
    detect: (b, i) => { const a = b[i - 2], m = b[i - 1], z = b[i]; if (!a) return false; const ok = (p: Bar, x: Bar) => red(x) && x.c < p.c && x.o <= p.o && x.o >= p.c && loW(x) <= body(x) * 0.35; return red(a) && ok(a, m) && ok(m, z) && body(a) >= avgBody(b, i - 2) * 0.6 && trend(b, i - 2) === 'up'; },
  },
];

/** a lesson scene: a trend, the pattern, then the move that followed; `at` is the index of the pattern's first candle */
export function scene(p: Pattern): { bars: Bar[]; at: number } {
  const P = 100, u = 1.6, out: Bar[] = []; let px = P + (p.before === 'down' ? 1 : -1) * 9 * u;
  let seed = 7; const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  const push = (o: number, h: number, l: number, c: number) => out.push({ t: out.length, o, h, l, c, v: 1 });
  // trend into the pattern: 9 candles moving toward P
  for (let k = 0; k < 9; k++) {
    const step = (P - px) / (9 - k), c = px + step + (rnd() - 0.5) * u * 0.5, o = px;
    push(o, Math.max(o, c) + rnd() * u * 0.35, Math.min(o, c) - rnd() * u * 0.35, c); px = c;
  }
  const base = px, at = out.length;
  for (const [o, h, l, c] of p.bars) push(base + o * u, base + h * u, base + l * u, base + c * u);
  // what came after: a move in the pattern's direction (neutral Doji: the reversal it warned about)
  let last = out[out.length - 1].c; const dir = p.kind === 'bull' ? 1 : -1;
  for (let k = 0; k < 7; k++) {
    const o = last, c = o + dir * u * (0.55 + rnd() * 0.5) - dir * (k === 3 ? u * 0.7 : 0);
    push(o, Math.max(o, c) + rnd() * u * 0.3, Math.min(o, c) - rnd() * u * 0.3, c); last = c;
  }
  return { bars: out, at };
}

/** what the candle after the pattern did: bullish patterns need a close above the pattern's high,
 *  bearish ones a close below its low (three-candle patterns carry their own confirmation) */
export type Verdict = 'yes' | 'no' | 'wait';
export function verdict(b: Bar[], i: number, p: Pattern): Verdict {
  if (p.n === 3 && p.kind !== 'neutral') return 'yes';
  const nx = b[i + 1]; if (!nx) return 'wait';
  let hi = -Infinity, lo = Infinity; for (let k = i - p.n + 1; k <= i; k++) { hi = Math.max(hi, b[k].h); lo = Math.min(lo, b[k].l); }
  if (p.kind === 'bull') return nx.c > hi ? 'yes' : 'no';
  if (p.kind === 'bear') return nx.c < lo ? 'yes' : 'no';
  return nx.c > hi || nx.c < lo ? 'yes' : 'no';
}
/** every pattern found in the candles, for the chart indicator */
export function findPatterns(b: Bar[], only = 0): { i: number; p: Pattern }[] {
  const res: { i: number; p: Pattern }[] = [];
  const list = only > 0 ? [PATTERNS[only - 1]].filter(Boolean) : PATTERNS;
  for (let i = 6; i < b.length; i++) for (const p of list) if (p.detect(b, i)) { res.push({ i, p }); if (!only) break; }
  return res;
}

// ---------- the Learn page: topics ----------
export const TOPICS: { id: string; name: string; desc: string; ready: boolean }[] = [
  { id: 'candles', name: 'Candlestick patterns', desc: 'Read what buyers and sellers did in each candle — 15 classic patterns', ready: true },
  { id: 'sr', name: 'Support & resistance', desc: 'Where price tends to stop, bounce and break', ready: false },
  { id: 'trend', name: 'Trends & trendlines', desc: 'Higher highs, lower lows and how to draw a trendline', ready: false },
  { id: 'ind', name: 'Indicators', desc: 'What each indicator measures and how traders use it', ready: false },
  { id: 'fib', name: 'Fibonacci', desc: 'Retracements and extensions, and where they work', ready: false },
  { id: 'chartpat', name: 'Chart patterns', desc: 'Head & shoulders, triangles, flags, double tops and bottoms', ready: false },
  { id: 'elliott', name: 'Elliott waves', desc: 'The five-wave impulse and the three-wave correction', ready: false },
  { id: 'time', name: 'Time analysis', desc: 'Cycles, sessions and timing a move', ready: false },
  { id: 'risk', name: 'Risk management', desc: 'Position size, stop-loss and risk-to-reward', ready: false },
];
export const KIND_TXT: Record<Kind, string> = { bull: 'Bullish reversal', bear: 'Bearish reversal', neutral: 'Indecision' };
export const CANDLE_INTRO = 'Each candle shows four prices for its time period: open, high, low and close. The thick part (the body) runs from the open to the close — green when the close is higher, red when it is lower. The thin lines (the wicks) show how far the price went beyond the body. Patterns are small stories of who won the fight during those candles.';
export const LESSON_NOTE = 'On the chart, ✓ means the next candle confirmed the pattern and ✗ means it did not — an unconfirmed pattern is a warning that failed, so the old move simply continued. No pattern works every time. Use them together with the trend, support and resistance, and volume — and always with a plan for when you are wrong.';

// ---------- drawing a scene on a canvas ----------
export interface SceneOpts { upto: number; hl: boolean; arrow: boolean; dark: boolean }
export function drawScene(cv: HTMLCanvasElement, p: Pattern, sc: { bars: Bar[]; at: number }, o: SceneOpts) {
  const dpr = Math.min(3, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const ctx = cv.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  const b = sc.bars, n = b.length; let lo = Infinity, hi = -Infinity; for (const x of b) { lo = Math.min(lo, x.l); hi = Math.max(hi, x.h); }
  const pad = (hi - lo) * 0.14, top = 18, bot = H - 14, Y = (v: number) => top + (hi + pad - v) / (hi - lo + 2 * pad) * (bot - top);
  const sp = W / (n + 1), X = (i: number) => sp * (i + 1), bw = Math.max(3, sp * 0.62);
  const up = '#0a9f77', dn = '#e5384c', ink = o.dark ? '#e8eaf0' : '#12141a';
  if (o.hl && o.upto >= sc.at + p.n - 1) {
    const x0 = X(sc.at) - sp * 0.55, x1 = X(sc.at + p.n - 1) + sp * 0.55;
    let l2 = Infinity, h2 = -Infinity; for (let k = sc.at; k < sc.at + p.n; k++) { l2 = Math.min(l2, b[k].l); h2 = Math.max(h2, b[k].h); }
    ctx.fillStyle = 'rgba(91,75,255,.14)'; ctx.strokeStyle = 'rgba(91,75,255,.7)'; ctx.lineWidth = 1.2;
    const y0 = Y(h2) - 8, y1 = Y(l2) + 8; ctx.beginPath(); (ctx as any).roundRect ? (ctx as any).roundRect(x0, y0, x1 - x0, y1 - y0, 8) : ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#5b4bff'; ctx.font = '600 11px Manrope, system-ui, sans-serif'; ctx.textAlign = 'center';
    const ly = p.before === 'down' ? y1 + 13 : y0 - 5; ctx.fillText(p.name, (x0 + x1) / 2, Math.min(H - 3, Math.max(11, ly)));
  }
  for (let i = 0; i <= Math.min(o.upto, n - 1); i++) {
    const x = b[i], c = x.c >= x.o ? up : dn, cx = X(i), inPat = i >= sc.at && i < sc.at + p.n;
    ctx.globalAlpha = o.hl && !inPat && o.upto >= sc.at + p.n - 1 ? 0.45 : 1;
    ctx.strokeStyle = c; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(cx, Y(x.h)); ctx.lineTo(cx, Y(x.l)); ctx.stroke();
    const yt = Y(Math.max(x.o, x.c)), yb = Y(Math.min(x.o, x.c)); ctx.fillStyle = c; ctx.fillRect(cx - bw / 2, yt, bw, Math.max(1.2, yb - yt));
  }
  ctx.globalAlpha = 1;
  if (o.arrow && o.upto >= n - 1) {
    const s = b[sc.at + p.n - 1], e = b[n - 1], x0 = X(sc.at + p.n) , x1 = X(n - 1), y0 = Y(s.c), y1 = Y(e.c);
    ctx.strokeStyle = p.kind === 'bull' ? up : dn; ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.setLineDash([]);
    const a = Math.atan2(y1 - y0, x1 - x0); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1 - 9 * Math.cos(a - 0.45), y1 - 9 * Math.sin(a - 0.45)); ctx.lineTo(x1 - 9 * Math.cos(a + 0.45), y1 - 9 * Math.sin(a + 0.45)); ctx.closePath(); ctx.fill();
  }
  void ink;
}
