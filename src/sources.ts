import type { Bar } from './engine';
import { edgeJson, edgeUrl, ownBars, OWN_NETS } from './edge';
import { alphaOf, alphaNow, alphaKlines, ALPHA_TF } from './alpha';
import { livePrice, liveOk, liveRecent } from './live';
import { markEstablished, setMarket } from './safety';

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
  /** every trade as it happens (price, size, time ms, taker side: 1 buy / -1 sell) — moves the last candle tick by tick */
  streamTrades?(sym: string, onTrade: (p: number, q: number, t: number, side: 1 | -1) => void): () => void;
  /** order book snapshot (price, size in base units), best levels first */
  depth?(sym: string): Promise<Book>;
}

export interface Book { bids: [number, number][]; asks: [number, number][] }
const lv = (a: any[] | undefined): [number, number][] => (a ?? []).map((r: any) => [+r[0], +r[1]] as [number, number]).filter(r => r[0] > 0 && r[1] > 0);
const book = (b: any, a: any): Book => ({ bids: lv(b), asks: lv(a) });
export const QUOTES = ['USDT', 'USDC', 'FDUSD', 'USD1', 'TUSD', 'DAI', 'USD', 'BTC', 'ETH', 'BNB', 'EUR', 'TRY', 'BRL', 'JPY'];
export const splitPair = (s: string) => { const q = QUOTES.find(q => s.endsWith(q) && s.length > q.length); return q ? { base: s.slice(0, -q.length), quote: q } : { base: s, quote: '' }; };
const dec = (s: string) => { const x = String(+s); return x.includes('.') ? x.split('.')[1].length : 0; };
const ALL_TFS = ['1s', '1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M'];

async function getDirect(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status + ' from ' + new URL(url).host);
  return r.json();
}
/** Pivra's data server first (shared cached copy), the source itself if the server is unreachable */
async function getJson(url: string) {
  if (edgeUrl(url)) { try { return await edgeJson(url); } catch (e: any) { if (e?.final) throw new Error('HTTP 404 from ' + new URL(url).host); } }
  return getDirect(url);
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
/** today's opening price (00:00 UTC) per symbol, like TradingView's daily change; fetched once per UTC day */
const dayOpen: Record<string, number> = {};
let dayKey = '', dayBusy = false;
function loadDayOpens(syms: string[]) {
  const today = new Date().toISOString().slice(0, 10);
  if (dayKey !== today) {
    for (const k in dayOpen) delete dayOpen[k];
    dayKey = today;
    try { const c = JSON.parse(localStorage.getItem('pivra_dayopen') || 'null'); if (c?.d === today) Object.assign(dayOpen, c.o); } catch { /* none */ }
  }
  const need = syms.filter(s => !(s in dayOpen));
  if (!need.length || dayBusy) return;
  dayBusy = true;
  (async () => {
    for (let k = 0; k < need.length; k += 100) {
      try {
        const j: any[] = await bn(`/ticker/tradingDay?type=MINI&symbols=${encodeURIComponent(JSON.stringify(need.slice(k, k + 100)))}`);
        for (const t of j) if (+t.openPrice > 0) dayOpen[t.symbol] = +t.openPrice;
      } catch { for (const s of need.slice(k, k + 100)) if (!(s in dayOpen)) dayOpen[s] = 0; }
    }
    try { localStorage.setItem('pivra_dayopen', JSON.stringify({ d: dayKey, o: dayOpen })); } catch { /* full */ }
    dayBusy = false;
  })();
}
export const dOpen = (sym: string, fallback: number) => (dayKey === new Date().toISOString().slice(0, 10) && dayOpen[sym] > 0) ? dayOpen[sym] : fallback;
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
    for (const t of j) if (+t.quoteVolume > 0) out[t.symbol] = { c: +t.lastPrice, o: dOpen(t.symbol, +t.openPrice), v: +t.quoteVolume };
    loadDayOpens(Object.keys(out).filter(s => /(USDT|USDC|FDUSD)$/.test(s)));
    return out;
  },
  streamKlines(sym, tf, onBar, onStatus) {
    return liveSocket(BN_WS.map(h => `${h}/ws/${sym.toLowerCase()}@kline_${tf}`), null, null, d => { const k = d.k; if (k) onBar({ t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v }); }, onStatus);
  },
  streamTicker(sym, onTick) {
    return liveSocket(BN_WS.map(h => `${h}/ws/${sym.toLowerCase()}@miniTicker`), null, null, d => { if (d && d.s) onTick({ c: +d.c, o: dOpen(d.s, +d.o), v: +d.q }); });
  },
  streamTrades(sym, onTrade) {
    return liveSocket(BN_WS.map(h => `${h}/ws/${sym.toLowerCase()}@aggTrade`), null, null, d => { if (d && d.p) onTrade(+d.p, +d.q, +d.T, d.m ? -1 : 1); });
  },
  async depth(sym) { const j = await bn(`/depth?symbol=${sym}&limit=1000`); return book(j.bids, j.asks); },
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
  streamTrades(sym, onTrade) {
    return liveSocket(['wss://stream.bybit.com/v5/public/spot'], JSON.stringify({ op: 'subscribe', args: [`publicTrade.${sym}`] }), { msg: '{"op":"ping"}', every: 20000 },
      d => { if (String(d.topic || '').startsWith('publicTrade.')) for (const x of d.data ?? []) onTrade(+x.p, +x.v, +x.T, x.S === 'Sell' ? -1 : 1); });
  },
  async depth(sym) { const r = (await getJson(`${BY}/market/orderbook?category=spot&symbol=${sym}&limit=200`)).result ?? {}; return book(r.b, r.a); },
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
  streamTrades(sym, onTrade) {
    return liveSocket(['wss://ws.okx.com:8443/ws/v5/public'], JSON.stringify({ op: 'subscribe', args: [{ channel: 'trades', instId: okId(sym) }] }), { msg: 'ping', every: 25000 },
      d => { if (d.arg?.channel === 'trades') for (const x of d.data ?? []) onTrade(+x.px, +x.sz, +x.ts, x.side === 'sell' ? -1 : 1); });
  },
  async depth(sym) { const r = (await getJson(`${OK}/market/books?instId=${okId(sym)}&sz=400`)).data?.[0] ?? {}; return book(r.bids, r.asks); },
};


/** live candles by polling the latest two candles (exchanges whose streams need tokens or binary formats) */
function pollKlines(get: () => Promise<Bar[]>, onBar: (b: Bar) => void, onStatus: (s: 'live' | 'err') => void, every = 3000) {
  let stop = false, t = 0;
  const tick = async () => { if (stop) return; try { const b = await get(); for (const x of b.slice(-2)) onBar(x); onStatus('live'); } catch { onStatus('err'); } t = window.setTimeout(tick, every); };
  t = window.setTimeout(tick, every);
  return () => { stop = true; clearTimeout(t); };
}
function pollTicker(get: () => Promise<Tick | null>, onTick: (t: Tick) => void, every = 5000) {
  let stop = false, t = 0;
  const tick = async () => { if (stop) return; try { const x = await get(); if (x) onTick(x); } catch { /* next time */ } t = window.setTimeout(tick, every); };
  tick();
  return () => { stop = true; clearTimeout(t); };
}
const IVMS: Record<string, number> = { '1s': 1e3, '1m': 6e4, '3m': 18e4, '5m': 3e5, '15m': 9e5, '30m': 18e5, '1h': 36e5, '2h': 72e5, '4h': 144e5, '6h': 216e5, '8h': 288e5, '12h': 432e5, '1d': 864e5, '3d': 2592e5, '1w': 6048e5, '1M': 2592e6 };

