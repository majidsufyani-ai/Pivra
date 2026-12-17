// Pivra Script: a small, readable language for user indicators.
//
//   fast = EMA(20)
//   line fast color blue
//   when fast crosses above EMA(50):
//       mark buy
//
// Everything is computed over the whole candle series at once (one array per value).
import type { Bar } from './engine';

export class PSError extends Error { constructor(public line: number, msg: string) { super(msg); } }

// ---------------- lexer ----------------
type Tok = { t: 'num' | 'id' | 'str' | 'op' | 'nl' | 'indent' | 'dedent' | 'eof'; v: string; line: number };
function lex(src: string): Tok[] {
  const out: Tok[] = [], stack = [0];
  const lines = src.replace(/\r/g, '').split('\n');
  lines.forEach((raw, li) => {
    const ln = li + 1;
    let s = raw.replace(/\t/g, '    ');
    const cm = s.search(/(#(?=\s|$)|\/\/)(?=(?:[^"]*"[^"]*")*[^"]*$)/); if (cm >= 0) s = s.slice(0, cm);
    if (!s.trim()) return;
    const ind = s.length - s.trimStart().length;
    if (ind > stack[stack.length - 1]) { stack.push(ind); out.push({ t: 'indent', v: '', line: ln }); }
    while (ind < stack[stack.length - 1]) { stack.pop(); out.push({ t: 'dedent', v: '', line: ln }); }
    if (ind !== stack[stack.length - 1]) throw new PSError(ln, 'The spaces at the start of this line don\'t match the lines above.');
    let i = ind;
    while (i < s.length) {
      const c = s[i];
      if (c === ' ') { i++; continue; }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[i + 1] ?? ''))) { const m = /^[0-9]*\.?[0-9]+/.exec(s.slice(i))!; out.push({ t: 'num', v: m[0], line: ln }); i += m[0].length; continue; }
      if (/[A-Za-z_]/.test(c)) { const m = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(s.slice(i))!; out.push({ t: 'id', v: m[0], line: ln }); i += m[0].length; continue; }
      if (c === '"' || c === "'") { const e = s.indexOf(c, i + 1); if (e < 0) throw new PSError(ln, 'A text in quotes is not closed. Add the closing quote.'); out.push({ t: 'str', v: s.slice(i + 1, e), line: ln }); i = e + 1; continue; }
      if (c === '#' && /^#[0-9a-fA-F]{3,8}/.test(s.slice(i))) { const m = /^#[0-9a-fA-F]{3,8}/.exec(s.slice(i))!; out.push({ t: 'id', v: m[0], line: ln }); i += m[0].length; continue; }
      const two = s.slice(i, i + 2);
      if (['>=', '<=', '==', '!='].includes(two)) { out.push({ t: 'op', v: two, line: ln }); i += 2; continue; }
      if ('+-*/()[],:=<>'.includes(c)) { out.push({ t: 'op', v: c, line: ln }); i++; continue; }
      throw new PSError(ln, `I don't understand the character "${c}".`);
    }
    out.push({ t: 'nl', v: '', line: ln });
  });
  while (stack.length > 1) { stack.pop(); out.push({ t: 'dedent', v: '', line: lines.length }); }
  out.push({ t: 'eof', v: '', line: lines.length });
  return out;
}

// ---------------- syntax tree ----------------
type Ex =
  | { k: 'num'; v: number; line: number }
  | { k: 'var'; name: string; line: number }
  | { k: 'call'; name: string; args: Ex[]; line: number }
  | { k: 'bin'; op: string; a: Ex; b: Ex; line: number }
  | { k: 'not'; a: Ex; line: number }
  | { k: 'neg'; a: Ex; line: number }
  | { k: 'ago'; a: Ex; n: number; line: number };
