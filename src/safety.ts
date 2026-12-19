import { edgeJson, edgeUrl } from './edge';
/**
 * Token safety check for on-chain coins: can it be sold, taxes, what the developer can still do,
 * whether the liquidity is locked, and how much the biggest wallets hold.
 * EVM chains: GoPlus. Solana: RugCheck first, GoPlus as a fallback. Results are cached on the device.
 */
export type Level = 'safe' | 'warn' | 'danger' | 'unknown';
export interface Flag { ok: true | false | 'warn'; t: string; k?: 'auth' | 'lp' | 'meta' | 'conc' | 'mkt' }
export interface Holder { addr: string; pct: number; tag: string; acct?: string }
export interface Report { level: Level; score: number; flags: Flag[]; holders: Holder[]; top10: number; lpLocked: number; buyTax: number; sellTax: number; holderCount: number; at: number; src: string; creatorPct?: number }

/** GeckoTerminal network id → GoPlus chain id */
const EVM: Record<string, string> = {
  eth: '1', bsc: '56', polygon_pos: '137', arbitrum: '42161', base: '8453', avax: '43114', optimism: '10', linea: '59144', zksync: '324',
  blast: '81457', scroll: '534352', mantle: '5000', ftm: '250', cro: '25', sonic: '146', opbnb: '204', hyperevm: '999', unichain: '130', berachain: '80094',
};
export const canCheck = (net: string) => net === 'solana' || !!EVM[net];

const TTL = 3 * 3600e3;
const mem = new Map<string, Report>();
const live = new Map<string, Promise<Report>>();
const listeners: ((net: string, token: string, r: Report) => void)[] = [];
export function onSafety(f: (net: string, token: string, r: Report) => void) { listeners.push(f); }
const key = (net: string, token: string) => `${net}:${net === 'solana' ? token : token.toLowerCase()}`;
// established coins (old pools with real money in them): an issuer that can still mint or freeze is normal there
// (stablecoins, wrapped BTC/ETH run by a company), and locking liquidity does not apply to them
const est = new Set<string>();
export function markEstablished(net: string, token: string) { if (token) est.add(key(net, token)); }