// ---------------- Coinbase (Exchange API, USD pairs) ----------------
const CB = 'https://api.exchange.coinbase.com';
const CB_G: Record<string, number> = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '6h': 21600, '1d': 86400 };
const cbId = (sym: string) => { const { base, quote } = splitPair(sym); return `${base}-${quote}`; };
const cbBars = (rows: any[]): Bar[] => rows.map(r => ({ t: r[0] * 1000, o: +r[3], h: +r[2], l: +r[1], c: +r[4], v: +r[5] })).reverse();
const coinbase: Source = {
  id: 'coinbase', name: 'Coinbase', tfs: new Set(Object.keys(CB_G)),
  async info(sym) {
    const s = await getJson(`${CB}/products/${cbId(sym)}`);
    return { base: s.base_currency, quote: s.quote_currency, pp: dec(s.quote_increment) };
  },
  async klines(sym, tf, end) {
    // 300 candles per request: three requests make ~900
    const g = CB_G[tf], id = cbId(sym); let to = end ?? Date.now(); let out: Bar[] = [];
    for (let k = 0; k < 3; k++) {
      const from = to - g * 1000 * 300;
      const j = await getJson(`${CB}/products/${id}/candles?granularity=${g}&start=${new Date(from).toISOString()}&end=${new Date(to).toISOString()}`);
      const b = cbBars(j); if (!b.length) break; out = b.concat(out); to = b[0].t - 1;
    }
    return out;
  },
  async tickers() {
    const list: any[] = await getJson(`${CB}/products`); const out: Record<string, Tick> = {};
    const live = list.filter(p => p.status === 'online' && !p.trading_disabled && ['USD', 'USDC', 'USDT', 'EUR', 'BTC'].includes(p.quote_currency));
    let stats: Record<string, any> = {};
    try { stats = await getJson(`${CB}/products/stats`); } catch { /* prices fill in when opened */ }
    for (const p of live) {
      const st = stats[p.id]?.stats_24hour; const c = st ? +st.last : 0, o = st ? +st.open : 0;
      out[p.base_currency + p.quote_currency] = { c, o, v: st ? +st.volume * c : 1, base: p.base_currency, quote: p.quote_currency };
    }
    return out;
  },
  streamKlines(sym, tf, onBar, onStatus) {
    const g = CB_G[tf];
    return pollKlines(async () => cbBars(await getJson(`${CB}/products/${cbId(sym)}/candles?granularity=${g}&start=${new Date(Date.now() - g * 3000).toISOString()}&end=${new Date().toISOString()}`)), onBar, onStatus);
  },
  streamTicker(sym, onTick) {
    return liveSocket(['wss://ws-feed.exchange.coinbase.com'], JSON.stringify({ type: 'subscribe', product_ids: [cbId(sym)], channels: ['ticker'] }), null,
      d => { if (d.type === 'ticker') onTick({ c: +d.price, o: +d.open_24h, v: +d.volume_24h * +d.price }); });
  },
  streamTrades(sym, onTrade) {
    return liveSocket(['wss://ws-feed.exchange.coinbase.com'], JSON.stringify({ type: 'subscribe', product_ids: [cbId(sym)], channels: ['matches'] }), null,
      d => { if (d.type === 'match' || d.type === 'last_match') onTrade(+d.price, +d.size, Date.parse(d.time), d.side === 'sell' ? 1 : -1); });
  },
  async depth(sym) { const j = await getJson(`${CB}/products/${cbId(sym)}/book?level=2`); return book((j.bids ?? []).slice(0, 1000), (j.asks ?? []).slice(0, 1000)); },
};

// ---------------- Bitget (spot) ----------------
const BG = 'https://api.bitget.com/api/v2/spot';
const BG_G: Record<string, string> = { '1m': '1min', '3m': '3min', '5m': '5min', '15m': '15min', '30m': '30min', '1h': '1h', '4h': '4h', '6h': '6h', '12h': '12h', '1d': '1day', '3d': '3day', '1w': '1week', '1M': '1M' };
const BG_WS: Record<string, string> = { '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H', '6h': '6H', '12h': '12H', '1d': '1D', '3d': '3D', '1w': '1W', '1M': '1M' };
const bgBars = (rows: any[]): Bar[] => rows.map(r => ({ t: +r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5] })).sort((a, b) => a.t - b.t);
const bitget: Source = {
  id: 'bitget', name: 'Bitget', tfs: new Set(Object.keys(BG_G)),
  async info(sym) {
    const j = await getJson(`${BG}/public/symbols?symbol=${sym}`); const s = j.data?.[0];
    return s ? { base: s.baseCoin, quote: s.quoteCoin, pp: +s.pricePrecision } : { ...splitPair(sym), pp: 2 };
  },
  async klines(sym, tf, end) {
    if (!end) return bgBars((await getJson(`${BG}/market/candles?symbol=${sym}&granularity=${BG_G[tf]}&limit=1000`)).data ?? []);
    let out: Bar[] = [], e = end;
    for (let k = 0; k < 5; k++) {
      const b = bgBars((await getJson(`${BG}/market/history-candles?symbol=${sym}&granularity=${BG_G[tf]}&endTime=${e}&limit=200`)).data ?? []);
      if (!b.length) break; out = b.concat(out); e = b[0].t - 1;
    }
    return out;
  },
  async tickers() {
    const j = await getJson(`${BG}/market/tickers`); const out: Record<string, Tick> = {};
    for (const t of j.data ?? []) if (+t.quoteVolume > 0) out[t.symbol] = { c: +t.lastPr, o: +t.open, v: +t.quoteVolume };
    return out;
  },
  streamKlines(sym, tf, onBar, onStatus) {
    return liveSocket(['wss://ws.bitget.com/v2/ws/public'], JSON.stringify({ op: 'subscribe', args: [{ instType: 'SPOT', channel: 'candle' + BG_WS[tf], instId: sym }] }), { msg: 'ping', every: 25000 },
      d => { if (String(d.arg?.channel || '').startsWith('candle') && Array.isArray(d.data)) for (const b of bgBars(d.data)) onBar(b); }, onStatus);
  },
  streamTicker(sym, onTick) {
    return liveSocket(['wss://ws.bitget.com/v2/ws/public'], JSON.stringify({ op: 'subscribe', args: [{ instType: 'SPOT', channel: 'ticker', instId: sym }] }), { msg: 'ping', every: 25000 },
      d => { const t = d.data?.[0]; if (d.arg?.channel === 'ticker' && t) onTick({ c: +t.lastPr, o: +t.open24h, v: +t.quoteVolume }); });
  },
  streamTrades(sym, onTrade) {
    return liveSocket(['wss://ws.bitget.com/v2/ws/public'], JSON.stringify({ op: 'subscribe', args: [{ instType: 'SPOT', channel: 'trade', instId: sym }] }), { msg: 'ping', every: 25000 },
      d => { if (d.arg?.channel === 'trade' && d.action === 'update') for (const x of d.data ?? []) onTrade(+x.price, +x.size, +x.ts, x.side === 'sell' ? -1 : 1); });
  },
  async depth(sym) { const r = (await getJson(`${BG}/market/orderbook?symbol=${sym}&type=step0&limit=150`)).data ?? {}; return book(r.bids, r.asks); },
};

