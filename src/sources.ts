import type { Bar } from './engine';

/** One exchange's public market data, in a common shape. All endpoints are public: no keys, no accounts. */
export interface Info { base: string; quote: string; pp: number }
export interface Tick { c: number; o: number; v: number; base?: string; quote?: string }
export interface Source {
  id: string; name: string;
  tfs: Set<string>;
  info(sym: string): Promise<Info>;
  /** up to ~1000 candles ending at endTime (or now), oldest first */
  klines(sym: string, tf: string, endTime?: number): Promise<Bar[]>;
  tickers(): Promise<Record<string, Tick>>;
  /** live candles; returns a function that stops the stream */
  streamKlines(sym: string, tf: string, onBar: (b: Bar) => void, onStatus: (s: 'live' | 'err') => void): () => void;
  streamTicker(sym: string, onTick: (t: Tick) => void): () => void;
}

export const QUOTES = ['USDT', 'USDC', 'FDUSD', 'USD1', 'TUSD', 'DAI', 'BTC', 'ETH', 'BNB', 'EUR', 'TRY', 'BRL', 'JPY'];
export const splitPair = (s: string) => { const q = QUOTES.find(q => s.endsWith(q) && s.length > q.length); return q ? { base: s.slice(0, -q.length), quote: q } : { base: s, quote: '' }; };
const dec = (s: string) => { const x = String(+s); return x.includes('.') ? x.split('.')[1].length : 0; };
const ALL_TFS = ['1s', '1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M'];

async function getJson(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status + ' from ' + new URL(url).host);
  return r.json();
}

/** WebSocket that reconnects, sends a subscribe message on open and keeps itself alive */
function liveSocket(urls: string[], sub: string | null, ping: { msg: string; every: number } | null, onMsg: (d: any) => void, onStatus?: (s: 'live' | 'err') => void) {
  let ws: WebSocket | null = null, stop = false, retry = 0, i = 0, timer = 0;
  const open = () => {
    if (stop) return;
    ws = new WebSocket(urls[i % urls.length]);
    ws.onopen = () => { retry = 0; onStatus?.('live'); if (sub) ws!.send(sub); if (ping) timer = window.setInterval(() => { try { ws?.send(ping.msg); } catch { /* closed */ } }, ping.every); };
    ws.onmessage = ev => { if (typeof ev.data !== 'string' || ev.data === 'pong') return; try { onMsg(JSON.parse(ev.data)); } catch { /* not json */ } };
    ws.onclose = () => { clearInterval(timer); if (stop) return; onStatus?.('err'); i++; setTimeout(open, Math.min(15000, 1000 * 2 ** retry++)); };
  };
  open();
  return () => { stop = true; clearInterval(timer); if (ws) { ws.onclose = null; ws.close(); } };
}