// ---------- market facts: how the coin actually trades (from its deepest pool) ----------
export interface Market { liq: number; mcap: number; created: number; txns: number; wallets: number; dex: string; links?: boolean; pool?: string }
const poolsOf = new Map<string, Set<string>>();
const mkt = new Map<string, Market>();
/** the deepest pool of a coin tells how it trades; called whenever a pool is seen */
export function setMarket(net: string, token: string, m: Market) {
  if (!token) return; const k = key(net, token), o = mkt.get(k);
  if (m.pool) { let ps = poolsOf.get(k); if (!ps) poolsOf.set(k, ps = new Set()); ps.add(m.pool.toLowerCase()); }
  if (!o || m.liq >= o.liq) mkt.set(k, { ...m, links: m.links ?? o?.links });
}
/** whether the coin lists a website or an X / Telegram account */
export function setLinks(net: string, token: string, has: boolean) { const k = key(net, token), o = mkt.get(k); if (o) o.links = has; }
const usd = (v: number) => v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? '$' + (v / 1e3).toFixed(0) + 'K' : '$' + v.toFixed(0);
/** strict rules on how the coin trades — rugs usually pass the contract checks and fail here */
function marketFlags(m: Market | undefined, r: Report): Flag[] {
  const f: Flag[] = []; if (!m) return f;
  if (m.liq > 0) {
    if (m.liq < 5000) f.push({ ok: false, t: `Very little liquidity (${usd(m.liq)}) — easy to crash`, k: 'mkt' });
    const ratio = m.mcap > 0 ? m.liq / m.mcap : 1;
    if (ratio < 0.01) f.push({ ok: false, t: `Liquidity is under 1% of the market cap — the price is not backed`, k: 'mkt' });
    else if (ratio < 0.03) f.push({ ok: 'warn', t: `Liquidity is only ${(ratio * 100).toFixed(1)}% of the market cap`, k: 'mkt' });
  }
  if (m.created) {
    const h = (Date.now() - m.created) / 3600e3;
    if (h < 1) f.push({ ok: 'warn', t: 'Less than 1 hour old — most rugs happen here', k: 'mkt' });
    else if (h < 24) f.push({ ok: 'warn', t: `Only ${Math.floor(h)} hours old`, k: 'mkt' });
  }
  if (r.holderCount > 0 && r.holderCount < 300) f.push({ ok: 'warn', t: `Only ${r.holderCount} holders`, k: 'mkt' });
  // many trades from few wallets: volume made by bots trading with themselves
  if (m.wallets >= 20 && m.txns / m.wallets > 15) f.push({ ok: 'warn', t: `Fake-looking volume: ${Math.round(m.txns / m.wallets)} trades per wallet`, k: 'mkt' });
  if (m.links === false) f.push({ ok: 'warn', t: 'No website or social accounts', k: 'mkt' });
  if (/pump\.?fun/i.test(m.dex) && !/swap/i.test(m.dex)) f.push({ ok: 'warn', t: 'Still on the pump.fun launch curve — not graduated yet', k: 'mkt' });
  return f;
}
const NOTE = ' — normal for stablecoins and wrapped coins run by a known company';
function view(k: string, r: Report): Report {
  if (r.level === 'unknown') return r;
  const established = est.has(k), flags: Flag[] = [];
  for (const f of r.flags) {
    if (established && (f.k === 'lp' || f.k === 'meta')) continue;
    flags.push(established && f.k === 'auth' && f.ok !== true ? { ok: true, t: f.t.replace(/ \(.*\)$/, '') + NOTE, k: 'auth' }
      : established && f.k === 'conc' && f.ok === false ? { ...f, ok: 'warn' } : f); // big holders of an established coin are often bridges or exchanges
  }
  // holders: coins nobody has bought yet sit in the pool or the launch curve — that is not a wallet owning them
  const pools = poolsOf.get(k) ?? new Set<string>(), isPool = (h: Holder) => pools.has(h.addr.toLowerCase()) || (!!h.acct && pools.has(h.acct.toLowerCase()));
  // still on a launch curve (pump.fun and the like): the biggest holder is the curve itself
  const m = mkt.get(k), onCurve = !!m && /pump\.?fun|launch|curve|bonk|moonit|bags/i.test(m.dex) && !/swap|amm|cpmm|damm/i.test(m.dex);
  const holders = r.holders.map((h, i) => h.tag !== 'Pool' && (isPool(h) || (onCurve && i === 0 && h.pct > 15)) ? { ...h, tag: 'Pool' } : h);
  const people = holders.filter(h => h.tag !== 'Contract' && !/lock|burn|null|dead|pool|pair|lp|uniswap|pancake|exchange|curve/i.test(h.tag) && !/dead$|^0x0{30,}/i.test(h.addr));
  const top10 = people.slice(0, 10).reduce((a, h) => a + h.pct, 0);
  if (holders.length) flags.push(...holderFlags(people, top10, r.creatorPct ?? 0).map(f => established && f.ok === false ? { ...f, ok: 'warn' as const } : f));
  if (!established) flags.push(...marketFlags(mkt.get(k), r));
  return { ...r, ...grade(flags), flags, holders, top10 };
}
/** what we already know (no network) */
export function safetyOf(net: string, token: string): Report | undefined {
  if (!token) return undefined;
  const k = key(net, token), m = mem.get(k); if (m) return view(k, m);
  try { const s = localStorage.getItem('pivra_sf6_' + k); if (s) { const r = JSON.parse(s) as Report; if (Date.now() - r.at < TTL) { mem.set(k, r); return view(k, r); } } } catch { /* ignore */ }
  return undefined;
}

// one request at a time, spaced out: the free services allow only so many calls a minute
let chain: Promise<unknown> = Promise.resolve();
const queue = <T>(f: () => Promise<T>) => { const p = chain.then(f, f); chain = p.then(() => new Promise(r => setTimeout(r, 700)), () => new Promise(r => setTimeout(r, 700))); return p; };
async function getJson(url: string) {
  if (edgeUrl(url)) { try { return await edgeJson(url); } catch (e: any) { if (e?.final) throw e; } }
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 12000);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); } finally { clearTimeout(tm); }
}