// ---------------- KuCoin (spot) ----------------
const KC = 'https://api.kucoin.com/api';
const KC_T: Record<string, string> = { '1m': '1min', '3m': '3min', '5m': '5min', '15m': '15min', '30m': '30min', '1h': '1hour', '2h': '2hour', '4h': '4hour', '6h': '6hour', '8h': '8hour', '12h': '12hour', '1d': '1day', '1w': '1week', '1M': '1month' };
const kcIds: Record<string, string> = {};
const kcId = (sym: string) => kcIds[sym] ?? (({ base, quote }) => `${base}-${quote}`)(splitPair(sym));
const kcBars = (rows: any[]): Bar[] => rows.map(r => ({ t: +r[0] * 1000, o: +r[1], c: +r[2], h: +r[3], l: +r[4], v: +r[5] })).reverse();
const kucoin: Source = {
  id: 'kucoin', name: 'KuCoin', tfs: new Set(Object.keys(KC_T)),
  async info(sym) {
    const s = (await getJson(`${KC}/v2/symbols/${kcId(sym)}`)).data;
    return s ? { base: s.baseCurrency, quote: s.quoteCurrency, pp: dec(s.priceIncrement) } : { ...splitPair(sym), pp: 2 };
  },
  async klines(sym, tf, end) {
    const ms = IVMS[tf], to = Math.floor((end ?? Date.now()) / 1000), from = to - Math.floor(ms / 1000) * 1000;
    return kcBars((await getJson(`${KC}/v1/market/candles?type=${KC_T[tf]}&symbol=${kcId(sym)}&startAt=${from}&endAt=${to}`)).data ?? []);
  },
  async tickers() {
    const j = await getJson(`${KC}/v1/market/allTickers`); const out: Record<string, Tick> = {};
    for (const t of j.data?.ticker ?? []) {
      const [base, quote] = String(t.symbol).split('-'); const sym = base + quote; kcIds[sym] = t.symbol;
      const c = +t.last, r = +t.changeRate; if (+t.volValue > 0) out[sym] = { c, o: c / (1 + r), v: +t.volValue, base, quote };
    }
    return out;
  },
  streamKlines(sym, tf, onBar, onStatus) {
    const ms = IVMS[tf];
    return pollKlines(async () => { const to = Math.floor(Date.now() / 1000); return kcBars((await getJson(`${KC}/v1/market/candles?type=${KC_T[tf]}&symbol=${kcId(sym)}&startAt=${to - Math.floor(ms / 1000) * 3}&endAt=${to}`)).data ?? []); }, onBar, onStatus);
  },
  streamTicker(sym, onTick) {
    return pollTicker(async () => { const t = (await getJson(`${KC}/v1/market/stats?symbol=${kcId(sym)}`)).data; return t ? { c: +t.last, o: +t.last / (1 + +t.changeRate), v: +t.volValue } : null; }, onTick);
  },
  async depth(sym) { const d = (await getJson(`${KC}/v1/market/orderbook/level2_100?symbol=${kcId(sym)}`)).data ?? {}; return book(d.bids, d.asks); },
};

