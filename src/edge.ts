// Pivra's own data server keeps one shared, cached copy of the market data for every user.
// Every request that has a copy there is asked there first; if the server cannot be reached,
// the app goes straight to the original source, so Pivra keeps working either way.
const SRV = 'https://pivra-production.up.railway.app';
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
    if (!err?.final && (err?.name === 'AbortError' || /Failed to fetch|NetworkError|Load failed/i.test(String(err?.message)))) downUntil = Date.now() + 60000;
    throw err;
  } finally { clearTimeout(tm); }
}