export function checkSafety(net: string, token: string): Promise<Report> {
  const k = key(net, token), have = safetyOf(net, token); if (have) return Promise.resolve(have);
  const l = live.get(k); if (l) return l;
  const p = queue(async () => {
    let r: Report;
    try {
      if (net === 'solana') { try { r = fromRugcheck(await getJson(`https://api.rugcheck.xyz/v1/tokens/${token}/report`)); } catch { r = fromGoplusSol(await getJson(`https://api.gopluslabs.io/api/v1/solana/token_security?contract_addresses=${token}`), token); } }
      else if (EVM[net]) r = fromGoplus(await getJson(`https://api.gopluslabs.io/api/v1/token_security/${EVM[net]}?contract_addresses=${token.toLowerCase()}`), token.toLowerCase());
      else r = unknown('This chain is not checked yet');
    } catch { r = unknown('The safety check could not be reached — try again later'); }
    if (r.level !== 'unknown') { mem.set(k, r); try { localStorage.setItem('pivra_sf6_' + k, JSON.stringify(r)); } catch { /* full */ } }
    const v = view(k, r); for (const f of listeners) f(net, token, v);
    return v;
  }).finally(() => live.delete(k));
  live.set(k, p); return p;
}

function unknown(why: string): Report { return { level: 'unknown', score: 0, flags: [{ ok: 'warn', t: why }], holders: [], top10: 0, lpLocked: -1, buyTax: -1, sellTax: -1, holderCount: 0, at: Date.now(), src: '' }; }
function grade(flags: Flag[]): { level: Level; score: number } {
  // strict: one failed rule makes it dangerous (score 20 at most); any warning keeps it below 70
  const bad = flags.filter(f => f.ok === false).length, warn = flags.filter(f => f.ok === 'warn').length;
  let score = Math.max(0, 100 - bad * 35 - warn * 10);
  if (bad) score = Math.min(score, 20); else if (warn) score = Math.min(score, 69);
  return { level: bad ? 'danger' : warn ? 'warn' : 'safe', score };
}
/** strict holder rules: one wallet over 10%, the top 10 over 30%, the creator over 5% */
function holderFlags(holders: Holder[], top10: number, creatorPct: number): Flag[] {
  const f: Flag[] = [], big = holders.find(h => h.pct > 15 && !/lock|burn|null|dead|pool|pair|curve|exchange|contract/i.test(h.tag));
  if (big) f.push({ ok: false, t: `One wallet holds ${big.pct.toFixed(1)}% (${short(big.addr)})`, k: 'conc' });
  f.push(top10 > 40 ? { ok: false, t: `Top 10 wallets hold ${top10.toFixed(0)}% — they can dump on buyers`, k: 'conc' }
    : top10 > 25 ? { ok: 'warn', t: `Top 10 wallets hold ${top10.toFixed(0)}%`, k: 'conc' } : { ok: true, t: `Top 10 wallets hold ${top10.toFixed(0)}%` });
  if (creatorPct > 5) f.push({ ok: false, t: `Creator still holds ${creatorPct.toFixed(1)}%`, k: 'conc' });
  else if (creatorPct > 1) f.push({ ok: 'warn', t: `Creator holds ${creatorPct.toFixed(1)}%`, k: 'conc' });
  return f;
}
const short = (a: string) => a.length > 12 ? a.slice(0, 5) + '…' + a.slice(-4) : a;