// ---------------- Gate (spot) ----------------
const GT = 'https://api.gateio.ws/api/v4/spot';
const GT_I: Record<string, string> = { '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '8h': '8h', '1d': '1d', '1w': '7d', '1M': '30d' };
const gtId = (sym: string) => (({ base, quote }) => `${base}_${quote}`)(splitPair(sym));
const gtBars = (rows: any[]): Bar[] => rows.map(r => ({ t: +r[0] * 1000, o: +r[5], h: +r[3], l: +r[4], c: +r[2], v: +r[6] }));
const gate: Source = {
  id: 'gate', name: 'Gate', tfs: new Set(Object.keys(GT_I)),
  async info(sym) {
    const s = await getJson(`${GT}/currency_pairs/${gtId(sym)}`);
    return { base: s.base, quote: s.quote, pp: +s.precision };
  },
  async klines(sym, tf, end) {
    const to = Math.floor((end ?? Date.now()) / 1000), from = to - Math.floor(IVMS[tf] / 1000) * 999;
    return gtBars(await getJson(`${GT}/candlesticks?currency_pair=${gtId(sym)}&interval=${GT_I[tf]}&from=${from}&to=${to}`));
  },
  async tickers() {
    const j: any[] = await getJson(`${GT}/tickers`); const out: Record<string, Tick> = {};
    for (const t of j) {
      const [base, quote] = String(t.currency_pair).split('_'); const c = +t.last, p = +t.change_percentage;
      if (+t.quote_volume > 0) out[base + quote] = { c, o: c / (1 + p / 100), v: +t.quote_volume, base, quote };
    }
    return out;
  },
  streamKlines(sym, tf, onBar, onStatus) {
    return liveSocket(['wss://api.gateio.ws/ws/v4/'], JSON.stringify({ time: Math.floor(Date.now() / 1000), channel: 'spot.candlesticks', event: 'subscribe', payload: [GT_I[tf], gtId(sym)] }), { msg: JSON.stringify({ channel: 'spot.ping' }), every: 20000 },
      d => { const r = d.result; if (d.channel === 'spot.candlesticks' && d.event === 'update' && r) onBar({ t: +r.t * 1000, o: +r.o, h: +r.h, l: +r.l, c: +r.c, v: +r.a }); }, onStatus);
  },
  streamTicker(sym, onTick) {
    return liveSocket(['wss://api.gateio.ws/ws/v4/'], JSON.stringify({ time: Math.floor(Date.now() / 1000), channel: 'spot.tickers', event: 'subscribe', payload: [gtId(sym)] }), { msg: JSON.stringify({ channel: 'spot.ping' }), every: 20000 },
      d => { const r = d.result; if (d.channel === 'spot.tickers' && d.event === 'update' && r) { const c = +r.last; onTick({ c, o: c / (1 + +r.change_percentage / 100), v: +r.quote_volume }); } });
  },
  streamTrades(sym, onTrade) {
    return liveSocket(['wss://api.gateio.ws/ws/v4/'], JSON.stringify({ time: Math.floor(Date.now() / 1000), channel: 'spot.trades', event: 'subscribe', payload: [gtId(sym)] }), { msg: JSON.stringify({ channel: 'spot.ping' }), every: 20000 },
      d => { const r = d.result; if (d.channel === 'spot.trades' && d.event === 'update' && r) onTrade(+r.price, +r.amount, +r.create_time_ms || Date.now(), r.side === 'sell' ? -1 : 1); });
  },
  async depth(sym) { const j = await getJson(`${GT}/order_book?currency_pair=${gtId(sym)}&limit=100`); return book(j.bids, j.asks); },
};

// ---------------- MEXC (spot, Binance-style REST) ----------------
const MX = 'https://api.mexc.com/api/v3';
const MX_I: Record<string, string> = { '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '60m', '4h': '4h', '1d': '1d', '1w': '1W', '1M': '1M' };
const mxBars = (rows: any[]): Bar[] => rows.map(r => ({ t: +r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5] }));
const mexc: Source = {
  id: 'mexc', name: 'MEXC', tfs: new Set(Object.keys(MX_I)),
  async info(sym) {
    const s = (await getJson(`${MX}/exchangeInfo?symbol=${sym}`)).symbols?.[0];
    return s ? { base: s.baseAsset, quote: s.quoteAsset, pp: +(s.quotePrecision ?? s.quoteAssetPrecision ?? 2) } : { ...splitPair(sym), pp: 2 };
  },
  async klines(sym, tf, end) { return mxBars(await getJson(`${MX}/klines?symbol=${sym}&interval=${MX_I[tf]}&limit=1000${end ? `&endTime=${end}` : ''}`)); },
  async tickers() {
    const j: any[] = await getJson(`${MX}/ticker/24hr`); const out: Record<string, Tick> = {};
    for (const t of j) if (+t.quoteVolume > 0) out[t.symbol] = { c: +t.lastPrice, o: +t.openPrice, v: +t.quoteVolume };
    return out;
  },
  streamKlines(sym, tf, onBar, onStatus) { return pollKlines(async () => mxBars(await getJson(`${MX}/klines?symbol=${sym}&interval=${MX_I[tf]}&limit=2`)), onBar, onStatus); },
  streamTicker(sym, onTick) { return pollTicker(async () => { const t = await getJson(`${MX}/ticker/24hr?symbol=${sym}`); return { c: +t.lastPrice, o: +t.openPrice, v: +t.quoteVolume }; }, onTick); },
  async depth(sym) { const j = await getJson(`${MX}/depth?symbol=${sym}&limit=1000`); return book(j.bids, j.asks); },
};

// ---------------- DEX pools (GeckoTerminal public API: every chain, prices in USD) ----------------
// A DEX market is identified by its chain and pool address ("DEX:eth:0x…"), never by the coin's name:
// anyone can make a token called PEPE, so the name alone means nothing on-chain.
const GKT = 'https://api.geckoterminal.com/api/v2';
const GT_INC = 'include=base_token,quote_token,dex';
const GT_TF: Record<string, [string, number]> = { '1m': ['minute', 1], '5m': ['minute', 5], '15m': ['minute', 15], '1h': ['hour', 1], '4h': ['hour', 4], '12h': ['hour', 12], '1d': ['day', 1] };
const CHAINS: Record<string, string> = { ...{ 'robinhood': 'Robinhood', 'base': 'Base', 'pulsechain': 'PulseChain', 'elysium': 'Elysium', 'polygon_pos': 'Polygon', 'ink': 'Ink', 'ton': 'TON', 'hyperevm': 'HyperEVM', 'xrpl': 'XRPL', 'avax': 'Avalanche', 'arc': 'Arc', 'sui-network': 'Sui', 'starknet-alpha': 'Starknet', 'cro': 'Cronos', 'arbitrum': 'Arbitrum', 'monad': 'Monad', 'near': 'NEAR', 'tron': 'Tron', 'hyperliquid': 'Hyperliquid', 'hedera-hashgraph': 'Hedera', 'world-chain': 'World Chain', 'sonic': 'Sonic', 'algorand': 'Algorand', 'optimism': 'Optimism', 'stable': 'Stable', 'opbnb': 'opBNB', 'linea': 'Linea', 'plasma': 'Plasma', 'cardano': 'Cardano', 'berachain': 'Berachain', 'mantle': 'Mantle', 'sei-evm': 'Sei V2', 'zksync': 'zkSync', 'megaeth': 'MegaETH', 'aptos': 'Aptos', 'unichain': 'Unichain', 'abstract': 'Abstract', 'beam': 'Beam', 'celo': 'Celo', 'scroll': 'Scroll', 'flow-evm': 'Flow EVM', 'apechain': 'ApeChain', 'stacks': 'Stacks', 'katana': 'Katana', 'soneium': 'Soneium', 'icp': 'ICP', 'tlos': 'Telos', 'manta-pacific': 'Manta', 'injective': 'Injective', 'cfx': 'Conflux', 'metis': 'Metis', 'merlin-chain': 'Merlin Chain', 'movement': 'Movement', 'fuse': 'Fuse' }, eth: 'Ethereum', solana: 'Solana', bsc: 'BNB Chain', base: 'Base', arbitrum: 'Arbitrum', polygon_pos: 'Polygon', avax: 'Avalanche', optimism: 'Optimism', ton: 'TON', tron: 'Tron', 'sui-network': 'Sui', blast: 'Blast', linea: 'Linea', zksync: 'zkSync', sonic: 'Sonic', hyperevm: 'HyperEVM', abstract: 'Abstract', unichain: 'Unichain' };
export const chainName = (net: string) => CHAINS[net] ?? net.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
export type Win = 'm5' | 'h1' | 'h6' | 'h24';
export interface DexStats { chg: Record<Win, number>; vol: Record<Win, number>; buys: Record<Win, number>; sells: Record<Win, number>; buyers?: Record<Win, number>; sellers?: Record<Win, number>; created: number; fdv: number }
export interface DexPool { key: string; net: string; addr: string; base: string; quote: string; name: string; img: string; dex: string; token: string; price: number; chg: number; vol: number; liq: number; mcap: number; st?: DexStats; dexId?: string }
/** every pool seen (search, trending, opened), by key */
export const DEX_POOLS: Record<string, DexPool> = {};
function gtPools(j: any): DexPool[] {
  const inc: Record<string, any> = {}; for (const x of j.included ?? []) inc[x.id] = x.attributes ?? {};
  const list = Array.isArray(j.data) ? j.data : j.data ? [j.data] : [];
  return list.map((d: any) => {
    const a = d.attributes ?? {}, r = d.relationships ?? {}, addr = String(a.address ?? '');
    const net = String(d.id ?? '').slice(0, Math.max(0, String(d.id ?? '').length - addr.length - 1));
    const bt = inc[r.base_token?.data?.id] ?? {}, qt = inc[r.quote_token?.data?.id] ?? {}, dx = inc[r.dex?.data?.id] ?? {};
    const [nb, nq] = String(a.name ?? '').split(' / ');
    const img = String(bt.image_url ?? ''), price = +a.base_token_price_usd || 0;
    const p: DexPool = {
      key: `DEX:${net}:${addr}`, net, addr, base: String(bt.symbol ?? nb ?? '?').toUpperCase(), quote: String(qt.symbol ?? (nq ?? '').split(' ')[0] ?? '').toUpperCase(),
      name: String(bt.name ?? ''), img: /^https:\/\//.test(img) ? img : '', dex: String(dx.name ?? r.dex?.data?.id ?? ''), token: String(bt.address ?? ''),
      price, chg: +(a.price_change_percentage?.h24 ?? 0) || 0, vol: +(a.volume_usd?.h24 ?? 0) || 0, liq: +a.reserve_in_usd || 0, mcap: +a.market_cap_usd || +a.fdv_usd || 0,
      dexId: String(r.dex?.data?.id ?? ''),
    };
    const W: Win[] = ['m5', 'h1', 'h6', 'h24'], per = (o: any, f: (x: any) => number) => Object.fromEntries(W.map(w => [w, f(o?.[w]) || 0])) as Record<Win, number>;
    p.st = { chg: per(a.price_change_percentage, x => +x), vol: per(a.volume_usd, x => +x), buys: per(a.transactions, x => +x?.buys), sells: per(a.transactions, x => +x?.sells), buyers: per(a.transactions, x => +x?.buyers), sellers: per(a.transactions, x => +x?.sellers), created: Date.parse(a.pool_created_at ?? '') || 0, fdv: +a.fdv_usd || 0 };
    if (net && addr) DEX_POOLS[p.key] = p;
    if (p.token) setMarket(net, p.token, { liq: p.liq, mcap: p.mcap, created: p.st.created, txns: p.st.buys.h24 + p.st.sells.h24, wallets: (p.st.buyers?.h24 ?? 0) + (p.st.sellers?.h24 ?? 0), dex: p.dex, pool: addr });
    // an old pool holding real money marks its coin as established (see safety.ts)
    if (p.token && p.st.created && Date.now() - p.st.created > 60 * 864e5 && ((+a.market_cap_usd || 0) >= 20e6 || p.liq >= 1e6)) markEstablished(net, p.token);
    return p;
  }).filter((p: DexPool) => p.net && p.addr);
}
// GeckoTerminal's keyless API now allows only ~10 calls a minute per user (IP). Every call goes through here:
// at most 9 a minute (the rest wait their turn), identical calls in flight are shared,
// and a refused call (429 — which the browser reports as "Failed to fetch") is retried after a pause.
const gtTimes: number[] = [], gtLive = new Map<string, Promise<any>>();
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
// background refreshes (live candles, prices, lists) may use only 5 of the 9, so what the user just tapped never waits behind them
async function gtSlot(bg: boolean) {
  const cap = bg ? 3 : 9;
  for (;;) {
    const now = Date.now(); while (gtTimes.length && now - gtTimes[0] > 60000) gtTimes.shift();
    if (gtTimes.length < cap) { gtTimes.push(now); return; }
    await sleep(Math.max(250, 60000 - (now - gtTimes[gtTimes.length - cap]) + 50));
  }
}
// the chart the user looks at now: candle calls queued for a chart they already left are dropped, not sent
let gtView = 0, listView = 0;
export const gtNewView = () => { gtView++; };
function gtGet(url: string, bg = false, noEdge = false): Promise<any> {
  const live = gtLive.get(url + (noEdge ? '#d' : '')); if (live) return live;
  const view = gtView, chart = /\/ohlcv\//.test(url), lview = listView, list = /trending_pools|new_pools|\/dexes\/[^/]+\/pools/.test(url);
  const run = (async () => {
    // the data server holds one shared copy for all users and does its own pacing, so no slot is needed there
    if (!noEdge && edgeUrl(url)) { try { return await edgeJson(url); } catch (e: any) { if (e?.final) throw new Error('HTTP 404 from api.geckoterminal.com'); } }
    for (let k = 0; ; k++) {
      if (chart && !bg && view !== gtView) throw new Error('left this chart');
      if (list && !bg && lview !== listView) throw new Error('left this list');
      await gtSlot(bg);
      if (list && !bg && lview !== listView) { gtTimes.pop(); throw new Error('left this list'); }
      if (chart && !bg && view !== gtView) { gtTimes.pop(); throw new Error('left this chart'); }
      try { return await getDirect(url); }
      catch (e: any) {
        const m = String(e?.message ?? e), busy = /HTTP 429/.test(m) || /Failed to fetch|NetworkError|Load failed/i.test(m);
        if (k >= 3 || !busy) throw e; await sleep(4000 * (k + 1));
      }
    }
  })().finally(() => gtLive.delete(url + (noEdge ? '#d' : '')));
  gtLive.set(url + (noEdge ? '#d' : ''), run); return run;
}
const gtSym = (sym: string) => { const i = sym.indexOf(':'); return { net: sym.slice(0, i), addr: sym.slice(i + 1) }; };
const poolCache = new Map<string, { t: number; p: DexPool }>();
export async function gtPool(sym: string, maxAge = 15000, bg = false): Promise<DexPool> {
  const hit = poolCache.get(sym); if (hit && Date.now() - hit.t < maxAge) return hit.p;
  const { net, addr } = gtSym(sym);
  const p = gtPools(await gtGet(`${GKT}/networks/${net}/pools/${addr}?${GT_INC}`, bg))[0];
  if (!p) throw new Error('pool not found'); poolCache.set(sym, { t: Date.now(), p }); return p;
}
// ---------- live prices of pools from DexScreener's public API (300 calls a minute, many pools per call) ----------
// so GeckoTerminal's small allowance is kept for candles and lists
const DS_CHAIN: Record<string, string> = { ...{ 'pulsechain': 'pulsechain', 'elysium': 'elysium', 'ink': 'ink', 'xrpl': 'xrpl', 'arc': 'arc', 'starknet-alpha': 'starknet', 'cro': 'cronos', 'monad': 'monad', 'near': 'near', 'hyperliquid': 'hyperliquid', 'hedera-hashgraph': 'hedera', 'world-chain': 'worldchain', 'algorand': 'algorand', 'stable': 'stable', 'opbnb': 'opbnb', 'plasma': 'plasma', 'cardano': 'cardano', 'berachain': 'berachain', 'mantle': 'mantle', 'sei-evm': 'seiv2', 'megaeth': 'megaeth', 'aptos': 'aptos', 'beam': 'beam', 'celo': 'celo', 'scroll': 'scroll', 'flow-evm': 'flowevm', 'apechain': 'apechain', 'stacks': 'stacks', 'katana': 'katana', 'soneium': 'soneium', 'icp': 'icp', 'tlos': 'telos', 'manta-pacific': 'manta', 'injective': 'injective', 'cfx': 'conflux', 'metis': 'metis', 'merlin-chain': 'merlinchain', 'movement': 'movement', 'fuse': 'fuse', 'robinhood': 'robinhood' }, eth: 'ethereum', bsc: 'bsc', solana: 'solana', base: 'base', arbitrum: 'arbitrum', polygon_pos: 'polygon', avax: 'avalanche', optimism: 'optimism', ton: 'ton', tron: 'tron', 'sui-network': 'sui', blast: 'blast', linea: 'linea', zksync: 'zksync', sonic: 'sonic', hyperevm: 'hyperevm', abstract: 'abstract', unichain: 'unichain' };
/** the screeners' name of a chain, for its logo */
export const dsChain = (net: string) => DS_CHAIN[net];
/** prices of pools ("net:addr"), by symbol; pools DexScreener does not know are left out */
export async function dexPrices(syms: string[]): Promise<Record<string, Tick>> {
  const out: Record<string, Tick> = {}, byNet: Record<string, string[]> = {};
  for (const s of syms) { const { net, addr } = gtSym(s); if (DS_CHAIN[net]) (byNet[net] ??= []).push(addr); }
  await Promise.all(Object.entries(byNet).map(async ([net, addrs]) => {
    for (let i = 0; i < addrs.length; i += 30) {
      const j = await getJson(`https://api.dexscreener.com/latest/dex/pairs/${DS_CHAIN[net]}/${addrs.slice(i, i + 30).join(',')}`);
      for (const p of j?.pairs ?? []) {
        const c = +p.priceUsd; if (!(c > 0)) continue; const ch = +(p.priceChange?.h24 ?? 0) || 0;
        const a = addrs.find(x => x.toLowerCase() === String(p.pairAddress).toLowerCase()); if (a) out[`${net}:${a}`] = { c, o: c / (1 + ch / 100), v: +(p.volume?.h24 ?? 0) || 0 };
      }
    }
  }));
  return out;
}
export const dexTicker = (p: DexPool): Tick => ({ c: p.price, o: p.price / (1 + p.chg / 100), v: p.vol });
export interface DexTrade { t: number; buy: boolean; usd: number; amt: number; price: number; who: string; tx: string }
/** the latest trades of a pool (newest first) */
export async function dexTrades(net: string, addr: string): Promise<DexTrade[]> {
  const j = await gtGet(`${GKT}/networks/${net}/pools/${addr}/trades`);
  return (j?.data ?? []).map((d: any) => { const a = d.attributes ?? {}, buy = a.kind === 'buy';
    return { t: Date.parse(a.block_timestamp ?? '') || 0, buy, usd: +a.volume_in_usd || 0, amt: +(buy ? a.to_token_amount : a.from_token_amount) || 0, price: +(buy ? a.price_to_in_usd : a.price_from_in_usd) || 0, who: String(a.tx_from_address ?? ''), tx: String(a.tx_hash ?? '') }; });
}
export async function dexTrending(): Promise<DexPool[]> { return gtPools(await gtGet(`${GKT}/networks/trending_pools?${GT_INC}&page=1`)); }
// ---------- Discover: trending, new, gainers, losers, top volume (cached a minute — the free API allows ~30 calls a minute) ----------
export type DiscKind = 'trending' | 'new' | 'gainers' | 'losers' | 'volume';
const discCache = new Map<string, { t: number; v: DexPool[] }>();
let discBg = false;
// lists are also kept on the device, so a reload shows the last list at once while a fresh one loads
const LS_DISC = 'pivra_gl_';
let discFresh: (() => void) | null = null;
/** called after a list shown from the device's copy has been replaced by a fresh one */
export function onDiscFresh(cb: () => void) { discFresh = cb; }
function discFromDisk(path: string): { t: number; v: DexPool[] } | null {
  try { const c = JSON.parse(localStorage.getItem(LS_DISC + path) || 'null'); if (!c || Date.now() - c.t > 6 * 3600e3) return null; return { t: c.t, v: gtPools(c.raw) }; } catch { return null; }
}
function discToDisk(path: string, raw: any) {
  try {
    localStorage.setItem(LS_DISC + path, JSON.stringify({ t: Date.now(), raw }));
    const keys = Object.keys(localStorage).filter(k => k.startsWith(LS_DISC));
    if (keys.length > 14) keys.map(k => { try { return [k, JSON.parse(localStorage.getItem(k) || '{}').t || 0] as [string, number]; } catch { return [k, 0] as [string, number]; } })
      .sort((a, z) => a[1] - z[1]).slice(0, keys.length - 14).forEach(([k]) => localStorage.removeItem(k));
  } catch { /* storage full or off */ }
}
function gtPeek(path: string): DexPool[] | null {
  let hit = discCache.get(path);
  if (!hit) { const d = discFromDisk(path); if (d) { discCache.set(path, d); hit = d; } }
  return hit ? hit.v : null;
}
async function gtList(path: string): Promise<DexPool[]> {
  let hit = discCache.get(path);
  if (!hit) { const d = discFromDisk(path); if (d) { discCache.set(path, d); hit = d; } }
  if (hit) {
    const age = Date.now() - hit.t;
    if (age > 60000 && !discLoading.has(path)) {
      discLoading.add(path);
      // an old copy from the device is refreshed at once; the regular 2-minute refresh waits behind what the user taps
      gtFetchList(path, age < 300000).then(() => discFresh?.()).catch(() => {}).finally(() => discLoading.delete(path));
    }
    return hit.v;
  }
  return gtFetchList(path, discBg);
}
const discLoading = new Set<string>();
async function gtFetchList(path: string, bg: boolean): Promise<DexPool[]> {
  const raw = await gtGet(`${GKT}${path}${path.includes('?') ? '&' : '?'}${GT_INC}`, bg);
  const v = gtPools(raw); discCache.set(path, { t: Date.now(), v }); discToDisk(path, raw); return v;
}
const uniq = (a: DexPool[]) => { const s = new Set<string>(); return a.filter(p => !s.has(p.key) && (s.add(p.key), true)); };
/** the DEXs of a chain (Orca, Raydium, Pump.fun …), kept a day on the device so it costs one call per chain */
/** a token's own links and description (website, X, Telegram, Discord), kept on the device for a day */
export interface TokenInfo { web: string[]; x: string; tg: string; dc: string; desc: string }
export async function dexTokenInfo(net: string, token: string): Promise<TokenInfo | null> {
  const k = 'pivra_ti_' + net + ':' + token;
  try { const c = JSON.parse(localStorage.getItem(k) || 'null'); if (c && Date.now() - c.t < 864e5) return c.v; } catch { /* no storage */ }
  const j = await gtGet(`${GKT}/networks/${net}/tokens/${token}/info`, true).catch(() => null);
  const a = j?.data?.attributes; if (!a) return null;
  const v: TokenInfo = { web: (a.websites ?? []).filter((u: any) => typeof u === 'string').slice(0, 2), x: a.twitter_handle || '', tg: a.telegram_handle || '', dc: a.discord_url || '', desc: String(a.description || '').slice(0, 400) };
  try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), v })); } catch { /* full */ }
  return v;
}
export async function chainDexes(net: string): Promise<{ id: string; name: string }[]> {
  const k = 'pivra_dexes2_' + net;
  try { const c = JSON.parse(localStorage.getItem(k) || 'null'); if (c && Date.now() - c.t < 864e5) return c.v; } catch { /* no storage */ }
  const v: { id: string; name: string }[] = [];
  for (let page = 1; page <= 3; page++) {
    const j = await gtGet(`${GKT}/networks/${net}/dexes?page=${page}`);
    v.push(...(j?.data ?? []).map((d: any) => ({ id: String(d.id), name: String(d.attributes?.name ?? d.id) })));
    if (!j?.links?.next) break;
  }
  try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), v })); } catch { /* full */ }
  return v;
}
/** what can be shown at once from lists already on the device (null when nothing is) */
export function dexDiscoverCached(kind: DiscKind, net: string, win: Win, dexes: string[] = [], main: string[] = dexes): DexPool[] | null {
  let any = false;
  const peek = (path: string) => { const v = gtPeek(path); if (v) any = true; return v ?? []; };
  const out = discRank(kind, net, win, dexes, main, peek);
  return any ? out : null;
}
// each list page holds 20 pools: read 3 pages so the lists show up to 60
const DISC_PAGES = [1, 2, 3];
export async function dexDiscover(kind: DiscKind, net: string, win: Win, bg = false, dexes: string[] = [], main: string[] = dexes): Promise<DexPool[]> {
  discBg = bg;
  const lists = new Map<string, DexPool[]>();
  const base = net === 'all' ? '/networks' : `/networks/${net}`, only = net !== 'all' && dexes.length ? new Set(dexes) : null;
  const paths = kind === 'new' ? DISC_PAGES.map(n => `${base}/new_pools?page=${n}`)
    : [...DISC_PAGES.map(n => `${base}/trending_pools?page=${n}`), ...(only && main.length <= 3 ? main.map(d => `${base}/dexes/${d}/pools?sort=${kind === 'trending' ? 'h24_tx_count_desc' : 'h24_volume_usd_desc'}&page=1`) : [])];
  // the first page is what the user waits for; further pages and DEX lists already on hand join at once, the rest
  // come in the background (never ahead of what the user taps next) and the list redraws when they arrive
  if (!bg) listView++;
  for (const pa of paths.slice(1)) { const c = discCache.get(pa) ?? discFromDisk(pa); if (c) { discCache.set(pa, c); lists.set(pa, c.v); } }
  lists.set(paths[0], await gtList(paths[0]));
  const rest = paths.slice(1).filter(pa => !lists.has(pa) && !discLoading.has(pa));
  for (const pa of rest) { discLoading.add(pa); gtFetchList(pa, true).then(() => discFresh?.()).catch(() => {}).finally(() => discLoading.delete(pa)); }

  return discRank(kind, net, win, dexes, main, pa => lists.get(pa) ?? []);
}
// coins still on a launch curve (pump.fun and the like) have no real pool yet: their 'liquidity' is the curve's
// small virtual reserve and their volume is always many times it, so the pool-liquidity rules cannot apply to them
const onCurve = (p: DexPool) => { const d = (p.dexId || p.dex || '').toLowerCase(); return /pump-?fun|launch|curve|bonk|moonit|bags/.test(d) && !/swap|amm/.test(d); };
function discRank(kind: DiscKind, net: string, win: Win, dexes: string[], main: string[], get: (path: string) => DexPool[]): DexPool[] {
  const base = net === 'all' ? '/networks' : `/networks/${net}`, only = net !== 'all' && dexes.length ? new Set(dexes) : null;
  const pick = (a: DexPool[]) => only ? a.filter(p => only.has(p.dexId ?? '')) : a;
  if (kind === 'new') return uniq(DISC_PAGES.flatMap(n => pick(get(`${base}/new_pools?page=${n}`))));
  // a chain's list holds only 20 pools: for up to 3 chosen DEXs also take each DEX's own busiest pools (one call each, cached)
  const extra = only && main.length <= 3
    ? main.flatMap(d => get(`${base}/dexes/${d}/pools?sort=${kind === 'trending' ? 'h24_tx_count_desc' : 'h24_volume_usd_desc'}&page=1`))
    : [];
  const pools = uniq([...DISC_PAGES.flatMap(n => pick(get(`${base}/trending_pools?page=${n}`))), ...extra]);
  if (kind === 'trending') {
    // Pivra's trending cannot be bought: ranked by how many different wallets trade it and real volume;
    // pools with almost no liquidity, or volume far beyond their liquidity (wash trading), are left out
    const v = (p: DexPool) => p.st?.vol[win] ?? p.vol;
    const traders = (p: DexPool) => { const st = p.st; if (!st) return 0; const u = (st.buyers?.[win] ?? 0) + (st.sellers?.[win] ?? 0); return u || (st.buys[win] + st.sells[win]) * 0.5; };
    const score = (p: DexPool) => traders(p) * Math.log10(10 + v(p));
    return pools.filter(p => onCurve(p) ? (p.st?.vol.h24 ?? p.vol) >= 1000 : p.liq >= 5000 && (p.st?.vol.h24 ?? p.vol) <= p.liq * 80).sort((a, z) => score(z) - score(a));
  }
  // gainers, losers and volume come from the same list, keeping only pools with real liquidity (filters out most scams)
  const ok = pools.filter(p => onCurve(p) ? (p.st?.vol.h24 ?? p.vol) >= 1000 : p.liq >= 10000), c = (p: DexPool) => p.st?.chg[win] ?? p.chg, v = (p: DexPool) => p.st?.vol[win] ?? p.vol;
  if (kind === 'gainers') return ok.filter(p => c(p) > 0).sort((a, z) => c(z) - c(a));
  if (kind === 'losers') return ok.filter(p => c(p) < 0).sort((a, z) => c(a) - c(z));
  return ok.sort((a, z) => v(z) - v(a));
}
export async function dexSearch(q: string): Promise<DexPool[]> { return gtPools(await gtGet(`${GKT}/search/pools?query=${encodeURIComponent(q)}&${GT_INC}&page=1`)); }
/** the first of these to succeed; fails only when all fail */
const firstOk = <T>(ps: Promise<T>[]) => new Promise<T>((ok, no) => { let left = ps.length; for (const p of ps) p.then(ok, e => { if (--left === 0) no(e); }); });
// DEX coins often go minutes or hours without a trade, and no trade means no candle. Each candle takes the same width
// on screen, so the time axis came out uneven. Quiet stretches get flat candles at the last price (no volume),
// up to now when showing the latest, like other charts do.
async function gkBars(sym: string, tf: string, end?: number, limit = 1000, bg = false): Promise<Bar[]> {
  const b = await gkBarsRaw(sym, tf, end, limit, bg), ms = IVMS[tf];
  if (!ms || !b.length) return b;
  // older pages fill up to where the newer page starts, so pages join without a jump
  const out: Bar[] = [], stop = Math.max(b[b.length - 1].t, Math.floor((end ?? Date.now()) / ms) * ms);
  for (let i = 0; i < b.length; i++) {
    const x = b[i]; out.push(x);
    const next = i + 1 < b.length ? b[i + 1].t : stop + ms;
    for (let t = x.t + ms; t < next && out.length < 20000; t += ms) out.push({ t, o: x.c, h: x.c, l: x.c, c: x.c, v: 0 });
  }
  return out.length > 5000 ? out.slice(-5000) : out;
}
// pools and timeframes Pivra's own engine has served in full before: worth waiting a moment for
const OWN_OK = new Set<string>();
async function gkBarsRaw(sym: string, tf: string, end?: number, limit = 1000, bg = false): Promise<Bar[]> {
  const { net, addr } = gtSym(sym);
  // a coin Binance Alpha also lists: candles straight from Binance (instant, and down to one second)
  const tok = DEX_POOLS[`DEX:${net}:${addr}`]?.token ?? '';
  const aid = tok && ALPHA_TF.has(tf) ? await alphaOf(net, tok).catch(() => null) : null;
  if (aid) { try { const b = await alphaKlines(aid, tf, limit, end); if (b.length) return b.filter(x => !end || x.t <= end); } catch { /* the usual sources below */ } }
  if (tf === '1s') return secBars(net, addr, end);
  const [unit, agg] = GT_TF[tf];
  const gtUrl = `${GKT}/networks/${net}/pools/${addr}/ohlcv/${unit}?aggregate=${agg}&limit=${limit}&currency=usd${end ? `&before_timestamp=${Math.floor(end / 1000)}` : ''}`;
  // Pivra's own engine first: candles built straight from the chain's swaps. If it has not answered with enough
  // history within 1.5 s (or cannot read this pool), the old path starts too and whichever is usable first is used.
  const ok = OWN_OK.has(`${net}:${addr}:${tf}`);
  const own = ownBars(net, addr, tf, DEX_POOLS[`DEX:${net}:${addr}`]?.token ?? '', limit, end ? Math.floor(end / 1000) : undefined)
    .then(o => { const n = o?.data?.attributes?.ohlcv_list?.length ?? 0; if (limit > 3 ? n >= 2 && o?.meta?.covered : n >= 1) { if (limit > 3) OWN_OK.add(`${net}:${addr}:${tf}`); return o; } throw new Error('own: not enough'); });
  own.catch(() => {});
  let j: any;
  try { j = await Promise.race([own, new Promise((_, no) => setTimeout(() => no(new Error('slow')), ok ? 1500 : 0))]); }
  catch {
    const gt = gtGet(gtUrl, bg); gt.catch(() => {});
    try { j = await firstOk([own, gt]); }
    catch { try { j = await gt; } catch (e: any) { if (/HTTP 404/.test(String(e?.message))) return []; throw e; } } // brand-new pool: no candles indexed yet
  }
  let rows: any[] = j?.data?.attributes?.ohlcv_list ?? [];
  // the server's copy can fall behind when the data service is refusing it: if the newest candle is well behind the
  // clock while the coin is trading, ask the data service straight from this device once
  const newest = rows.length ? Math.max(...rows.slice(0, 3).map(r => r[0] * 1000)) : 0, step = (IVMS[tf] ?? 60e3);
  const trading = (DEX_POOLS[`DEX:${net}:${addr}`]?.st?.buys.h1 ?? 1) + (DEX_POOLS[`DEX:${net}:${addr}`]?.st?.sells.h1 ?? 0) > 0;
  if (!end && limit > 3 && trading && newest && Date.now() - newest > Math.max(12 * 60e3, 3 * step) && j?.meta?.src !== 'pivra-own') {
    try { const d = await gtGet(gtUrl, bg, true); const r2: any[] = d?.data?.attributes?.ohlcv_list ?? []; if (r2.length && r2[0][0] * 1000 > newest) rows = r2; } catch { /* keep what we have */ }
  }
  return rows.map(r => ({ t: r[0] * 1000, o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5] })).filter(b => !end || b.t <= end).sort((a, b) => a.t - b.t);
}
// one-second candles for a coin Alpha does not list: built from the pool's latest trades (recent seconds only)
async function secBars(net: string, addr: string, end?: number): Promise<Bar[]> {
  if (end) return [];
  const hist = await Promise.race([dexTrades(net, addr).catch(() => [] as DexTrade[]), new Promise<DexTrade[]>(r => setTimeout(() => r([]), 1500))]);
  const seen = new Set<string>(), tr: DexTrade[] = [];
  for (const x of [...liveRecent(net, addr), ...hist]) { if (x.tx && seen.has(x.tx)) continue; seen.add(x.tx); if (x.t > 0 && x.price > 0) tr.push(x); }
  tr.sort((a, b) => a.t - b.t);
  const out: Bar[] = [];
  for (const x of tr) {
    const t = Math.floor(x.t / 1000) * 1000, last = out[out.length - 1];
    if (last && last.t === t) { if (x.price > last.h) last.h = x.price; if (x.price < last.l) last.l = x.price; last.c = x.price; last.v += x.usd; }
    else out.push({ t, o: last ? last.c : x.price, h: Math.max(x.price, last ? last.c : x.price), l: Math.min(x.price, last ? last.c : x.price), c: x.price, v: x.usd });
  }
  return out;
}
const ppOf = (v: number) => v >= 1000 ? 2 : v >= 1 ? 4 : v > 0 ? Math.min(12, Math.ceil(-Math.log10(v)) + 4) : 2;
export const dex: Source = {
  id: 'dex', name: 'DEX', tfs: new Set([...Object.keys(GT_TF), '1s']),
  async info(sym) { const p = DEX_POOLS[`DEX:${sym}`] ?? await gtPool(sym); return { base: p.base, quote: 'USD', pp: ppOf(p.price) }; },
  klines: (sym, tf, end) => gkBars(sym, tf, end),
  async tickers() { return {}; },
  // no public live stream for pools: poll gently (the free API allows ~30 calls a minute)
  streamKlines: (sym, tf, onBar, onStatus) => {
    const { net, addr } = gtSym(sym), al = alphaNow(net, DEX_POOLS[`DEX:${net}:${addr}`]?.token ?? '');
    // Alpha coins update every second (1s frame) or two; one-second frames of other coins follow their trades
    const live = !al && liveOk(net, addr), pk = `DEX:${net}:${addr}`;
    const every = al ? (tf === '1s' ? 1000 : 2000) : live ? 180000 : tf === '1s' ? 5000 : (OWN_NETS.has(sym.split(':')[0]) && /:0x[0-9a-fA-F]{40}$/.test(sym)) ? 15000 : 60000;
    if (!live) return pollKlines(() => gkBars(sym, tf, undefined, 3, true), onBar, onStatus, every);
    // every trade read from the chain moves the last candle at once; the slower history poll only fills gaps
    const T = parseTf(tf); let cur: Bar | null = null, liveT = 0;
    const put = (b: Bar) => {
      if (cur && b.t < cur.t) return;
      if (cur && b.t === cur.t && liveT === b.t) b = { t: b.t, o: cur.o, h: Math.max(cur.h, b.h), l: Math.min(cur.l, b.l), c: cur.c, v: Math.max(cur.v, b.v) };
      cur = { ...b }; onBar(b);
    };
    const stopPoll = pollKlines(() => gkBars(sym, tf, undefined, 3, true), put, onStatus, every);
    const apply = (x: { t: number; price: number; usd: number }) => {
      if (!(x.price > 0) || !T) return;
      const t = bucketStart(T, x.t);
      if (cur && t < cur.t) return;
      const c: Bar | null = cur;
      cur = c && c.t === t ? { t, o: c.o, h: Math.max(c.h, x.price), l: Math.min(c.l, x.price), c: x.price, v: c.v + x.usd } : { t, o: c ? c.c : x.price, h: Math.max(x.price, c ? c.c : x.price), l: Math.min(x.price, c ? c.c : x.price), c: x.price, v: x.usd };
      if (c && t > c.t && t - c.t <= 600 * T.ms) for (let g = c.t + T.ms; g < t; g += T.ms) onBar({ t: g, o: c.c, h: c.c, l: c.c, c: c.c, v: 0 });
      liveT = t; onBar({ ...cur }); onStatus('live');
    };
    // candle history from the data service lags a few minutes behind: rebuild those minutes from the latest trades at
    // once (whole candles only; the oldest one in the list may be missing its start), then the live feed carries on
    let caught = false, held: { t: number; price: number; usd: number }[] = [];
    dexTrades(net, addr).then(tr => {
      const s = tr.filter(x => x.t > 0 && x.price > 0).sort((a, z) => a.t - z.t);
      if (T && s.length > 1) { const first = bucketStart(T, s[0].t); for (const x of s) if (bucketStart(T, x.t) > first) apply(x); }
    }).catch(() => {}).finally(() => { caught = true; for (const x of held) apply(x); held = []; });
    const stopLive = livePrice(net, addr, DEX_POOLS[pk]?.token ?? '', () => DEX_POOLS[pk]?.price ?? 0, x => { if (caught) apply(x); else held.push(x); });
    return () => { stopPoll(); stopLive(); };
  },
  // price every 10 s from DexScreener; GeckoTerminal only if DexScreener does not have the pool
  streamTicker: (sym, onTick) => pollTicker(async () => (await dexPrices([sym]).catch(() => ({} as Record<string, Tick>)))[sym] ?? dexTicker(await gtPool(sym, 90000, true)), onTick, 10000),
};