type Opts = { color?: string; width?: number; name?: string; text?: string };
type St =
  | { k: 'set'; name: string; e: Ex; line: number }
  | { k: 'line' | 'bars'; e: Ex; o: Opts; line: number }
  | { k: 'level'; v: number; o: Opts; line: number }
  | { k: 'pane'; below: boolean; line: number }
  | { k: 'when'; cond: Ex; body: St[]; line: number }
  | { k: 'mark'; buy: boolean; o: Opts; line: number }
  | { k: 'candles'; color: string; line: number };

export const COLORS: Record<string, string> = {
  blue: '#2962ff', red: '#f23645', green: '#089981', orange: '#ff9800', purple: '#7e57c2', yellow: '#fdd835',
  teal: '#00bcd4', pink: '#e91e63', white: '#ffffff', gray: '#787b86', grey: '#787b86', black: '#131722', violet: '#5b4bff',
};
const KEYWORDS = new Set(['when', 'and', 'or', 'not', 'crosses', 'above', 'below', 'line', 'bars', 'level', 'mark', 'buy', 'sell', 'color', 'candles', 'width', 'name', 'text', 'pane', 'overlay']);

function parse(toks: Tok[]): St[] {
  let p = 0;
  const peek = () => toks[p], next = () => toks[p++];
  const isId = (v: string) => peek().t === 'id' && peek().v.toLowerCase() === v;
  const isOp = (v: string) => peek().t === 'op' && peek().v === v;
  const want = (v: string, msg: string) => { if (isOp(v) || isId(v)) return next(); throw new PSError(peek().line, msg); };
  const endLine = () => { if (peek().t === 'nl') { next(); return; } if (peek().t === 'eof' || peek().t === 'dedent') return; throw new PSError(peek().line, `Something extra at the end of the line: "${peek().v}".`); };

  function color(line: number): string {
    const t = next(); const v = t.v.toLowerCase();
    if (t.t === 'id' && v.startsWith('#')) return t.v;
    if (t.t === 'id' && COLORS[v]) return COLORS[v];
    throw new PSError(line, `"${t.v || 'end of line'}" is not a colour. Try blue, red, green, orange, purple, yellow, teal, pink, white, gray or #hex.`);
  }
  function opts(line: number, allowText = false): Opts {
    const o: Opts = {};
    for (;;) {
      if (isId('color')) { next(); o.color = color(line); }
      else if (isId('width')) { next(); const t = next(); if (t.t !== 'num') throw new PSError(line, 'Write a number after width, like width 2.'); o.width = Math.max(0.5, Math.min(6, +t.v)); }
      else if (isId('name')) { next(); const t = next(); if (t.t !== 'str') throw new PSError(line, 'Write the name in quotes, like name "Fast".'); o.name = t.v; }
      else if (allowText && isId('text')) { next(); const t = next(); if (t.t !== 'str') throw new PSError(line, 'Write the text in quotes, like text "Buy".'); o.text = t.v; }
      else return o;
    }
  }
  // expressions, lowest to highest precedence
  function orE(): Ex { let a = andE(); while (isId('or')) { const l = next().line; a = { k: 'bin', op: 'or', a, b: andE(), line: l }; } return a; }
  function andE(): Ex { let a = notE(); while (isId('and')) { const l = next().line; a = { k: 'bin', op: 'and', a, b: notE(), line: l }; } return a; }
  function notE(): Ex { if (isId('not')) { const l = next().line; return { k: 'not', a: notE(), line: l }; } return cmpE(); }
  function cmpE(): Ex {
    const a = addE();
    if (isId('crosses')) {
      const l = next().line;
      if (isId('above')) { next(); return { k: 'bin', op: 'xup', a, b: addE(), line: l }; }
      if (isId('below')) { next(); return { k: 'bin', op: 'xdn', a, b: addE(), line: l }; }
      throw new PSError(l, 'After "crosses" write "above" or "below".');
    }
    if (isId('above')) { const l = next().line; return { k: 'bin', op: '>', a, b: addE(), line: l }; }
    if (isId('below')) { const l = next().line; return { k: 'bin', op: '<', a, b: addE(), line: l }; }
    for (const op of ['>', '<', '>=', '<=', '==', '!=']) if (isOp(op)) { const l = next().line; return { k: 'bin', op, a, b: addE(), line: l }; }
    return a;
  }
  function addE(): Ex { let a = mulE(); while (isOp('+') || isOp('-')) { const t = next(); a = { k: 'bin', op: t.v, a, b: mulE(), line: t.line }; } return a; }
  function mulE(): Ex { let a = unE(); while (isOp('*') || isOp('/')) { const t = next(); a = { k: 'bin', op: t.v, a, b: unE(), line: t.line }; } return a; }
  function unE(): Ex { if (isOp('-')) { const l = next().line; return { k: 'neg', a: unE(), line: l }; } return postE(); }
  function postE(): Ex {
    let a = prim();
    while (isOp('[')) {
      const l = next().line, t = next();
      if (t.t !== 'num' || !Number.isInteger(+t.v)) throw new PSError(l, 'Inside [ ] write how many candles back, like close[1].');
      want(']', 'Close the [ with ].');
      a = { k: 'ago', a, n: +t.v, line: l };
    }
    return a;
  }
  function prim(): Ex {
    const t = next();
    if (t.t === 'num') return { k: 'num', v: +t.v, line: t.line };
    if (t.t === 'op' && t.v === '(') { const e = orE(); want(')', 'A "(" is not closed. Add ")".'); return e; }
    if (t.t === 'id') {
      if (KEYWORDS.has(t.v.toLowerCase())) throw new PSError(t.line, `"${t.v}" can't be used here.`);
      if (isOp('(')) {
        next(); const args: Ex[] = [];
        if (!isOp(')')) { args.push(orE()); while (isOp(',')) { next(); args.push(orE()); } }
        want(')', `Close ${t.v}( with ")".`);
        return { k: 'call', name: t.v.toUpperCase(), args, line: t.line };
      }
      return { k: 'var', name: t.v, line: t.line };
    }
    throw new PSError(t.line, t.t === 'nl' || t.t === 'eof' ? 'The line ends too early. Something is missing.' : `I didn't expect "${t.v}" here.`);
  }

  function action(): St {
    const t = peek(), l = t.line;
    if (isId('mark')) {
      next();
      if (isId('buy') || isId('sell')) { const buy = next().v.toLowerCase() === 'buy'; return { k: 'mark', buy, o: opts(l, true), line: l }; }
      throw new PSError(l, 'Write "mark buy" or "mark sell".');
    }
    if (isId('color') && toks[p + 1]?.v.toLowerCase() === 'candles') { next(); next(); return { k: 'candles', color: color(l), line: l }; }
    throw new PSError(l, 'Inside "when" use "mark buy", "mark sell" or "color candles <colour>".');
  }
  function stmt(): St {
    const t = peek(), l = t.line;
    if (t.t !== 'id') throw new PSError(l, `A line can't start with "${t.v}".`);
    const w = t.v.toLowerCase();
    if (w === 'pane') { next(); const b = isId('below'); if (!b && !isId('overlay')) throw new PSError(l, 'Write "pane below" for its own window, or "pane overlay" for on the price.'); next(); endLine(); return { k: 'pane', below: b, line: l }; }
    if (w === 'line' || w === 'bars') { next(); const e = orE(); const s: St = { k: w, e, o: opts(l), line: l }; endLine(); return s; }
    if (w === 'level') { next(); const neg = isOp('-') ? (next(), -1) : 1; const n = next(); if (n.t !== 'num') throw new PSError(l, 'Write a number after level, like level 70.'); const s: St = { k: 'level', v: neg * +n.v, o: opts(l), line: l }; endLine(); return s; }
    if (w === 'when') {
      next(); const cond = orE(); want(':', 'Put ":" at the end of the "when" line.');
      let body: St[];
      if (peek().t === 'nl') { next(); if (peek().t !== 'indent') throw new PSError(peek().line, 'Indent the lines under "when" with spaces.'); next(); body = []; while (peek().t !== 'dedent' && peek().t !== 'eof') { body.push(action()); endLine(); } if (peek().t === 'dedent') next(); }
      else { body = [action()]; endLine(); }
      return { k: 'when', cond, body, line: l };
    }
    if (w === 'mark' || w === 'color') throw new PSError(l, `"${t.v}" must be inside a "when" line.`);
    if (toks[p + 1]?.t === 'op' && toks[p + 1].v === '=') {
      if (KEYWORDS.has(w)) throw new PSError(l, `"${t.v}" is a reserved word. Pick another name.`);
      next(); next(); const s: St = { k: 'set', name: t.v, e: orE(), line: l }; endLine(); return s;
    }
    throw new PSError(l, `I don't know "${t.v}". A line starts with a name = …, line, bars, level, when or pane.`);
  }
  const out: St[] = [];
  while (peek().t !== 'eof') { if (peek().t === 'nl') { next(); continue; } if (peek().t === 'indent') throw new PSError(peek().line, 'This line has extra spaces at the start.'); if (peek().t === 'dedent') { next(); continue; } out.push(stmt()); }
  return out;
}

