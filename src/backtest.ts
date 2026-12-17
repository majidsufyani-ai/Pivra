// Quick backtest of an indicator's buy / sell marks on the loaded candles.
// Long only: a buy mark enters at the next candle's open, the next sell mark exits at the open after it.
import type { Bar } from './engine';

export interface Trade { i1: number; t1: number; p1: number; i2: number; t2: number; p2: number; pct: number; open: boolean }
export interface BTResult {
  trades: Trade[]; wins: number; ret: number; hold: number; avg: number; best: number; worst: number; maxDD: number;
  equity: number[]; fee: number; from: number; to: number; inMarket: number;
}

export function backtest(bars: Bar[], marks: { i: number; buy: boolean }[], fee = 0.001): BTResult {
  const n = bars.length, sig = new Map<number, boolean>();
  for (const m of marks) if (m.i >= 0 && m.i < n) { const prev = sig.get(m.i); sig.set(m.i, prev === undefined ? m.buy : prev && m.buy); }
  const trades: Trade[] = [], equity: number[] = [];
  let eq = 1, peak = 1, maxDD = 0, pos: { i: number; p: number } | null = null, held = 0;
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    // act on the previous candle's signal at this candle's open
    const s = i > 0 ? sig.get(i - 1) : undefined;
    if (s === true && !pos) pos = { i, p: b.o };
    else if (s === false && pos) { const pct = (b.o / pos.p) * (1 - fee) ** 2 - 1; trades.push({ i1: pos.i, t1: bars[pos.i].t, p1: pos.p, i2: i, t2: b.t, p2: b.o, pct, open: false }); eq *= 1 + pct; pos = null; }
    const mark = pos ? eq * (b.c / pos.p) * (1 - fee) ** 2 : eq;
    if (pos) held++;
    equity.push(mark); peak = Math.max(peak, mark); maxDD = Math.max(maxDD, 1 - mark / peak);
  }
  if (pos && n) { const l = bars[n - 1], pct = (l.c / pos.p) * (1 - fee) ** 2 - 1; trades.push({ i1: pos.i, t1: bars[pos.i].t, p1: pos.p, i2: n - 1, t2: l.t, p2: l.c, pct, open: true }); eq *= 1 + pct; }
  const pcts = trades.map(t => t.pct);
  return {
    trades, wins: pcts.filter(p => p > 0).length, ret: eq - 1, hold: n ? bars[n - 1].c / bars[0].o - 1 : 0,
    avg: pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : 0, best: pcts.length ? Math.max(...pcts) : 0, worst: pcts.length ? Math.min(...pcts) : 0,
    maxDD, equity, fee, from: n ? bars[0].t : 0, to: n ? bars[n - 1].t : 0, inMarket: n ? held / n : 0,
  };
}