// ---------------- Binance ----------------
const BN_HOSTS = ['https://data-api.binance.vision', 'https://api.binance.com', 'https://api1.binance.com', 'https://api3.binance.com'];
const BN_WS = ['wss://data-stream.binance.vision', 'wss://stream.binance.com:9443'];
let bnHost = 0;
async function bn(path: string) {
  let err: any = null;
  for (let k = 0; k < BN_HOSTS.length; k++) {
    const i = (bnHost + k) % BN_HOSTS.length;
    try { const j = await getJson(BN_HOSTS[i] + '/api/v3' + path); bnHost = i; return j; } catch (e) { err = e; }
  }
  throw err;
}
const binance: Source = {
  id: 'binance', name: 'Binance', tfs: new Set(ALL_TFS),
  async info(sym) {
    const j = await bn(`/exchangeInfo?symbol=${sym}`); const s = j.symbols?.[0];
    const pf = s?.filters?.find((f: any) => f.filterType === 'PRICE_FILTER');
    return s ? { base: s.baseAsset, quote: s.quoteAsset, pp: pf ? dec(pf.tickSize) : 2 } : { ...splitPair(sym), pp: 2 };
  },
  async klines(sym, tf, end) {
    const j = await bn(`/klines?symbol=${sym}&interval=${tf}&limit=1000${end ? `&endTime=${end}` : ''}`);
    return (j as any[]).map(r => ({ t: r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5] }));
  },
  async tickers() {
    const j = await bn(`/ticker/24hr?type=MINI`); const out: Record<string, Tick> = {};
    for (const t of j) if (+t.quoteVolume > 0) out[t.symbol] = { c: +t.lastPrice, o: +t.openPrice, v: +t.quoteVolume };
    return out;
  },
  streamKlines(sym, tf, onBar, onStatus) {
    return liveSocket(BN_WS.map(h => `${h}/ws/${sym.toLowerCase()}@kline_${tf}`), null, null, d => { const k = d.k; if (k) onBar({ t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v }); }, onStatus);
  },
  streamTicker(sym, onTick) {
    return liveSocket(BN_WS.map(h => `${h}/ws/${sym.toLowerCase()}@miniTicker`), null, null, d => { if (d && d.s) onTick({ c: +d.c, o: +d.o, v: +d.q }); });
  },
};

// ---------------- Bybit (spot) ----------------
const BY = 'https://api.bybit.com/v5';
const BY_IV: Record<string, string> = { '1m': '1', '3m': '3', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '2h': '120', '4h': '240', '6h': '360', '12h': '720', '1d': 'D', '1w': 'W', '1M': 'M' };
const bybit: Source = {
  id: 'bybit', name: 'Bybit', tfs: new Set(Object.keys(BY_IV)),
  async info(sym) {
    const j = await getJson(`${BY}/market/instruments-info?category=spot&symbol=${sym}`); const s = j.result?.list?.[0];
    return s ? { base: s.baseCoin, quote: s.quoteCoin, pp: dec(s.priceFilter?.tickSize ?? '0.01') } : { ...splitPair(sym), pp: 2 };
  },
  async klines(sym, tf, end) {
    const j = await getJson(`${BY}/market/kline?category=spot&symbol=${sym}&interval=${BY_IV[tf]}&limit=1000${end ? `&end=${end}` : ''}`);
    return ((j.result?.list ?? []) as any[]).map(r => ({ t: +r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5] })).reverse();
  },
  async tickers() {
    const j = await getJson(`${BY}/market/tickers?category=spot`); const out: Record<string, Tick> = {};
    for (const t of j.result?.list ?? []) if (+t.turnover24h > 0) out[t.symbol] = { c: +t.lastPrice, o: +t.prevPrice24h, v: +t.turnover24h };
    return out;
  },
  streamKlines(sym, tf, onBar, onStatus) {
    return liveSocket(['wss://stream.bybit.com/v5/public/spot'], JSON.stringify({ op: 'subscribe', args: [`kline.${BY_IV[tf]}.${sym}`] }), { msg: '{"op":"ping"}', every: 20000 },
      d => { if (String(d.topic || '').startsWith('kline.')) for (const k of d.data ?? []) onBar({ t: +k.start, o: +k.open, h: +k.high, l: +k.low, c: +k.close, v: +k.volume }); }, onStatus);
  },
  streamTicker(sym, onTick) {
    return liveSocket(['wss://stream.bybit.com/v5/public/spot'], JSON.stringify({ op: 'subscribe', args: [`tickers.${sym}`] }), { msg: '{"op":"ping"}', every: 20000 },
      d => { const t = d.data; if (String(d.topic || '').startsWith('tickers.') && t) onTick({ c: +t.lastPrice, o: +t.prevPrice24h, v: +t.turnover24h }); });
  },
};