export const SOURCES: Source[] = [binance, bybit, okx, coinbase, bitget, kucoin, gate, mexc];
export const SRC: Record<string, Source> = Object.fromEntries([...SOURCES, dex].map(s => [s.id, s]));
/** symbols are "BTCUSDT" on Binance (kept as before) and "BYBIT:BTCUSDT" / "OKX:BTCUSDT" elsewhere */
export function parseSym(key: string): { src: Source; sym: string } {
  const i = key.indexOf(':');
  if (i < 0) return { src: binance, sym: key };
  return { src: SRC[key.slice(0, i).toLowerCase()] ?? binance, sym: key.slice(i + 1) };
}
export const keyOf = (src: Source, sym: string) => src.id === 'binance' ? sym : `${src.id.toUpperCase()}:${sym}`;

// ================= our own timeframes =================
// Any timeframe an exchange does not offer is built here from a smaller one it does offer
// (2H from 1H, 10s from 1s, 1W from 1D, 3M from 1M...), live updates included.
export interface Tf { id: string; n: number; u: 's' | 'm' | 'h' | 'd' | 'w' | 'M'; ms: number; label: string }
const UNIT_MS = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5, M: 2592e6 };
export function parseTf(id: string): Tf | null {
  const m = /^(\d+)([smhdwM])$/.exec(id); if (!m) return null;
  const n = +m[1], u = m[2] as Tf['u']; if (!n) return null;
  const label = n + (u === 's' ? 's' : u === 'm' ? 'm' : u === 'h' ? 'H' : u === 'd' ? 'D' : u === 'w' ? 'W' : 'M');
  return { id, n, u, ms: n * UNIT_MS[u], label };
}
const FIXED = new Set(['s', 'm', 'h', 'd']);
const MONDAY = 4 * 864e5; // 1970-01-05 was a Monday
/** start of the candle that contains time t */
export function bucketStart(tf: Tf, t: number) {
  if (FIXED.has(tf.u)) return Math.floor(t / tf.ms) * tf.ms;
  if (tf.u === 'w') return Math.floor((t - MONDAY) / tf.ms) * tf.ms + MONDAY;
  const d = new Date(t), k = d.getUTCFullYear() * 12 + d.getUTCMonth(), b = Math.floor(k / tf.n) * tf.n;
  return Date.UTC(Math.floor(b / 12), b % 12, 1);
}
/** the native timeframe to build from: the largest one that fits evenly (null = can't build) */
export function baseFor(src: Source, id: string): string | null {
  if (src.tfs.has(id)) return id;
  const t = parseTf(id); if (!t) return null;
  let best: Tf | null = null;
  for (const nid of src.tfs) {
    const b = parseTf(nid); if (!b || b.ms >= t.ms) continue;
    let ok = false;
    if (FIXED.has(t.u)) ok = FIXED.has(b.u) && t.ms % b.ms === 0;
    else if (t.u === 'w') ok = (b.u === 'w' && t.n % b.n === 0) || (b.u === 'd' && b.n === 1) || (FIXED.has(b.u) && 864e5 % b.ms === 0 && b.ms >= 36e5);
    else ok = (b.u === 'M' && t.n % b.n === 0) || (b.u === 'd' && b.n === 1);
    if (ok && (!best || b.ms > best.ms)) best = b;
  }
  return best ? best.id : null;
}
export const canTf = (src: Source, id: string) => baseFor(src, id) !== null;
/** candles of a bigger timeframe built from smaller ones */
export const aggregateBars = (tf: Tf, base: Bar[]) => aggregate(tf, base);
function aggregate(tf: Tf, base: Bar[]): Bar[] {
  const out: Bar[] = []; let cur: Bar | null = null;
  for (const b of base) {
    const s = bucketStart(tf, b.t);
    if (!cur || cur.t !== s) { cur = { t: s, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }; out.push(cur); }
    else { if (b.h > cur.h) cur.h = b.h; if (b.l < cur.l) cur.l = b.l; cur.c = b.c; cur.v += b.v; }
  }
  return out;
}
/** candles for any timeframe, ending at `end` (or now), oldest first */
export async function loadBars(src: Source, sym: string, id: string, end?: number): Promise<Bar[]> {
  const base = baseFor(src, id); if (!base) throw new Error(`${id} is not available on ${src.name}`);
  if (base === id) return src.klines(sym, id, end);
  const tf = parseTf(id)!, bms = parseTf(base)!.ms, factor = Math.max(1, Math.round(tf.ms / bms));
  // enough small candles for ~500 big ones, fetched in parallel (one page ≈ 1000 small candles), not one after another
  const first = await src.klines(sym, base, end); if (!first.length) return [];
  const pages = Math.min(4, Math.ceil(500 * factor / Math.max(1, first.length)) - 1);
  const span = first[first.length - 1].t - first[0].t + bms;
  const more = await Promise.all(Array.from({ length: Math.max(0, pages) }, (_, k) => src.klines(sym, base, first[0].t - 1 - k * span).catch(() => [] as Bar[])));
  const byT = new Map<number, Bar>();
  for (const b of [...more.flat(), ...first]) byT.set(b.t, b);
  const raw = [...byT.values()].sort((a, b) => a.t - b.t);
  const out = aggregate(tf, raw);
  // the oldest candle may be missing its start: drop it (it is completed by the next history page)
  if (out.length > 1 && raw[0].t > out[0].t) out.shift();
  return out;
}
/** live candles for any timeframe */
export function streamBars(src: Source, sym: string, id: string, seed: Bar[], onBar: (b: Bar) => void, onStatus: (s: 'live' | 'err') => void) {
  const base = baseFor(src, id)!;
  if (base === id) return src.streamKlines(sym, id, onBar, onStatus);
  const tf = parseTf(id)!;
  // keep the base candles of the current period so the period candle can be rebuilt on every update
  const recent = new Map<number, Bar>();
  let last: Bar | null = seed[seed.length - 1] ?? null;
  return src.streamKlines(sym, base, b => {
    const s = bucketStart(tf, b.t);
    for (const k of recent.keys()) if (bucketStart(tf, k) < s) recent.delete(k);
    recent.set(b.t, b);
    const parts = [...recent.values()].filter(x => bucketStart(tf, x.t) === s).sort((x, y) => x.t - y.t);
    let agg = aggregate(tf, parts)[0];
    // the period started before we began listening: merge with the candle we already have
    if (last && last.t === s && parts[0].t > s) agg = { t: s, o: last.o, h: Math.max(last.h, agg.h), l: Math.min(last.l, agg.l), c: agg.c, v: Math.max(last.v, agg.v) };
    else if (last && last.t !== s) last = null;
    onBar(agg);
  }, onStatus);
}
