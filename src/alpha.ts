// Binance Alpha: on-chain coins that Binance lists and trades. Its public market data (no key) has candles from one
// second up, so any DEX coin that is also on Alpha gets an instant chart and a one-second timeframe straight from
// Binance. Coins are matched by chain and contract address.
const B = 'https://www.binance.com/bapi/defi/v1/public';
const NET: Record<string, string> = { BSC: 'bsc', Ethereum: 'eth', Base: 'base', Solana: 'solana', Arbitrum: 'arbitrum', Sui: 'sui-network', TRON: 'tron', Sonic: 'sonic', Linea: 'linea', Robinhood: 'robinhood' };
const CASED = new Set(['solana', 'sui-network', 'tron']);
const keyOf = (net: string, addr: string) => net + ':' + (CASED.has(net) ? addr : addr.toLowerCase());
const LS = 'pivra_alpha2';
export const ALPHA_TF = new Set(['1s', '1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M']);

let map: Map<string, string> | null = null, loading: Promise<Map<string, string>> | null = null;
try { const c = JSON.parse(localStorage.getItem(LS) || 'null'); if (c && Array.isArray(c.l)) { map = new Map(c.l); if (Date.now() - c.t > 6 * 3600e3) setTimeout(() => void refresh(), 3000); } } catch { /* none saved */ }
function refresh(): Promise<Map<string, string>> {
  if (!loading) loading = fetch(B + '/wallet-direct/buw/wallet/cex/alpha/all/token/list', { signal: AbortSignal.timeout(8000) })
    .then(r => r.json()).then(j => {
      const m = new Map<string, string>();
      for (const x of j?.data ?? []) {
        const net = NET[x.chainName]; if (!net || !x.contractAddress || !x.alphaId || x.offline || x.fullyDelisted) continue;
        m.set(keyOf(net, String(x.contractAddress)), String(x.alphaId));
      }
      if (m.size) { map = m; try { localStorage.setItem(LS, JSON.stringify({ t: Date.now(), l: [...m] })); } catch { /* full */ } }
      return map ?? m;
    }).finally(() => { loading = null; });
  return loading;
}
/** the Alpha id of a coin (e.g. ALPHA_295), or null when Binance Alpha does not list it */
export async function alphaOf(net: string, token: string): Promise<string | null> {
  if (!token) return null;
  const m = map ?? await refresh().catch(() => null);
  return m?.get(keyOf(net, token)) ?? null;
}
/** the same, without waiting (null until the list has loaded once) */
export const alphaNow = (net: string, token: string) => token && map ? map.get(keyOf(net, token)) ?? null : null;

// most coins trade against USDT; a few only against USDC: remember which one answered
const quote = new Map<string, string>();
export async function alphaKlines(id: string, tf: string, limit: number, endMs?: number): Promise<{ t: number; o: number; h: number; l: number; c: number; v: number }[]> {
  if (!ALPHA_TF.has(tf)) throw new Error('tf');
  const qs = quote.has(id) ? [quote.get(id)!] : ['USDT', 'USDC'];
  for (const q of qs) {
    const r = await fetch(`${B}/alpha-trade/klines?symbol=${id}${q}&interval=${tf}&limit=${Math.min(1000, limit)}${endMs ? '&endTime=' + endMs : ''}`, { signal: AbortSignal.timeout(8000) });
    const j = await r.json().catch(() => null);
    const rows: any[] = Array.isArray(j?.data) ? j.data : [];
    if (!rows.length) continue;
    quote.set(id, q);
    // volume in dollars (quote volume), like the other DEX candles
    return rows.map(x => ({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[7] })).filter(b => b.c > 0);
  }
  throw new Error('alpha: no candles');
}