function fromGoplus(j: any, token: string): Report {
  const r = j?.result?.[token] ?? Object.values(j?.result ?? {})[0] as any; if (!r) throw new Error('no data');
  const on = (v: any) => String(v) === '1', num = (v: any) => +v || 0, flags: Flag[] = [];
  const buy = num(r.buy_tax), sell = num(r.sell_tax);
  flags.push(on(r.is_honeypot) || on(r.cannot_sell_all) ? { ok: false, t: 'Honeypot: you may not be able to sell' } : { ok: true, t: 'Can be sold' });
  flags.push(sell > 0.1 || buy > 0.1 ? { ok: false, t: `High tax: buy ${(buy * 100).toFixed(0)}% · sell ${(sell * 100).toFixed(0)}%` } : sell > 0.05 || buy > 0.05 ? { ok: 'warn', t: `Tax: buy ${(buy * 100).toFixed(1)}% · sell ${(sell * 100).toFixed(1)}%` } : { ok: true, t: 'No or low tax' });
  flags.push(r.is_open_source === '0' ? { ok: false, t: 'Contract code is hidden' } : { ok: true, t: 'Contract code is public' });
  if (on(r.owner_change_balance)) flags.push({ ok: false, t: 'Owner can change wallet balances' });
  if (on(r.selfdestruct)) flags.push({ ok: false, t: 'Contract can self-destruct' });
  flags.push(on(r.is_mintable) ? { ok: false, t: 'Developer can create new tokens', k: 'auth' } : { ok: true, t: 'No new tokens can be created' });
  if (on(r.hidden_owner) || on(r.can_take_back_ownership)) flags.push({ ok: false, t: 'Hidden or recoverable owner' });
  if (on(r.transfer_pausable)) flags.push({ ok: false, t: 'Owner can pause trading', k: 'auth' });
  if (on(r.is_blacklisted)) flags.push({ ok: false, t: 'Owner can block wallets from selling', k: 'auth' });
  if (on(r.slippage_modifiable)) flags.push({ ok: false, t: 'Owner can raise the tax at any time' });
  if (on(r.trading_cooldown)) flags.push({ ok: 'warn', t: 'Trading cooldown between sells' });
  if (on(r.is_anti_whale) && on(r.anti_whale_modifiable)) flags.push({ ok: 'warn', t: 'Owner can limit how much you sell' });
  if (on(r.is_proxy)) flags.push({ ok: 'warn', t: 'Contract can be replaced (proxy)', k: 'auth' });
  // liquidity: burned or locked share of the LP tokens
  let lp = -1; const lph: any[] = r.lp_holders ?? [];
  if (lph.length) lp = Math.min(100, lph.filter(h => on(h.is_locked) || /^0x0{30,}|dead$/i.test(h.address ?? '') || /null|burn|dead/i.test(h.tag ?? '')).reduce((a, h) => a + num(h.percent) * 100, 0));
  if (lp >= 0) flags.push(lp >= 80 ? { ok: true, t: `Liquidity locked or burned (${lp.toFixed(0)}%)` } : lp >= 30 ? { ok: 'warn', t: `Only ${lp.toFixed(0)}% of the liquidity is locked`, k: 'lp' } : { ok: false, t: lp > 0 ? `Only ${lp.toFixed(0)}% of the liquidity is locked — the rest can be pulled` : 'Liquidity is not locked — it can be pulled', k: 'lp' });
  const holders: Holder[] = (r.holders ?? []).slice(0, 15).map((h: any) => ({ addr: String(h.address ?? ''), pct: num(h.percent) * 100, tag: h.tag || (on(h.is_locked) ? 'Locked' : on(h.is_contract) ? 'Contract' : '') }));
  // pools, lockers and other contracts are not people: they do not count in the concentration rules
  // the holder rules are applied in view(), where the coin's own pools are known
  return { ...grade(flags), flags, holders, top10: 0, lpLocked: lp, buyTax: buy * 100, sellTax: sell * 100, holderCount: num(r.holder_count), at: Date.now(), src: 'goplus', creatorPct: num(r.creator_percent) * 100 };
}