// ---------------- math on series ----------------
type S = Float64Array;
const nan = (n: number) => new Float64Array(n).fill(NaN);
function smaS(s: S, len: number) { const n = s.length, o = nan(n); let sum = 0, c = 0; for (let i = 0; i < n; i++) { const v = s[i]; if (isNaN(v)) { sum = 0; c = 0; continue; } sum += v; c++; if (c > len) { sum -= s[i - len]; c = len; } if (c === len) o[i] = sum / len; } return o; }
function emaS(s: S, len: number) { const n = s.length, o = nan(n), k = 2 / (len + 1); let prev = NaN, seed = 0, c = 0; for (let i = 0; i < n; i++) { const v = s[i]; if (isNaN(v)) continue; if (isNaN(prev)) { seed += v; c++; if (c === len) { prev = seed / len; o[i] = prev; } continue; } prev = v * k + prev * (1 - k); o[i] = prev; } return o; }
function rmaS(s: S, len: number) { const n = s.length, o = nan(n); let prev = NaN, seed = 0, c = 0; for (let i = 0; i < n; i++) { const v = s[i]; if (isNaN(v)) continue; if (isNaN(prev)) { seed += v; c++; if (c === len) { prev = seed / len; o[i] = prev; } continue; } prev = (prev * (len - 1) + v) / len; o[i] = prev; } return o; }
function wmaS(s: S, len: number) { const n = s.length, o = nan(n), d = len * (len + 1) / 2; for (let i = len - 1; i < n; i++) { let t = 0, ok = true; for (let j = 0; j < len; j++) { const v = s[i - j]; if (isNaN(v)) { ok = false; break; } t += v * (len - j); } if (ok) o[i] = t / d; } return o; }
function stdevS(s: S, len: number) { const m = smaS(s, len), o = nan(s.length); for (let i = len - 1; i < s.length; i++) { if (isNaN(m[i])) continue; let t = 0; for (let j = 0; j < len; j++) t += (s[i - j] - m[i]) ** 2; o[i] = Math.sqrt(t / len); } return o; }
function hiS(s: S, len: number) { const o = nan(s.length); for (let i = len - 1; i < s.length; i++) { let m = -Infinity; for (let j = 0; j < len; j++) m = Math.max(m, s[i - j]); o[i] = m; } return o; }
function loS(s: S, len: number) { const o = nan(s.length); for (let i = len - 1; i < s.length; i++) { let m = Infinity; for (let j = 0; j < len; j++) m = Math.min(m, s[i - j]); o[i] = m; } return o; }
function rsiS(s: S, len: number) { const n = s.length, up = nan(n), dn = nan(n); for (let i = 1; i < n; i++) { const d = s[i] - s[i - 1]; up[i] = Math.max(d, 0); dn[i] = Math.max(-d, 0); } const u = rmaS(up, len), d = rmaS(dn, len), o = nan(n); for (let i = 0; i < n; i++) if (!isNaN(u[i]) && !isNaN(d[i])) o[i] = d[i] === 0 ? 100 : 100 - 100 / (1 + u[i] / d[i]); return o; }
const map2 = (a: S, b: S, f: (x: number, y: number) => number) => { const o = new Float64Array(a.length); for (let i = 0; i < a.length; i++) o[i] = f(a[i], b[i]); return o; };
const map1 = (a: S, f: (x: number) => number) => { const o = new Float64Array(a.length); for (let i = 0; i < a.length; i++) o[i] = f(a[i]); return o; };

