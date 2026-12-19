// Pivra's own data server keeps one shared, cached copy of the market data for every user.
// Every request that has a copy there is asked there first; if the server cannot be reached,
// the app goes straight to the original source, so Pivra keeps working either way.
export const SRV = 'https://pivra-production.up.railway.app';
const MAP: [string, string][] = [
  ['https://api.geckoterminal.com/api/v2', '/gt'],
  ['https://api.dexscreener.com', '/ds'],
  ['https://api.rugcheck.xyz', '/rc'],
  ['https://api.gopluslabs.io', '/gp'],
  ['https://api.coingecko.com/api/v3', '/cg'],
];
let downUntil = 0;

/** the server address for this source URL, or '' when the server does not carry it or is down */
export function edgeUrl(url: string): string {
  if (Date.now() < downUntil) return '';
  for (const [from, to] of MAP) if (url.startsWith(from)) return SRV + to + url.slice(from.length);
  return '';
}

/** JSON through the server; throws when it fails (the caller then asks the source itself) */
export async function edgeJson(url: string): Promise<any> {
  const e = edgeUrl(url); if (!e) throw new Error('no edge');
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await fetch(e, { signal: ctl.signal });
    if (r.status === 404) throw Object.assign(new Error('HTTP 404'), { final: true });
    if (!r.ok) throw new Error('edge HTTP ' + r.status);
    return await r.json();
  } catch (err: any) {
    // only a server that cannot be reached at all is skipped for a while; one slow answer (the server fetching
    // something for the first time) says nothing about the rest
    if (!err?.final && err?.name !== 'AbortError' && /Failed to fetch|NetworkError|Load failed/i.test(String(err?.message))) downUntil = Date.now() + 20000;
    throw err;
  } finally { clearTimeout(tm); }
}

/** Pivra's own on-chain engine (candles built from the chain's swaps); throws when it cannot serve this pool */
export const OWN_NETS = new Set(['solana', 'eth', 'base', 'bsc', 'arbitrum', 'polygon_pos', 'avax', 'optimism', 'linea', 'sonic', 'unichain', 'mantle', 'celo', 'scroll', 'berachain', 'hyperevm', 'zksync', 'abstract', 'soneium', 'ink']);
const ownOff = new Map<string, number>(); // pool -> until when not to ask (pool kind not read yet)
export async function ownBars(net: string, pool: string, tf: string, token: string, limit: number, beforeSec?: number): Promise<any> {
  if (!OWN_NETS.has(net) || !(net === 'solana' ? /^[1-9A-HJ-NP-Za-km-z]{32,44}$/ : /^0x[0-9a-fA-F]{40}$/).test(pool) || Date.now() < downUntil || (ownOff.get(pool) ?? 0) > Date.now()) throw new Error('no own');
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(`${SRV}/own/${net}/${pool}/${tf}?limit=${limit}&token=${token}${beforeSec ? '&before=' + beforeSec : ''}`, { signal: ctl.signal });
    if (r.status === 501) { if (!beforeSec) ownOff.set(pool, Date.now() + 600000); throw new Error('own: not read'); }
    if (!r.ok) throw new Error('own HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(tm); }
}
