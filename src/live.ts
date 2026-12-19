// Live on-chain trades, read straight from the chain on the viewer's device — no data company in between.
// Solana: the pool's transactions arrive as they confirm (logsSubscribe), and each one is read once for the trader's
// wallet and how much moved through the pool's vaults. EVM (Ethereum, Base, BNB Chain): the pool's Swap events arrive
// as they are mined (eth_subscribe), and the sender of each transaction is the trader.
// One feed per pool is shared by everything showing that pool (the chart and the trades list).
import type { DexTrade } from './sources';

const WS: Record<string, string> = { solana: 'wss://solana-rpc.publicnode.com', eth: 'wss://ethereum-rpc.publicnode.com', base: 'wss://base-rpc.publicnode.com', bsc: 'wss://bsc-rpc.publicnode.com', arbitrum: 'wss://arbitrum-one-rpc.publicnode.com', polygon_pos: 'wss://polygon-bor-rpc.publicnode.com', avax: 'wss://avalanche-c-chain-rpc.publicnode.com', optimism: 'wss://optimism-rpc.publicnode.com', linea: 'wss://linea-rpc.publicnode.com', sonic: 'wss://sonic-rpc.publicnode.com', unichain: 'wss://unichain-rpc.publicnode.com', mantle: 'wss://mantle-rpc.publicnode.com', celo: 'wss://celo-rpc.publicnode.com', scroll: 'wss://scroll-rpc.publicnode.com', berachain: 'wss://berachain-rpc.publicnode.com', hyperevm: 'wss://hyperliquid-rpc.publicnode.com', soneium: 'wss://soneium-rpc.publicnode.com', ink: 'wss://ink-rpc.publicnode.com' };
const HTTP: Record<string, string> = { solana: 'https://solana-rpc.publicnode.com', eth: 'https://ethereum-rpc.publicnode.com', base: 'https://base-rpc.publicnode.com', bsc: 'https://bsc-rpc.publicnode.com', arbitrum: 'https://arbitrum-one-rpc.publicnode.com', polygon_pos: 'https://polygon-bor-rpc.publicnode.com', avax: 'https://avalanche-c-chain-rpc.publicnode.com', optimism: 'https://optimism-rpc.publicnode.com', linea: 'https://linea-rpc.publicnode.com', sonic: 'https://sonic-rpc.publicnode.com', unichain: 'https://unichain-rpc.publicnode.com', mantle: 'https://mantle-rpc.publicnode.com', celo: 'https://celo-rpc.publicnode.com', scroll: 'https://scroll-rpc.publicnode.com', berachain: 'https://berachain-rpc.publicnode.com', hyperevm: 'https://hyperliquid-rpc.publicnode.com', soneium: 'https://soneium-rpc.publicnode.com', ink: 'https://ink-rpc.publicnode.com' };
const WSOL = 'So11111111111111111111111111111111111111112';
const SOL_STABLE = new Set(['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
const NATIVE: Record<string, string> = { eth: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', base: '0x4200000000000000000000000000000000000006', bsc: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', arbitrum: '0x82af49447d8a07e3bd95bd0d56f35241523fbab1', polygon_pos: '0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270', avax: '0xb31f66aa3c1e785363f0875a1b74e27b85fd66c7', optimism: '0x4200000000000000000000000000000000000006', linea: '0xe5d7c2a44ffddf6b295a15c148167daaaf5cf34f', sonic: '0x039e2fb66102314ce7b64ce5ce3e5183bc94ad38', unichain: '0x4200000000000000000000000000000000000006', celo: '0x471ece3750da237f93b8e339c536989b8978a438', scroll: '0x5300000000000000000000000000000000000004', berachain: '0x6969696969696969696969696969696969696969', hyperevm: '0x5555555555555555555555555555555555555555', soneium: '0x4200000000000000000000000000000000000006', ink: '0x4200000000000000000000000000000000000006' };
const EVM_STABLE = new Set(['0x55d398326f99059ff775485246999027b3197955', '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d', '0xdac17f958d2ee523a2206206994597c13d831ec7', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', '0xfde4c96c8593536e31f229ea8f37b2ada2699bb2']);
const NATIVE_PAIR: Record<string, string> = { solana: 'SOLUSDT', eth: 'ETHUSDT', base: 'ETHUSDT', bsc: 'BNBUSDT', arbitrum: 'ETHUSDT', polygon_pos: 'POLUSDT', avax: 'AVAXUSDT', optimism: 'ETHUSDT', linea: 'ETHUSDT', sonic: 'SUSDT', unichain: 'ETHUSDT', celo: 'CELOUSDT', scroll: 'ETHUSDT', berachain: 'BERAUSDT', hyperevm: 'HYPEUSDT', soneium: 'ETHUSDT', ink: 'ETHUSDT' };
// Swap events: Uniswap v2 style, Uniswap v3 style, PancakeSwap v3
const T_V2 = '0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822';
const T_V3 = '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67';
const T_PV3 = '0x19b47279256b2a23a1665c810c8d55a1758940ee09377d4f8d26497a3577dc83';

/** chains and pools a live feed can follow */
export const liveOk = (net: string, pool: string) => net === 'solana' ? /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(pool) : !!WS[net] && /^0x[0-9a-fA-F]{40}$/.test(pool);

// native coin prices in USD (SOL, ETH, BNB), from Binance, refreshed every 20 seconds while needed
const natUsd: Record<string, { p: number; at: number }> = {};
async function nativeUsd(net: string): Promise<number> {
  const pair = NATIVE_PAIR[net], c = natUsd[pair];
  if (c && Date.now() - c.at < 20000) return c.p;
  try { const j = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${pair}`).then(r => r.json()); const p = +j.price; if (p > 0) natUsd[pair] = { p, at: Date.now() }; } catch { /* keep the last */ }
  return natUsd[pair]?.p ?? 0;
}
const rpc = (net: string, method: string, params: unknown[]) => fetch(HTTP[net], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(8000) }).then(r => r.json()).then(j => { if (j.error) throw new Error(j.error.message); return j.result; });

/** a price move of a pool: the price after it and the dollars that changed hands */
export interface LivePx { t: number; price: number; usd: number }
interface Feed { subs: Set<(t: DexTrade) => void>; psubs: Set<(p: LivePx) => void>; recent: DexTrade[]; stop: () => void; ok: boolean; vault: boolean; need?: () => void }
const feeds = new Map<string, Feed>();

/** the latest live trades of a pool (newest first), while a feed is running */
export const liveRecent = (net: string, pool: string) => feeds.get(net + ':' + pool)?.recent ?? [];

/** follow a pool's trades as they happen; `refUsd` is the pool's last known USD price, used when the quote coin's
 *  price is not known directly. Returns a function that stops following. */
function feedOf(net: string, pool: string, token: string, refUsd: () => number): Feed {
  const key = net + ':' + pool;
  let f = feeds.get(key);
  if (!f) {
    const feed: Feed = { subs: new Set(), psubs: new Set(), recent: [], stop: () => {}, ok: true, vault: false };
    const px = (p: LivePx) => { for (const s of feed.psubs) s(p); };
    // a trade also moves the price, unless the pool's vaults already give every price move sooner
    const emit = (t: DexTrade) => { feed.recent.unshift(t); if (feed.recent.length > 300) feed.recent.length = 300; for (const s of feed.subs) s(t); if (!feed.vault) px({ t: t.t, price: t.price, usd: t.usd }); };
    if (net === 'solana') {
      // the trade feed (one extra call per trade, for wallets) runs only for the trades list, or when the vaults can't be read
      let a: (() => void) | null = null;
      feed.need = () => { if (!a) a = solFeed(pool, token, refUsd, emit); };
      const b = solVaults(pool, token, refUsd, px, ok => { feed.vault = ok; if (!ok && feed.psubs.size) feed.need?.(); });
      feed.stop = () => { a?.(); b(); };
    } else feed.stop = evmFeed(net, pool, token, refUsd, emit, px);
    feeds.set(key, feed); f = feed;
  }
  return f;
}
function release(key: string) { const g = feeds.get(key); if (g && !g.subs.size && !g.psubs.size) { g.stop(); feeds.delete(key); } }
export function liveTrades(net: string, pool: string, token: string, refUsd: () => number, onTrade: (t: DexTrade) => void): () => void {
  if (!liveOk(net, pool)) return () => {};
  const f = feedOf(net, pool, token, refUsd); f.subs.add(onTrade); f.need?.();
  return () => { f.subs.delete(onTrade); release(net + ':' + pool); };
}
/** every price move of a pool as soon as the chain has it (for the live candle) */
export function livePrice(net: string, pool: string, token: string, refUsd: () => number, onPx: (p: LivePx) => void): () => void {
  if (!liveOk(net, pool)) return () => {};
  const f = feedOf(net, pool, token, refUsd); f.psubs.add(onPx);
  return () => { f.psubs.delete(onPx); release(net + ':' + pool); };
}

// a WebSocket that reconnects after a drop until stopped
function socket(url: string, sub: object, onMsg: (j: any) => void): () => void {
  let ws: WebSocket | null = null, dead = false, wait = 1000;
  const open = () => {
    if (dead) return;
    ws = new WebSocket(url);
    ws.onopen = () => { wait = 1000; ws?.send(JSON.stringify(sub)); };
    ws.onmessage = m => { try { const j = JSON.parse(m.data); if (j.method) onMsg(j.params?.result); } catch { /* skip */ } };
    ws.onclose = () => { if (!dead) { setTimeout(open, wait); wait = Math.min(wait * 2, 15000); } };
    ws.onerror = () => { try { ws?.close(); } catch { /* closed */ } };
  };
  open();
  return () => { dead = true; try { ws?.close(); } catch { /* closed */ } };
}

// runs jobs a few at a time; when a busy pool outruns the reader, the oldest waiting jobs are dropped (newest matter)
function queue(par: number, cap: number) {
  const q: (() => Promise<void>)[] = []; let run = 0;
  const next = () => { while (run < par && q.length) { const job = q.shift()!; run++; job().catch(() => {}).finally(() => { run--; next(); }); } };
  return (job: () => Promise<void>) => { q.push(job); if (q.length > cap) q.splice(0, q.length - cap); next(); };
}

function solFeed(pool: string, token: string, refUsd: () => number, emit: (t: DexTrade) => void): () => void {
  const add = queue(3, 40);
  let calib = 0; // USD per unit of an unknown quote coin, worked out once from the pool's USD price
  const read = async (sig: string, seen: number) => {
    let tx: any = null;
    for (let i = 0; i < 3 && !tx; i++) { tx = await rpc('solana', 'getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]).catch(() => null); if (!tx) await new Promise(r => setTimeout(r, 700)); }
    if (!tx?.meta || tx.meta.err) return;
    const keys: string[] = (tx.transaction?.message?.accountKeys ?? []).map((k: any) => typeof k === 'string' ? k : k.pubkey);
    const who = keys[0] ?? '';
    // token balance changes per (owner, mint), skipping the trader's own accounts
    const d = new Map<string, { owner: string; mint: string; amt: number }>();
    const bal = (list: any[], sign: number) => { for (const b of list ?? []) { if (b.owner === who) continue; const k = b.owner + '|' + b.mint, x = d.get(k) ?? { owner: b.owner, mint: b.mint, amt: 0 }; x.amt += sign * (+(b.uiTokenAmount?.uiAmountString ?? 0) || 0); d.set(k, x); } };
    bal(tx.meta.preTokenBalances, -1); bal(tx.meta.postTokenBalances, 1);
    // the pool's vault of the coin: owned by the pool if it can be told apart, else the biggest move of that coin
    // the coin: the one given, or (opened from a link before its details arrived) the mint that is not SOL or a dollar coin
    const mint = token || [...d.values()].filter(x => x.amt !== 0 && x.mint !== WSOL && !SOL_STABLE.has(x.mint)).sort((a, z) => Math.abs(z.amt) - Math.abs(a.amt))[0]?.mint;
    if (!mint) return;
    const tokRows = [...d.values()].filter(x => x.mint === mint && x.amt !== 0);
    const vb = tokRows.find(x => x.owner === pool) ?? tokRows.sort((a, z) => Math.abs(z.amt) - Math.abs(a.amt))[0];
    if (!vb) return;
    const qRow = [...d.values()].filter(x => x.owner === vb.owner && x.mint !== mint && x.amt !== 0).sort((a, z) => Math.abs(z.amt) - Math.abs(a.amt))[0];
    let dq = 0, qMint = '';
    if (qRow) { dq = qRow.amt; qMint = qRow.mint; }
    else { const i = keys.indexOf(pool); if (i >= 0) { dq = ((tx.meta.postBalances?.[i] ?? 0) - (tx.meta.preBalances?.[i] ?? 0)) / 1e9; qMint = WSOL; } } // bonding curves hold plain SOL
    if (!dq || Math.sign(dq) === Math.sign(vb.amt)) return;
    const buy = vb.amt < 0, amt = Math.abs(vb.amt), pq = Math.abs(dq) / amt;
    let qUsd = qMint === WSOL ? await nativeUsd('solana') : SOL_STABLE.has(qMint) ? 1 : calib;
    if (!qUsd) { const r = refUsd(); if (r > 0 && pq > 0) qUsd = calib = r / pq; }
    if (!qUsd) return;
    emit({ t: tx.blockTime ? Math.max(tx.blockTime * 1000, seen - 2000) : seen, buy, usd: Math.abs(dq) * qUsd, amt, price: pq * qUsd, who, tx: sig });
  };
  return socket(WS.solana, { jsonrpc: '2.0', id: 1, method: 'logsSubscribe', params: [{ mentions: [pool] }, { commitment: 'confirmed' }] }, r => {
    const v = r?.value; if (!v?.signature || v.err) return;
    const seen = Date.now(); add(() => read(v.signature, seen));
  });
}

// ---------- Solana: the pool's own vaults, read as they change ----------
// Every swap changes the pool's two vaults (the coin and SOL / a dollar coin). Subscribing to those two accounts at the
// earliest stage the network offers ('processed') gives each new price straight from the balances, with no second
// call: price = quote vault / coin vault, volume = the change of the quote vault. Launch curves keep both reserves in
// one account. Pool kinds read: PumpSwap, pump.fun curves, Raydium AMM v4 and Raydium CPMM; others use the trade feed.
const P_SWAP = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA', P_FUN = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
const P_RAY4 = '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8', P_CPMM = 'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C';
const A58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58(b: Uint8Array): string { let n = BigInt(0); const k = BigInt(256), f = BigInt(58); for (const x of b) n = n * k + BigInt(x); let s = ''; while (n > BigInt(0)) { s = A58[Number(n % f)] + s; n /= f; } for (const x of b) { if (x === 0) s = '1' + s; else break; } return s; }
const b64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const u64 = (d: Uint8Array, o: number) => Number(new DataView(d.buffer, d.byteOffset).getBigUint64(o, true));
const pk = (d: Uint8Array, o: number) => b58(d.subarray(o, o + 32));
const isQ = (m: string) => m === WSOL || SOL_STABLE.has(m);
async function solPool(pool: string, token: string) {
  const r = await rpc('solana', 'getMultipleAccounts', [[pool], { encoding: 'base64', commitment: 'processed' }]);
  const a = r?.value?.[0]; if (!a) return null;
  const d = b64(a.data[0]), o = a.owner as string;
  let m: { kind: string; mb: string; mq: string; vb: string; vq: string; db?: number; dq?: number } | null = null;
  if (o === P_SWAP) m = { kind: 'v', mb: pk(d, 43), mq: pk(d, 75), vb: pk(d, 139), vq: pk(d, 171) };
  else if (o === P_RAY4 && d.length >= 464) m = { kind: 'v', mb: pk(d, 400), mq: pk(d, 432), vb: pk(d, 336), vq: pk(d, 368), db: u64(d, 32), dq: u64(d, 40) };
  else if (o === P_CPMM && d.length >= 333) m = { kind: 'v', mb: pk(d, 168), mq: pk(d, 200), vb: pk(d, 72), vq: pk(d, 104), db: d[331], dq: d[332] };
  else if (o === P_FUN && d.length >= 49) return { kind: 'curve', mb: token, mq: WSOL, vb: pool, vq: pool, db: 6, dq: 9 };
  if (!m) return null;
  if (token ? m.mq === token : isQ(m.mb) && !isQ(m.mq)) m = { ...m, mb: m.mq, mq: m.mb, vb: m.vq, vq: m.vb, db: m.dq, dq: m.db };
  if (!isQ(m.mq)) return null;
  if (m.db == null || m.dq == null) {
    const x = await rpc('solana', 'getMultipleAccounts', [[m.mb, m.mq], { encoding: 'base64' }]);
    m.db = b64(x.value[0].data[0])[44]; m.dq = b64(x.value[1].data[0])[44];
  }
  return m as { kind: string; mb: string; mq: string; vb: string; vq: string; db: number; dq: number };
}
function solVaults(pool: string, token: string, refUsd: () => number, px: (p: LivePx) => void, ready: (ok: boolean) => void): () => void {
  let dead = false, ws: WebSocket | null = null, wait = 1000;
  let rb = 0, rq = 0, lastQ = 0, timer = 0, calib = 0;
  const point = async (meta: { mq: string; db: number; dq: number }) => {
    if (!(rb > 0) || !(rq > 0)) return;
    const pq = (rq / 10 ** meta.dq) / (rb / 10 ** meta.db);
    let q = meta.mq === WSOL ? await nativeUsd('solana') : SOL_STABLE.has(meta.mq) ? 1 : calib;
    if (!q) { const r = refUsd(); if (r > 0 && pq > 0) q = calib = r / pq; }
    if (!q || !isFinite(pq) || pq <= 0) return;
    const usd = lastQ ? Math.abs(rq - lastQ) / 10 ** meta.dq * q : 0; lastQ = rq;
    if (usd > 0 || !lastQ) px({ t: Date.now(), price: pq * q, usd });
  };
  (async () => {
    const meta = await solPool(pool, token).catch(() => null);
    if (!meta || dead) { ready(false); return; }
    ready(true);
    const open = () => {
      if (dead) return;
      ws = new WebSocket(WS.solana); const ids = new Map<number, string>();
      ws.onopen = () => { wait = 1000; const opt = { encoding: 'base64', commitment: 'processed' };
        if (meta.kind === 'curve') ws?.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'accountSubscribe', params: [pool, opt] }));
        else { ws?.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'accountSubscribe', params: [meta.vb, opt] })); ws?.send(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'accountSubscribe', params: [meta.vq, opt] })); } };
      ws.onmessage = m => {
        let j: any; try { j = JSON.parse(m.data); } catch { return; }
        if (j.id && j.result != null) { ids.set(j.result, j.id === 1 ? 'b' : 'q'); return; }
        if (j.method !== 'accountNotification') return;
        const side = ids.get(j.params.subscription), d = b64(j.params.result.value.data[0]);
        if (meta.kind === 'curve') { rb = u64(d, 8); rq = u64(d, 16); void point(meta); return; }
        if (side === 'b') rb = u64(d, 64); else if (side === 'q') rq = u64(d, 64); else return;
        // both vaults change in the same swap: the price is taken once the second one has arrived (or 60 ms later)
        clearTimeout(timer); timer = window.setTimeout(() => void point(meta), 60);
      };
      ws.onclose = () => { if (!dead) { setTimeout(open, wait); wait = Math.min(wait * 2, 15000); } };
      ws.onerror = () => { try { ws?.close(); } catch { /* closed */ } };
    };
    // the starting balances, so the first change already gives a full price
    try {
      if (meta.kind === 'curve') { const r = await rpc('solana', 'getMultipleAccounts', [[pool], { encoding: 'base64', commitment: 'processed' }]); const d = b64(r.value[0].data[0]); rb = u64(d, 8); rq = u64(d, 16); }
      else { const r = await rpc('solana', 'getMultipleAccounts', [[meta.vb, meta.vq], { encoding: 'base64', commitment: 'processed' }]); rb = u64(b64(r.value[0].data[0]), 64); rq = u64(b64(r.value[1].data[0]), 64); }
      lastQ = rq;
    } catch { /* the first change fills them */ }
    open();
  })();
  return () => { dead = true; clearTimeout(timer); try { ws?.close(); } catch { /* closed */ } };
}

function evmFeed(net: string, pool: string, token: string, refUsd: () => number, emit: (t: DexTrade) => void, px: (p: LivePx) => void): () => void {
  const add = queue(4, 40), tok = token.toLowerCase();
  const word = (h: string, i: number) => BigInt('0x' + (h.slice(2 + i * 64, 2 + (i + 1) * 64) || '0'));
  const H = BigInt(2) ** BigInt(255), F = H * BigInt(2), signed = (v: bigint) => v >= H ? v - F : v;
  // which side of the pool is the coin, and the decimals of both sides (read once)
  const info = (async () => {
    const call = (to: string, data: string) => rpc(net, 'eth_call', [{ to, data }, 'latest']) as Promise<string>;
    const [a, b] = await Promise.all([call(pool, '0x0dfe1681'), call(pool, '0xd21220a7')]);
    const t0 = '0x' + a.slice(-40), t1 = '0x' + b.slice(-40);
    const [d0, d1] = await Promise.all([call(t0, '0x313ce567'), call(t1, '0x313ce567')]).then(x => x.map(h => Number(BigInt(h))));
    const coin0 = t0 === tok || (t1 !== tok && !(t0 === NATIVE[net] || EVM_STABLE.has(t0)));
    return { coin0, quote: coin0 ? t1 : t0, dc: coin0 ? d0 : d1, dq: coin0 ? d1 : d0 };
  })();
  info.catch(() => {});
  let calib = 0;
  const read = async (l: any, seen: number) => {
    const I = await info, h: string = l.data ?? '0x';
    let a0: number, a1: number; // what the pool received (+) or paid out (−) of each side, in raw units
    if (l.topics?.[0] === T_V2) { a0 = Number(word(h, 0) - word(h, 2)); a1 = Number(word(h, 1) - word(h, 3)); }
    else { a0 = Number(signed(word(h, 0))); a1 = Number(signed(word(h, 1))); }
    const dc = (I.coin0 ? a0 : a1) / 10 ** I.dc, dq = (I.coin0 ? a1 : a0) / 10 ** I.dq;
    if (!dc || !dq || Math.sign(dc) === Math.sign(dq)) return;
    const buy = dc < 0, amt = Math.abs(dc), pq = Math.abs(dq) / amt;
    let qUsd = NATIVE[net] && I.quote === NATIVE[net] ? await nativeUsd(net) : EVM_STABLE.has(I.quote) ? 1 : calib;
    if (!qUsd) { const r = refUsd(); if (r > 0 && pq > 0) qUsd = calib = r / pq; }
    if (!qUsd) return;
    // the candle moves now; the trader's wallet (one more call) only matters for the trades list
    px({ t: seen, price: pq * qUsd, usd: Math.abs(dq) * qUsd });
    const txo = await rpc(net, 'eth_getTransactionByHash', [l.transactionHash]).catch(() => null);
    emit({ t: seen, buy, usd: Math.abs(dq) * qUsd, amt, price: pq * qUsd, who: String(txo?.from ?? ''), tx: String(l.transactionHash ?? '') });
  };
  return socket(WS[net], { jsonrpc: '2.0', id: 1, method: 'eth_subscribe', params: ['logs', { address: pool, topics: [[T_V2, T_V3, T_PV3]] }] }, l => {
    if (!l || l.removed) return;
    const seen = Date.now(); add(() => read(l, seen));
  });
}