/** functions the language knows: name → [shortest call, help] */
export const FUNCS: Record<string, string> = {
  EMA: 'EMA(20) or EMA(close, 20) — exponential moving average', SMA: 'SMA(20) — simple moving average', WMA: 'WMA(20) — weighted moving average',
  RSI: 'RSI(14) — relative strength, 0 to 100', MACD: 'MACD(12, 26, 9) — MACD line', SIGNAL: 'SIGNAL(12, 26, 9) — MACD signal line', HIST: 'HIST(12, 26, 9) — MACD histogram',
  ATR: 'ATR(14) — average true range', VWAP: 'VWAP() — volume-weighted price, resets each day', BB_UPPER: 'BB_UPPER(20, 2) — upper Bollinger band',
  BB_MID: 'BB_MID(20) — middle Bollinger band', BB_LOWER: 'BB_LOWER(20, 2) — lower Bollinger band', HIGHEST: 'HIGHEST(high, 20) — highest value of the last candles',
  LOWEST: 'LOWEST(low, 20) — lowest value of the last candles', STOCH: 'STOCH(14) — stochastic %K, 0 to 100', CHANGE: 'CHANGE(close, 1) — difference from candles ago',
  ABS: 'ABS(x) — without minus sign', MAX: 'MAX(a, b) — the bigger value', MIN: 'MIN(a, b) — the smaller value', AVG: 'AVG(a, b) — average of the values',
};
export const SOURCES = ['close', 'open', 'high', 'low', 'volume', 'price', 'hl2', 'hlc3'];