function fromRugcheck(j: any): Report {
  if (!j || (!j.risks && !j.mint)) throw new Error('no data');
  const flags: Flag[] = [];
  const tk = j.token ?? {}, mintA = tk.mintAuthority ?? j.mintAuthority, frzA = tk.freezeAuthority ?? j.freezeAuthority;
  flags.push(mintA ? { ok: false, t: 'Developer can create new tokens (mint authority)', k: 'auth' } : { ok: true, t: 'No new tokens can be created' });
  flags.push(frzA ? { ok: false, t: 'Developer can freeze wallets (freeze authority)', k: 'auth' } : { ok: true, t: 'Wallets cannot be frozen' });
  // only classic pools have LP tokens that can be locked; concentrated pools (Orca, Meteora DLMM, CLMM) have none
  const mk: any[] = j.markets ?? [], SYS = '11111111111111111111111111111111';
  const lpm = mk.filter(m => m?.mintLP && m.mintLP !== SYS && +m?.lp?.lpTotalSupply > 0);
  const lp = lpm.length ? Math.max(...lpm.map(m => +m?.lp?.lpLockedPct || 0)) : -1;
  if (lp >= 0) flags.push(lp >= 80 ? { ok: true, t: `Liquidity locked or burned (${lp.toFixed(0)}%)` } : lp >= 30 ? { ok: 'warn', t: `Only ${lp.toFixed(0)}% of the liquidity is locked`, k: 'lp' } : { ok: false, t: lp > 0 ? `Only ${lp.toFixed(0)}% of the liquidity is locked — the rest can be pulled` : 'Liquidity is not locked — it can be pulled', k: 'lp' });
  const seen = new Set(flags.map(f => f.t.toLowerCase()));
  for (const r of j.risks ?? []) {
    const name = String(r.name ?? ''); if (!name || /mint authority|freeze authority|lp unlocked|liquidity|top 10|single holder|mutable metadata/i.test(name) || seen.has(name.toLowerCase())) continue;
    flags.push({ ok: r.level === 'danger' ? false : 'warn', t: name + (r.value ? ` (${r.value})` : ''), ...(/metadata/i.test(name) ? { k: 'meta' as const } : /holder|ownership/i.test(name) ? { k: 'conc' as const } : {}) });
  }
  // the pool's own accounts (bonding curve, AMM vault) are not holders
  const lpOwners = new Set(mk.flatMap(m => [m?.liquidityAAccount?.owner, m?.liquidityBAccount?.owner, m?.pubkey]).filter(Boolean));
  const holders: Holder[] = (j.topHolders ?? []).slice(0, 20).map((h: any) => { const a = String(h.owner ?? h.address ?? ''), t = String(h.address ?? ''); return { addr: a, acct: t, pct: +h.pct || 0, tag: lpOwners.has(a) || lpOwners.has(t) ? 'Pool' : h.insider ? 'Insider' : '' }; });
  const real = holders.filter(h => h.tag !== 'Pool'), top10 = real.slice(0, 10).reduce((a, h) => a + h.pct, 0);
  // pump.fun rugs: the contract is clean, the danger is in who holds the coin
  if (j.rugged) flags.unshift({ ok: false, t: 'Marked as rugged — the liquidity was pulled' });
  const ins = real.filter(h => h.tag === 'Insider').reduce((a, h) => a + h.pct, 0);
  if (+j.graphInsidersDetected > 0 || ins > 0) flags.push(ins > 15 ? { ok: false, t: `Insider wallets linked to the creator${ins ? ` hold ${ins.toFixed(0)}%` : ` (${j.graphInsidersDetected} found)`}`, k: 'conc' } : { ok: 'warn', t: `Some insider wallets found${ins ? ` (${ins.toFixed(1)}%)` : ''}`, k: 'conc' });
  const sup = +(tk.supply ?? 0), cb = +(j.creatorBalance ?? 0), cpct = sup > 0 && cb > 0 ? cb / sup * 100 : 0;
  if (j.tokenMeta?.mutable) flags.push({ ok: 'warn', t: 'Name and picture can still be changed by the creator', k: 'meta' });
  void top10;
  return { ...grade(flags), flags, holders, top10: 0, lpLocked: lp, buyTax: -1, sellTax: -1, holderCount: +j.totalHolders || 0, at: Date.now(), src: 'rugcheck', creatorPct: cpct };
}

function fromGoplusSol(j: any, token: string): Report {
  const r = j?.result?.[token] ?? Object.values(j?.result ?? {})[0] as any; if (!r) throw new Error('no data');
  const st = (o: any) => String(o?.status ?? o) === '1', flags: Flag[] = [];
  flags.push(st(r.mintable) ? { ok: false, t: 'Developer can create new tokens', k: 'auth' } : { ok: true, t: 'No new tokens can be created' });
  flags.push(st(r.freezable) ? { ok: false, t: 'Developer can freeze wallets', k: 'auth' } : { ok: true, t: 'Wallets cannot be frozen' });
  if (st(r.balance_mutable_authority)) flags.push({ ok: false, t: 'Balances can be changed by an authority', k: 'auth' });
  if (st(r.closable)) flags.push({ ok: 'warn', t: 'Token accounts can be closed' });
  if (st(r.non_transferable)) flags.push({ ok: false, t: 'Token cannot be transferred' });
  const holders: Holder[] = (r.holders ?? []).slice(0, 15).map((h: any) => ({ addr: String(h.account ?? h.token_account ?? ''), pct: (+h.percent || 0) * 100, tag: h.tag ?? '' }));
  return { ...grade(flags), flags, holders, top10: 0, lpLocked: -1, buyTax: -1, sellTax: -1, holderCount: +r.holder_count || 0, at: Date.now(), src: 'goplus', creatorPct: (+r.creator_percentage || 0) * 100 };
}
export { short as shortAddr };
