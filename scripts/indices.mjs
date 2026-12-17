// Market indices like TradingView's CRYPTOCAP symbols: TOTAL, TOTAL2, TOTAL3, BTC.D, ETH.D, USDT.D, USDC.D, stablecoins.
// Runs in GitHub Actions every hour (no server needed) and writes indices.json to the "data" branch:
//   - first run: one year of daily history, built from the daily market caps of the top 125 coins (CoinGecko)
//   - every run: a snapshot of right now, kept as hourly points
// Same coin set as the app: wrapped/bridged/staked copies and tokenized real-world assets are left out.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const OUT = process.argv[2] || 'indices.json';
const CG = 'https://api.coingecko.com/api/v3';
const DUP = /wrapped|bridged|staked|restak|liquid-stak|binance-peg|-peg-|(^|-)w(eth|btc|steth|eeth|bnb|sol|trx)$|cbbtc|lbtc|solv-btc|tbtc|rocket-pool-eth|coinbase-wrapped/i;
const RWA = /heloc|fund|treasur|t-?bills?|(^|[-\s])gold($|[-\s])|dollar[-\s]yield|usyc|usdy|buidl|ustb|jaaa|jtrsy|eutbl|spiko|ousg|benji|xstock|tokenized|silver|bond/i;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(path, tries = 6) {
  for (let k = 0; k < tries; k++) {
    const r = await fetch(CG + path, { headers: { accept: 'application/json' } });
    if (r.ok) return r.json();
    if (r.status === 429 || r.status >= 500) { await sleep(30000 * (k + 1)); continue; }
    throw new Error(`${r.status} ${path}`);
  }
  throw new Error('gave up ' + path);
}

// the coins that count, ranked by market cap, and which of them are stablecoins
async function universe() {
  const pages = [];
  for (const p of [1, 2]) { pages.push(...await get(`/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=${p}`)); await sleep(4000); }
  const stables = new Set((await get('/coins/markets?vs_currency=usd&category=stablecoins&per_page=250&page=1')).map(c => c.id));
  const clean = pages.filter(c => c.market_cap > 0 && !DUP.test(c.id) && !DUP.test(c.name) && !RWA.test(c.id) && !RWA.test(c.name));
  return { coins: clean, stables };
}

/** one point: [time, total, total2, total3, btc, eth, usdt, usdc, stables] — top 125 like TradingView */
function point(t, caps, stables) {
  const top = caps.filter(c => c.cap > 0).sort((a, b) => b.cap - a.cap).slice(0, 125);
  const sum = f => top.filter(f).reduce((s, c) => s + c.cap, 0);
  const total = sum(() => true), btc = sum(c => c.id === 'bitcoin'), eth = sum(c => c.id === 'ethereum');
  return [t, Math.round(total), Math.round(total - btc), Math.round(total - btc - eth), Math.round(btc), Math.round(eth),
    Math.round(sum(c => c.id === 'tether')), Math.round(sum(c => c.id === 'usd-coin')), Math.round(sum(c => stables.has(c.id)))];
}

const data = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { v: 1, daily: [], hourly: [] };
const { coins, stables } = await universe();
const now = Date.now(), DAY = 864e5, HOUR = 36e5;

if (!data.daily.length) {
  // one year back: daily market cap of each of the 150 biggest coins (a margin, since the top 125 changed over the year)
  const byDay = new Map();
  for (const c of coins.slice(0, 150)) {
    try {
      const j = await get(`/coins/${c.id}/market_chart?vs_currency=usd&days=365&interval=daily`);
      for (const [t, cap] of j.market_caps ?? []) {
        const d = Math.floor(t / DAY) * DAY; if (d >= Math.floor(now / DAY) * DAY) continue;
        (byDay.get(d) ?? byDay.set(d, []).get(d)).push({ id: c.id, cap });
      }
      console.log('history', c.id);
    } catch (e) { console.log('skip', c.id, e.message); }
    await sleep(7000);
  }
  data.daily = [...byDay.keys()].sort((a, b) => a - b).map(d => point(d, byDay.get(d), stables));
}

// right now
const snap = point(Math.floor(now / HOUR) * HOUR, coins.map(c => ({ id: c.id, cap: c.market_cap })), stables);
data.hourly = data.hourly.filter(p => p[0] !== snap[0] && p[0] > now - 120 * DAY);
data.hourly.push(snap);
// today's daily point follows the latest snapshot; past days stay as they were
const today = Math.floor(now / DAY) * DAY;
data.daily = data.daily.filter(p => p[0] !== today);
data.daily.push([today, ...snap.slice(1)]);
data.updated = now;
writeFileSync(OUT, JSON.stringify(data));
console.log('points', data.daily.length, 'daily,', data.hourly.length, 'hourly; total now', (snap[1] / 1e12).toFixed(3) + 'T');