export interface PSOut {
  plots: { name: string; v: S; color: string; width: number; bars: boolean }[];
  levels: { v: number; color: string }[];
  marks: { i: number; buy: boolean; color: string; text?: string }[];
  candles: Map<number, string>;
  pane: boolean | null;
}
export interface PSProgram { stmts: St[]; plotNames: string[]; plotColors: string[]; pane: boolean | null; levels: number[]; osc: boolean }

const DEF_COLS = ['#2962ff', '#ff9800', '#e91e63', '#00bcd4', '#7e57c2', '#089981', '#f23645', '#fdd835'];
/** parse and check a script; throws PSError with a line number */
export function compile(src: string): PSProgram {
  const stmts = parse(lex(src));
  const names: string[] = [], cols: string[] = [], levels: number[] = []; let pane: boolean | null = null;
  const vars = new Set<string>(), oscVars = new Set<string>(); let osc = false;
  const OSC = new Set(['RSI', 'MACD', 'SIGNAL', 'HIST', 'ATR', 'STOCH', 'CHANGE']);
  const isOsc = (e: Ex): boolean => e.k === 'call' ? OSC.has(e.name) || e.args.some(isOsc) : e.k === 'var' ? e.name.toLowerCase() === 'volume' || oscVars.has(e.name) : e.k === 'bin' ? isOsc(e.a) || isOsc(e.b) : e.k === 'num' ? false : isOsc(e.a);
  const check = (e: Ex): void => {
    if (e.k === 'var') { const v = e.name.toLowerCase(); if (!SOURCES.includes(v) && !vars.has(e.name)) throw new PSError(e.line, `"${e.name}" is not defined. Define it first, like ${e.name} = EMA(20), or use close, open, high, low, volume.`); }
    else if (e.k === 'call') { if (!FUNCS[e.name]) throw new PSError(e.line, `I don't know the function ${e.name}. Known: ${Object.keys(FUNCS).join(', ')}.`); e.args.forEach(check); }
    else if (e.k === 'bin') { check(e.a); check(e.b); }
    else if (e.k === 'not' || e.k === 'neg' || e.k === 'ago') check(e.a);
  };
  const walk = (list: St[]) => {
    for (const s of list) {
      if (s.k === 'set') { check(s.e); vars.add(s.name); if (isOsc(s.e)) oscVars.add(s.name); }
      else if (s.k === 'line' || s.k === 'bars') { check(s.e); if (isOsc(s.e)) osc = true; names.push(s.o.name ?? exName(s.e)); cols.push(s.o.color ?? DEF_COLS[cols.length % DEF_COLS.length]); }
      else if (s.k === 'level') levels.push(s.v);
      else if (s.k === 'pane') pane = s.below;
      else if (s.k === 'when') { check(s.cond); walk(s.body); }
    }
  };
  walk(stmts);
  if (!names.length && !stmts.some(s => s.k === 'when')) throw new PSError(1, 'Nothing to draw yet. Add a "line …" or a "when …:" line.');
  return { stmts, plotNames: names, plotColors: cols, pane, levels, osc };
}
function exName(e: Ex): string {
  if (e.k === 'var') return e.name;
  if (e.k === 'num') return String(e.v);
  if (e.k === 'call') return e.name + (e.args.length ? ' ' + e.args.map(exName).join(' ') : '');
  return 'Value';
}