// ---------------- OKX (spot) ----------------
const OK = 'https://www.okx.com/api/v5';
const OK_BAR: Record<string, string> = { '1s': '1s', '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '2h': '2H', '4h': '4H', '6h': '6Hutc', '12h': '12Hutc', '1d': '1Dutc', '3d': '3Dutc', '1w': '1Wutc', '1M': '1Mutc' };
const okIds: Record<string, string> = {};
const okId = (sym: string) => okIds[sym] ?? (({ base, quote }) => `${base}-${quote}`)(splitPair(sym));
const okBar = (r: any[]): Bar => ({ t: +r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5] });
const okx: Source = {
  id: 'okx', name: 'OKX', tfs: new Set(Object.keys(OK_BAR)),
  async info(sym) {
    const j = await getJson(`${OK}/public/instruments?instType=SPOT&instId=${okId(sym)}`); const s = j.data?.[0];
    return s ? { base: s.baseCcy, quote: s.quoteCcy, pp: dec(s.tickSz) } : { ...splitPair(sym), pp: 2 };
  },
  async klines(sym, tf, end) {
    const id = okId(sym), bar = OK_BAR[tf]; let out: Bar[] = [];
    // the newest candles come from /candles (max 300); older ones only 100 at a time from /history-candles
    if (!end) { const j = await getJson(`${OK}/market/candles?instId=${id}&bar=${bar}&limit=300`); out = (j.data ?? []).map(okBar); }
    let after = end ? end + 1 : (out.length ? out[out.length - 1].t : Date.now());
    for (let k = 0; k < (end ? 6 : 4) && out.length < 1000; k++) {
      const j = await getJson(`${OK}/market/history-candles?instId=${id}&bar=${bar}&after=${after}&limit=100`);
      const more: Bar[] = (j.data ?? []).map(okBar); if (!more.length) break;
      out = out.concat(more); after = more[more.length - 1].t;
    }
    return out.reverse();
  },
  async tickers() {
    const j = await getJson(`${OK}/market/tickers?instType=SPOT`); const out: Record<string, Tick> = {};
    for (const t of j.data ?? []) {
      const [base, quote] = String(t.instId).split('-'); const sym = base + quote; okIds[sym] = t.instId;
      const v = +t.volCcy24h; if (v > 0) out[sym] = { c: +t.last, o: +t.open24h, v, base, quote };
    }
    return out;
  },
  streamKlines(sym, tf, onBar, onStatus) {
    return liveSocket(['wss://ws.okx.com:8443/ws/v5/business'], JSON.stringify({ op: 'subscribe', args: [{ channel: 'candle' + OK_BAR[tf], instId: okId(sym) }] }), { msg: 'ping', every: 25000 },
      d => { if (String(d.arg?.channel || '').startsWith('candle')) for (const r of d.data ?? []) onBar(okBar(r)); }, onStatus);
  },
  streamTicker(sym, onTick) {
    return liveSocket(['wss://ws.okx.com:8443/ws/v5/public'], JSON.stringify({ op: 'subscribe', args: [{ channel: 'tickers', instId: okId(sym) }] }), { msg: 'ping', every: 25000 },
      d => { const t = d.data?.[0]; if (d.arg?.channel === 'tickers' && t) onTick({ c: +t.last, o: +t.open24h, v: +t.volCcy24h }); });
  },
};

export const SOURCES: Source[] = [binance, bybit, okx];
export const SRC: Record<string, Source> = Object.fromEntries(SOURCES.map(s => [s.id, s]));
/** symbols are "BTCUSDT" on Binance (kept as before) and "BYBIT:BTCUSDT" / "OKX:BTCUSDT" elsewhere */
export function parseSym(key: string): { src: Source; sym: string } {
  const i = key.indexOf(':');
  if (i < 0) return { src: binance, sym: key };
  return { src: SRC[key.slice(0, i).toLowerCase()] ?? binance, sym: key.slice(i + 1) };
}
export const keyOf = (src: Source, sym: string) => src.id === 'binance' ? sym : `${src.id.toUpperCase()}:${sym}`;