/** run a compiled script over candles */
export function run(prog: PSProgram, bars: Bar[], cols?: string[]): PSOut {
  const n = bars.length;
  const src: Record<string, S> = {};
  const get = (k: string) => {
    if (src[k]) return src[k];
    const o = new Float64Array(n);
    for (let i = 0; i < n; i++) { const b = bars[i]; o[i] = k === 'open' ? b.o : k === 'high' ? b.h : k === 'low' ? b.l : k === 'volume' ? b.v : k === 'hl2' ? (b.h + b.l) / 2 : k === 'hlc3' ? (b.h + b.l + b.c) / 3 : b.c; }
    return (src[k] = o);
  };
  const vars = new Map<string, S>();
  const full = (v: number) => new Float64Array(n).fill(v);
  const num = (e: Ex, at: number, name: string): number => {
    if (e.k === 'num') return e.v;
    if (e.k === 'neg' && e.a.k === 'num') return -e.a.v;
    throw new PSError(e.line, `${name}: argument ${at + 1} must be a plain number, like 20.`);
  };
  const len = (e: Ex, at: number, name: string) => { const v = Math.round(num(e, at, name)); if (v < 1 || v > 2000) throw new PSError(e.line, `${name}: the length must be between 1 and 2000.`); return v; };
  // f(len) or f(source, len)
  const srcLen = (a: Ex[], name: string, def: number): [S, number] => a.length >= 2 ? [ev(a[0]), len(a[1], 1, name)] : [get('close'), a.length ? len(a[0], 0, name) : def];

  function call(e: Extract<Ex, { k: 'call' }>): S {
    const a = e.args, N = e.name;
    switch (N) {
      case 'EMA': { const [s, l] = srcLen(a, N, 20); return emaS(s, l); }
      case 'SMA': { const [s, l] = srcLen(a, N, 20); return smaS(s, l); }
      case 'WMA': { const [s, l] = srcLen(a, N, 20); return wmaS(s, l); }
      case 'RSI': { const [s, l] = srcLen(a, N, 14); return rsiS(s, l); }
      case 'MACD': case 'SIGNAL': case 'HIST': {
        const f = a[0] ? len(a[0], 0, N) : 12, sl = a[1] ? len(a[1], 1, N) : 26, sg = a[2] ? len(a[2], 2, N) : 9, c = get('close');
        const m = map2(emaS(c, f), emaS(c, sl), (x, y) => x - y); if (N === 'MACD') return m;
        const s = emaS(m, sg); return N === 'SIGNAL' ? s : map2(m, s, (x, y) => x - y);
      }
      case 'ATR': { const l = a[0] ? len(a[0], 0, N) : 14, tr = new Float64Array(n); for (let i = 0; i < n; i++) { const b = bars[i], pc = i ? bars[i - 1].c : b.c; tr[i] = Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc)); } return rmaS(tr, l); }
      case 'VWAP': { const o = new Float64Array(n); let pv = 0, vv = 0, day = -1; for (let i = 0; i < n; i++) { const b = bars[i], d = Math.floor(b.t / 864e5); if (d !== day) { day = d; pv = 0; vv = 0; } const tp = (b.h + b.l + b.c) / 3; pv += tp * b.v; vv += b.v; o[i] = vv ? pv / vv : tp; } return o; }
      case 'BB_UPPER': case 'BB_LOWER': case 'BB_MID': {
        const l = a[0] ? len(a[0], 0, N) : 20, k = a[1] ? num(a[1], 1, N) : 2, c = get('close'), m = smaS(c, l);
        if (N === 'BB_MID') return m; const sd = stdevS(c, l); return map2(m, sd, (x, y) => N === 'BB_UPPER' ? x + k * y : x - k * y);
      }
      case 'HIGHEST': { const [s, l] = a.length >= 2 ? [ev(a[0]), len(a[1], 1, N)] : [get('high'), a[0] ? len(a[0], 0, N) : 20]; return hiS(s, l); }
      case 'LOWEST': { const [s, l] = a.length >= 2 ? [ev(a[0]), len(a[1], 1, N)] : [get('low'), a[0] ? len(a[0], 0, N) : 20]; return loS(s, l); }
      case 'STOCH': { const l = a[0] ? len(a[0], 0, N) : 14, h = hiS(get('high'), l), lo = loS(get('low'), l), c = get('close'), o = nan(n); for (let i = 0; i < n; i++) if (!isNaN(h[i])) o[i] = h[i] === lo[i] ? 50 : (c[i] - lo[i]) / (h[i] - lo[i]) * 100; return o; }
      case 'CHANGE': { const s = a[0] ? ev(a[0]) : get('close'), k = a[1] ? len(a[1], 1, N) : 1, o = nan(n); for (let i = k; i < n; i++) o[i] = s[i] - s[i - k]; return o; }
      case 'ABS': if (a.length !== 1) throw new PSError(e.line, 'ABS needs one value, like ABS(CHANGE(close)).'); return map1(ev(a[0]), Math.abs);
      case 'MAX': case 'MIN': case 'AVG': {
        if (a.length < 2) throw new PSError(e.line, `${N} needs at least two values, like ${N}(open, close).`);
        const vs = a.map(ev), o = new Float64Array(n);
        for (let i = 0; i < n; i++) { let r = N === 'MAX' ? -Infinity : N === 'MIN' ? Infinity : 0; for (const s of vs) r = N === 'MAX' ? Math.max(r, s[i]) : N === 'MIN' ? Math.min(r, s[i]) : r + s[i]; o[i] = N === 'AVG' ? r / vs.length : r; }
        return o;
      }
    }
    throw new PSError(e.line, `I don't know the function ${N}.`);
  }
  function ev(e: Ex): S {
    switch (e.k) {
      case 'num': return full(e.v);
      case 'var': { const v = vars.get(e.name); if (v) return v; const k = e.name.toLowerCase(); if (SOURCES.includes(k)) return get(k === 'price' ? 'close' : k); throw new PSError(e.line, `"${e.name}" is not defined.`); }
      case 'call': return call(e);
      case 'neg': return map1(ev(e.a), x => -x);
      case 'not': return map1(ev(e.a), x => isNaN(x) ? NaN : x ? 0 : 1);
      case 'ago': { const s = ev(e.a), o = nan(n); for (let i = e.n; i < n; i++) o[i] = s[i - e.n]; return o; }
      case 'bin': {
        const a = ev(e.a), b = ev(e.b);
        switch (e.op) {
          case '+': return map2(a, b, (x, y) => x + y);
          case '-': return map2(a, b, (x, y) => x - y);
          case '*': return map2(a, b, (x, y) => x * y);
          case '/': return map2(a, b, (x, y) => y === 0 ? NaN : x / y);
          case '>': return map2(a, b, (x, y) => isNaN(x) || isNaN(y) ? NaN : +(x > y));
          case '<': return map2(a, b, (x, y) => isNaN(x) || isNaN(y) ? NaN : +(x < y));
          case '>=': return map2(a, b, (x, y) => isNaN(x) || isNaN(y) ? NaN : +(x >= y));
          case '<=': return map2(a, b, (x, y) => isNaN(x) || isNaN(y) ? NaN : +(x <= y));
          case '==': return map2(a, b, (x, y) => isNaN(x) || isNaN(y) ? NaN : +(x === y));
          case '!=': return map2(a, b, (x, y) => isNaN(x) || isNaN(y) ? NaN : +(x !== y));
          case 'and': return map2(a, b, (x, y) => isNaN(x) || isNaN(y) ? NaN : +(!!x && !!y));
          case 'or': return map2(a, b, (x, y) => isNaN(x) && isNaN(y) ? NaN : +(!!x || !!y));
          case 'xup': case 'xdn': { const o = nan(n); for (let i = 1; i < n; i++) { const p0 = a[i - 1] - b[i - 1], p1 = a[i] - b[i]; if (isNaN(p0) || isNaN(p1)) continue; o[i] = e.op === 'xup' ? +(p0 <= 0 && p1 > 0) : +(p0 >= 0 && p1 < 0); } return o; }
        }
      }
    }
    throw new PSError(1, 'Something went wrong.');
  }

  const out: PSOut = { plots: [], levels: [], marks: [], candles: new Map(), pane: prog.pane };
  let pi = 0;
  const exec = (list: St[], mask?: S) => {
    for (const s of list) {
      if (s.k === 'set') vars.set(s.name, ev(s.e));
      else if (s.k === 'line' || s.k === 'bars') { const c = cols?.[pi] ?? prog.plotColors[pi]; out.plots.push({ name: prog.plotNames[pi], v: ev(s.e), color: c, width: s.o.width ?? (s.k === 'bars' ? 1 : 1.5), bars: s.k === 'bars' }); pi++; }
      else if (s.k === 'level') out.levels.push({ v: s.v, color: s.o.color ?? '#787b86' });
      else if (s.k === 'when') { const m = ev(s.cond); exec(s.body, m); }
      else if (s.k === 'mark' && mask) { for (let i = 0; i < n; i++) if (mask[i] && !isNaN(mask[i])) out.marks.push({ i, buy: s.buy, color: s.o.color ?? (s.buy ? '#089981' : '#f23645'), text: s.o.text }); }
      else if (s.k === 'candles' && mask) { for (let i = 0; i < n; i++) if (mask[i] && !isNaN(mask[i])) out.candles.set(i, s.color); }
    }
  };
  exec(prog.stmts);
  return out;
}

/** decide whether plots belong on the price chart or in their own window, from their size next to price */
export function guessPane(prog: PSProgram, out: PSOut, bars: Bar[]): boolean {
  if (prog.pane != null) return prog.pane;
  if (!out.plots.length) return false;
  if (prog.osc || out.plots.some(p => p.bars)) return true;
  let lo = Infinity, hi = -Infinity; for (const b of bars) { if (b.l < lo) lo = b.l; if (b.h > hi) hi = b.h; }
  return out.plots.some(p => { const v = [...p.v].filter(x => !isNaN(x)).sort((a, b) => a - b); if (!v.length) return false; const m = v[v.length >> 1]; return m < lo * 0.8 || m > hi * 1.25; });
}

export const EXAMPLE = `# My first indicator
fast = EMA(20)
slow = EMA(50)

line fast color blue
line slow color orange

when fast crosses above slow:
    mark buy
when fast crosses below slow:
    mark sell
`;
