import { Chart, Bar } from './engine';
import { edgeJson } from './edge';
import { mountDrawingUI } from './drawui';
import { TOOL } from './drawings';
import { dexIcon, dexLetter, chainIcon } from './dexicon'
import { shareChart } from './share'
import { DEX_ORDER, groupsFor, buildGroups, expandDex, icFor } from './dexgroups';
import { checkSafety, safetyOf, onSafety, canCheck, shortAddr, setLinks, type Report as SfReport } from './safety';
import { MarketEye, type EyeOpts, type Peer } from './eye';
import { Indicators, DEFS, DEF, divergences, hexA, type Inst, type Def, type Out } from './indicators';
import { backtest, type BTResult } from './backtest';
import { LESSON_SETS } from './learn_topics';
import { SR_LESSONS, SR_INTRO, SR_TRY, SR_MODES, SR_TRY_TOAST, drawSR, srView, type SRScene } from './learn_sr';
import { PATTERNS, scene, findPatterns, verdict, drawScene, TOPICS, KIND_TXT, CANDLE_INTRO, LESSON_NOTE, type Pattern } from './learn';
import { Flow, Liquidations, FearGreed, cum as flowCum, money as flowMoney } from './flow';
import { compile, run, guessPane, PSError, COLORS as PS_COLORS, type PSProgram, type PSRunOpts } from './pscript';
import { CELL, LAYOUTS, getLayout, setLayout, activeLayout, isPhone, isContainer, mountGrid } from './layout';
import { dOpen, parseTf as psParseTf, bucketStart as psBucket, SRC } from './sources';
import { idxSetup, makeIndexSource, INDEX_LIST, isCapIndex, IDX_SCALE } from './indices';
import { liveTrades, liveRecent } from './live';
import { gtNewView, dexTrades, dsChain, dexTokenInfo, type DexTrade, type TokenInfo } from './sources';
import { aggregateBars } from './sources';
import { txShow, txInit } from './txpanel';
import { SOURCES, parseSym, keyOf, splitPair, parseTf, canTf, loadBars, streamBars, bucketStart, DEX_POOLS, dexTrending, dexSearch, dexTicker, chainName, gtPool, dexDiscover, dexDiscoverCached, dexPrices, chainDexes, onDiscFresh, type DexPool, type DiscKind, type Win } from './sources';

let lastErr = '';
const $ = (id: string) => document.getElementById(id)!;
// with several charts on screen each one keeps its own coin, timeframe, indicators… (chart 1 uses the plain keys)
const PER_CELL = new Set(['symbol', 'tf', 'inds', 'eye', 'axis', 'tfby', 'cmp', 'scale', 'ctype', 'axleft']);
const sk = (k: string) => 'pivra_' + (CELL > 1 && PER_CELL.has(k) ? `c${CELL}_` : '') + k;
const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(sk(k)); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(sk(k), JSON.stringify(v)); } catch { /* ignore */ } },
};
const plain = <T>(k: string, d: T): T => { try { const v = localStorage.getItem('pivra_' + k); return v ? JSON.parse(v) : d; } catch { return d; } };
if (CELL) { document.body.classList.add('cell'); document.documentElement.classList.add('cellh'); }
const logoColor = (s: string) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return `hsl(${h % 360} 55% 45%)`; };
/** Official coin logos (the projects' own artwork, as listed on CoinGecko), cached; our bundled icons are the fallback */
let logoMap: Record<string, string> = store.get('logos', {});
/** our own index icons: white artwork on a coloured disc, drawn as SVG so they stay sharp at any size */
/** the market as a pie: the white part is what the index counts (all of it, without BTC, without BTC and ETH, outside the top 10) */
const IDX_MARKET: Record<string, string> = { TOTAL: `<circle cx="16" cy="16" r="8" fill="#fff"/><path d="M16 16L16.00 7.40" stroke="#7b6cff" stroke-width="1.4"/><path d="M16 16L13.34 24.18" stroke="#7b6cff" stroke-width="1.4"/><path d="M16 16L8.74 20.61" stroke="#7b6cff" stroke-width="1.4"/>`, TOTAL2: `<circle cx="16" cy="16" r="8" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1.6"/><path d="M16 16V8A8 8 0 0 1 18.47 23.61Z" fill="#fff"/>`, TOTAL3: `<circle cx="16" cy="16" r="8" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1.6"/><path d="M16 16V8A8 8 0 0 1 22.75 20.29Z" fill="#fff"/>`, OTHERS: `<circle cx="16" cy="16" r="8" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1.6"/><path d="M16 16V8A8 8 0 0 1 21.48 10.17Z" fill="#fff"/>` };
const IDX_STABLE = '<path d="M16 7.5v17M20.5 11.5c-1-1.6-2.7-2.2-4.5-2.2-2.6 0-4.4 1.3-4.4 3.3 0 4.6 9.2 2.4 9.2 7.2 0 2-1.9 3.4-4.8 3.4-2 0-3.8-.8-4.8-2.4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>';
const idxIcon = (cls: string, bg: string, art: string) =>
  `<span class="${cls}"><img src="data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="${bg}"/>${art}</svg>`)}" alt=""></span>`;
/** coins whose official logo is used instead of the bundled icon, the same one the on-chain lists show */
const OWN_LOGO: Record<string, string> = { SOL: 'https://dd.dexscreener.com/ds-data/chains/solana.png' };
/** Coin logo: bundled vector icon → listed logo → coloured letter badge */
const logo = (base: string, cls = 'ic', img?: string): string => {
  // market indices: dominance shows its coin's logo (BTC.D → BTC); whole-market caps get one market icon
  const dm = /^([A-Z0-9]+)\.D$/.exec(base);
  if (dm && img === undefined) return dm[1] === 'STABLE' ? idxIcon(cls, '#26a17b', IDX_STABLE) : logo(dm[1], cls);
  if (img === undefined && /^(TOTAL|TOTAL2|TOTAL3|OTHERS)$/.test(base)) return idxIcon(cls, '#7b6cff', IDX_MARKET[base]);
  // DEX tokens: only the token's own image, never another coin's logo; no image → letter badge
  if (img !== undefined) return img ? `<span class="${cls}" data-c="${logoColor(base)}" data-l="${esc(base.slice(0, 1))}"><img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer"></span>`
    : `<span class="${cls} letter" style="background:${logoColor(base)}">${esc(base.slice(0, 1))}</span>`;
  const b = base.replace(/^1000+/, ''); const local = OWN_LOGO[b] ?? `icons/${esc(b)}.svg`; const remote = logoMap[b];
  // the bundled vector icon first (sharp, TradingView-style coloured badge); the listed logo (full size) only when we have none
  const alt = remote ? remote.replace('/small/', '/large/') : '';
  return `<span class="${cls}" data-c="${logoColor(base)}" data-l="${esc(base.slice(0, 1))}"><img src="${local}"${alt ? ` data-alt="${esc(alt)}"` : ''} alt="" loading="lazy" referrerpolicy="no-referrer"></span>`;
};
(window as any).__logo = logo;
document.addEventListener('error', e => {
  const t = e.target as HTMLImageElement; if (t.tagName !== 'IMG' || t.parentElement?.dataset.l === undefined) return;
  if (t.dataset.alt) { const a = t.dataset.alt; delete t.dataset.alt; t.src = a; return; }
  const p = t.parentElement; p.textContent = p.dataset.l!; p.style.background = p.dataset.c!; p.classList.add('letter');
}, true);
function saveLogos(list: { sym: string; img: string }[]) {
  let added = false;
  for (const { sym, img } of list) { const k = sym.toUpperCase(); if (img && !logoMap[k] && /^https:\/\//.test(img)) { logoMap[k] = img.replace('/large/', '/small/'); added = true; } }
  if (added) { store.set('logos', logoMap); refreshLogos(); }
}
function refreshLogos() { $('lgLogo').innerHTML = logo(nameOf(state.symbol), 'ic lg', imgOf(state.symbol)); const sl = document.getElementById('symLogo'); if (sl) sl.innerHTML = logo(nameOf(state.symbol), 'ic sm', imgOf(state.symbol)); }
/** DEX tokens use their own image (a token called PEPE on-chain is not necessarily the real PEPE) */
const isDex = (k: string) => k.startsWith('DEX:');
const imgOf = (k: string) => isDex(k) ? DEX_POOLS[k]?.img ?? '' : undefined;
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** built-in timeframes (any the exchange lacks are built by Pivra from smaller candles) + the user's own */
const TF_BUILTIN = ['1s', '5s', '10s', '15s', '30s', '45s', '1m', '2m', '3m', '5m', '10m', '15m', '30m', '45m', '1h', '2h', '3h', '4h', '6h', '8h', '12h', '1d', '2d', '3d', '1w', '1M', '3M', '6M', '12M'];
let tfCustom: string[] = store.get<string[]>('tfcustom', []).filter(x => parseTf(x));
let TFS: [string, string, number][] = [];
function buildTfs() { TFS = [...new Set([...TF_BUILTIN, ...tfCustom])].map(id => parseTf(id)!).sort((a, b) => a.ms - b.ms).map(t => [t.id, t.label, t.ms]); }
buildTfs();
// no ready-made favourites: the user picks their own
if (!store.get('favreset', false)) { store.set('tffav', []); store.set('dfav', []); store.set('favreset', true); }
let tfFav: string[] = store.get<string[]>('tffav', []);
if (!Array.isArray(tfFav)) tfFav = [];
/** date-range buttons: interval to use and how far back to show */
const RANGES: [string, string, number | 'ytd' | 'all'][] = [['1D', '5m', 86400e3], ['5D', '30m', 5 * 86400e3], ['1M', '2h', 30 * 86400e3], ['3M', '1d', 91 * 86400e3], ['6M', '1d', 182 * 86400e3], ['YTD', '1d', 'ytd'], ['1Y', '1d', 365 * 86400e3], ['5Y', '1w', 5 * 365 * 86400e3], ['All', '1M', 'all']];
let pendingRange: number | 'ytd' | 'all' | null = null;

interface Meta { base: string; quote: string; pp: number }
const state = { symbol: store.get('symbol', plain('symbol', 'BTCUSDT')), tf: store.get('tf', CELL > 1 ? (['', '', '15m', '1d', '4h', '5m', '1w'][CELL] ?? '1h') : '1h'), axis: store.get<'usd' | 'mcap'>('axis', 'usd') };
// a shared chart link (?c=BINANCE:BTCUSDT&tf=1d) opens that exact chart
const DEEP = CELL ? null : (() => { const q = new URLSearchParams(location.search), c = q.get('c'); if (!c) return null; return { c, tf: q.get('tf') || '' }; })();
if (DEEP) { state.symbol = DEEP.c; store.set('symbol', DEEP.c); if (DEEP.tf) { state.tf = DEEP.tf; store.set('tf', DEEP.tf); } try { history.replaceState(null, '', location.pathname); } catch { /* keep the address */ } }
(window as any).__state = state;
const meta: Record<string, Meta> = {};
/** each chart remembers its own timeframe: BTC on 1D stays 1D after visiting another coin */
const tfBy: Record<string, string> = store.get('tfby', {});
const saveTf = () => { tfBy[state.symbol] = state.tf; store.set('tfby', tfBy); };
const tickers: Record<string, { c: number; o: number; v: number }> = {};
let stopKl: (() => void) | null = null, stopTick: (() => void) | null = null; let req = 0;
/** base/quote of every listed pair, from the exchanges' ticker lists */
const pairOf: Record<string, { base: string; quote: string }> = {};
const idxNames: Record<string, string> = {};

const chart = new Chart($('chart'));
txInit();

// ---------- background shade: white → TradingView's dark (#161a25), chosen by the user ----------
const hex = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const toHex = (a: number[]) => '#' + a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mixC = (a: string, b: string, t: number) => { const x = hex(a), y = hex(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
type Theme = 'navy' | 'black' | 'light';
const THEME_BG: Record<Theme, string> = { navy: '#131722', black: '#000000', light: '#ffffff' };
/** the app's look: dark navy, pure black or light (day); the chart takes the same background */
function applyTheme(th: Theme) {
  const bg = THEME_BG[th] ?? THEME_BG.navy;
  document.documentElement.classList.toggle('th-black', th === 'black'); document.documentElement.classList.toggle('th-light', th === 'light');
  const [r, g, b] = hex(bg), lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255, light = lum > 0.5;
  const toward = light ? '#000000' : '#ffffff';
  chart.theme = {
    ...chart.theme, bg,
    grid: mixC(bg, toward, light ? 0.07 : 0.06), axisLine: mixC(bg, toward, light ? 0.16 : 0.12),
    text: light ? '#434651' : '#b2b5be',
    cross: light ? 'rgba(19,23,34,.45)' : 'rgba(178,181,190,.55)', crossLabel: light ? '#131722' : '#363a45', crossLabelText: light ? '#ffffff' : '#e8edf3',
  };
  const rs = document.documentElement.style;
  rs.setProperty('--bg', bg); rs.setProperty('--panel', mixC(bg, toward, 0.03)); rs.setProperty('--panel2', mixC(bg, toward, 0.08));
  rs.setProperty('--line', mixC(bg, toward, 0.14)); rs.setProperty('--ink', light ? '#131722' : '#e8edf3'); rs.setProperty('--mute', light ? '#6a6d78' : '#8a94a3');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
  chart.invalidate();
}
// older saves had a white→dark slider: a light setting carries over as the light theme
let theme: Theme = store.get<Theme | null>('theme', null) ?? (store.get<number | null>('bgshade', null) == null ? 'light' : store.get<number>('bgshade', 100) < 50 ? 'light' : 'navy');
applyTheme(theme);
// every chart frame follows a theme change made anywhere
addEventListener('storage', e => { if (e.key === sk('theme') && e.newValue) { try { theme = JSON.parse(e.newValue); applyTheme(theme); paintThemes(); } catch { /* ignore */ } } });
function paintThemes() { for (const b of document.querySelectorAll<HTMLElement>('#thGrid [data-th]')) b.classList.toggle('on', b.dataset.th === theme); }
(window as any).__chart = chart;
const drawings = mountDrawingUI(chart, store, m => toast(m));
// mobile (TradingView look): the chart is a rounded card, the glass buttons sit on black below it
{
  const bar = document.querySelector<HTMLElement>('.top')!;
  // with trades open, the chart card reaches the bottom of the screen and the trades scroll on under the glass bar
  const fit = () => {
    const over = getComputedStyle(bar).position === 'absolute' ? bar.offsetHeight : 0, m = document.querySelector<HTMLElement>('.main')!;
    const under = !!over && m.classList.contains('txon');
    m.style.bottom = over && !under ? over + 'px' : '';
    m.style.setProperty('--bbh', under ? over + 'px' : '0px');
    document.body.classList.toggle('txunder', under);
  };
  new ResizeObserver(fit).observe(bar); addEventListener('resize', fit); fit();
}
drawings.setSymbol(state.symbol);
(window as any).__dw = drawings;

const tfMs = (tf: string) => parseTf(tf)?.ms ?? 36e5;
const tfLabel = (tf: string) => parseTf(tf)?.label ?? tf;
const cur = () => parseSym(state.symbol);
const olderBars = (end: number) => { const { src, sym } = cur(); return loadBars(src, sym, state.tf, end); };

// history pages belong to one chart load: an old, slow page (e.g. from a 1s chart) never blocks the new timeframe
let historyReq = -1;
chart.events.onNeedHistory = async (oldest) => {
  if (rpOn) return;
  const my = req; if (historyReq === my) { chart.retryHistory(); return; } historyReq = my;
  try {
    const j = await olderBars(oldest - 1);
    if (my === req) chart.prependHistory(j);
  } catch { if (my === req) chart.retryHistory(); }
  finally { if (historyReq === my) historyReq = -1; }
};
chart.events.onCrosshair = (b, i) => { paintLegend(b); indLegend(b ? i : -1); if (CELL && !remoteCross) parent.postMessage({ pv: 'cross', t: b ? b.t : null }, '*'); };
let remoteCross = false;
chart.events.onViewChange = () => { $('latest').classList.toggle('show', !chart.isAtLatest()); $('autoBtn').classList.toggle('show', chart.isManualScale()); };
$('autoBtn').addEventListener('click', () => { chart.resetAllScales(); });
// ---------- price scale: regular / percent / indexed to 100 / logarithmic, invert (TradingView's scale menu) ----------
type ScaleMode = 'reg' | 'pct' | 'idx' | 'log';
const scaleSt = store.get<{ m: ScaleMode; inv: boolean }>('scale', { m: 'reg', inv: false });
const applyScale = () => { chart.setScale(scaleSt.m, scaleSt.inv); store.set('scale', scaleSt); $('logBtn').classList.toggle('on', scaleSt.m === 'log'); };
applyScale();
$('logBtn').addEventListener('click', () => { scaleSt.m = scaleSt.m === 'log' ? 'reg' : 'log'; applyScale(); toast(scaleSt.m === 'log' ? 'Logarithmic scale' : 'Regular scale'); });
{
  const menu = document.createElement('div'); menu.className = 'scmenu'; menu.id = 'scMenu'; document.body.appendChild(menu);
  const ok = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  const row = (act: string, label: string, on = false, icon = '') => `<button data-sc="${act}"><i>${on ? ok : icon}</i><span>${label}</span></button>`;
  const paint = () => {
    menu.innerHTML = row('reset', 'Reset price scale', false, '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/></svg>')
      + '<hr>' + row('auto', 'Auto (fits data to screen)', chart.isAutoScale) + row('inv', 'Invert scale', scaleSt.inv)
      + '<hr>' + row('reg', 'Regular', scaleSt.m === 'reg') + row('pct', 'Percent', scaleSt.m === 'pct') + row('idx', 'Indexed to 100', scaleSt.m === 'idx') + row('log', 'Logarithmic', scaleSt.m === 'log') + '<hr>' + row('side', chart.axisLeft ? 'Move scale to right' : 'Move scale to left');
  };
  const close = () => menu.classList.remove('show');
  chart.events.onAxisMenu = (x, y) => {
    paint(); menu.classList.add('show');
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w + 10)) + 'px';
    menu.style.top = Math.max(8, Math.min(innerHeight - h - 8, y)) + 'px';
  };
  menu.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-sc]'); if (!b) return;
    const a = b.dataset.sc!;
    if (a === 'reset' || a === 'auto') chart.resetAllScales();
    else if (a === 'inv') { scaleSt.inv = !scaleSt.inv; applyScale(); }
    else if (a === 'side') setAxLeft(!chart.axisLeft);
    else { scaleSt.m = a as ScaleMode; applyScale(); }
    close();
  });
  addEventListener('pointerdown', e => { if (menu.classList.contains('show') && !menu.contains(e.target as Node)) close(); }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
}

/** shimmer placeholder rows — Pivra never shows a 'Loading' word */
const SKEL = (n = 8) => '<div class="skl">' + '<div class="skr"><i></i><b></b><u></u></div>'.repeat(n) + '</div>';
// which coin's candles the chart holds right now (empty while a new coin's candles are loading): a price feed may
// only move candles of its own coin, never the previous coin's while the next one loads
let chartSym = '', chartMs = 0;
const barCache = new Map<string, { t: number; b: any[] }>();
// candles kept on the device for a month: a coin opened again shows at once and only the newest candles are fetched.
// When the device's storage is full, the copies used longest ago make room.
const KEEP = 30 * 864e5;
function keepBars(k: string, v: { t: number; b: any[] }) {
  const s = JSON.stringify({ t: v.t, b: v.b.slice(-1500) });
  for (let i = 0; i < 12; i++) {
    try { localStorage.setItem(k, s); return; } catch {
      const old = Object.keys(localStorage).filter(x => /^pivra_(bc2|sb)_/.test(x) && x !== k)
        .map(x => { try { return [x, JSON.parse(localStorage.getItem(x) || '{}').t || 0] as [string, number]; } catch { return [x, 0] as [string, number]; } })
        .sort((a, z) => a[1] - z[1]).slice(0, 5);
      if (!old.length) return; for (const [x] of old) localStorage.removeItem(x);
    }
  }
}
var rpOn = false;
async function load() {
  if (rpOn) rpQuit(false);
  const my = ++req; closeWs();
  // a bigger timeframe of the same coin is shown at once, built from the candles already on screen; the full
  // history replaces it a moment later
  const pk = state.symbol, prevMs = chartMs, nt = parseTf(state.tf);
  // another coin or timeframe opens at a normal candle width; the zoom the user picked stays only on the same chart
  const sameView = chartSym === pk && !!nt && prevMs === nt.ms;
  if (chartSym === pk && nt && prevMs && nt.ms > prevMs && nt.ms % prevMs === 0 && chart.bars.length > 1) {
    try { const ab = aggregateBars(nt, chart.bars.slice()); if (ab.length > 1) { chart.spacing = 8; chart.setData(ab, nt.ms); chartMs = nt.ms; } } catch { /* the normal load below */ }
  }
  chartSym = '';
  $('load').style.display = 'grid'; $('load').innerHTML = '<i class="ldbar"></i>';
  const key = state.symbol, { src, sym } = cur();
  if (isDex(key)) { gtNewView(); const dp0 = DEX_POOLS[key]; if (dp0) { $('symTxt').textContent = dp0.base + 'USD'; $('symLogo').innerHTML = logo(dp0.base, 'ic sm', imgOf(key)); } }
  if (!canTf(src, state.tf)) { toast(`${tfLabel(state.tf)} is not available on ${src.name} — showing 1H`); state.tf = '1h'; store.set('tf', '1h'); saveTf(); renderTfs(); }
  const dp = DEX_POOLS[key]; $('lgEx').textContent = isDex(key) ? `· ${dp?.dex || 'DEX'} · ${chainName(parseSym(key).sym.split(':')[0])}` : '· ' + src.name;
  try {
    if (!meta[key]) meta[key] = await src.info(sym);
    const m = meta[key];
    if (isDex(key)) $('lgEx').textContent = `· ${DEX_POOLS[key]?.dex || 'DEX'} · ${chainName(sym.split(':')[0])}`;
    $('symTxt').textContent = m.base + m.quote; $('symLogo').innerHTML = logo(m.base, 'ic sm', imgOf(key)); document.title = `${m.base} · Pivra`;
    const ck = key + '|' + state.tf;
    let cached = isDex(key) ? barCache.get(ck) : undefined;
    // a DEX chart opened before comes back at once from the device (up to 10 minutes old); live polling brings it up to date
    if (isDex(key) && !cached) try { const c = JSON.parse(localStorage.getItem('pivra_bc2_' + ck) || 'null'); if (c && Date.now() - c.t < KEEP && c.b?.length) { cached = c; barCache.set(ck, c); } } catch { /* none */ }
    let j = cached ? cached.b : await loadBars(src, sym, state.tf); if (my !== req) return;
    if (isDex(key) && j.length < 3 && state.tf !== '1m') {
      // a brand-new pair has almost no history on big timeframes: drop to 1-minute candles
      const m1 = await loadBars(src, sym, '1m').catch(() => []); if (my !== req) return;
      if (m1.length > j.length) { j = m1; state.tf = '1m'; store.set('tf', '1m'); saveTf(); renderTfs(); toast('New pair — showing 1m candles'); }
    }
    if (!j.length && isDex(key)) {
      // no trade recorded yet: start the chart from the pool's current price; live polling fills it in
      const p = DEX_POOLS[key]?.price || (await gtPool(sym).catch(() => null))?.price || 0;
      if (p > 0) { const ms = tfMs(state.tf); j = [{ t: Math.floor(Date.now() / ms) * ms, o: p, h: p, l: p, c: p, v: 0 }]; toast('No trades recorded yet — the chart fills in as trades come'); }
    }
    if (!j.length) throw new Error('no candles from ' + src.name);
    if (isDex(key) && !cached) { const v = { t: Date.now(), b: j }; barCache.set(ck, v); keepBars('pivra_bc2_' + ck, v); }
    chart.pricePrecision = m.pp;
    chart.setAxisFactor(isCapIndex(parseSym(key).sym) && key.startsWith('IDX:') ? IDX_SCALE : 1);
    if (!sameView) chart.spacing = 8;
    chart.setData(j, tfMs(state.tf)); chartSym = key; chartMs = tfMs(state.tf); txShow(key);
    try { indLegend(-1); } catch { /* legend not ready yet */ }
    if (pendingRange != null) {
      const bars = chart.bars, last = bars[bars.length - 1].t, r = pendingRange; pendingRange = null;
      const from = r === 'all' ? bars[0].t : r === 'ytd' ? new Date(new Date().getFullYear(), 0, 1).getTime() : last - r;
      chart.showRange(from, last);
    }
    $('load').style.display = 'none'; loadFails = 0;
    // shown from the saved copy: fetch the latest candles behind it and add the ones that are newer
    if (cached && Date.now() - cached.t > 60000) loadBars(src, sym, state.tf).then(nb => {
      if (my !== req || !nb.length) return;
      // the saved candles stay; the fresh page replaces only the time it covers
      const from = nb[0].t, keep = (cached?.b ?? []).filter((x: any) => x.t < from), v = { t: Date.now(), b: keep.concat(nb) }; barCache.set(ck, v); keepBars('pivra_bc2_' + ck, v);
      // the fresh page replaces the saved candles over the whole time it covers (flat stand-ins included), view kept
      if (chartSym === key) { chart.mergeRecent(nb); paintLegend(null); }
    }).catch(() => {});
    openWs(my); paintLegend(null); paintPrice(); applyAxis(); cmpAll();
  } catch (e: any) {
    lastErr = (e && e.message) || String(e);
    if (my !== req) return;
    const why = /HTTP 429/.test(lastErr) ? 'The on-chain data service is busy — retrying in a few seconds' : /HTTP 404/.test(lastErr) && isDex(key) ? 'This pool is not indexed yet — it usually appears within a few minutes' : lastErr || 'network error';
    $('load').innerHTML = 'Could not load data.<br><small style="opacity:.7">' + esc(why) + '</small>'; setStatus('err'); loadFails++;
    const wait = Math.min(120000, (isDex(key) ? 20000 : 5000) * 2 ** Math.min(loadFails - 1, 5)) + Math.random() * 2000;
    setTimeout(() => { if (my === req) load(); }, wait);
  }
}
var loadFails = 0;
function closeWs() { if (stopKl) { stopKl(); stopKl = null; } if (stopTr) { stopTr(); stopTr = null; } }
// ---------- tick-by-tick: every trade moves the last candle and the price ----------
let stopTr: (() => void) | null = null, lastTrade = { p: 0, t: 0 }, tradePaint = 0;
function openTrades(my: number) {
  const { src, sym } = cur(); if (!src.streamTrades) return;
  const tf = parseTf(state.tf)!; lastTrade = { p: 0, t: 0 };
  stopTr = src.streamTrades(sym, (p, q, t) => {
    if (my !== req || !(p > 0)) return;
    const last = chart.bars[chart.bars.length - 1]; if (!last) return;
    // which candle the trade belongs to (months follow the calendar; everything else steps by the interval)
    const start = tf.u === 'M' ? bucketStart(tf, t) : t < last.t ? -1 : last.t + Math.floor((t - last.t) / tf.ms) * tf.ms;
    if (start < last.t) return;
    lastTrade = { p, t: Date.now() };
    if (start === last.t) chart.update({ ...last, h: Math.max(last.h, p), l: Math.min(last.l, p), c: p, v: last.v + q });
    else chart.update({ t: start, o: p, h: p, l: p, c: p, v: q });
    const tk = tickers[state.symbol]; if (tk) tk.c = p;
    if (!tradePaint) tradePaint = requestAnimationFrame(() => { tradePaint = 0; paintPrice(); if (!crossOn) paintLegend(null); });
  });
}
/** quietly catch up after the app was in the background or the connection dropped: no loading screen, view kept */
let refreshing = false;
async function refresh() {
  if (refreshing || rpOn || !chart.bars.length) return; refreshing = true; const my = req;
  try { const { src, sym } = cur(); const j = await loadBars(src, sym, state.tf); if (my === req && j.length) { chart.mergeRecent(j); paintLegend(null); } }
  catch { /* the live streams keep retrying */ } finally { refreshing = false; }
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (hiddenAt && Date.now() - hiddenAt > 5000) { refresh(); loadAll(); }
});
function openWs(my: number) {
  const { src, sym } = cur(); let dropped = false;
  openTrades(my);
  stopKl = streamBars(src, sym, state.tf, chart.bars.slice(-1), b => {
    if (my !== req) return;
    // candle snapshots lag the trade stream a little: keep the newest trade price so the candle doesn't jump back
    const last = chart.bars[chart.bars.length - 1];
    if (last && b.t === last.t && Date.now() - lastTrade.t < (src.id === 'dex' ? 8000 : 3000) && lastTrade.p) b = { ...b, c: lastTrade.p, h: Math.max(b.h, last.h, lastTrade.p), l: Math.min(b.l, src.id === 'dex' ? last.l : b.l, lastTrade.p) };
    chart.update(b); if (!crossOn) paintLegend(null);
  },
    st => { if (my !== req) return; setStatus(st); if (st === 'err') dropped = true; else if (dropped) { dropped = false; refresh(); } });
  // on-chain pools have no public trade stream: move the live candle with the pool price every 3 s,
  // while the full candles (volume included) still come in every minute
  if (src.id === 'dex') {
    const iv = window.setInterval(async () => {
      if (my !== req) { clearInterval(iv); return; }
      if (document.hidden || rpOn) return;
      const p = (await dexPrices([sym]).catch(() => ({} as Record<string, { c: number }>)))[sym]?.c;
      const last = chart.bars[chart.bars.length - 1], tf = parseTf(state.tf);
      if (!p || my !== req || !last || !tf) return;
      const s = bucketStart(tf, Date.now());
      const b = s > last.t ? { t: s, o: last.c, h: Math.max(last.c, p), l: Math.min(last.c, p), c: p, v: 0 }
        : { ...last, c: p, h: Math.max(last.h, p), l: Math.min(last.l, p) };
      lastTrade = { p, t: Date.now() };
      chart.update(b); if (!crossOn) paintLegend(null);
    }, 3000);
  }
}
function setStatus(c: string) { $('dot').className = 'dot ' + c; }

// legend
let crossOn = false;
const fmtP = (v: number) => { if (state.symbol.startsWith('IDX:') && isCapIndex(state.symbol.slice(4))) { const u = v * IDX_SCALE; return u >= 1e12 ? (u / 1e12).toFixed(3) + 'T' : (u / 1e9).toFixed(2) + 'B'; } const pp = meta[state.symbol]?.pp ?? 2; return v.toLocaleString('en-US', { minimumFractionDigits: pp, maximumFractionDigits: pp }); };
const fmtV = (v: number) => v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(2) + 'K' : v.toFixed(2);
let indTick = () => {};
function paintLegend(b: Bar | null) {
  indTick();
  crossOn = !!b; const d = b ?? chart.bars[chart.bars.length - 1]; if (!d) return;
  const m = meta[state.symbol];
  const lgKey = state.symbol + (imgOf(state.symbol) ?? '');
  if ($('lgLogo').dataset.k !== lgKey) { $('lgLogo').dataset.k = lgKey; $('lgLogo').innerHTML = logo(m ? m.base : nameOf(state.symbol), 'ic lg', imgOf(state.symbol)); }
  $('lgSym').textContent = m ? (m.quote ? `${m.base}/${m.quote}` : m.base) : state.symbol;
  $('lgTf').textContent = '· ' + tfLabel(state.tf);
  const ch = d.c - d.o, pc = d.o ? ch / d.o * 100 : 0, cl = ch >= 0 ? 'up' : 'dn';
  $('lgOhlc').innerHTML = `<i>O <em class="${cl}">${fmtP(d.o)}</em></i><i>H <em class="${cl}">${fmtP(d.h)}</em></i><i>L <em class="${cl}">${fmtP(d.l)}</em></i><i>C <em class="${cl}">${fmtP(d.c)}</em></i><i class="${cl} nm">${pc >= 0 ? '+' : ''}${pc.toFixed(2)}%</i><i class="nm">Vol <em>${fmtV(d.v)}</em></i>`;
}
function paintPrice() {
  paintDominance();
  const t = tickers[state.symbol]; if (!t) return;
  const sup = supplyOf(state.symbol); $('lgMcap').textContent = state.axis === 'mcap' && sup ? '· MCap ' + compact(t.c * sup) : ''; const p = t.o ? (t.c - t.o) / t.o * 100 : 0;
  $('lgLast').textContent = fmtP(t.c); $('lgLast').className = p >= 0 ? 'up' : 'dn';
  $('lgChg').textContent = (p >= 0 ? '+' : '') + p.toFixed(2) + '%'; $('lgChg').className = p >= 0 ? 'up' : 'dn';
}

// timeframes
function renderTfs() {
  const fav = TFS.filter(t => tfFav.includes(t[0]));
  document.querySelector('.top')!.classList.toggle('nofav', !fav.length);
  $('tfs').innerHTML = fav.map(([v, l]) => `<button class="tf ${v === state.tf ? 'on' : ''}" data-tf="${v}">${l}</button>`).join('');
  const chip = ([v, l]: [string, string, number]) => `<button class="${v === state.tf ? 'on' : ''}${canTf(cur().src, v) ? '' : ' na'}" data-tf="${v}">${l}<i class="tstar${tfFav.includes(v) ? ' fav' : ''}" data-fav="${v}"><svg viewBox="0 0 28 28"><path d="m14 4 3 6.3 6.8.8-5 4.7 1.3 6.8L14 19.3 7.9 22.6l1.3-6.8-5-4.7 6.8-.8z"/></svg></i></button>`;
  const grp: [string, (ms: number) => boolean][] = [['Seconds', ms => ms < 60e3], ['Minutes', ms => ms >= 60e3 && ms < 3600e3], ['Hours', ms => ms >= 3600e3 && ms < 86400e3], ['Days', ms => ms >= 86400e3]];
  $('tfgrid').innerHTML =
    (fav.length ? `<div class="dsec">Favorites</div><div class="tfrow fav">${fav.map(chip).join('')}</div>` : '') +
    grp.map(([name, f]) => `<div class="dsec">${name}</div><div class="tfrow">${TFS.filter(t => f(t[2])).map(chip).join('')}</div>`).join('') +
    `<div class="addiv"><input id="ivN" type="number" inputmode="numeric" min="1" max="999" value="2"><select id="ivU"><option value="s">seconds</option><option value="m" selected>minutes</option><option value="h">hours</option><option value="d">days</option><option value="w">weeks</option><option value="M">months</option></select><button id="ivAdd">+ Add interval</button></div>`;
  $('tfTxt').textContent = tfLabel(state.tf);
}
function setTf(v: string) { if (v === state.tf) return; const src = cur().src; if (!canTf(src, v)) { toast(`${tfLabel(v)} is not available on ${src.name}`); return; } state.tf = v; store.set('tf', v); saveTf(); renderTfs(); load(); }
$('tfs').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tf]'); if (b) setTf(b.dataset.tf!); });
/** reliable taps inside scrolling rows on iPhone: act on pointerup when the finger did not move, ignore the click that follows */
function onTap(root: HTMLElement, fn: (el: HTMLElement) => void) {
  let sx = 0, sy = 0, st: EventTarget | null = null, last = 0;
  root.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; st = e.target; });
  root.addEventListener('pointerup', e => {
    if (!st || Math.hypot(e.clientX - sx, e.clientY - sy) > 10) { st = null; return; }
    const el = (document.elementFromPoint(e.clientX, e.clientY) || st) as HTMLElement; st = null; last = Date.now(); fn(el);
  });
  root.addEventListener('pointercancel', () => { st = null; });
  root.addEventListener('click', e => { if (Date.now() - last < 600) return; fn(e.target as HTMLElement); });
}
onTap($('tfgrid'), el => {
  if (el.closest('#ivAdd')) {
    const n = Math.floor(+($('ivN') as HTMLInputElement).value), u = ($('ivU') as HTMLSelectElement).value, id = n + u;
    if (!(n >= 1 && n <= 999) || !parseTf(id)) { toast('Enter a number from 1 to 999'); return; }
    if (!TFS.some(t => t[0] === id)) { tfCustom.push(id); store.set('tfcustom', tfCustom); buildTfs(); }
    if (!canTf(cur().src, id)) { renderTfs(); toast(`${tfLabel(id)} can't be built from ${cur().src.name}'s candles`); return; }
    closeSheets(); setTf(id); return;
  }
  if (el.closest('.addiv')) return;
  const st = el.closest<HTMLElement>('[data-fav]');
  if (st) { const v = st.dataset.fav!; tfFav = tfFav.includes(v) ? tfFav.filter(x => x !== v) : [...tfFav, v]; store.set('tffav', tfFav); const y = $('tfgrid').scrollTop; renderTfs(); $('tfgrid').scrollTop = y; return; }
  const r = el.closest<HTMLElement>('[data-rng]');
  if (r) { const R = RANGES.find(x => x[0] === r.dataset.rng)!; closeSheets(); showRangeKeepTf(R[2]); return; }
  if (el.closest('[data-goto]')) { const inp = $('gotoDate') as HTMLInputElement; try { (inp as any).showPicker(); } catch { inp.click(); } return; }
  const b = el.closest<HTMLElement>('[data-tf]'); if (b) { setTf(b.dataset.tf!); closeSheets(); }
});
/** date range on the current timeframe: load older candles if needed, then fit the range on screen */
async function showRangeKeepTf(p: number | 'ytd' | 'all') {
  if (!chart.bars.length) return;
  const my = req, last = chart.bars[chart.bars.length - 1].t;
  const from = p === 'all' ? 0 : p === 'ytd' ? new Date(new Date().getFullYear(), 0, 1).getTime() : last - p;
  // never fetch more than the screen can show
  const maxBars = Math.ceil(chart.plotWidth / 0.05) + 10;
  for (let k = 0; k < 30 && chart.bars[0].t > from && chart.bars.length < maxBars; k++) {
    try { const j = await olderBars(chart.bars[0].t - 1); if (my !== req || !j.length) break; chart.prependHistory(j); } catch { break; }
  }
  if (my !== req) return;
  const f = Math.max(from, chart.bars[0].t);
  chart.showRange(f, last);
  if (chart.timeToIndex(last) - chart.timeToIndex(f) > chart.plotWidth / 0.05) toast(`Too many ${tfLabel(state.tf)} candles to fit — showing the most recent part`);
}
// "Go to": load older candles until the date is in the chart, then centre it
$('gotoDate').addEventListener('change', async e => {
  const v = (e.target as HTMLInputElement).value; if (!v) return;
  const t = new Date(v + 'T00:00:00').getTime(); closeSheets();
  const my = req;
  for (let k = 0; k < 40 && chart.bars.length && chart.bars[0].t > t; k++) {
    try { const j = await olderBars(chart.bars[0].t - 1); if (my !== req || !j.length) break; chart.prependHistory(j); } catch { break; }
  }
  if (my === req) { if (chart.bars.length && chart.bars[0].t > t) toast('No data that far back for this coin'); chart.scrollToTime(t); }
});
$('tfBtn').addEventListener('click', () => openSheet('tfS'));
$('tfClose').addEventListener('click', () => closeSheets());
$('setBtn').addEventListener('click', () => { $('setS').classList.remove('sub'); $('setTitle').textContent = 'Chart settings'; paintThemes(); openSheet('setS'); });
// ---- Menu tab: account card + grouped settings; Layout/Theme open the chart settings, the rest are short pages ----
const MI = {
  lay: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 12h16M12 4v16"/></svg>',
  th: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  wl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m12 3.5 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>',
  fl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 21V4M6 4h11l-2 4 2 4H6"/></svg>',
  db: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="6" rx="7" ry="2.8"/><path d="M5 6v12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8"/></svg>',
  inf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
};
const CHEV = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>';
function renderMenu() {
  const it = (id: string, ic: string, col: string, label: string, val: string) => `<button class="mit" data-mi="${id}"><span class="mi" style="background:${col}">${ic}</span><span class="ml">${label}</span><span class="mv">${val}</span>${CHEV}</button>`;
  const lay = document.querySelector('#layGrid .on')?.getAttribute('aria-label') ?? '1 chart';
  const th = theme === 'black' ? 'Black' : theme === 'light' ? 'Light' : 'Dark', nf = Object.keys(flags).length;
  $('menuV').innerHTML = `<div class="macct"><span class="mav">P</span><span><b>Guest</b><small>Your lists and settings are saved on this device</small></span></div>`
    + `<div class="mgh">Charts</div><div class="mgrp">${it('lay', MI.lay, '#5b4bff', 'Layout', esc(lay))}${it('th', MI.th, '#7b5cff', 'Theme', th)}${it('eye', MI.eye, '#00a389', 'Market Eye', eyeOpts.on ? 'On' : 'Off')}</div>`
    + `<div class="mgh">Lists</div><div class="mgrp">${it('wl', MI.wl, '#f5a623', 'Watchlists', wl.lists.length + (wl.lists.length === 1 ? ' list' : ' lists'))}${it('fl', MI.fl, '#f23645', 'Flagged coins', nf ? String(nf) : 'None')}</div>`
    + `<div class="mgh">About</div><div class="mgrp">${it('src', MI.db, '#5d6b82', 'Data sources', '')}${it('about', MI.inf, '#5d6b82', 'About Pivra', '')}${it('privacy', MI.db.replace('ellipse cx="12" cy="6" rx="7" ry="2.8"', 'rect x="5" y="10" width="14" height="10" rx="2"').replace(/<path[^>]*>/, '<path d="M8 10V7a4 4 0 0 1 8 0v3"/>'), '#5d6b82', 'Privacy Policy', '')}${it('terms', MI.inf, '#5d6b82', 'Terms of Use', '')}</div>`;
}
function menuSub(s: '' | 'chart' | 'src' | 'about', focus = '') {
  const S = $('setS'); S.classList.toggle('sub', !!s); S.dataset.sub = s;
  $('setTitle').textContent = s === 'chart' ? 'Chart settings' : s === 'src' ? 'Data sources' : s === 'about' ? 'About Pivra' : 'Menu';
  if (!s) { renderMenu(); $('menuV').scrollTop = 0; return; }
  if (s === 'chart') { paintThemes(); renderLayout(); const el = focus ? $(focus) : null; const box = S.querySelector<HTMLElement>('.setb')!; box.scrollTop = el ? el.offsetTop - box.offsetTop - 8 : 0; return; }
  $('menuSub').scrollTop = 0;
  $('menuSub').innerHTML = s === 'src'
    ? `<h4>Exchanges</h4><p>Prices, candles and volume come straight from each exchange's public market data: ${SOURCES.filter(x => x.id !== 'dex').map(x => x.name).join(', ')}.</p>`
      + `<h4>On-chain</h4><p>DEX pools, prices and trades are read from public on-chain market data across every supported chain.</p>`
      + `<h4>Market cap</h4><p>Rankings, market cap and dominance are calculated from public market data of the largest coins.</p>`
      + `<p><small>Each exchange shows its own price, so the same coin can differ slightly from one exchange to another.</small></p>`
    : `<h4>Pivra</h4><p>Crypto charts with our own chart engine — every exchange and every chain in one place.</p>`
      + `<h4>Version</h4><p>${new Date(document.lastModified).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>`
      + `<h4>Please note</h4><p>Prices, indicators and ratings are for information only and are not financial advice. Data can be delayed or wrong; check with your exchange before you trade.</p>`;
}
$('setBack').addEventListener('click', () => menuSub(''));
$('eyeOn').addEventListener('change', () => { if (tab === 'menu' && !$('setS').classList.contains('sub')) setTimeout(renderMenu, 0); });
$('menuV').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-mi]'); if (!b) return;
  const m = b.dataset.mi;
  if (m === 'lay') menuSub('chart', 'setLay'); else if (m === 'th') menuSub('chart', 'setTh');
  else if (m === 'eye') { eyeUi(); openSheet('eyeS'); }
  else if (m === 'wl') setTab('wl');
  else if (m === 'fl') { const f = FLAGS.find(x => Object.values(flags).includes(x[0])); if (!f) toast('Hold a coin in any list to flag it'); else { setTab('mk'); setHList('f:' + f[0]); } }
  else if (m === 'src' || m === 'about') menuSub(m);
  else if (m === 'privacy' || m === 'terms') window.open(`legal/${m}.html`, '_blank', 'noopener');
});
$('setClose').addEventListener('click', () => closeSheets());
$('thGrid').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-th]'); if (!b) return; theme = b.dataset.th as Theme; store.set('theme', theme); applyTheme(theme); paintThemes(); });
$('latest').addEventListener('click', () => chart.scrollToLatest());

// search
let all: string[] = [];
const nameOf = (k: string) => meta[k]?.base ?? pairOf[k]?.base ?? splitPair(parseSym(k).sym).base;
const quoteOf = (k: string) => meta[k]?.quote ?? pairOf[k]?.quote ?? splitPair(parseSym(k).sym).quote;
const exOf = (k: string) => parseSym(k).src;
/** price text for any symbol: market indices show $T or % */
const capTB = (u: number) => u >= 1e12 ? (u / 1e12).toFixed(3) + 'T' : (u / 1e9).toFixed(1) + 'B';
const pxOf = (k: string, v: number) => !k.startsWith('IDX:') ? fmtW(v) : isCapIndex(k.slice(4)) ? '$' + capTB(v * IDX_SCALE) : v.toFixed(2) + '%';
const fmtW = (v: number) => { const pp = v >= 1000 ? 2 : v >= 1 ? 3 : v >= 0.01 ? 5 : 8; return v.toLocaleString('en-US', { maximumFractionDigits: pp, minimumFractionDigits: Math.min(pp, 2) }); };
async function loadAll() {
  const res = await Promise.allSettled(SOURCES.map(async src => {
    const list = await src.tickers();
    for (const [sym, t] of Object.entries(list)) {
      const k = keyOf(src, sym); tickers[k] = { c: t.c, o: t.o, v: t.v };
      if (t.base) pairOf[k] = { base: t.base, quote: t.quote ?? '' };
    }
    return Object.keys(list).map(sym => keyOf(src, sym));
  }));
  const keys = res.flatMap(r => r.status === 'fulfilled' ? r.value : []);
  if (keys.length) { await idxTickers(); keys.push(...IDX_KEYS); }
  if (keys.length && homeOpen() && !$('homeList').querySelector('.mrow')) setTimeout(renderHome, 0);
  if (keys.length) { const first = !all.length; all = keys.sort((a, b) => vol(b) - vol(a)); if (first) setTimeout(eyePeers, 0); paintPrice(); if ($('srch').classList.contains('open')) { if ($('res').querySelector('[data-s]')) queueRows(); else renderRes(); } }
}
const POPULAR = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'TRX', 'AVAX', 'LINK', 'TON', 'SUI', 'DOT', 'LTC', 'SHIB', 'PEPE', 'NEAR', 'APT', 'ARB', 'OP'];
const STABLE = new Set(['USDC', 'FDUSD', 'TUSD', 'USDP', 'DAI', 'EUR', 'AEUR', 'EURI', 'USD1', 'BFUSD', 'XUSD', 'USDE', 'PAXG']);
// ---- market indices (TOTAL, BTC.D, USDT.D...) as symbols like any coin ----
const IDX = makeIndexSource(SRC.binance.tfs, (tf, t) => { const f = psParseTf(tf); return f ? psBucket(f, t) : t; });
SRC.idx = IDX;
idxSetup({
  coins: () => topList.filter(c => !RWA.test(c.n)).map(c => ({ s: c.s, cap: c.m, price: c.p || tickers[c.s + 'USDT']?.c || 0,
    stable: c.s === 'USDT' || STABLE.has(c.s) || (/usd|dollar|stable|euro/i.test(c.n) && (c.p ?? 0) > 0.85 && (c.p ?? 0) < 1.2) })),
  hasPair: s => !!tickers[s], binance: SRC.binance, dayOpen: dOpen,
});
const IDX_KEYS = INDEX_LIST.map(([s]) => 'IDX:' + s);
for (const [s, n] of INDEX_LIST) pairOf['IDX:' + s] = { base: s, quote: '' }, idxNames[s] = n;
setInterval(() => { if (!document.hidden) void idxTickers(); }, 15000);
async function idxTickers() { try { const t = await IDX.tickers(); for (const [s, v] of Object.entries(t)) tickers['IDX:' + s] = { c: v.c, o: v.o, v: 0 }; } catch { /* market data not ready yet */ } }
const vol = (s: string) => tickers[s]?.v ?? 0;
const PLUS_SVG = '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M14 7v14M7 14h14"/></svg>';
const TICK_SVG = '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m8 14.5 4 4 8-9"/></svg>';
function addBtn(k: string) { const on = wlCur().items.includes(k); return `<span class="addb${on ? ' on' : ''}" data-plus="${esc(k)}" role="button" aria-label="${on ? 'In' : 'Add to'} ${esc(wlCur().name)}">${on ? TICK_SVG : PLUS_SVG}</span>`; }
function rowHtml(s: string) {
  const t = tickers[s]; const p = t && t.o ? (t.c - t.o) / t.o * 100 : 0;
  const ix = s.startsWith('IDX:'), px = t ? pxOf(s, t.c) : '—';
  return `<button class="row" data-s="${esc(s)}"><span class="n">${logo(nameOf(s))}${esc(nameOf(s))}${quoteOf(s) ? `<span class="q">/${esc(quoteOf(s))}</span>` : ''}<span class="ex ex-${exOf(s).id}">${ix ? 'Index' : exOf(s).name}</span>${ix && idxNames[s.slice(4)] ? `<small class="idesc">${esc(idxNames[s.slice(4)])}</small>` : ''}</span><span class="p">${px}</span><span class="c ${p >= 0 ? 'up' : 'dn'}">${t ? (p >= 0 ? '+' : '') + p.toFixed(2) + '%' : ''}</span>${addBtn(s)}</button>`;
}
// ---------- EX / DEX: centralized exchanges and on-chain pools are searched separately, never mixed ----------
let mkt: 'ex' | 'dex' = store.get<string>('mkt', 'ex') === 'dex' ? 'dex' : 'ex';
function setMkt(m: 'ex' | 'dex') {
  mkt = m; store.set('mkt', m);
  for (const b of document.querySelectorAll<HTMLElement>('#mkt [data-m]')) b.classList.toggle('on', b.dataset.m === m);
  ($('q') as HTMLInputElement).placeholder = m === 'dex' ? 'Token, pair or contract address…' : 'Search: BTC, ETH, SOL…';
  paintTabs(); paintFilt(); $('res').scrollTop = 0; renderRes();
}
// ---- search filters: exchange and quote for CEX, chain for DEX (one choice each, "All" by default) ----
const sf = store.get<{ ex: string; qt: string; net: string }>('sfilt', { ex: 'all', qt: 'all', net: 'all' });
const SF_QT = ['USDT', 'USDC', 'USD', 'BTC', 'ETH', 'EUR', 'TRY'];
const sfOpts = (f: 'ex' | 'qt' | 'net'): [string, string][] => f === 'ex' ? [['all', 'All exchanges'], ...SOURCES.filter(s => s.id !== 'dex').map(s => [s.id, s.name] as [string, string])]
  : f === 'qt' ? [['all', 'All quotes'], ...SF_QT.map(q => [q, q] as [string, string])] : DISC_NETS;
function paintTabs() {
  const b = document.querySelector<HTMLElement>(`#mkt [data-m="${mkt}"]`), ul = document.querySelector<HTMLElement>('.stab-ul');
  if (b && ul) { ul.style.left = b.offsetLeft + 'px'; ul.style.width = b.offsetWidth + 'px'; }
}
function paintFilt() {
  const fs: ('ex' | 'qt' | 'net')[] = mkt === 'dex' ? ['net'] : ['ex', 'qt'];
  $('sFilt').innerHTML = fs.map(f => { const v = sf[f], o = sfOpts(f).find(x => x[0] === v) ?? sfOpts(f)[0]; return `<button class="sfc${v !== 'all' ? ' on' : ''}" data-f="${f}">${esc(o[1])}${IC.down}</button>`; }).join('')
    + (fs.some(f => sf[f] !== 'all') ? `<button class="sfc" data-f="reset">Reset</button>` : '');
}
function sfPop(f: 'ex' | 'qt' | 'net', btn: HTMLElement) {
  const p = $('sPop'); p.dataset.f = f;
  p.innerHTML = sfOpts(f).map(([v, n]) => `<button class="${sf[f] === v ? 'on' : ''}" data-v="${v}"><span>${esc(n)}</span>${IC.check}</button>`).join('');
  const r = btn.getBoundingClientRect(), pr = $('srch').getBoundingClientRect();
  p.style.left = Math.min(r.left - pr.left, pr.width - 270) + 'px'; p.style.top = (r.bottom - pr.top + 6) + 'px'; p.classList.add('open');
}
$('sFilt').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-f]'); if (!b) return; e.stopPropagation();
  if (b.dataset.f === 'reset') { sf.ex = sf.qt = sf.net = 'all'; store.set('sfilt', sf); paintFilt(); dexQ = '\u0000'; renderRes(); return; }
  if ($('sPop').classList.contains('open') && $('sPop').dataset.f === b.dataset.f) { $('sPop').classList.remove('open'); return; }
  sfPop(b.dataset.f as 'ex', b);
});
$('sPop').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-v]'); if (!b) return;
  const f = $('sPop').dataset.f as 'ex' | 'qt' | 'net'; sf[f] = b.dataset.v!; store.set('sfilt', sf);
  $('sPop').classList.remove('open'); paintFilt(); $('res').scrollTop = 0; dexQ = '\u0000'; renderRes();
});
$('srch').addEventListener('click', e => { if (!(e.target as HTMLElement).closest('#sPop, #sFilt')) $('sPop').classList.remove('open'); });
$('qClr').addEventListener('click', () => { const q = $('q') as HTMLInputElement; q.value = ''; q.focus(); $('qClr').hidden = true; renderRes(); });
const short = (a: string) => a.length > 12 ? a.slice(0, 6) + '…' + a.slice(-4) : a;
const money = (v: number) => '$' + (v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : v.toFixed(0));
function dexRow(p: DexPool) {
  tickers[p.key] = dexTicker(p); pairOf[p.key] = { base: p.base, quote: 'USD' };
  const t = tickers[p.key], c = p.chg;
  return `<button class="row dexrow" data-s="${esc(p.key)}"><span class="n">${logo(p.base, 'ic', p.img)}<span class="dn2"><span>${esc(p.base)}<span class="q">/USD</span></span><small>${sfBadge(p.net, p.token, true)} <b class="ch">${esc(chainName(p.net))}</b>${dexIcon(p.dexId, p.dex)}${esc(p.dex)} · ${esc(p.quote)} pool · Liq ${money(p.liq)} · ${esc(short(p.addr))}</small></span></span><span class="p">${p.price ? fmtW(t.c) : '—'}</span><span class="c ${c >= 0 ? 'up' : 'dn'}">${(c >= 0 ? '+' : '') + c.toFixed(2)}%</span>${addBtn(p.key)}</button>`;
}
let dexQ = '', dexT = 0, dexReq = 0;
function renderDex(force = false) {
  const raw = ($('q') as HTMLInputElement).value.trim();
  if (raw === dexQ && !force && $('res').dataset.m === 'dex') return;
  dexQ = raw; $('res').dataset.m = 'dex'; clearTimeout(dexT);
  const my = ++dexReq;
  if (!force) $('res').innerHTML = SKEL();
  dexT = window.setTimeout(async () => {
    try {
      const list = (raw ? await dexSearch(raw) : await dexTrending()).filter(p => sf.net === 'all' || p.net === sf.net);
      if (my !== dexReq || mkt !== 'dex') return;
      const y = $('res').scrollTop;
      $('res').innerHTML = list.length ? (raw ? '' : `<div class="sh">Trending pools${sf.net !== 'all' ? ' · ' + esc(DISC_NETS.find(n => n[0] === sf.net)?.[1] ?? '') : ''}</div>`) + list.map(dexRow).join('') : `<div class="empty">No pools found${sf.net !== 'all' ? ' on this chain' : ''}</div>`;
      if (force) $('res').scrollTop = y;
    } catch { if (my === dexReq && !force) $('res').innerHTML = '<div class="empty">Could not reach the DEX data service — try again</div>'; }
  }, raw && !force ? 400 : 0);
}
function renderRes() {
  if (mkt === 'dex') { renderDex(); return; }
  $('res').dataset.m = 'ex'; dexQ = '\u0000';
  const q = ($('q') as HTMLInputElement).value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const head = (t: string) => `<div class="sh">${t}</div>`;
  const okF = (s: string) => (sf.ex === 'all' || exOf(s).id === sf.ex) && (sf.qt === 'all' || quoteOf(s) === sf.qt);
  if (!q && (sf.ex !== 'all' || sf.qt !== 'all')) {
    const top = all.filter(s => okF(s) && !STABLE.has(nameOf(s))).slice(0, 80);
    const ex = sf.ex !== 'all' ? SOURCES.find(s => s.id === sf.ex)?.name : '';
    $('res').innerHTML = top.length ? head(`Most traded${ex ? ' on ' + ex : ''}${sf.qt !== 'all' ? ' · ' + sf.qt + ' pairs' : ''}`) + top.map(rowHtml).join('') : (all.length ? '<div class="empty">No markets for this filter</div>' : SKEL());
    return;
  }
  if (!q) {
    // like TradingView: the best-known coins first, then the most traded USDT pairs
    const pop = POPULAR.map(b => b + 'USDT').filter(s => !all.length || all.includes(s));
    const popSet = new Set(pop);
    const top = all.filter(s => exOf(s).id === 'binance' && quoteOf(s) === 'USDT' && !popSet.has(s) && !STABLE.has(nameOf(s))).slice(0, 40);
    $('res').innerHTML = (sf.ex === 'all' || sf.ex === 'idx' ? head('Market indices') + IDX_KEYS.map(rowHtml).join('') : '') + head('Popular') + pop.map(rowHtml).join('') + (top.length ? head('Most traded today') + top.map(rowHtml).join('') : '');
    return;
  }
  const score = (s: string) => {
    const base = nameOf(s), quote = quoteOf(s);
    const nb = base.replace(/[^A-Z0-9]/g, ''); let sc = nb === q || nb + quote === q ? 0 : nb.startsWith(q) ? 2 : 4;
    if (quote !== 'USDT') sc += 1;
    return sc;
  };
  const exRank = (k: string) => SOURCES.indexOf(exOf(k));
  const norm = (x: string) => x.replace(/[^A-Z0-9]/g, '');
  const list = all.filter(s => okF(s) && (norm(parseSym(s).sym).startsWith(q) || norm(nameOf(s)).startsWith(q)))
    .sort((a, b) => score(a) - score(b) || (nameOf(a) + quoteOf(a)).localeCompare(nameOf(b) + quoteOf(b)) || exRank(a) - exRank(b)).slice(0, 80);
  $('res').innerHTML = list.length ? list.map(rowHtml).join('') : (all.length ? '<div class="empty">No results</div>' : SKEL());
}
function openSheet(id: string) { const adding = wlAdding, cmpMode = cmpAdding; closeSheets(); wlAdding = adding && id === 'srch'; cmpAdding = cmpMode && id === 'srch'; $('srchTitle').textContent = wlAdding ? 'Tap a coin to add it to ' + wlCur().name : cmpAdding ? 'Tap a coin to compare with ' + nameOf(state.symbol) : ''; $('srchTitle').hidden = !wlAdding && !cmpAdding; $('sPop').classList.remove('open'); $('qClr').hidden = true; $(id).classList.add('open'); $('veil').classList.add('open'); if (id === 'srch') { ($('q') as HTMLInputElement).value = ''; dexQ = '\u0000'; setMkt(mkt); liveList(true); if (!matchMedia('(pointer: coarse)').matches) setTimeout(() => $('q').focus(), 250); } }
function closeSheets() {
  // the Watchlist / Discover / Menu tabs reuse their sheets as full pages: those stay open under a sheet opened on top
  const pg = (id: string) => $(id).classList.contains('pg') || $(id).classList.contains('side');
  for (const id of ['srch', 'tfS', 'setS', 'wlS', 'eyeS', 'indS', 'indE', 'psS', 'btS', 'discS', 'otS', 'veil']) if (!pg(id)) $(id).classList.remove('open');
  if (!$('home').classList.contains('open')) liveList(false); if (!pg('wlS')) wlLive(false); if (!pg('discS')) clearInterval(discTimer);
}

// ---------- live prices in the search list ----------
// Binance: one stream with every pair's price each second; other exchanges: refreshed every few seconds while listed
let listWs: (() => void) | null = null, listPoll = 0, listPaint = 0, dexTick = 0;
function liveList(on: boolean) {
  if (!on) { listWs?.(); listWs = null; clearInterval(listPoll); listPoll = 0; return; }
  if (listWs) return;
  const hosts = ['wss://data-stream.binance.vision', 'wss://stream.binance.com:9443']; let i = 0, stop = false, ws: WebSocket | null = null;
  const open = () => {
    if (stop) return;
    ws = new WebSocket(`${hosts[i % hosts.length]}/ws/!miniTicker@arr`);
    ws.onmessage = ev => { try { for (const d of JSON.parse(ev.data)) tickers[d.s] = { c: +d.c, o: dOpen(d.s, +d.o), v: +d.q }; queueRows(); } catch { /* ignore */ } };
    ws.onclose = () => { if (!stop) { i++; setTimeout(open, 2000); } };
  };
  open();
  listWs = () => { stop = true; if (ws) { ws.onclose = null; ws.close(); } };
  listPoll = window.setInterval(async () => {
    if (mkt === 'dex' && $('srch').classList.contains('open')) { if (++dexTick % 8 === 0) renderDex(true); return; }
    const shown = new Set([...document.querySelectorAll<HTMLElement>('#res [data-s], #wlRes [data-s]')].map(e => exOf(e.dataset.s!)).filter(src => src.id !== 'binance' && src.id !== 'dex'));
    await Promise.allSettled([...shown].map(async src => { const list = await src.tickers(); for (const [sym, t] of Object.entries(list)) tickers[keyOf(src, sym)] = { c: t.c, o: t.o, v: t.v }; }));
    queueRows();
  }, 4000);
}
function queueRows() { if (!listPaint) listPaint = requestAnimationFrame(() => { listPaint = 0; updateRows(); }); }
/** update prices in place (no re-render, scroll stays put); flash green/red when a price moves */
function updateRows() {
  for (const row of document.querySelectorAll<HTMLElement>('#res [data-s], #wlRes [data-s]')) {
    const t = tickers[row.dataset.s!]; if (!t) continue;
    const pe = row.querySelector<HTMLElement>('.p')!, ce = row.querySelector<HTMLElement>('.c')!;
    const txt = pxOf(row.dataset.s!, t.c); if (pe.textContent === txt) continue;
    const prev = parseFloat((pe.textContent || '').replace(/,/g, ''));
    pe.textContent = txt;
    const p = t.o ? (t.c - t.o) / t.o * 100 : 0; ce.textContent = (p >= 0 ? '+' : '') + p.toFixed(2) + '%'; ce.className = 'c ' + (p >= 0 ? 'up' : 'dn');
    if (isFinite(prev)) { pe.classList.remove('fu', 'fd'); void pe.offsetWidth; pe.classList.add(t.c >= prev ? 'fu' : 'fd'); }
  }
}
$('symBtn').addEventListener('click', () => openSheet('srch'));
$('mkt').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-m]'); if (b) setMkt(b.dataset.m as 'ex' | 'dex'); });
$('srchClose').addEventListener('click', () => closeSheets());
$('q').addEventListener('input', () => { $('qClr').hidden = !($('q') as HTMLInputElement).value; renderRes(); });
$('q').addEventListener('keydown', e => { if ((e as KeyboardEvent).key === 'Enter') { const f = $('res').querySelector<HTMLElement>('[data-s]'); if (f) f.click(); } });
$('res').addEventListener('click', e => {
  const pl = (e.target as HTMLElement).closest<HTMLElement>('[data-plus]');
  if (pl) {
    e.stopPropagation(); const k = pl.dataset.plus!;
    if (wlCur().items.includes(k)) { wlRemove(k); toast(`Removed from ${wlCur().name}`); } else wlAdd(k);
    pl.outerHTML = addBtn(k); homeSet = ''; if (homeOpen()) renderHome(); if ($('wlS').classList.contains('open')) renderWl(); return;
  }
  const r = (e.target as HTMLElement).closest<HTMLElement>('[data-s]'); if (!r) return;
  if (cmpAdding) { cmpAdding = false; closeSheets(); addCmp(r.dataset.s!); return; }
  if (!wlAdding && homeOpen() && !CELL) { closeSheets(); openSym(r.dataset.s!); return; }
  if (wlAdding) { wlAdd(r.dataset.s!); wlAdding = false; if (addFromHome) { addFromHome = false; closeSheets(); homeSet = ''; renderHome(); } else openWl(); return; } pick(r.dataset.s!); closeSheets(); });
$('veil').addEventListener('click', () => { if (document.querySelector('#dText.open,#dPick.open')) return; closeSheets(); });
addEventListener('keydown', e => { if (e.key === 'Escape') closeSheets(); else if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') { e.preventDefault(); openSheet('srch'); } });
function pick(s: string, remote = false) { hideHome(); if (split && !remote) split.openOnActive(s); if (s === state.symbol) return; if (CELL && !remote) parent.postMessage({ pv: 'sym', s }, '*'); saveTf(); setTimeout(wlStar, 0); setTimeout(eyePeers, 0); state.symbol = s; chartSym = ''; store.set('symbol', s); if (tfBy[s] && parseTf(tfBy[s])) { state.tf = tfBy[s]; store.set('tf', state.tf); } drawings.setSymbol(s); renderTfs(); load(); subTicker(); paintDominance(); }
function subTicker() {
  if (stopTick) stopTick();
  lastTrade = { p: 0, t: 0 };   // the previous symbol's last trade must not leak into the new one
  const key = state.symbol, { src, sym } = cur();
  stopTick = src.streamTicker(sym, t => {
    tickers[key] = { c: Date.now() - lastTrade.t < 3000 && lastTrade.p ? lastTrade.p : t.c, o: t.o, v: t.v }; if (key !== state.symbol) return;
    // on-chain pools: the fast price feed also moves the last candle (full candles still come every minute)
    const last = chart.bars[chart.bars.length - 1], p = t.c, ms = tfMs(state.tf);
    if (isDex(key) && last && p > 0 && chartSym === key) { const now = Math.floor(Date.now() / ms) * ms; chart.update(now > last.t ? { t: now, o: last.c, h: Math.max(last.c, p), l: Math.min(last.c, p), c: p, v: 0 } : { ...last, h: Math.max(last.h, p), l: Math.min(last.l, p), c: p }); }
    paintPrice();
  });
}

renderTfs(); load(); loadAll(); subTicker(); setInterval(loadAll, 60000);

// ================= Markets home: the first screen — top 100 coins by market cap, bottom tabs, mini chart player =================
const homeOpen = () => $('home').classList.contains('open');
// leveraged tokens (BTC3L, ETH5S, …UP/DOWN) and more stablecoins stay off the home lists
const HOME_SKIP = /(\d+[LS]|UP|DOWN|BULL|BEAR)$|^(USDT|BUSD|RLUSD|USDG|PYUSD|USDS|USD0|USDD|FRAX|LUSD|GUSD|EURC|USDQ|USDTB|USDF|SUSDE|SUSDS|BSC-USD|XAUT)$/;
/** one market per coin (the busiest), USDT pairs, no stablecoins */
function cexCoins() {
  const seen = new Set<string>(), out: string[] = [];
  for (const s of all) { const b = nameOf(s), q = quoteOf(s); if (q !== 'USDT' || STABLE.has(b) || HOME_SKIP.test(b) || seen.has(b)) continue; seen.add(b); out.push(s); }
  return out;
}
// Tokenized real-world assets (loans, money-market and treasury funds, gold) are listed by CoinGecko with crypto
// but are not part of TradingView's TOTAL (Figure HELOC alone is ~$30B), so they are left out of the total too.
const RWA = /heloc|fund|treasur|t-?bills?|(^|[-\s])gold($|[-\s])|dollar[-\s]yield|usyc|usdy|buidl|ustb|jaaa|jtrsy|eutbl|spiko|ousg|benji|xstock|tokenized|silver|bond|blackrock|powered by/i;
interface Top { s: string; n: string; m: number; p?: number; b?: boolean }
/** coins ranked by market cap (CoinGecko, CoinLore as fallback); refreshed with the dominance data every 3 minutes */
var topList: Top[] = store.get<Top[]>('top', []);
function setTop(list: Top[]) { if (list.length < 50) return; const have = new Set(list.map(c => c.s)); topList = list.concat(topList.slice(list.length).filter(c => !have.has(c.s))); store.set('top', list); void idxTickers(); if (homeOpen() && tab === 'mk') renderHome(); }
/** the top 100 coins that trade on our exchanges: [market key, coin name] */
function top100(limit = 100, list: Top[] = topList, raw = list !== topList, ex = 'all'): [string, string][] {
  // every USDT pair of each coin, so a dead or wrongly-named pair on one exchange can be skipped
  const pairs = new Map<string, string[]>();
  for (const s of all) { if (!/^(USDT|USDC|USD|FDUSD)$/.test(quoteOf(s))) continue; const b = nameOf(s); (pairs.get(b) ?? pairs.set(b, []).get(b)!).push(s); }
  const pickPair = (c: Top) => {
    const ok = (pairs.get(c.s) ?? []).filter(k => { if (ex !== 'all' && exOf(k).id !== ex) return false; const t = tickers[k]; if (!t || !(t.c > 0)) return false; return !c.p || Math.abs(t.c / c.p - 1) < 0.2; });
    // Binance first (its change is from today's open, like TradingView), then USDT pairs, then the most traded
    const rank = (k: string) => (exOf(k).id === 'binance' ? 2 : 0) + (quoteOf(k) === 'USDT' ? 1 : 0);
    return ok.sort((a, b) => rank(b) - rank(a) || (tickers[b]?.v ?? 0) - (tickers[a]?.v ?? 0))[0];
  };
  const out: [string, string][] = [], seen = new Set<string>();
  if (list.length) for (const c of list) {
    if (seen.has(c.s) || !(raw && c.b) && (STABLE.has(c.s) || HOME_SKIP.test(c.s) || RWA.test(c.n))) continue;
    const k = pickPair(c); if (!k) continue;
    // dollar-pegged tokens (stablecoins and yield dollars) stay off the list
    const px = tickers[k]?.c ?? 0; if (!(raw && c.b) && px > 0.9 && px < 1.3 && (/usd|dollar|stables|euro/i.test(c.n) || /^(GHO|U|USAT|USDY)$/.test(c.s))) continue;
    seen.add(c.s); out.push([k, c.n]); if (out.length >= limit) break;
  }
  else if (list === topList) for (const k of cexCoins().slice(0, limit)) out.push([k, nameOf(k)]);
  return out;
}
const fmtD = (d: number, c: number) => { const pp = c >= 1000 ? 2 : c >= 1 ? 3 : c >= 0.01 ? 5 : 8; return (d >= 0 ? '+' : '−') + Math.abs(d).toLocaleString('en-US', { maximumFractionDigits: pp, minimumFractionDigits: Math.min(pp, 2) }); };
function chgHtml(k: string, today = false) {
  const t = tickers[k]; if (!t || !t.o) return '';
  const d = t.c - t.o, p = d / t.o * 100;
  return today ? `${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(2)}% today` : `${fmtD(d, t.c)}&nbsp;&nbsp;${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(2)}%`;
}
const upCls = (k: string) => { const t = tickers[k]; return t && t.c < t.o ? 'dn' : 'up'; };
function mRow([k, name]: [string, string]) {
  const t = tickers[k], f = flags[k];
  return `<button class="mrow" data-s="${esc(k)}">${f ? `<i class="flag" style="background:${FLAGS.find(x => x[0] === f)?.[2]}"></i>` : ''}${logo(nameOf(k), 'ic', imgOf(k))}<span class="mn"><b>${esc(nameOf(k))}</b><small>${esc(name)}</small></span><span class="mp"><b>${t ? pxOf(k, t.c) : '—'}</b><small class="${upCls(k)}">${chgHtml(k)}</small></span></button>`;
}
// ---- sorting the home list (three-dots menu) ----
type HSortK = 'mcap' | 'sym' | 'price' | 'chg' | 'pct' | 'vol';
const HSORT: [HSortK, string][] = [['mcap', 'Market cap'], ['sym', 'Symbol'], ['price', 'Last price'], ['chg', 'Change'], ['pct', 'Change (%)'], ['vol', 'Volume']];
/** d = 1: the natural order (largest market cap / A→Z / highest first); -1: reversed */
const hSort = store.get<{ k: HSortK; d: 1 | -1 }>('hsort', { k: 'mcap', d: 1 });
function sortRows(rows: [string, string][]) {
  const { k, d } = hSort; if (k === 'mcap') return d === 1 ? rows : [...rows].reverse();
  const val = (key: string) => { const t = tickers[key]; if (!t) return -Infinity; return k === 'price' ? t.c : k === 'chg' ? t.c - t.o : k === 'pct' ? (t.o ? (t.c - t.o) / t.o : 0) : t.v; };
  return [...rows].sort((x, y) => k === 'sym' ? d * nameOf(x[0]).localeCompare(nameOf(y[0])) : d * (val(y[0]) - val(x[0])));
}
const hSortLabel = () => { const l = HSORT.find(s => s[0] === hSort.k)![1]; return hSort.k === 'mcap' && hSort.d === 1 ? 'by market cap' : `by ${l.toLowerCase()}${hSort.d === 1 ? '' : ' · reversed'}`; };
// ---- the lists on the home screen: Top 100, the user's watchlists, and one list per flag colour ----
const FLAGS: [string, string, string][] = [['purple', 'Pivra', '#7b6cff'], ['red', 'Red', '#f23645'], ['green', 'Green', '#4caf50'], ['yellow', 'Yellow', '#fdd835'], ['blue', 'Blue', '#2962ff']];
var flags: Record<string, string> = store.get('flags', {});
// colours no longer offered (orange, pink) are dropped
for (const k in flags) if (!FLAGS.some(f => f[0] === flags[k])) delete flags[k];
var hList: string = store.get('hlist', 'top');
/** the second line of a row: the coin's name, or the DEX and chain of a pool */
function rowSub(k: string) {
  if (isDex(k)) { const p = DEX_POOLS[k]; return p ? `${p.dex} · ${chainName(parseSym(k).sym.split(':')[0])}` : 'DEX'; }
  return topList.find(c => c.s === nameOf(k))?.n ?? exOf(k).name;
}
function hListKind() {
  if (hList === 'oc') return 'oc';
  if (hList === 'scr') return 'scr';
  if (hList.startsWith('f:') && FLAGS.some(f => 'f:' + f[0] === hList) && Object.values(flags).includes(hList.slice(2))) return 'flag';
  if (hList !== 'top' && wl.lists.some(l => l.id === hList)) return 'wl';
  return 'top';
}
function hListName() { const k = hListKind(); return k === 'scr' ? 'Screener' : k === 'oc' ? 'On-chain' : k === 'flag' ? FLAGS.find(f => 'f:' + f[0] === hList)![1] + ' list' : k === 'wl' ? wl.lists.find(l => l.id === hList)!.name : 'Exchanges'; }
function hRows(): [string, string][] {
  const k = hListKind();
  if (k === 'wl') return wl.lists.find(l => l.id === hList)!.items.map(s => [s, rowSub(s)]);
  if (k === 'flag') return Object.keys(flags).filter(s => flags[s] === hList.slice(2)).map(s => [s, rowSub(s)]);
  return top100(topLimit, curTop(), undefined, homeEx);
}
// sectors of the Exchanges list: Binance's own zones, in Binance's order, read from the tags Binance puts on each coin;
// within a zone coins go by market cap (Binance price x circulating supply)
const CATS: [string, string][] = [['', 'All zones'], ['bStocks', 'bStocks'], ['Launchpool', 'Launchpool'], ['Solana', 'Solana'], ['Megadrop', 'Megadrop'], ['tCommodities', 'tCommodities'], ['defi', 'DeFi'], ['Seed', 'Seed'], ['Layer1_Layer2', 'Layer 1 / Layer 2'], ['Monitoring', 'Monitoring'], ['Infrastructure', 'Infrastructure'], ['AI', 'AI'], ['NFT', 'NFT'], ['storage-zone', 'Storage'], ['RWA', 'RWA'], ['Meme', 'Meme'], ['BSC', 'BSC'], ['Gaming', 'Gaming'], ['Launchpad', 'Launchpad'], ['Payments', 'Payments'], ['fan_token', 'Fan Token']];
var topCat: string = store.get('tcat', ''), catLists = new Map<string, Top[]>(), catEnd = new Set<string>(), catBusy = '';
if (!CATS.some(c => c[0] === topCat)) topCat = '';
const curTop = () => topCat ? (catLists.get(topCat) ?? []) : topList;
var bnProd: Promise<any[]> | null = null, bnAt = 0;
function bnProducts(): Promise<any[]> {
  if (!bnProd || Date.now() - bnAt > 600000) {
    bnAt = Date.now();
    bnProd = fetch('https://www.binance.com/bapi/asset/v2/public/asset-service/product/get-products?includeEtf=true').then(r => { if (!r.ok) throw new Error('bn ' + r.status); return r.json(); }).then(j => Array.isArray(j?.data) ? j.data : []);
    bnProd.catch(() => { bnProd = null; });
  }
  return bnProd;
}
// the same zones for coins that trade on our other exchanges but not on Binance: the coin ranking's matching
// categories (Binance's own programs - bStocks, Launchpool, Megadrop, Seed, Monitoring, Launchpad - stay Binance-only)
const CAT_MORE: Record<string, string[]> = { defi: ['decentralized-finance-defi'], Layer1_Layer2: ['layer-1', 'layer-2'], AI: ['artificial-intelligence'], NFT: ['non-fungible-tokens-nft'], 'storage-zone': ['storage'], RWA: ['real-world-assets-rwa'], Meme: ['meme-token'], Gaming: ['gaming'], Payments: ['payment-solutions'], fan_token: ['fan-token'], Solana: ['solana-ecosystem'], BSC: ['binance-smart-chain'], Infrastructure: ['infrastructure'], tCommodities: ['tokenized-gold'] };
const catPg = new Map<string, number>();
async function catMore(cat: string, page: number): Promise<Top[]> {
  const ids = CAT_MORE[cat]; if (!ids) return [];
  const got = await Promise.all(ids.map(async id => {
    const url = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=${id}&order=market_cap_desc&per_page=250&page=${page}`;
    try { const j = await edgeJson(url); return Array.isArray(j) ? j : []; } catch { return [] as any[]; }
  }));
  const j = got.flat();
  saveLogos(j.map(c => ({ sym: String(c.symbol), img: String(c.image || '') })));
  if (got.every(g => g.length < 250)) catEnd.add(cat);
  return j.filter(c => !DUP.test(String(c.id)) && !DUP.test(String(c.name))).map(c => ({ s: String(c.symbol).toUpperCase(), n: String(c.name), m: +c.market_cap || 0, p: +c.current_price || 0 }));
}
async function catPage(cat: string, _page: number): Promise<boolean> {
  const old = catLists.get(cat) ?? [], have = new Set(old.map(c => c.s)), add: (Top & { v?: number })[] = [];
  if (!catPg.has(cat)) {
    // first page: every coin Binance puts in the zone, by market cap from Binance's price x circulating supply
    const [bn, more] = await Promise.all([bnProducts().catch(() => [] as any[]), catMore(cat, 1)]);
    for (const x of bn) {
      if (!/^(USDT|USDC|FDUSD)$/.test(x.q) || x.st !== 'TRADING' || !Array.isArray(x.tags) || !x.tags.includes(cat)) continue;
      const s = String(x.b).toUpperCase(); if (have.has(s)) continue; have.add(s);
      const c = +x.c || 0;
      add.push({ s, n: String(x.an || s), m: c * (+x.cs || 0), p: c, b: true, v: +x.qv || 0 });
    }
    for (const c of more) if (!have.has(c.s)) { have.add(c.s); add.push(c); }
    if (!CAT_MORE[cat]) catEnd.add(cat);
    catPg.set(cat, 1);
  } else {
    const pg = catPg.get(cat)! + 1; catPg.set(cat, pg);
    for (const c of await catMore(cat, pg)) if (!have.has(c.s)) { have.add(c.s); add.push(c); }
  }
  add.sort((x, y) => y.m - x.m || (y.v ?? 0) - (x.v ?? 0));
  // keep coins already shown where they are; new ones join in market-cap order
  const all = old.concat(add.map(({ v, ...t }) => t));
  if (!old.length) all.sort((x, y) => y.m - x.m);
  catLists.set(cat, all);
  return add.length > 0;
}
async function loadCat(cat: string) {
  if (!cat || catLists.has(cat) || catBusy === cat) return;
  catBusy = cat;
  try { await catPage(cat, 1); } catch { /* shown as empty; tapping again retries */ } finally { catBusy = ''; }
  if (topCat === cat && homeOpen() && hListKind() === 'top') { homeSet = ''; renderHome(); }
}
function setCat(cat: string) {
  $('hZoneMenu').hidden = true;
  if (cat === topCat) return;
  topCat = cat; store.set('tcat', cat); topLimit = 100; topEnd = false; homeSet = homeSig = '';
  const b = $('homeBody'), t = document.querySelector<HTMLElement>('.htitle'); if (t && b.scrollTop > t.offsetTop) b.scrollTop = t.offsetTop;
  renderHome(); void loadCat(cat);
}
// which exchange the Exchanges list shows: all of them, or one (only coins listed there, priced from there)
const HEXS = SOURCES.filter(x => x.id !== 'dex');
var homeEx: string = store.get('hex', 'all');
if (homeEx !== 'all' && !HEXS.some(x => x.id === homeEx)) homeEx = 'all';
function setHomeEx(id: string) {
  if (id === homeEx) { $('hExMenu').hidden = true; return; }
  $('hExMenu').hidden = true;
  homeEx = id; store.set('hex', id); topLimit = 100; topEnd = false; homeSet = homeSig = '';
  const b = $('homeBody'), t = document.querySelector<HTMLElement>('.htitle'); if (t && b.scrollTop > t.offsetTop) b.scrollTop = t.offsetTop;
  renderHome();
}
const CARET = '<svg viewBox="0 0 12 12" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3 4.5 3 3 3-3"/></svg>';
// the exchange and zone lists float over the whole page (above the bottom bars) and scroll inside themselves
const MENUS = ['hExMenu', 'hZoneMenu'];
const closeMenus = () => { for (const id of MENUS) $(id).hidden = true; };
function toggleMenu(id: string, btn: HTMLElement, right: boolean) {
  const m = $(id), open = m.hidden; closeMenus(); if (!open) return;
  if (m.parentElement !== document.body) {
    document.body.appendChild(m);
    m.addEventListener('click', e => {
      const t = e.target as HTMLElement, hx = t.closest<HTMLElement>('[data-hex]'), ct = t.closest<HTMLElement>('[data-cat]');
      if (hx) setHomeEx(hx.dataset.hex!); else if (ct) setCat(ct.dataset.cat!);
    });
  }
  const r = btn.getBoundingClientRect();
  m.style.top = r.bottom + 6 + 'px';
  if (right) { m.style.right = Math.max(8, innerWidth - r.right) + 'px'; m.style.left = 'auto'; }
  else { m.style.left = Math.max(8, r.left - 4) + 'px'; m.style.right = 'auto'; }
  // stop above the floating bars at the bottom (mini chart, banner, tabs); the list scrolls inside itself
  let floor = innerHeight - 12;
  for (const d of document.querySelectorAll<HTMLElement>('.hdock>*')) { const b = d.getBoundingClientRect(); if (b.height > 0 && b.top > r.bottom + 40 && getComputedStyle(d).visibility !== 'hidden' && +getComputedStyle(d).opacity > 0) floor = Math.min(floor, b.top - 10); }
  m.style.maxHeight = Math.max(160, floor - r.bottom - 6) + 'px';
  m.hidden = false; m.scrollTop = 0;
}
document.addEventListener('pointerdown', e => {
  const t = e.target as HTMLElement;
  if (MENUS.some(id => !$(id).hidden) && !t.closest('.hexmenu,#hTitleBtn,#hZoneBtn')) closeMenus();
}, true);
$('homeBody').addEventListener('scroll', () => { if (MENUS.some(id => !$(id).hidden)) closeMenus(); }, { passive: true });
// each exchange's own site icon
const EX_DOM: Record<string, string> = { binance: 'binance.com', bybit: 'bybit.com', okx: 'okx.com', coinbase: 'coinbase.com', bitget: 'bitget.com', kucoin: 'kucoin.com', gate: 'gate.io', mexc: 'mexc.com' };
const ALL_SVG = '<svg viewBox="0 0 20 20" width="14" height="14" fill="currentColor"><rect x="2" y="2" width="7" height="7" rx="2"/><rect x="11" y="2" width="7" height="7" rx="2"/><rect x="2" y="11" width="7" height="7" rx="2"/><rect x="11" y="11" width="7" height="7" rx="2"/></svg>';
function exIc(id: string, n: string) { return id === 'all' ? `<i class="exi exall">${ALL_SVG}</i>` : `<img class="exi" alt="" src="https://www.google.com/s2/favicons?domain=${EX_DOM[id] ?? id + '.com'}&sz=64" onerror="this.outerHTML='<i class=&quot;exi exl&quot;>${n.charAt(0)}</i>'">`; }
function paintExs(on: boolean) {
  if (!$('hExBtn').innerHTML) $('hExBtn').innerHTML = CARET;
  $('hExBtn').hidden = !on; if (!on) { $('hExMenu').hidden = true; return; }
  const ic = exIc;
  const html = [['all', 'All'], ...HEXS.map(x => [x.id, x.name])].map(([id, n]) => `<button data-hex="${id}" class="${homeEx === id ? 'on' : ''}">${ic(id, n)}<span>${n}</span></button>`).join('');
  const m = $('hExMenu'); if (m.dataset.sig !== html) { m.dataset.sig = html; m.innerHTML = html; }
}
function paintCats(on: boolean) {
  paintExs(on);
  const btn = $('hZoneBtn'); btn.hidden = !on; if (!on) { $('hZoneMenu').hidden = true; return; }
  const lab = `${esc(CATS.find(c => c[0] === topCat)?.[1] ?? 'All zones')}${CARET}`;
  if (btn.dataset.sig !== lab) { btn.dataset.sig = lab; btn.innerHTML = lab; }
  btn.classList.toggle('on', !!topCat);
  const html = CATS.map(([id, n]) => `<button data-cat="${id}" class="${topCat === id ? 'on' : ''}">${n}</button>`).join('');
  const m = $('hZoneMenu'); if (m.dataset.sig !== html) { m.dataset.sig = html; m.innerHTML = html; }
}
// the Exchanges list grows as you scroll: 100 more coins each time the bottom comes near, by market cap,
// reading the next page of the ranking when the coins already known run out
var topLimit = 100, topMoreBusy = false, topEnd = false;
async function moreTop() {
  if (topMoreBusy || topEnd) return; topMoreBusy = true;
  try {
    if (topCat) {
      if (top100(topLimit + 100, curTop(), undefined, homeEx).length <= topLimit && !catEnd.has(topCat)) await catPage(topCat, Math.floor((catLists.get(topCat)?.length ?? 0) / 250) + 1);
    } else if (top100(topLimit + 100, topList, false, homeEx).length <= topLimit) {
      const page = Math.floor(topList.length / 250) + 1;
      const url = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=${page}`;
      let j: any[];
      try { j = await edgeJson(url); } catch { const r = await fetch(url); if (!r.ok) throw new Error('rank ' + r.status); j = await r.json(); }
      if (!Array.isArray(j) || !j.length) { topEnd = true; return; }
      const have = new Set(topList.map(c => c.s));
      const add = j.filter(c => !DUP.test(String(c.id)) && !DUP.test(String(c.name))).map(c => ({ s: String(c.symbol).toUpperCase(), n: String(c.name), m: +c.market_cap || 0, p: +c.current_price || 0 })).filter(c => !have.has(c.s));
      saveLogos(j.map(c => ({ sym: String(c.symbol), img: String(c.image || '') })));
      topList = topList.concat(add); store.set('top', topList);
    }
    const before = topLimit; topLimit += 100;
    if (top100(topLimit, curTop(), undefined, homeEx).length <= before) topEnd = true;
    if (homeOpen() && hListKind() === 'top') renderHome();
  } catch { /* try again on the next scroll */ } finally { topMoreBusy = false; }
}
let chipSig = '';
function renderChips() {
  const kind = hListKind(), cur = kind === 'top' ? 'top' : kind === 'oc' ? 'oc' : kind === 'scr' ? 'scr' : hList;
  const used = FLAGS.filter(f => Object.values(flags).includes(f[0]));
  const html = `<button class="hchip${cur === 'top' ? ' on' : ''}" data-hl="top">Exchanges</button><button class="hchip${cur === 'oc' ? ' on' : ''}" data-hl="oc">On-chain</button><button class="hchip${cur === 'scr' ? ' on' : ''}" data-hl="scr">Screener</button>`
    + wl.lists.map(l => `<button class="hchip${cur === l.id ? ' on' : ''}" data-hl="${l.id}">${esc(l.name)}${l.items.length ? ` <em>${l.items.length}</em>` : ''}</button>`).join('')
    + used.map(f => `<button class="hchip${cur === 'f:' + f[0] ? ' on' : ''}" data-hl="f:${f[0]}"><i style="background:${f[2]}"></i>${f[1]}</button>`).join('')
    + `<button class="hchip add" data-hl="new" aria-label="Create new list">${IC.plus}</button>`;
  if (html !== chipSig) { chipSig = html; $('hChips').innerHTML = html; $('hChips').querySelector('.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }
}
function setHList(id: string) {
  // tapping the list already shown just goes back to the top, without redrawing the rows (no logo flicker)
  if (id === hList && homeSet) { $('homeBody').scrollTo({ top: 0, behavior: 'smooth' }); return; }
  hList = id; store.set('hlist', id);
  if (hListKind() === 'wl') { wl.cur = id; wlSave(); wlStar(); wlLive(true); } else wlLive(false);
  $('homeBody').scrollTop = 0; homeSet = ''; renderHome();
}
let ocOn = false, ocTimer = 0;
function mountOc() {
  if (ocOn) return; ocOn = true;
  const w = $('ocWrap'); $('homeBody').appendChild(w); w.classList.remove('off'); w.classList.add('inhome');
  renderDexChips(); renderDisc();
  clearInterval(ocTimer); ocTimer = window.setInterval(() => { if (homeOpen() && tab === 'mk' && hListKind() === 'oc') renderDisc(true); }, 120000);
}
function unmountOc() {
  if (!ocOn) return; ocOn = false; clearInterval(ocTimer);
  const w = $('ocWrap'); w.classList.remove('inhome'); $('expRes').after(w); w.classList.toggle('off', expView !== 'oc');
}
/** the market at a glance above the Top 100: total market cap, dominance and the big coins with a 24h sparkline */
let hCardsSig = '', hCardsAt = 0;
/** computers: arrows on the sides of the cards row, shown only where there is more to see */
function xArrows() {
  const box = $('hCards'), row = box.querySelector<HTMLElement>('.xcards'); if (!row) return;
  const max = row.scrollWidth - row.clientWidth;
  box.querySelector('.xarr.l')?.classList.toggle('show', row.scrollLeft > 24);
  box.querySelector('.xarr.r')?.classList.toggle('show', row.scrollLeft < max - 24);
  const bar = box.querySelector<HTMLElement>('.xbar'), th = bar?.firstElementChild as HTMLElement | null;
  if (bar && th) { const f = row.clientWidth / row.scrollWidth; bar.classList.toggle('full', f >= 0.99); th.style.width = f * 100 + '%'; th.style.left = (max > 0 ? row.scrollLeft / max : 0) * (1 - f) * 100 + '%'; }
}
{
  const box = $('hCards');
  box.addEventListener('scroll', xArrows, true); addEventListener('resize', xArrows);
  // drag (or click) the slim bar to move the row
  let drag = false;
  const seek = (e: PointerEvent) => { const bar = box.querySelector<HTMLElement>('.xbar'), row = box.querySelector<HTMLElement>('.xcards'); if (!bar || !row) return; const r = bar.getBoundingClientRect(), f = row.clientWidth / row.scrollWidth; row.scrollLeft = Math.max(0, Math.min(1, ((e.clientX - r.left) / r.width - f / 2) / (1 - f))) * (row.scrollWidth - row.clientWidth); };
  box.addEventListener('pointerdown', e => { const bar = (e.target as HTMLElement).closest<HTMLElement>('.xbar'); if (!bar) return; drag = true; bar.setPointerCapture(e.pointerId); const row = box.querySelector<HTMLElement>('.xcards'); if (row) row.style.scrollSnapType = 'none'; seek(e); e.preventDefault(); }, true);
  box.addEventListener('pointermove', e => { if (drag) seek(e); }, true);
  const stop = () => { if (!drag) return; drag = false; const row = box.querySelector<HTMLElement>('.xcards'); if (row) row.style.scrollSnapType = ''; };
  box.addEventListener('pointerup', stop, true); box.addEventListener('pointercancel', stop, true);
  box.addEventListener('click', e => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('.xarr'); if (!a) return;
    e.stopPropagation(); const row = box.querySelector<HTMLElement>('.xcards'); if (!row) return;
    row.scrollBy({ left: +a.dataset.d! * row.clientWidth * 0.8, behavior: 'smooth' });
  }, true);
}
{ const b = $('hCards'); b.addEventListener('pointerdown', () => { b.dataset.hold = '1'; }); const up = () => setTimeout(() => { delete b.dataset.hold; }, 500); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); }
function paintHCards(on: boolean) {
  const box = $('hCards'); box.hidden = !on; if (!on) return;
  if (Date.now() - hCardsAt > 60000) { hCardsAt = Date.now(); void loadExpExtras().then(() => paintHCards(hListKind() === 'top' && homeOpen())); }
  const pct = (k: string) => { const t = tickers[k]; return t && t.o ? (t.c - t.o) / t.o * 100 : 0; };
  let cards = '';
  if (dom) {
    const bd = dom.caps.BTC ? dom.caps.BTC / dom.total * 100 : 0, ed = dom.caps.ETH ? dom.caps.ETH / dom.total * 100 : 0;
    cards += `<button class="xcard" data-s="IDX:TOTAL"><span class="xt">${logo('TOTAL')}Market cap</span><span class="xv">$${capTB(dom.total)}</span><span class="xs">Top 200 coins</span></button>`;
    if (bd) cards += `<button class="xcard" data-s="IDX:BTC.D"><span class="xt">${logo('BTC.D')}BTC.D</span><span class="xv">${bd.toFixed(2)}%</span><span class="xs">ETH ${ed.toFixed(1)}% · others ${(100 - bd - ed).toFixed(1)}%</span></button>`;
  }
  for (const b of EXP_COINS) {
    const k = b + 'USDT', t = tickers[k]; if (!t) continue; const p = pct(k), sp = expSpark.get(k) ?? [];
    cards += `<button class="xcard" data-s="${k}"><span class="xt">${logo(b)}${b}</span><span class="xv">${fmtW(t.c)}</span><span class="xc ${p >= 0 ? 'up' : 'dn'}">${(p >= 0 ? '+' : '') + p.toFixed(2)}%</span>${sparkSvg(sp.length ? [...sp.slice(0, -1), t.c] : [], p >= 0)}</button>`;
  }
  const html = cards ? `<div class="xcards">${cards}</div><div class="xbar"><i></i></div><button class="xarr l" data-d="-1" aria-label="Scroll left"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg></button><button class="xarr r" data-d="1" aria-label="Scroll right"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg></button>` : '';
  if (html === hCardsSig || box.dataset.hold) return;
  // same cards as on screen: change only the numbers and lines in place, so logos and the card itself never blink
  const tmp = document.createElement('div'); tmp.innerHTML = html;
  const nowC = [...box.querySelectorAll<HTMLElement>('.xcard')], newC = [...tmp.querySelectorAll<HTMLElement>('.xcard')];
  if (nowC.length && nowC.length === newC.length && nowC.every((c, i) => c.dataset.s === newC[i].dataset.s)) {
    nowC.forEach((c, i) => {
      const n = newC[i];
      for (const sel of ['.xv', '.xs', '.xc']) {
        const a1 = c.querySelector(sel), b1 = n.querySelector(sel);
        if (a1 && b1) { if (a1.textContent !== b1.textContent) a1.textContent = b1.textContent; if (a1.className !== b1.className) a1.className = b1.className; }
      }
      const sa = c.querySelector('svg'), sb = n.querySelector('svg');
      if (sa && sb && sa.outerHTML !== sb.outerHTML) sa.replaceWith(sb);
    });
    hCardsSig = html; return;
  }
  hCardsSig = html; const x = box.querySelector('.xcards')?.scrollLeft ?? 0; box.innerHTML = html; const n = box.querySelector('.xcards'); if (n) n.scrollLeft = x; xArrows();
}
let homeSig = '', homeSet = '';
function renderHome() {
  if (!homeOpen()) return;
  renderChips(); paintBanner();
  const kind = hListKind(), name = hListName();
  { const ex = kind === 'top' && homeEx !== 'all' ? HEXS.find(x => x.id === homeEx)! : null;
    const html = ex ? exIc(ex.id, ex.name) + esc(ex.name) : esc(name); const t = $('hTitle'); if (t.dataset.sig !== html) { t.dataset.sig = html; t.innerHTML = html; } } document.querySelector('.hsmall')!.textContent = name;
  paintHCards(kind === 'top'); paintCats(kind === 'top'); if (kind === 'top' && topCat) void loadCat(topCat);
  // On-chain: the DEX discovery lives right here in the markets page, under the list chips
  $('homeList').hidden = kind === 'oc';
  if (kind === 'oc') { $('hSortLbl').textContent = 'every chain, live'; mountOc(); return; }
  unmountOc();
  if (kind === 'scr') { $('hSortLbl').textContent = 'top 100 · daily candles'; renderScr(); return; }
  $('hSortLbl').textContent = kind === 'top' ? hSortLabel() : hSort.k === 'mcap' && hSort.d === 1 ? '' : hSortLabel().replace('by market cap', 'your order');
  const box = $('homeList'), rows = sortRows(hRows());
  const addRow = kind === 'wl' ? `<button class="maddrow" data-add="1"><span>${IC.plus}</span><span>Add symbol</span></button>` : '';
  if (!rows.length) {
    homeSig = homeSet = '';
    box.innerHTML = kind === 'top' ? (topCat && catLists.has(topCat) && all.length ? `<div class="mempty">No coins of this kind trade on ${homeEx !== 'all' ? esc(HEXS.find(x => x.id === homeEx)!.name) : 'our exchanges'} yet.</div>` : SKEL()) : `<div class="mempty">This list is empty.<br>Add coins with the button below, or hold a coin in any list to flag it.</div>${addRow}`;
    return;
  }
  const keys = rows.map(r => r[0]), sig = keys.join(), set = kind + hList + ':' + [...keys].sort().join() + ':' + keys.map(s => flags[s] ?? '').join();
  // the list only grew at the bottom (scrolling the Exchanges list): add the new rows, keep the ones on screen
  if (kind === 'top' && homeSig && sig.startsWith(homeSig + ',') && set !== homeSet) {
    const n0 = homeSig.split(',').length; homeSet = set; homeSig = sig;
    box.insertAdjacentHTML('beforeend', rows.slice(n0).map(mRow).join('')); return;
  }
  if (set !== homeSet) { homeSet = set; homeSig = sig; box.innerHTML = rows.map(mRow).join('') + addRow; return; }
  // same coins in a new order: move the rows (logos stay loaded, no flicker)
  if (sig !== homeSig) { homeSig = sig; const els = new Map([...box.querySelectorAll<HTMLElement>('.mrow')].map(e => [e.dataset.s!, e])); for (const k of keys) { const e = els.get(k); if (e) box.appendChild(e); } const ad = box.querySelector('.maddrow'); if (ad) box.appendChild(ad); }
  // update prices in place
  for (const el of box.querySelectorAll<HTMLElement>('.mrow')) {
    const k = el.dataset.s!, t = tickers[k]; if (!t) continue;
    const b = el.querySelector('.mp b')!, s = el.querySelector<HTMLElement>('.mp small')!, p = pxOf(k, t.c), c = chgHtml(k);
    if (b.textContent !== p) b.textContent = p; if (s.innerHTML !== c) s.innerHTML = c; s.className = upCls(k);
  }
}
const IC = {
  sort: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5v18M4.5 18.5 9 23l4.5-4.5M19 23V5M14.5 9.5 19 5l4.5 4.5"/></svg>',
  list: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4.5" width="16" height="19" rx="2.5"/><path d="M10 10h8M10 14h8M10 18h5"/></svg>',
  plus: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M14 5v18M5 14h18"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="width:18px;height:18px"><path d="m9 6 6 6-6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="width:18px;height:18px"><path d="m6 9 6 6 6-6"/></svg>',
  check: '<svg class="ck" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="width:18px;height:18px"><path d="m5 12 4.5 4.5L19 7"/></svg>',
  dir: (up: boolean) => `<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v18${up ? 'M4 9l4-4 4 4' : 'M4 19l4 4 4-4'}"/><path d="M15 8h9M15 14h7M15 20h5"/></svg>`,
};
function homeMenu(view: 'main' | 'sort') {
  const m = $('hMenu'), cur = HSORT.find(s => s[0] === hSort.k)![1];
  m.innerHTML = view === 'main'
    ? `<div class="hmh">${esc(hListName())}</div><button class="hmi" data-hm="sort">${IC.sort}<span class="grow">Sort by<br><small>${cur}${hSort.d === 1 ? '' : ' · reversed'}</small></span>${IC.right}</button>`
      + `<div class="hmsep"></div><div class="hmh">Watchlists</div><button class="hmi" data-hm="all">${IC.list}<span class="grow">All watchlists</span></button><button class="hmi" data-hm="new">${IC.plus}<span class="grow">Create new list</span></button>`
    : `<button class="hmi head" data-hm="back">${IC.sort}<span class="grow">Sort by</span>${IC.down}</button><div class="hmsep"></div>`
      + HSORT.map(([k, l]) => `<button class="hmi${k === hSort.k ? ' on' : ''}" data-hs="${k}">${IC.dir(k === hSort.k && hSort.d === -1)}<span class="grow">${l}</span>${IC.check}</button>`).join('');
  m.style.top = ''; m.style.transformOrigin = ''; m.classList.add('open'); $('hMveil').classList.add('open');
}
const closeHomeMenu = () => { $('hMenu').classList.remove('open'); $('hMveil').classList.remove('open'); };
$('homeMore').addEventListener('click', e => { e.stopPropagation(); if ($('hMenu').classList.contains('open')) closeHomeMenu(); else homeMenu('main'); });
$('hMveil').addEventListener('click', closeHomeMenu);
$('hMenu').addEventListener('click', e => {
  const el = e.target as HTMLElement, hm = el.closest<HTMLElement>('[data-hm]')?.dataset.hm, hs = el.closest<HTMLElement>('[data-hs]')?.dataset.hs as HSortK | undefined;
  if (hm === 'sort') homeMenu('sort');
  else if (hm === 'back') homeMenu('main');
  else if (hm === 'all') { closeHomeMenu(); setTab('wl'); $('wlMenu').classList.add('show'); }
  else if (hm === 'new') { closeHomeMenu(); setTab('wl'); wlForm('new'); }
  else if (hm === 'unflag' || hm?.startsWith('fl:')) {
    if (hm === 'unflag') delete flags[flagKey]; else flags[flagKey] = hm.slice(3);
    store.set('flags', flags); closeHomeMenu(); homeSet = ''; renderHome();
    if (hm !== 'unflag') toast(`Flagged ${nameOf(flagKey)} ${FLAGS.find(f => f[0] === hm.slice(3))![1].toLowerCase()}`);
  }
  else if (hm === 'wladd') { closeHomeMenu(); wlAdd(flagKey); homeSet = ''; renderHome(); }
  else if (hm === 'wlrm') { closeHomeMenu(); wlRemove(flagKey); toast(`Removed from ${wlCur().name}`); homeSet = ''; renderHome(); }
  else if (hs) {
    // the same option again flips the order
    if (hs === hSort.k) hSort.d = hSort.d === 1 ? -1 : 1; else { hSort.k = hs; hSort.d = 1; }
    store.set('hsort', hSort); closeHomeMenu(); $('homeBody').scrollTop = 0; renderHome();
  }
});
// ---- mini player: the last chart, one tap away ----
let miniKey = '';
function paintMini() {
  const k = state.symbol, t = tickers[k];
  if (miniKey !== k) { miniKey = k; $('miniLogo').innerHTML = logo(nameOf(k), 'ic', imgOf(k)); }
  $('miniSym').innerHTML = `${esc(nameOf(k))}${isDex(k) ? '' : esc(quoteOf(k))}<span>${t ? pxOf(k, t.c) : ''}</span>`;
  const c = $('miniChg'); c.textContent = chgHtml(k, true); c.className = upCls(k);
  const cl = chart.bars.slice(-60).map(b => b.c), sp = $('miniSp');
  if (cl.length < 2) { sp.innerHTML = ''; return; }
  const lo = Math.min(...cl), hi = Math.max(...cl), r = hi - lo || 1;
  const pts = cl.map((v, i) => `${(i / (cl.length - 1) * 116 + 1).toFixed(1)},${(33 - (v - lo) / r * 29).toFixed(1)}`);
  const col = upCls(k) === 'dn' ? '#e5384c' : '#0a9f77', last = pts[pts.length - 1].split(',');
  sp.innerHTML = `<defs><linearGradient id="mspg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".35"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>`
    + `<path d="M1,36 L${pts.join(' L')} L117,36 Z" fill="url(#mspg)"/><polyline points="${pts.join(' ')}" fill="none" stroke="${col}" stroke-width="1.6" vector-effect="non-scaling-stroke"/><circle cx="${last[0]}" cy="${last[1]}" r="2.6" fill="${col}"/>`;
}
// ---- bottom tabs: Markets · Watchlist · Discover · Menu (the last three reuse their sheets as full pages) ----
let tab: 'mk' | 'wl' | 'disc' | 'menu' | 'learn' = 'mk';
const PAGES = ['wlS', 'discS', 'setS', 'learnS'];
/** tab pages switch instantly: no sheet slide-down when a page is left */
function closePages() {
  for (const id of PAGES) { const el = $(id); if (!el.classList.contains('pg')) continue; el.style.transition = 'none'; el.classList.remove('pg', 'open'); void el.offsetHeight; setTimeout(() => { el.style.transition = ''; }, 60); }
}
function setTab(t: typeof tab) {
  tab = t; closeHomeMenu(); $('dock').classList.remove('cl');
  for (const b of document.querySelectorAll<HTMLElement>('#tabs [data-t]')) b.classList.toggle('on', b.dataset.t === t);
  $('tabCur').innerHTML = document.querySelector(`#tabs [data-t="${t}"] svg`)?.outerHTML ?? '';
  closePages();
  for (const id of ['srch', 'tfS', 'eyeS', 'indS', 'indE', 'psS', 'btS', 'otS', 'veil']) $(id).classList.remove('open');
  wlLive(false); clearInterval(discTimer);
  if (t === 'wl') { wlEdit = false; $('wlMenu').classList.remove('show'); $('wlForm').classList.remove('show'); $('wlS').classList.add('pg', 'open'); renderWl(); wlLive(true); }
  else if (t === 'disc') { $('discS').classList.add('pg', 'open'); setExp(expView); }
  else if (t === 'learn') { $('learnS').classList.add('pg', 'open'); learnView('home'); }
  else if (t === 'menu') { paintThemes(); renderLayout(); $('setS').classList.add('pg', 'open'); menuSub(''); }
  else { renderHome(); if (hListKind() === 'wl') wlLive(true); }
  paintBanner();
}
function paintBanner() { const on = tab === 'mk' && !store.get('wlban', false) && wl.lists.every(l => !l.items.length); $('wlBan').hidden = !on; $('dock').classList.toggle('ban', on); }
// ---- the chart as a sheet: it rises from the mini player over the markets and folds back down into it ----
const SHEET_EASE = 'cubic-bezier(.32,.72,0,1)';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const chartLayer = () => (document.querySelector('.lgrid') ?? document.querySelector('.app')) as HTMLElement;
let sheetBusy = false;
function showHome(anim = true) {
  if (CELL || sheetBusy) return;
  const wasOpen = homeOpen();
  document.body.classList.add('homeon'); $('home').classList.add('open'); paintSide(); liveList(true); setTab(tab); paintMini();
  if (!anim || wasOpen || calm()) return;
  // the chart is still on top: slide it down while the list behind brightens and the dock comes back
  const el = chartLayer(); sheetBusy = true; el.classList.add('chup');
  const run = el.animate([{ transform: 'translateY(0)', borderRadius: '0px' }, { transform: 'translateY(100%)', borderRadius: '28px' }], { duration: 360, easing: SHEET_EASE, fill: 'forwards' });
  $('hDim').animate([{ opacity: .45 }, { opacity: 0 }], { duration: 360, easing: SHEET_EASE });
  $('dock').animate([{ opacity: 0, transform: 'translate(-50%,24px)' }, { opacity: 1, transform: 'translate(-50%,0)' }], { duration: 300, delay: 120, easing: SHEET_EASE, fill: 'backwards' });
  run.onfinish = () => { el.classList.remove('chup'); run.cancel(); sheetBusy = false; };
}
function hideHome(anim = true) {
  const finish = () => {
    document.body.classList.remove('homeon'); $('home').classList.remove('open');
    closePages();
    wlLive(false); clearInterval(discTimer); if (!$('srch').classList.contains('open')) liveList(false);
    paintSide();
  };
  if (!anim || !homeOpen() || CELL || calm()) { finish(); return; }
  if (sheetBusy) return;
  // the chart rises over the list (which dims behind it), then the list is put away
  const el = chartLayer(); sheetBusy = true; el.classList.add('chup');
  const run = el.animate([{ transform: 'translateY(100%)', borderRadius: '28px' }, { transform: 'translateY(0)', borderRadius: '0px' }], { duration: 420, easing: SHEET_EASE });
  $('hDim').animate([{ opacity: 0 }, { opacity: .45 }], { duration: 420, easing: SHEET_EASE });
  const dk = $('dock').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' });
  run.onfinish = () => { el.classList.remove('chup'); sheetBusy = false; finish(); dk.cancel(); };
}
$('chDown').addEventListener('click', e => { e.stopPropagation(); showHome(); });
$('homeBtn').addEventListener('click', e => { e.stopPropagation(); if (CELL) parent.postMessage({ pv: 'home' }, '*'); else showHome(); });
$('homeSearch').addEventListener('click', e => { e.stopPropagation(); openSheet('srch'); });
let flagKey = '', pressAt = 0;
/** hold a coin: flag it with a colour, or add it to / remove it from the current watchlist */
function flagMenu(k: string, row: HTMLElement) {
  flagKey = k; const m = $('hMenu'), cur = flags[k], inWl = wlCur().items.includes(k);
  m.innerHTML = `<div class="hmh">${esc(nameOf(k))} · Flag</div>`
    + FLAGS.map(([id, n, c]) => `<button class="hmi${cur === id ? ' on' : ''}" data-hm="fl:${id}"><span class="fsw" style="background:${c}"></span><span class="grow">${n}</span>${IC.check}</button>`).join('')
    + (cur ? `<button class="hmi" data-hm="unflag">${svgX}<span class="grow">Remove flag</span></button>` : '')
    + `<div class="hmsep"></div>` + (inWl ? `<button class="hmi dn" data-hm="wlrm">${svgX}<span class="grow">Remove from ${esc(wlCur().name)}</span></button>` : `<button class="hmi" data-hm="wladd">${IC.plus}<span class="grow">Add to ${esc(wlCur().name)}</span></button>`);
  m.classList.add('open'); $('hMveil').classList.add('open'); navigator.vibrate?.(10);
  // under the coin if it fits above the dock, otherwise over it
  const r = row.getBoundingClientRect(), h = m.offsetHeight, floor = innerHeight - $('dock').offsetHeight - 16, below = r.bottom + 4 + h < floor;
  m.style.top = (below ? r.bottom + 4 : Math.max(12, Math.min(r.top - 4, floor) - h)) + 'px'; m.style.transformOrigin = below ? 'top left' : 'bottom left';
}
{
  // hold a coin: its menu opens; keep holding and move the finger to drag it to a new place in the list (TradingView-style)
  let t = 0, sx = 0, sy = 0, armed: HTMLElement | null = null, drag: HTMLElement | null = null, grab = 0, curT = 0, lastY = 0, raf = 0;
  const box = $('homeList'), body = $('homeBody');
  const canMove = () => hListKind() === 'wl';
  const startDrag = (y: number) => {
    if (!armed) return; closeHomeMenu();
    drag = armed; armed = null; lastY = y; curT = 0; grab = y - drag.getBoundingClientRect().top;
    drag.classList.add('mdrag');
    const loop = () => { if (!drag) return; const r = body.getBoundingClientRect(), edge = 70;
      const v = lastY < r.top + edge ? -(r.top + edge - lastY) / 6 : lastY > r.bottom - edge - 90 ? (lastY - (r.bottom - edge - 90)) / 6 : 0;
      if (v) { body.scrollTop += v; place(); } raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
  };
  const place = () => {
    if (!drag) return;
    // the dragged coin keeps its slot in the list (the gap) and is drawn under the finger
    const rows = [...box.querySelectorAll<HTMLElement>('.mrow')].filter(r => r !== drag);
    // the target slot: compare with each row's resting place (not its animated one), so rows don't flicker back and forth
    const rest = (r: HTMLElement) => r.getBoundingClientRect().top - (new DOMMatrixReadOnly(getComputedStyle(r).transform).m42 || 0);
    const before = rows.find(r => lastY < rest(r) + r.offsetHeight / 2);
    const moves = before ? drag.nextElementSibling !== before : !!rows.length && rows[rows.length - 1].nextElementSibling !== drag;
    if (moves) {
      // FLIP: remember where the other rows are, move the slot, then let them glide to their new places
      const old = new Map(rows.map(r => [r, r.getBoundingClientRect().top]));
      if (before) before.before(drag); else rows[rows.length - 1].after(drag);
      for (const r of rows) {
        const dy = old.get(r)! - r.getBoundingClientRect().top; if (!dy) continue;
        r.style.transition = 'none'; r.style.transform = `translateY(${dy}px)`;
        void r.offsetHeight;
        r.style.transition = 'transform .2s cubic-bezier(.2,.8,.2,1)'; r.style.transform = '';
      }
    }
    const natural = drag.getBoundingClientRect().top - curT;
    curT = lastY - grab - natural; drag.style.transform = `translateY(${curT}px)`;
  };
  const drop = () => {
    cancelAnimationFrame(raf);
    if (!drag) { armed = null; return; }
    // the coin glides into its slot, then the list is saved and redrawn
    const d = drag; drag = null; d.style.transition = 'transform .18s cubic-bezier(.2,.8,.2,1), box-shadow .18s'; d.style.transform = '';
    setTimeout(() => { d.classList.remove('mdrag'); d.style.transition = ''; finish(d); }, 190);
  };
  const finish = (d: HTMLElement) => {
    void d;
    const order = [...box.querySelectorAll<HTMLElement>('.mrow')].map(r => r.dataset.s!);
    const l = wl.lists.find(x => x.id === hList);
    if (l) { const rest = l.items.filter(s => !order.includes(s)); l.items = [...order, ...rest]; wlSave(); }
    // the list now shows the user's own order
    if (hSort.k !== 'mcap' || hSort.d !== 1) { hSort.k = 'mcap'; hSort.d = 1; store.set('hsort', hSort); }
    homeSig = order.join(); pressAt = Date.now(); renderHome();
  };
  box.addEventListener('pointerdown', e => {
    const r = (e.target as HTMLElement).closest<HTMLElement>('.mrow'); if (!r) return;
    sx = e.clientX; sy = e.clientY; clearTimeout(t); armed = null;
    t = window.setTimeout(() => { pressAt = Date.now(); flagMenu(r.dataset.s!, r); if (canMove()) armed = r; }, 480);
  });
  box.addEventListener('pointermove', e => {
    if (drag) { if (e.pointerType === 'mouse') { lastY = e.clientY; place(); } return; }
    if (armed && e.pointerType === 'mouse' && Math.abs(e.clientY - sy) > 6) { startDrag(e.clientY); return; }
    if (Math.abs(e.clientX - sx) > 8 || Math.abs(e.clientY - sy) > 8) clearTimeout(t);
  });
  // touch: once the coin is held, the finger drags it instead of scrolling the page
  box.addEventListener('touchmove', e => {
    const y = e.touches[0].clientY;
    if (drag) { e.preventDefault(); lastY = y; place(); return; }
    if (armed) { e.preventDefault(); if (Math.abs(y - sy) > 6) startDrag(y); }
  }, { passive: false });
  box.addEventListener('touchend', () => { clearTimeout(t); if (drag) drop(); else armed = null; });
  box.addEventListener('touchcancel', () => { clearTimeout(t); if (drag) drop(); else armed = null; });
  box.addEventListener('pointerup', e => { clearTimeout(t); if (e.pointerType === 'mouse') { if (drag) drop(); else armed = null; } });
  box.addEventListener('pointercancel', () => clearTimeout(t));
  box.addEventListener('pointerleave', e => { if (!drag) clearTimeout(t); else if (e.pointerType === 'mouse') drop(); });
  box.addEventListener('contextmenu', e => e.preventDefault());
}
$('homeBody').addEventListener('click', e => {
  const el = e.target as HTMLElement;
  if (Date.now() - pressAt < 600) return;
  const sf = el.closest<HTMLElement>('[data-sf]'); if (sf) { scrF = sf.dataset.sf!; store.set('scrf', scrF); scrSig = ''; renderScr(); return; }
  const ss = el.closest<HTMLElement>('[data-ss]'); if (ss) { const k = ss.dataset.ss as ScrK; scrSort = { k, d: scrSort.k === k ? (scrSort.d === 1 ? -1 : 1) : 1 }; store.set('scrsort', scrSort); scrSig = ''; renderScr(); return; }
  const ct = el.closest<HTMLElement>('[data-cat]'); if (ct) { setCat(ct.dataset.cat!); return; }
  const hx = el.closest<HTMLElement>('[data-hex]'); if (hx) { setHomeEx(hx.dataset.hex!); return; }
  if (el.closest('#hTitleBtn') && !$('hExBtn').hidden) { toggleMenu('hExMenu', $('hTitleBtn'), false); return; }
  if (el.closest('#hZoneBtn')) { toggleMenu('hZoneMenu', $('hZoneBtn'), true); return; }
  const c = el.closest<HTMLElement>('[data-hl]');
  if (c) { if (c.dataset.hl === 'new') { setTab('wl'); wlForm('new'); } else setHList(c.dataset.hl!); return; }
  if (el.closest('[data-add]')) { wlAdding = true; addFromHome = true; openSheet('srch'); return; }
  const r = el.closest<HTMLElement>('[data-s]'); if (r) goSym(r.dataset.s!);
});
$('tabs').addEventListener('click', e => { if ($('dock').classList.contains('cl')) { $('dock').classList.remove('cl'); return; } const b = (e.target as HTMLElement).closest<HTMLElement>('[data-t]'); if (!b) return; if (b.dataset.t === tab && tab === 'mk') { $('homeBody').scrollTo({ top: 0, behavior: 'smooth' }); return; } setTab(b.dataset.t as typeof tab); });
$('mini').addEventListener('click', () => { closeSheets(); hideHome(); });
$('wlBan').addEventListener('click', () => { setHList(wl.lists[0].id); wlAdding = true; addFromHome = true; openSheet('srch'); });
$('wlBanX').addEventListener('click', e => { e.stopPropagation(); store.set('wlban', true); paintBanner(); });
new ResizeObserver(() => document.documentElement.style.setProperty('--dockh', $('dock').offsetHeight + 'px')).observe($('dock'));
// TradingView-style scrolling: going down folds the tab bar into one round button and puts the list's name in the header; going up opens it again
function onListScroll(el: HTMLElement) {
  let last = 0;
  el.addEventListener('scroll', () => {
    const y = el.scrollTop, dock = $('dock');
    if (el.id === 'homeBody') { $('home').classList.toggle('hsc', y > 44); if (hListKind() === 'top' && el.scrollHeight - y - el.clientHeight < 900) void moreTop(); }
    if (y > 60 && y > last + 4) dock.classList.add('cl');
    else if (y < last - 6 || y < 20) dock.classList.remove('cl');
    last = y;
  }, { passive: true });
}
for (const id of ['homeBody', 'wlRes', 'discRes', 'expRes']) onListScroll($(id));
// the app opens on the home screen (after the rest of the app has set up); live prices tick in place
// several charts: their frames sit under the home screen; the home button in any of them comes back here
var split: { openOnActive: (s: string) => void; toActive: (m: unknown) => void; active: () => number; n: number } | null = null;
/** computers: several charts share one top bar and one drawing toolbar; they act on the chart last clicked */
const SHARED = isContainer() && matchMedia('(min-width: 1000px) and (hover: hover) and (pointer: fine)').matches;
const gState: { s: string; tf: string }[] = [], gLeft: string[] = [];
function paintShared() {
  if (!SHARED || !split) return;
  const a = split.active(), st = gState[a];
  $('gNum').textContent = String(a + 1); $('gSym').textContent = st?.s ?? '…'; $('gTf').textContent = st?.tf ?? '';
  $('gLeft').innerHTML = gLeft[a] ?? '';
}
/** close chart k (1-based): the charts after it move up one place, and the grid takes the layout that fits the rest */
function closeCell(k: number, n: number) {
  const key = (i: number, name: string) => 'pivra_' + (i > 1 ? `c${i}_` : '') + name;
  try {
    for (const name of PER_CELL) {
      for (let i = k; i < n; i++) { let v = localStorage.getItem(key(i + 1, name)); if (v == null && name === 'tf') v = JSON.stringify(['', '1h', '15m', '1d', '4h', '5m', '1w'][i + 1] ?? '1h'); if (v == null) localStorage.removeItem(key(i, name)); else localStorage.setItem(key(i, name), v); }
      localStorage.removeItem(key(n, name));
    }
  } catch { /* storage full or blocked */ }
  const left = n - 1, map: Record<number, string> = isPhone() ? { 1: '1', 2: '2v', 3: '3v', 4: '4' } : { 1: '1', 2: '2h', 3: '3h', 4: '4', 5: '5' };
  setLayout({ ...getLayout(), id: map[left] ?? '1' }); sessionStorage.setItem('pv_chart', '1'); location.reload();
}
if (isContainer()) split = mountGrid((m, from) => {
  if (m.pv === 'active') { paintShared(); return false; }
  if (m.pv === 'st' && typeof m.s === 'string') { gState[from] = { s: m.s, tf: String(m.tf ?? '') }; if (from === split?.active()) paintShared(); return true; }
  if (m.pv === 'dleft' && typeof m.html === 'string') { gLeft[from] = m.html; if (from === split?.active()) paintShared(); return true; }
  if (m.pv === 'close') { if (split && split.n > 1) closeCell(from + 1, split.n); return true; }
  if (m.pv === 'home') { showHome(); return true; }
  if (m.pv === 'layout') { sessionStorage.setItem('pv_chart', '1'); location.reload(); return true; }
  if (m.pv === 'sym' && typeof m.s === 'string') pick(m.s, true); // keep the mini player on the coin being watched
  return false;
}, SHARED);
if (SHARED) {
  const chev = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:14px"><path d="m6 9 6 6 6-6"/></svg>';
  const bar = document.createElement('div'); bar.className = 'gtop';
  bar.innerHTML = document.querySelector('.top .logo')!.outerHTML
    + `<button class="tb gb" data-g="home" title="Markets">${$('homeBtn').innerHTML}</button>`
    + `<button class="tb gsymb" data-g="symBtn" title="Change the coin on the selected chart"><b class="gnum" id="gNum">1</b><b id="gSym">…</b>${chev}</button>`
    + `<button class="tb" data-g="tfBtn" title="Interval"><b id="gTf"></b>${chev}</button>`
    + `<button class="tb gb" data-g="ctBtn" title="Chart type">${$('ctBtn').innerHTML || 'Type'}</button><i class="gvr"></i>`
    + `<button class="tb" data-g="indBtn2"><i class="fxi">ƒx</i>Indicators</button>`
    + `<button class="tb" data-g="eyeBtn2">${$('eyeBtn2').innerHTML}Market Eye</button><button class="tb rpbtn" data-g="rpBtn">${$('rpBtn').innerHTML}</button><span class="grow"></span>`
    + `<button class="tb gb" data-g="wl" title="Watchlist">${$('wlBtn').innerHTML}</button>`
    + `<button class="tb gb" data-g="setBtn" title="Layout and settings">${$('setBtn').innerHTML}</button>`;
  document.body.appendChild(bar);
  const left = document.createElement('div'); left.className = 'dleft gleft'; left.id = 'gLeft'; document.body.appendChild(left);
  bar.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-g]'); if (!b || !split) return;
    const g = b.dataset.g!;
    if (g === 'home') showHome(); else if (g === 'wl') $('wlBtn').click(); else split.toActive({ pv: 'cmd', id: g });
  });
  left.addEventListener('click', e => {
    const t = e.target as HTMLElement, el = t.closest<HTMLElement>('[data-open],[data-all],[data-cur],[data-util],[data-tool]'); if (!el || !split) return;
    const q = el.dataset.open ? `[data-open="${el.dataset.open}"]` : el.dataset.util ? `[data-util="${el.dataset.util}"]` : el.dataset.tool ? `[data-tool="${el.dataset.tool}"]` : el.hasAttribute('data-all') ? '[data-all]' : '[data-cur]';
    split.toActive({ pv: 'dl', q });
  });
  paintShared();
}
// computer or phone: wide screens with a mouse get the desktop layout (decided on open, kept in step on resize)
const deskQ = matchMedia('(min-width: 1000px) and (hover: hover) and (pointer: fine)');
const setDesk = () => { document.body.classList.toggle('desk', deskQ.matches && !CELL); setTimeout(paintSide); };
setDesk(); deskQ.addEventListener?.('change', setDesk);
const goChart = sessionStorage.getItem('pv_chart') === '1'; sessionStorage.removeItem('pv_chart');
setTimeout(() => CELL || goChart ? hideHome(false) : showHome(false), 0);
setInterval(() => { if (!homeOpen()) return; paintMini(); if (tab === 'mk') renderHome(); else paintBanner(); }, 1500);

// ---------- market cap axis ----------
const USD_QUOTES = new Set(['USDT', 'USDC', 'FDUSD', 'TUSD', 'USD1', 'DAI']);
const supplies: Record<string, number | null> = {};
const compact = (v: number) => v >= 1e12 ? (v / 1e12).toFixed(2) + 'T' : v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v.toLocaleString('en-US', { maximumFractionDigits: 0 });
const supplyOf = (sym: string) => { if (sym.startsWith('DEX:')) { const p = DEX_POOLS[sym]; return p && p.mcap && p.price ? p.mcap / p.price : null; } const m = meta[sym]; return m ? supplies[m.base] ?? null : null; };
let toastT = 0;
const CPY_IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
// tap anything with data-copy to copy it (contract addresses)
document.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-copy]'); if (!b) return;
  e.stopPropagation(); e.preventDefault();
  const v = b.dataset.copy!, done = () => toast('Contract copied');
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(v).then(done, () => fallbackCopy(v, done)); else fallbackCopy(v, done);
}, true);
function fallbackCopy(v: string, done: () => void) {
  const t = document.createElement('textarea'); t.value = v; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select();
  try { document.execCommand('copy'); done(); } catch { toast(v); } t.remove();
}
function toast(msg: string) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = window.setTimeout(() => t.classList.remove('show'), 2600); }

/** Circulating supply from CoinGecko, with CoinPaprika as a fallback */
async function fetchSupply(base: string): Promise<number | null> {
  if (base in supplies) return supplies[base];
  let sup: number | null = null;
  try {
    const r = await fetch(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&symbols=${encodeURIComponent(base.toLowerCase())}`);
    if (r.ok) { const j = await r.json(); const best = Array.isArray(j) ? j.filter((c: any) => c.circulating_supply > 0).sort((a: any, b: any) => (b.market_cap || 0) - (a.market_cap || 0))[0] : null; if (best) sup = +best.circulating_supply; }
  } catch { /* try fallback */ }
  if (!sup) {
    try {
      const r = await fetch(`https://api.coinpaprika.com/v1/search?q=${encodeURIComponent(base)}&c=currencies&limit=5`);
      const j = await r.json(); const c = (j.currencies || []).filter((c: any) => String(c.symbol).toUpperCase() === base).sort((a: any, b: any) => (a.rank || 1e9) - (b.rank || 1e9))[0];
      if (c) { const t = await (await fetch(`https://api.coinpaprika.com/v1/tickers/${c.id}`)).json(); if (t.circulating_supply > 0) sup = +t.circulating_supply; }
    } catch { /* none */ }
  }
  supplies[base] = sup;
  return sup;
}

async function applyAxis() {
  const btn = $('axBtn');
  const m = meta[state.symbol];
  if (state.symbol.startsWith('IDX:')) { chart.setAxisFactor(isCapIndex(parseSym(state.symbol).sym) ? IDX_SCALE : 1); btn.textContent = 'USD'; btn.classList.remove('on'); paintPrice(); return; }
  if (state.axis !== 'mcap' || !m) { chart.setAxisFactor(1); btn.textContent = 'USD'; btn.classList.remove('on'); paintPrice(); return; }
  btn.textContent = 'MCap'; btn.classList.add('on');
  const dp = DEX_POOLS[state.symbol];
  if (!isDex(state.symbol) && !USD_QUOTES.has(m.quote)) { chart.setAxisFactor(1); toast('Market cap works on USD pairs only'); return; }
  const sym = state.symbol;
  const sup = isDex(sym) ? (dp && dp.mcap && dp.price ? dp.mcap / dp.price : null) : await fetchSupply(m.base);
  if (sym !== state.symbol || state.axis !== 'mcap') return;
  if (!sup) { chart.setAxisFactor(1); btn.textContent = 'USD'; btn.classList.remove('on'); toast('No market cap data for ' + m.base); return; }
  chart.setAxisFactor(sup); paintPrice();
}
$('axBtn').addEventListener('click', () => { state.axis = state.axis === 'mcap' ? 'usd' : 'mcap'; store.set('axis', state.axis); applyAxis(); });

// ---------- market dominance (live) ----------
// Pivra's own dominance: coin market cap / total market cap of the 200 biggest coins, stablecoins included
// (TradingView uses the top 125). Wrapped, bridged and staked copies (WBTC, WETH, stETH, bridged USDT...)
// re-count assets already in the total, so they are left out before taking the top 200.
const DUP = /wrapped|bridged|staked|restak|liquid-stak|binance-peg|-peg-|(^|-)w(eth|btc|steth|eeth|bnb|sol|trx)$|cbbtc|lbtc|solv-btc|tbtc|rocket-pool-eth|coinbase-wrapped/i;
interface Cap { key: string; sym: string; name: string; cap: number }
interface Dom { total: number; caps: Record<string, number> }
// total = market cap of the top-200 coins; caps = market cap per ticker symbol
function dominanceFrom(list: Cap[]): Dom | null {
  const clean = list.filter(c => c.cap > 0 && !DUP.test(c.key) && !DUP.test(c.name) && !RWA.test(c.key) && !RWA.test(c.name)).sort((a, b) => b.cap - a.cap);
  const total = clean.slice(0, 200).reduce((a, c) => a + c.cap, 0);
  const caps: Record<string, number> = {};
  for (const c of clean) { const k = c.sym.toUpperCase(); if (!(k in caps)) caps[k] = c.cap; }
  return total ? { total, caps } : null;
}
async function fromCoinGecko() {
  const CG = 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1';
  let j: any[];
  try { j = await edgeJson(CG); } catch { const r = await fetch(CG); if (!r.ok) throw new Error('coingecko ' + r.status); j = await r.json(); }
  saveLogos(j.filter(c => !DUP.test(String(c.id)) && !DUP.test(String(c.name))).map(c => ({ sym: String(c.symbol), img: String(c.image || '') })));
  if (!store.get('logos2', false)) setTimeout(moreLogos, 15000);
  setTop(j.filter(c => !DUP.test(String(c.id)) && !DUP.test(String(c.name))).map(c => ({ s: String(c.symbol).toUpperCase(), n: String(c.name), m: +c.market_cap || 0, p: +c.current_price || 0 })));
  return dominanceFrom(j.map(c => ({ key: String(c.id), sym: String(c.symbol), name: String(c.name), cap: +c.market_cap || 0 })));
}
/** once: logos for coins ranked 251–750 (most Binance listings) */
async function moreLogos() {
  try {
    for (const page of [2, 3]) {
      const r = await fetch(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=${page}`);
      if (!r.ok) return; const j: any[] = await r.json();
      saveLogos(j.filter(c => !DUP.test(String(c.id)) && !DUP.test(String(c.name))).map(c => ({ sym: String(c.symbol), img: String(c.image || '') })));
      await new Promise(res => setTimeout(res, 8000));
    }
    store.set('logos2', true);
  } catch { /* try again next visit */ }
}
async function fromCoinLore() {
  const pages = await Promise.all([0, 100].map(st => fetch(`https://api.coinlore.net/api/tickers/?start=${st}&limit=100`).then(r => r.json())));
  const list: Cap[] = pages.flatMap((p: any) => (p.data || []).map((c: any) => ({ key: String(c.nameid || c.symbol), sym: String(c.symbol), name: String(c.name), cap: +c.market_cap_usd || 0, p: +c.price_usd || 0 })));
  if (!topList.length) setTop(list.filter(c => !DUP.test(c.key) && !DUP.test(c.name)).sort((x, y) => y.cap - x.cap).map(c => ({ s: c.sym.toUpperCase(), n: c.name, m: c.cap, p: (c as any).p })));
  return dominanceFrom(list);
}
var dom: Dom | null = store.get<Dom | null>('dom2', null);
// Dominance of the coin on screen only: BTC.D on BTC pairs, ETH.D on ETH pairs, and so on
function paintDominance() {
  const el = $('lgDom'); const raw = nameOf(state.symbol);
  if (!dom || isDex(state.symbol)) { el.innerHTML = ''; return; }
  const base = raw.replace(/^1000+/, '');
  let cap = dom.caps[base];
  if (!cap) { const sup = supplies[raw], t = tickers[state.symbol]; if (sup && t && USD_QUOTES.has(quoteOf(state.symbol))) cap = sup * t.c; }
  el.innerHTML = cap ? `<i>${esc(base)}.D <b${base === 'BTC' ? '' : ' class="e"'}>${(cap / dom.total * 100).toFixed(cap / dom.total < 0.001 ? 4 : 2)}%</b></i>` : '';
}
let domRetry = 0;
async function loadDominance() {
  let d: Dom | null = null;
  // CoinGecko is the reference (same coin set as TradingView); CoinLore counts different coins, so it is only
  // used when there is no recent CoinGecko result — otherwise the totals would jump between the two
  try { d = await fromCoinGecko(); if (d) store.set('domGeckoAt', Date.now()); } catch { /* fall back below */ }
  if (!d && Date.now() - store.get('domGeckoAt', 0) < 3600_000) { if (domRetry++ < 5) setTimeout(loadDominance, 20000 * domRetry); return; }
  if (!d) try { d = await fromCoinLore(); } catch { /* none */ }
  if (d) { dom = d; paintDominance(); store.set('dom2', d); domRetry = 0; }
  else if (domRetry++ < 5) setTimeout(loadDominance, 20000 * domRetry);
}
paintDominance();
loadDominance(); setInterval(loadDominance, 180000);


// ================= watchlists =================
// Unlimited lists, CEX and DEX together (each row shows its exchange or chain), live prices, drag to reorder.
interface WList { id: string; name: string; items: string[] }
const wl = store.get<{ lists: WList[]; cur: string }>('wl', { lists: [{ id: 'w1', name: 'Watchlist', items: [] }], cur: 'w1' });
if (!wl.lists.length) wl.lists.push({ id: 'w1', name: 'Watchlist', items: [] });
// DEX pools in watchlists are kept so their names and logos show before any network call
const dexSaved = store.get<Record<string, DexPool>>('dexsaved', {});
for (const [k, p] of Object.entries(dexSaved)) if (!DEX_POOLS[k]) { DEX_POOLS[k] = p; pairOf[k] = { base: p.base, quote: 'USD' }; }
let wlAdding = false, wlEdit = false, addFromHome = false;
const wlCur = () => wl.lists.find(l => l.id === wl.cur) ?? wl.lists[0];
const wlSave = () => {
  store.set('wl', wl);
  const keep: Record<string, DexPool> = {};
  for (const l of wl.lists) for (const k of l.items) if (isDex(k) && DEX_POOLS[k]) keep[k] = DEX_POOLS[k];
  store.set('dexsaved', keep);
};
function wlAdd(k: string) {
  const l = wlCur(); if (l.items.includes(k)) { toast(`Already in ${l.name}`); return; }
  l.items.push(k); wlSave(); toast(`Added to ${l.name}`); wlStar(); if ($('wlS').classList.contains('open')) renderWl();
}
function wlRemove(k: string) { const l = wlCur(); l.items = l.items.filter(x => x !== k); wlSave(); wlStar(); }
function wlStar() {
  const on = wlCur().items.includes(state.symbol), b = $('lgStar');
  b.classList.toggle('on', on); b.setAttribute('aria-label', on ? 'Remove from watchlist' : 'Add to watchlist');
}
function wlRow(k: string) {
  const t = tickers[k], p = t && t.o ? (t.c - t.o) / t.o * 100 : 0, dp = DEX_POOLS[k];
  const badge = isDex(k) ? `<b class="ch">${esc(chainName(parseSym(k).sym.split(':')[0]))}</b>` : `<span class="ex ex-${exOf(k).id}">${exOf(k).name}</span>`;
  const sub = isDex(k) && dp ? `<small>${dexIcon(dp.dexId, dp.dex)}${esc(dp.dex)} · ${esc(short(dp.addr))}</small>` : '';
  const right = wlEdit ? `<span class="wdel" data-del="${esc(k)}" aria-label="Remove">${svgX}</span><span class="wgrip" aria-label="Drag to reorder">${gripSvg}</span>`
    : `<span class="p">${t ? pxOf(k, t.c) : '—'}</span><span class="c ${p >= 0 ? 'up' : 'dn'}">${t ? (p >= 0 ? '+' : '') + p.toFixed(2) + '%' : ''}</span>`;
  return `<div class="wsw">${wlEdit ? '' : `<button class="wdelbg" data-del="${esc(k)}"><span>Delete</span></button>`}<button class="row wrow${isDex(k) ? ' dexrow' : ''}${k === state.symbol ? ' cur' : ''}" data-s="${esc(k)}"><span class="n">${logo(nameOf(k), 'ic', imgOf(k))}<span class="dn2"><span>${esc(nameOf(k))}${quoteOf(k) ? `<span class="q">/${esc(quoteOf(k))}</span>` : ''} ${badge}</span>${sub}</span></span>${right}</button></div>`;
}
const svgX = '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M9 9l10 10M19 9 9 19"/></svg>';
const gripSvg = '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M7 10h14M7 14h14M7 18h14"/></svg>';
function renderWl() {
  const l = wlCur();
  $('wlName').textContent = l.name; $('wlEdit').textContent = wlEdit ? 'Done' : 'Edit';
  $('wlRes').innerHTML = l.items.length ? l.items.map(wlRow).join('')
    : `<div class="empty wempty">This list is empty.<br>Tap <b>+</b> to add symbols, or the ☆ next to the coin's name on the chart.</div>`;
  $('wlMenu').innerHTML = wl.lists.map(x => `<button data-l="${x.id}" class="${x.id === wl.cur ? 'on' : ''}"><span>${esc(x.name)}</span><i>${x.items.length}</i></button>`).join('')
    + `<div class="wsep"></div><button data-act="new">+ New list</button><button data-act="ren">Rename “${esc(l.name)}”</button>${wl.lists.length > 1 ? `<button data-act="del" class="dn">Delete “${esc(l.name)}”</button>` : ''}`;
}
function openWl() { wlEdit = false; openSheet('wlS'); $('wlMenu').classList.remove('show'); $('wlForm').classList.remove('show'); renderWl(); wlLive(true); liveList(true); }
// prices: CEX from the same live feed as the search list; DEX pools refreshed a few at a time (free API: ~30 calls a minute)
let wlTimer = 0, wlTurn = 0;
function wlLive(on: boolean) {
  clearInterval(wlTimer); wlTimer = 0; if (!on) return;
  const tick = async () => {
    const dexKeys = wlCur().items.filter(isDex); if (!dexKeys.length) return;
    // every pool in one DexScreener call; GeckoTerminal (slowly, one at a time) only for pools DexScreener does not know
    const got = await dexPrices(dexKeys.map(k => parseSym(k).sym)).catch(() => ({} as Record<string, { c: number; o: number; v: number }>));
    for (const k of dexKeys) { const t = got[parseSym(k).sym]; if (t) tickers[k] = t; }
    const miss = dexKeys.filter(k => !got[parseSym(k).sym]);
    if (miss.length) { const k = miss[wlTurn++ % miss.length]; await gtPool(parseSym(k).sym, 60000, true).then(p => { tickers[k] = dexTicker(p); }).catch(() => {}); }
    queueRows();
  };
  tick(); wlTimer = window.setInterval(tick, 8000);
}
let wlFormMode: 'new' | 'ren' = 'new';
function wlForm(mode: 'new' | 'ren') {
  wlFormMode = mode; $('wlMenu').classList.remove('show'); $('wlForm').classList.add('show');
  const i = $('wlInput') as HTMLInputElement; i.value = mode === 'ren' ? wlCur().name : ''; i.placeholder = mode === 'ren' ? 'List name' : 'New list name'; setTimeout(() => i.focus(), 50);
}
function wlFormOk() {
  const name = ($('wlInput') as HTMLInputElement).value.trim().slice(0, 40); if (!name) return;
  if (wlFormMode === 'new') { const id = 'w' + Date.now().toString(36); wl.lists.push({ id, name, items: [] }); wl.cur = id; hList = id; store.set('hlist', id); } else wlCur().name = name;
  wlSave(); $('wlForm').classList.remove('show'); renderWl(); wlStar();
}
$('wlBtn').addEventListener('click', () => {
  if (!document.body.classList.contains('desk') || homeOpen()) { openWl(); return; }
  sideOff = !sideOff; store.set('sideoff', sideOff); paintSide();
});
/** computers: like TradingView, the watchlist sits beside the chart instead of in a sheet */
let sideOff = store.get('sideoff', false);
const sideW = (w: number) => document.documentElement.style.setProperty('--sidew', Math.round(w) + 'px');
sideW(store.get('sidew', 300));
{
  const h = document.createElement('div'); h.className = 'sideh'; h.title = 'Drag to resize'; $('wlS').appendChild(h);
  let on = false, w = 300;
  h.addEventListener('pointerdown', e => { on = true; h.setPointerCapture(e.pointerId); document.body.classList.add('sizing'); e.preventDefault(); });
  h.addEventListener('pointermove', e => {
    if (!on) return;
    const raw = innerWidth - e.clientX, max = Math.min(640, innerWidth - 520);
    h.classList.toggle('closing', raw < 150);
    w = Math.max(240, Math.min(max, raw)); sideW(w);
  });
  const end = (e: PointerEvent) => {
    if (!on) return; on = false; document.body.classList.remove('sizing'); h.classList.remove('closing');
    if (innerWidth - e.clientX < 150) { sideW(store.get('sidew', 300)); sideOff = true; store.set('sideoff', true); paintSide(); return; }
    store.set('sidew', Math.round(w));
  };
  h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
  h.addEventListener('dblclick', () => { sideW(300); store.set('sidew', 300); });
}
function paintSide() {
  const desk = document.body.classList.contains('desk');
  $('wlBtn').hidden = !desk;
  $('wlBtn').classList.toggle('on', desk && !sideOff);
  const on = desk && !homeOpen() && !sideOff, w = $('wlS');
  document.body.classList.toggle('side', on);
  if (on) { if (!w.classList.contains('side')) { w.classList.add('side', 'open'); wlEdit = false; renderWl(); wlLive(true); liveList(true); } }
  else if (w.classList.contains('side')) { w.classList.remove('side', 'open'); if (!w.classList.contains('pg')) wlLive(false); }
}

// ================= Discover (on-chain): trending, new pairs, gainers, losers, top volume =================
const DISC_NETS: [string, string][] = [['all', 'All chains'], ['solana', 'Solana'], ['robinhood', 'Robinhood'], ['bsc', 'BSC'], ['eth', 'Ethereum'], ['base', 'Base'], ['pulsechain', 'PulseChain'], ['elysium', 'Elysium'], ['polygon_pos', 'Polygon'], ['ink', 'Ink'], ['ton', 'TON'], ['hyperevm', 'HyperEVM'], ['xrpl', 'XRPL'], ['avax', 'Avalanche'], ['arc', 'Arc'], ['sui-network', 'Sui'], ['starknet-alpha', 'Starknet'], ['cro', 'Cronos'], ['arbitrum', 'Arbitrum'], ['monad', 'Monad'], ['near', 'NEAR'], ['tron', 'Tron'], ['hyperliquid', 'Hyperliquid'], ['hedera-hashgraph', 'Hedera'], ['world-chain', 'World Chain'], ['sonic', 'Sonic'], ['algorand', 'Algorand'], ['optimism', 'Optimism'], ['stable', 'Stable'], ['opbnb', 'opBNB'], ['linea', 'Linea'], ['plasma', 'Plasma'], ['cardano', 'Cardano'], ['berachain', 'Berachain'], ['mantle', 'Mantle'], ['sei-evm', 'Sei V2'], ['zksync', 'zkSync'], ['megaeth', 'MegaETH'], ['aptos', 'Aptos'], ['unichain', 'Unichain'], ['abstract', 'Abstract'], ['beam', 'Beam'], ['celo', 'Celo'], ['scroll', 'Scroll'], ['flow-evm', 'Flow EVM'], ['apechain', 'ApeChain'], ['stacks', 'Stacks'], ['katana', 'Katana'], ['soneium', 'Soneium'], ['icp', 'ICP'], ['tlos', 'Telos'], ['manta-pacific', 'Manta'], ['injective', 'Injective'], ['cfx', 'Conflux'], ['metis', 'Metis'], ['merlin-chain', 'Merlin Chain'], ['movement', 'Movement'], ['fuse', 'Fuse']];
const disc = store.get<{ k: DiscKind; net: string; w: Win; dex?: Record<string, string[]> }>('disc', { k: 'trending', net: 'all', w: 'h24' });
disc.dex ??= {};
const chosenDex = () => { if (disc.net === 'all') return []; const v = disc.dex![disc.net] ?? [], g = groupsFor(disc.net); return g ? v.filter(k => g.some(x => x.k === k)) : v; };
const dexArgs = () => { const e = expandDex(disc.net, chosenDex()); return [e.ids, e.main] as const; };
// DEX chips of the chosen chain: "All DEXs" + each DEX, the ones seen most in our lists first; several can be chosen
let dexChipReq = 0;
async function renderDexChips() {
  const box = $('discDex'), net = disc.net, my = ++dexChipReq;
  if (net === 'all') { box.innerHTML = ''; return; }
  let grp = groupsFor(net);
  if (!grp) box.innerHTML = '';
  if (!grp && DEX_ORDER[net]) { const l = await chainDexes(net).catch(() => [] as { id: string; name: string }[]); if (my !== dexChipReq) return; grp = l.length ? buildGroups(net, l) : undefined; }
  if (grp) { const on = new Set(chosenDex()); box.innerHTML = `<button data-d="" class="${on.size ? '' : 'on'}">All DEXs</button>` + grp.map(d => `<button data-d="${esc(d.k)}" class="${on.has(d.k) ? 'on' : ''}">${d.ic ? dexIcon(d.ic, d.n) : dexLetter(d.k, d.n)}${esc(d.n)}</button>`).join(''); return; }
  const list = await chainDexes(net).catch(() => [] as { id: string; name: string }[]); if (my !== dexChipReq) return;
  const seen: Record<string, number> = {}; for (const p of Object.values(DEX_POOLS)) if (p.net === net && p.dexId) seen[p.dexId] = (seen[p.dexId] ?? 0) + 1;
  const known = new Set(list.map(d => d.id)); for (const p of Object.values(DEX_POOLS)) if (p.net === net && p.dexId && !known.has(p.dexId)) { known.add(p.dexId); list.push({ id: p.dexId, name: p.dex || p.dexId }); }
  list.sort((a, z) => (seen[z.id] ?? 0) - (seen[a.id] ?? 0) || a.name.localeCompare(z.name));
  const on = new Set(chosenDex());
  box.innerHTML = `<button data-d="" class="${on.size ? '' : 'on'}">All DEXs</button>` + list.map(d => `<button data-d="${esc(d.id)}" class="${on.has(d.id) ? 'on' : ''}">${dexIcon(d.id, d.name)}${esc(d.name)}</button>`).join('');
}
var discTimer = 0; let discReq = 0;
$('discNets').innerHTML = DISC_NETS.map(([id, n]) => `<button data-n="${id}">${id === 'all' ? '' : chainIcon(id, n, dsChain(id))}${n}</button>`).join('');
const ageOf = (t: number) => { if (!t) return ''; const m = (Date.now() - t) / 6e4; return m < 60 ? Math.max(1, Math.round(m)) + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : m < 43200 ? Math.round(m / 1440) + 'd' : m < 525600 ? Math.round(m / 43200) + 'mo' : Math.round(m / 525600) + 'y'; };
const pctTxt = (v: number) => (v >= 0 ? '+' : '') + (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2)) + '%';
function discRow(p: DexPool, i: number) {
  tickers[p.key] = dexTicker(p); pairOf[p.key] = { base: p.base, quote: 'USD' };
  const w = disc.w, st = p.st, c = st ? st.chg[w] : p.chg, v = st ? st.vol[w] : p.vol, age = st ? ageOf(st.created) : '';
  const tx = st ? `<span class="by">${st.buys[w].toLocaleString('en-US')}</span>/<span class="sl">${st.sells[w].toLocaleString('en-US')}</span>` : '';
  return `<button class="drow" data-s="${esc(p.key)}"><span class="rk">${i + 1}</span>${logo(p.base, 'ic', p.img)}<span class="mid"><span class="t1"><span class="dnm">${esc(p.base)}<span class="q">/${esc(p.quote || 'USD')}</span></span>${sfBadge(p.net, p.token, i < 30)}</span>`
    + `<span class="t2"><span class="ch">${esc(chainName(p.net))}</span> ${age ? `<span class="age">${age}</span> · ` : ''}${p.dex ? dexIcon(icFor(p.net, p.dexId), p.dex) + esc(p.dex) + ' · ' : ''}Vol <b>${money(v)}</b> · Liq <b>${money(p.liq)}</b> · MC <b>${p.mcap ? money(p.mcap) : '—'}</b>${tx ? ' · Txns ' + tx : ''}</span></span>`
    + `<span class="rt"><span class="pr">${p.price ? '$' + fmtW(p.price) : '—'}</span><span class="pc ${c >= 0 ? 'up' : 'dn'}">${pctTxt(c)}</span></span></button>`;
}
function discMarks() {
  for (const b of document.querySelectorAll<HTMLElement>('#discTabs [data-k]')) b.classList.toggle('on', b.dataset.k === disc.k);
  for (const b of document.querySelectorAll<HTMLElement>('#discNets [data-n]')) b.classList.toggle('on', b.dataset.n === disc.net);
  for (const b of document.querySelectorAll<HTMLElement>('#discWin [data-w]')) b.classList.toggle('on', b.dataset.w === disc.w);
  store.set('disc', disc);
}
async function renderDisc(quiet = false) {
  discMarks(); const my = ++discReq, box = $('discRes'), bg = quiet;
  if (!quiet) {
    // show at once whatever is already on the device; the fresh list replaces it when it arrives
    const now = dexDiscoverCached(disc.k, disc.net, disc.w, ...dexArgs());
    box.innerHTML = now && now.length ? now.slice(0, 60).map(discRow).join('') : SKEL();
    if (now && now.length) quiet = true;
  }
  try {
    const list = (await dexDiscover(disc.k, disc.net, disc.w, bg, ...dexArgs())).slice(0, 60);
    if (my !== discReq) return; const y = box.scrollTop;
    box.innerHTML = list.length ? list.map(discRow).join('') : `<div class="empty">${chosenDex().length ? 'Nothing from the chosen DEXs right now — pick more DEXs or All DEXs' : 'Nothing here right now'}</div>`;
    if (quiet) box.scrollTop = y;
  } catch { if (my === discReq && !quiet) box.innerHTML = '<div class="empty">Could not reach the DEX data service — try again</div>'; }
}
onDiscFresh(() => { if (expView === 'oc') renderDisc(true); });
function openDisc() { openSheet('discS'); setExp(expView); }
// ================= Learn: lessons with scenes drawn by our own renderer =================
const CDL_COL = { bull: '#089981', bear: '#f23645', neutral: '#ff9800' } as const;
let cdlStats = { yes: 0, no: 0 };
{
  const d: Def = {
    id: 'cdl', name: 'Candlestick Patterns', short: 'Candles', desc: 'Marks classic candlestick patterns on the chart — green below for bullish, red above for bearish, orange for indecision', pane: false, hideInputs: true,
    inputs: [{ k: 'p', label: `Pattern (0 = all, 1–${PATTERNS.length} = one)`, def: 0, min: 0, max: PATTERNS.length, step: 1 }],
    lines: ['Bullish', 'Bearish', 'Indecision'], colors: [CDL_COL.bull, CDL_COL.bear, CDL_COL.neutral],
    tag: ([only]) => (only >= 1 && PATTERNS[Math.round(only) - 1] ? PATTERNS[Math.round(only) - 1].name : 'Candlestick patterns') + (cdlStats.yes + cdlStats.no ? ` · ✓ ${cdlStats.yes} confirmed · ✗ ${cdlStats.no} not` : ''),
    calc(b, [only]) {
      const out: Out = []; let yes = 0, no = 0;
      out.mks = findPatterns(b, Math.round(only)).map(({ i, p }) => {
        const vd = verdict(b, i, p); if (vd === 'yes') yes++; else if (vd === 'no') no++;
        // confirmed: full colour and ✓; not confirmed: grey and ✗ (the old move went on); last candle: still waiting
        return { i, v: p.kind === 'bull' ? b[i].l : b[i].h, up: p.kind === 'bull', col: vd === 'no' ? '#8a90a0' : CDL_COL[p.kind], text: p.short + (vd === 'yes' ? ' ✓' : vd === 'no' ? ' ✗' : ' …'), pos: p.kind === 'bull' ? 'below' as const : 'above' as const };
      });
      cdlStats = { yes, no };
      return out;
    },
  };
  DEF[d.id] = d; // not offered in the list: lessons stay reading-only
  queueMicrotask(() => { for (const x of [...inds.list]) if (x.id === 'cdl') inds.remove(x.u); });
  const s: Def = {
    id: 'srlv', name: 'Support & Resistance (auto)', short: 'S/R', desc: 'Draws the key support and resistance levels: price areas where the chart turned at least twice', pane: false, hideInputs: true,
    inputs: [{ k: 'side', label: 'Turning point strength (candles each side)', def: 4, min: 2, max: 20, step: 1 }, { k: 'max', label: 'Number of levels', def: 6, min: 1, max: 15, step: 1 }, { k: 'mode', label: 'Show', def: 1, min: 1, max: 6, step: 1 }],
    lines: ['Support', 'Resistance'], colors: ['#089981', '#f23645'],
    tag: (inp) => SR_MODES[Math.round(inp?.[2] ?? 1) - 1] ?? SR_MODES[0],
    calc: (b, [side, max, mode]) => srView(b, Math.round(mode || 1), Math.round(side), Math.round(max)),
  };
  DEF[s.id] = s; // not offered in the list: reading levels is left to the trader's eye
  queueMicrotask(() => { for (const x of [...inds.list]) if (x.id === 'srlv') inds.remove(x.u); });
}
let learnTok = 0;
const SETS = (): Record<string, { title: string; intro: string; lessons: typeof SR_LESSONS }> => ({ sr: { title: 'Support & resistance', intro: SR_INTRO, lessons: SR_LESSONS }, ...LESSON_SETS });
const isDarkUi = () => theme !== 'light';
function learnView(v: string) {
  const tok = ++learnTok, body = $('learnBody'); body.scrollTop = 0;
  const back = $('learnBack'); back.hidden = v === 'home'; back.dataset.to = v.startsWith('L:') ? v.split(':')[1] : v.startsWith('p:') ? 'candles' : 'home';
  const sets = SETS();
  if (v === 'home') {
    $('learnTitle').textContent = 'Learn';
    body.innerHTML = `<p class="lintro">Learn technical analysis step by step — every example is drawn live on Pivra's own charts.</p>`
      + TOPICS.map(t => `<button class="ltopic${t.ready ? '' : ' soon'}" ${t.ready ? `data-lv="${t.id}"` : 'disabled'}><span class="lt"><b>${t.name}</b><small>${t.desc}</small></span>${t.ready ? `<em>${sets[t.id]?.lessons.length ?? PATTERNS.length} lessons</em>` : '<em class="sn">Soon</em>'}</button>`).join('');
    return;
  }
  if (sets[v]) {
    const st = sets[v];
    $('learnTitle').textContent = st.title;
    body.innerHTML = `<p class="lintro">${st.intro}</p><div class="lgrid">`
      + st.lessons.map((l, k) => `<button class="lcard" data-lv="L:${v}:${k}"><canvas></canvas><b>${k + 1}. ${l.name}</b><small class="k-neutral">${l.sum}</small></button>`).join('') + '</div>';
    body.querySelectorAll<HTMLCanvasElement>('.lcard canvas').forEach((cv, k) => { const sc = st.lessons[k].scene(); drawSR(cv, sc, sc.bars.length, false); });
    return;
  }
  if (v.startsWith('L:')) {
    const [, id, ks] = v.split(':'), st = sets[id], k = +ks, l = st?.lessons[k]; if (!l) return;
    const ls = st.lessons;
    $('learnTitle').textContent = l.name;
    body.innerHTML = `<div class="lscene"><canvas id="lcv"></canvas><button class="lreplay" id="lReplay" aria-label="Replay"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M4 4v4h4"/></svg></button></div>`
      + `<div class="lkind k-neutral">Lesson ${k + 1} of ${ls.length} · ${l.sum}</div>`
      + l.secs.map(([h, p]) => `<section class="lsec"><h4>${h}</h4><p>${p}</p></section>`).join('')
      + `<div class="lnav">${k > 0 ? `<button data-lv="L:${id}:${k - 1}">‹ ${ls[k - 1].name}</button>` : '<span></span>'}${k < ls.length - 1 ? `<button data-lv="L:${id}:${k + 1}">${ls[k + 1].name} ›</button>` : ''}</div>`;
    const sc = l.scene(); playSR(sc, tok);
    $('lReplay').addEventListener('click', () => playSR(sc, ++learnTok));
    return;
  }
  if (v === 'candles') {
    $('learnTitle').textContent = 'Candlestick patterns';
    body.innerHTML = `<p class="lintro">${CANDLE_INTRO}</p><div class="lgrid">`
      + PATTERNS.map((p, k) => `<button class="lcard" data-lv="p:${k}"><canvas></canvas><b>${p.name}</b><small class="k-${p.kind}">${KIND_TXT[p.kind]} · ${p.n} candle${p.n > 1 ? 's' : ''}</small></button>`).join('') + '</div>';
    body.querySelectorAll<HTMLCanvasElement>('.lcard canvas').forEach((cv, k) => { const p = PATTERNS[k], sc = scene(p); drawScene(cv, p, sc, { upto: sc.bars.length - 1, hl: true, arrow: false, dark: isDarkUi() }); });
    return;
  }
  const k = +v.slice(2), p = PATTERNS[k]; if (!p) return;
  $('learnTitle').textContent = p.name;
  body.innerHTML = `<div class="lscene"><canvas id="lcv"></canvas><button class="lreplay" id="lReplay" aria-label="Replay"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M4 4v4h4"/></svg></button></div>`
    + `<div class="lkind k-${p.kind}">${KIND_TXT[p.kind]} · ${p.n} candle${p.n > 1 ? 's' : ''}</div>`
    + `<section class="lsec"><h4>What it looks like</h4><p>${p.look}</p></section><section class="lsec"><h4>What it means</h4><p>${p.means}</p></section>`
    + `<section class="lsec"><h4>How to confirm it</h4><p>${p.confirm}</p></section><section class="lsec warn"><h4>Common mistake</h4><p>${p.mistake}</p></section>`
    + `<p class="lnote">${LESSON_NOTE}</p>`
    + `<div class="lnav">${k > 0 ? `<button data-lv="p:${k - 1}">‹ ${PATTERNS[k - 1].name}</button>` : '<span></span>'}${k < PATTERNS.length - 1 ? `<button data-lv="p:${k + 1}">${PATTERNS[k + 1].name} ›</button>` : ''}</div>`;
  playScene(p, tok);
  $('lReplay').addEventListener('click', () => playScene(p, ++learnTok));
}
/** the candles appear one by one; the pattern lights up, then the move that followed is drawn */
function playScene(p: Pattern, tok: number) {
  const cv = document.getElementById('lcv') as HTMLCanvasElement | null; if (!cv) return;
  const sc = scene(p), end = sc.bars.length - 1, patEnd = sc.at + p.n - 1; let i = 0;
  const step = () => {
    if (tok !== learnTok || !cv.isConnected) return;
    drawScene(cv, p, sc, { upto: i, hl: i >= patEnd, arrow: i >= end, dark: isDarkUi() });
    if (i >= end) return;
    const wait = i === patEnd ? 1300 : 320; i++; setTimeout(step, wait);
  };
  step();
}
function playSR(sc: SRScene, tok: number) {
  const cv = document.getElementById('lcv') as HTMLCanvasElement | null; if (!cv) return;
  const end = sc.bars.length - 1; let i = 0;
  const step = () => { if (tok !== learnTok || !cv.isConnected) return; drawSR(cv, sc, i); if (i >= end) return; const w = sc.pauses.includes(i) ? 1300 : 260; i++; setTimeout(step, w); };
  step();
}
function trySR(k: number) {
  setTab('mk'); hideHome();
  for (const x of [...inds.list]) if (x.id === 'srlv') inds.remove(x.u);
  const u = inds.add('srlv'); inds.update(u, { inp: [4, 6, k + 1] });
  toast(SR_TRY_TOAST[k] ?? SR_TRY_TOAST[0]);
}
function tryPattern(k: number) {
  setTab('mk'); hideHome();
  for (const x of [...inds.list]) if (x.id === 'cdl') inds.remove(x.u);
  const u = inds.add('cdl'); inds.update(u, { inp: [k + 1] });
  toast(`${PATTERNS[k].name} is marked on the chart`);
}
$('learnBody').addEventListener('click', e => {
  const el = e.target as HTMLElement, t = el.closest<HTMLElement>('[data-try]'); if (t) { tryPattern(+t.dataset.try!); return; }
  const ts = el.closest<HTMLElement>('[data-trysr]'); if (ts) { trySR(+ts.dataset.trysr!); return; }
  const v = el.closest<HTMLElement>('[data-lv]'); if (v) learnView(v.dataset.lv!);
});
$('learnBack').addEventListener('click', () => learnView($('learnBack').dataset.to || 'home'));

// ================= Explore: the market at a glance (cards, movers, trending on-chain); "On-chain" is the full DEX discovery =================
let expView: 'mk' | 'oc' = store.get<string>('expv', 'mk') === 'oc' ? 'oc' : 'mk', expMove: 'up' | 'dn' | 'vol' = 'up', expReq = 0, expTrend: DexPool[] = [];
const EXP_COINS = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP'];
const expSpark = new Map<string, number[]>();
function setExp(v: 'mk' | 'oc') {
  unmountOc();
  expView = v; store.set('expv', v); clearInterval(discTimer);
  for (const b of document.querySelectorAll<HTMLElement>('#expTabs [data-v]')) b.classList.toggle('on', b.dataset.v === v);
  $('expRes').classList.toggle('off', v !== 'mk'); $('ocWrap').classList.toggle('off', v !== 'oc'); $('dock').classList.remove('cl');
  requestAnimationFrame(() => { const b = document.querySelector<HTMLElement>(`#expTabs [data-v="${v}"]`), ul = document.querySelector<HTMLElement>('#expTabs .stab-ul'); if (b && ul) { ul.style.left = b.offsetLeft + 'px'; ul.style.width = b.offsetWidth + 'px'; } });
  if (v === 'oc') { renderDexChips(); renderDisc(); discTimer = window.setInterval(() => renderDisc(true), 120000); }
  else { renderExplore(); loadExpExtras(); discTimer = window.setInterval(() => { renderExplore(); loadExpExtras(); }, 60000); }
}
function sparkSvg(v: number[], up: boolean) {
  if (v.length < 2) return '<svg></svg>';
  const lo = Math.min(...v), hi = Math.max(...v), W = 128, H = 36, x = (i: number) => i / (v.length - 1) * W, y = (p: number) => H - 3 - (p - lo) / (hi - lo || 1) * (H - 6);
  const d = v.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p).toFixed(1)).join(''), c = up ? '#0a9f77' : '#e5384c';
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="${d}L${W} ${H}L0 ${H}Z" fill="${c}" opacity=".13"/><path d="${d}" fill="none" stroke="${c}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
}
/** sparklines for the cards (last 24 hourly closes) and the trending pools; cached, so a refresh costs little */
async function loadExpExtras() {
  const my = ++expReq;
  await Promise.allSettled(EXP_COINS.map(async b => { const k = b + 'USDT'; const bars = await symBars(k, ['1h']); expSpark.set(k, bars.slice(-24).map(x => x.c)); }));
  try { expTrend = (await dexDiscover('trending', 'all', 'h24', true)).slice(0, 5); } catch { /* the section stays hidden */ }
  if (my === expReq && expView === 'mk' && $('discS').classList.contains('open')) renderExplore();
}
function renderExplore() {
  const pct = (k: string) => { const t = tickers[k]; return t && t.o ? (t.c - t.o) / t.o * 100 : 0; };
  const card = (title: string, ic: string, val: string, sub: string) => `<div class="xcard"><span class="xt">${ic}${title}</span><span class="xv">${val}</span>${sub}</div>`;
  let cards = '';
  if (dom) {
    const bd = dom.caps.BTC ? dom.caps.BTC / dom.total * 100 : 0, ed = dom.caps.ETH ? dom.caps.ETH / dom.total * 100 : 0;
    cards += card('Market cap', logo('TOTAL'), '$' + capTB(dom.total), '<span class="xs">Top 200 coins</span>');
    if (bd) cards += card('BTC.D', logo('BTC.D'), `${bd.toFixed(2)}%`, `<span class="xs">ETH ${ed.toFixed(1)}% · others ${(100 - bd - ed).toFixed(1)}%</span>`);
  }
  for (const b of EXP_COINS) {
    const k = b + 'USDT', t = tickers[k]; if (!t) continue; const p = pct(k), sp = expSpark.get(k) ?? [];
    cards += `<button class="xcard" data-s="${k}"><span class="xt">${logo(b)}${b}</span><span class="xv">${fmtW(t.c)}</span><span class="xc ${p >= 0 ? 'up' : 'dn'}">${(p >= 0 ? '+' : '') + p.toFixed(2)}%</span>${sparkSvg(sp.length ? [...sp.slice(0, -1), t.c] : [], p >= 0)}</button>`;
  }
  const rows = top100().filter(([k]) => tickers[k]?.o);
  const moved = expMove === 'vol' ? [...rows].sort((x, z) => vol(z[0]) - vol(x[0])) : [...rows].sort((x, z) => (expMove === 'up' ? -1 : 1) * (pct(x[0]) - pct(z[0])));
  const box = $('expRes'), y = box.scrollTop;
  box.innerHTML = (cards ? `<div class="xcards">${cards}</div>` : '')
    + `<div class="xsec"><b>Movers</b></div><div class="xseg">${([['up', 'Gainers'], ['dn', 'Losers'], ['vol', 'Volume']] as const).map(([v, n]) => `<button data-mv="${v}" class="${expMove === v ? 'on' : ''}">${n}</button>`).join('')}</div>`
    + (moved.length ? moved.slice(0, 10).map(mRow).join('') : SKEL(6))
    + (expTrend.length ? `<div class="xsec"><b>Trending on-chain</b><button data-see="oc">See all</button></div>` + expTrend.map(discRow).join('') : '');
  box.scrollTop = y;
}
$('expTabs').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-v]'); if (b && b.dataset.v !== expView) setExp(b.dataset.v as 'mk'); });
$('expRes').addEventListener('click', e => {
  const el = e.target as HTMLElement, mv = el.closest<HTMLElement>('[data-mv]');
  if (mv) { expMove = mv.dataset.mv as 'up'; renderExplore(); return; }
  if (el.closest('[data-see]')) { disc.k = 'trending'; disc.net = 'all'; setExp('oc'); return; }
  const r = el.closest<HTMLElement>('[data-s]'); if (!r) return;
  if (homeOpen() && !CELL) openSym(r.dataset.s!); else { pick(r.dataset.s!); closeSheets(); }
});
$('discBtn').addEventListener('click', e => { e.stopPropagation(); openDisc(); });
$('discClose').addEventListener('click', () => closeSheets());
$('discTabs').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-k]'); if (b && b.dataset.k !== disc.k) { disc.k = b.dataset.k as DiscKind; $('discRes').scrollTop = 0; renderDisc(); } });
$('discNets').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-n]'); if (b && b.dataset.n !== disc.net) { disc.net = b.dataset.n!; $('discRes').scrollTop = 0; renderDexChips(); renderDisc(); } });
$('discDex').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-d]'); if (!b || disc.net === 'all') return;
  const d = b.dataset.d!, cur = new Set(chosenDex());
  if (!d) cur.clear(); else if (cur.has(d)) cur.delete(d); else cur.add(d);
  disc.dex![disc.net] = [...cur]; $('discRes').scrollTop = 0;
  for (const x of document.querySelectorAll<HTMLElement>('#discDex [data-d]')) x.classList.toggle('on', x.dataset.d ? cur.has(x.dataset.d) : !cur.size);
  renderDisc();
});
$('discWin').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-w]'); if (b && b.dataset.w !== disc.w) { disc.w = b.dataset.w as Win; renderDisc(true); } });
$('discRes').addEventListener('click', e => { const r = (e.target as HTMLElement).closest<HTMLElement>('[data-s]'); if (!r) return; goSym(r.dataset.s!); });
$('wlClose').addEventListener('click', () => closeSheets());
$('wlAdd').addEventListener('click', () => { wlAdding = true; openSheet('srch'); });
$('wlEdit').addEventListener('click', () => { wlEdit = !wlEdit; renderWl(); });
$('wlTitle').addEventListener('click', () => { $('wlForm').classList.remove('show'); $('wlMenu').classList.toggle('show'); });
$('wlMenu').addEventListener('click', e => {
  const el = e.target as HTMLElement, b = el.closest<HTMLElement>('[data-l]'), a = el.closest<HTMLElement>('[data-act]');
  if (b) { wl.cur = b.dataset.l!; wlSave(); $('wlMenu').classList.remove('show'); renderWl(); wlStar(); wlLive(true); return; }
  if (!a) return; const act = a.dataset.act;
  if (act === 'new' || act === 'ren') wlForm(act);
  else if (act === 'del') {
    if (a.dataset.sure !== '1') { a.dataset.sure = '1'; a.textContent = `Tap again to delete “${wlCur().name}”`; return; }
    wl.lists = wl.lists.filter(x => x.id !== wl.cur); wl.cur = wl.lists[0].id; wlSave(); $('wlMenu').classList.remove('show'); renderWl(); wlStar();
  }
});
$('wlOk').addEventListener('click', wlFormOk);
$('wlCancel').addEventListener('click', () => $('wlForm').classList.remove('show'));
$('wlInput').addEventListener('keydown', e => { if ((e as KeyboardEvent).key === 'Enter') wlFormOk(); if ((e as KeyboardEvent).key === 'Escape') $('wlForm').classList.remove('show'); });
$('wlRes').addEventListener('click', e => {
  const el = e.target as HTMLElement;
  const d = el.closest<HTMLElement>('[data-del]'); if (d) { wlDelete(d.dataset.del!); return; }
  if (wlEdit || Date.now() - swipedAt < 400) return;
  if (openSw) { closeSwipe(); return; }
  const r = el.closest<HTMLElement>('[data-s]'); if (r) goSym(r.dataset.s!);
});
// drag to reorder (edit mode): hold the ≡ handle and move
{
  let drag: HTMLElement | null = null, startY = 0, ph: HTMLElement | null = null;
  $('wlRes').addEventListener('pointerdown', e => {
    const g = (e.target as HTMLElement).closest('.wgrip'); if (!g) return;
    drag = g.closest<HTMLElement>('.wsw'); if (!drag) return;
    e.preventDefault(); startY = e.clientY; (g as HTMLElement).setPointerCapture(e.pointerId);
    ph = document.createElement('div'); ph.className = 'wph'; ph.style.height = drag.offsetHeight + 'px';
    drag.classList.add('drag'); drag.after(ph);
  });
  $('wlRes').addEventListener('pointermove', e => {
    if (!drag || !ph) return;
    drag.style.transform = `translateY(${e.clientY - startY}px)`;
    const rows = [...$('wlRes').querySelectorAll<HTMLElement>('.wsw')].filter(r => r !== drag);
    const before = rows.find(r => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; });
    if (before) before.before(ph); else $('wlRes').append(ph);
  });
  const end = () => {
    if (!drag || !ph) return;
    ph.replaceWith(drag); drag.style.transform = ''; drag.classList.remove('drag');
    wlCur().items = [...$('wlRes').querySelectorAll<HTMLElement>('[data-s]')].map(r => r.dataset.s!); wlSave();
    drag = null; ph = null;
  };
  $('wlRes').addEventListener('pointerup', end); $('wlRes').addEventListener('pointercancel', end);
}
$('lgStar').addEventListener('click', e => { e.stopPropagation(); if (wlCur().items.includes(state.symbol)) { wlRemove(state.symbol); toast(`Removed from ${wlCur().name}`); } else wlAdd(state.symbol); });
// a DEX pool opened from anywhere is remembered for the watchlist
setTimeout(wlStar, 0);

// swipe a row left: "Delete" appears; keep swiping (or let go past half) and it is removed
let swipedAt = 0, openSw: HTMLElement | null = null;
const OPEN_W = 88;
function closeSwipe() { if (!openSw) return; const r = openSw; r.style.transition = 'transform .2s'; r.style.transform = ''; openSw = null; }
function wlDelete(k: string) {
  const w = $('wlRes').querySelector<HTMLElement>(`.wsw [data-s="${CSS.escape(k)}"]`)?.parentElement;
  const done = () => { wlRemove(k); renderWl(); };
  if (!w) { done(); return; }
  const row = w.querySelector<HTMLElement>('.wrow')!; row.style.transition = 'transform .18s'; row.style.transform = 'translateX(-110%)';
  w.style.transition = 'height .2s .15s, opacity .2s .15s'; w.style.height = w.offsetHeight + 'px'; void w.offsetHeight; w.style.height = '0px'; w.style.opacity = '0';
  openSw = null; setTimeout(done, 360);
}
{
  let row: HTMLElement | null = null, sx = 0, sy = 0, base = 0, mode: '' | 'h' | 'v' = '', dx = 0;
  const res = $('wlRes');
  res.addEventListener('pointerdown', e => {
    if (wlEdit || (e.target as HTMLElement).closest('.wdelbg')) return;
    const r = (e.target as HTMLElement).closest<HTMLElement>('.wrow'); if (!r) return;
    if (openSw && openSw !== r) closeSwipe();
    row = r; sx = e.clientX; sy = e.clientY; mode = ''; dx = 0; base = r === openSw ? -OPEN_W : 0;
  });
  res.addEventListener('pointermove', e => {
    if (!row) return;
    const mx = e.clientX - sx, my = e.clientY - sy;
    if (!mode) { if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my) * 1.2) { mode = 'h'; row.setPointerCapture(e.pointerId); row.style.transition = 'none'; } else if (Math.abs(my) > 8) { mode = 'v'; row = null; return; } else return; }
    dx = Math.min(0, base + mx);
    row.style.transform = `translateX(${dx}px)`;
    row.parentElement!.classList.toggle('far', -dx > row.offsetWidth * 0.5);
  });
  const end = () => {
    if (!row) return; const r = row; row = null;
    if (mode !== 'h') return;
    swipedAt = Date.now(); r.style.transition = 'transform .2s';
    const k = r.dataset.s!;
    if (-dx > r.offsetWidth * 0.5) { wlDelete(k); return; }
    if (-dx > OPEN_W * 0.5) { r.style.transform = `translateX(${-OPEN_W}px)`; openSw = r; } else { r.style.transform = ''; if (openSw === r) openSw = null; }
    r.parentElement!.classList.remove('far');
  };
  res.addEventListener('pointerup', end); res.addEventListener('pointercancel', end);
}


// ================= Market Eye =================
const eyeOpts = store.get<EyeOpts>('eye', { on: false, liq: true, whales: true, lead: true, op: 60 });
const eye = new MarketEye(chart, { ...eyeOpts });
(window as any).__eye = eye;
const USDISH = ['USDT', 'USDC', 'USD', 'FDUSD'];
eye.onLeader = t => { $('lgLead').textContent = t; };
/** the same coin on every exchange (USD-like quotes), the open market first */
function peersFor(key: string): Peer[] {
  if (isDex(key)) return [];
  const base = nameOf(key), q = quoteOf(key); if (!USDISH.includes(q)) return [parseSym(key)];
  const out: Peer[] = [parseSym(key)];
  for (const src of SOURCES) {
    if (src === out[0].src) continue;
    for (const qq of [q, ...USDISH]) { const k = keyOf(src, base + qq); if (tickers[k] && tickers[k].v > 0) { out.push({ src, sym: parseSym(k).sym }); break; } }
  }
  return out;
}
let eyeKey = '';
function eyePeers(force = false) {
  const key = state.symbol, peers = eyeOpts.on ? peersFor(key) : [];
  const sig = key + '|' + peers.map(p => p.src.id).join(',');
  if (!force && sig === eyeKey) return; eyeKey = sig;
  const v = tickers[key]?.v ?? 0; eye.floorUsd = Math.max(2000, Math.min(250000, v * 1e-5));
  eye.opts = { ...eyeOpts }; eye.setPeers(peers);
  $('eyeBtn').classList.toggle('on', eyeOpts.on);
  if (eyeOpts.on && isDex(key)) $('lgLead').textContent = 'Market Eye: exchange markets only';
}
function eyeUi() {
  ($('eyeOn') as HTMLInputElement).checked = eyeOpts.on; ($('eyeLiq') as HTMLInputElement).checked = eyeOpts.liq;
  ($('eyeWh') as HTMLInputElement).checked = eyeOpts.whales; ($('eyeLead') as HTMLInputElement).checked = eyeOpts.lead;
  ($('eyeOp') as HTMLInputElement).value = String(eyeOpts.op); $('eyeOpV').textContent = eyeOpts.op + '%';
  $('eyeSub').classList.toggle('off', !eyeOpts.on); $('eyeBtn').classList.toggle('on', eyeOpts.on);
}
function eyeSet(ch: Partial<EyeOpts>) {
  const wasOn = eyeOpts.on; Object.assign(eyeOpts, ch); store.set('eye', eyeOpts); eyeUi();
  if (wasOn !== eyeOpts.on) eyePeers(true); else eye.apply({ ...eyeOpts });
  if (!eyeOpts.lead || !eyeOpts.on) $('lgLead').textContent = '';
}
$('eyeBtn').addEventListener('click', e => { e.stopPropagation(); eyeUi(); openSheet('eyeS'); });
$('eyeClose').addEventListener('click', () => closeSheets());
$('eyeOn').addEventListener('change', e => eyeSet({ on: (e.target as HTMLInputElement).checked }));
$('eyeLiq').addEventListener('change', e => eyeSet({ liq: (e.target as HTMLInputElement).checked }));
$('eyeWh').addEventListener('change', e => eyeSet({ whales: (e.target as HTMLInputElement).checked }));
$('eyeLead').addEventListener('change', e => eyeSet({ lead: (e.target as HTMLInputElement).checked }));
$('eyeOp').addEventListener('input', e => eyeSet({ op: +(e.target as HTMLInputElement).value }));
eyeUi(); eyePeers(true);


// ================= order flow: CVD spot vs futures, delta, CVD by exchange =================
const flow = new Flow();
const liqs = new Liquidations();
const fng = new FearGreed();
const flowNow = (b: Bar[], tf = state.tf) => isDex(state.symbol) ? null : flow.binance(nameOf(state.symbol), quoteOf(state.symbol), tf, b);
const norm100 = (s: Float64Array) => { let lo = Infinity, hi = -Infinity; for (const v of s) if (!isNaN(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } const o = new Float64Array(s.length).fill(NaN); if (!isFinite(lo)) return o; for (let i = 0; i < s.length; i++) if (!isNaN(s[i])) o[i] = hi > lo ? (s[i] - lo) / (hi - lo) * 100 : 50; return o; };
const EX_COLS: Record<string, string> = { Binance: '#f0b90b', Coinbase: '#2962ff', OKX: '#7e57c2', Bybit: '#ff6d00', Bitget: '#00bcd4', KuCoin: '#089981', Gate: '#e91e63', MEXC: '#9598a1' };
const EX_NAMES = SOURCES.filter(s => s.id !== 'dex').map(s => s.name);
const FLOW_DEFS: Def[] = [
  {
    id: 'cvd_sf', name: 'CVD Spot vs Futures', short: 'CVD', desc: 'Who is really buying: market orders on spot vs on futures (Binance), added up', pane: true,
    inputs: [{ k: 'norm', label: 'Normalize (1 on, 0 off)', def: 1, min: 0, max: 1, step: 1 }], lines: ['Spot', 'Futures'], colors: ['#ff9800', '#2962ff'], decimals: 1, hideInputs: true,
    calc(b, p) {
      const f = flowNow(b); if (!f) return [];
      const cs = flowCum(f.spot), cf = flowCum(f.fut), out = (p[0] ? [norm100(cs), norm100(cf)] : [cs, cf]) as Float64Array[] & { raw?: Float64Array[] };
      out.raw = [cs, cf]; return out;
    },
    valueText: (k, i, v) => flowMoney((v as any).raw?.[k]?.[i] ?? NaN),
  },
  {
    id: 'delta_sf', name: 'Delta (spot + futures)', short: 'Delta', desc: 'Net market buying in each candle, spot and futures together (Binance)', pane: true,
    inputs: [], lines: ['Delta'], colors: ['#089981'], hist: 0,
    calc(b) { const f = flowNow(b); if (!f) return []; const o = new Float64Array(b.length); for (let i = 0; i < b.length; i++) { const s = f.spot[i], u = f.fut[i]; o[i] = isNaN(s) && isNaN(u) ? NaN : (isNaN(s) ? 0 : s) + (isNaN(u) ? 0 : u); } return [o]; },
    valueText: (k, i, v) => flowMoney(v[k]?.[i] ?? NaN),
  },
  {
    id: 'cvd_ex', name: 'CVD by exchange', short: 'CVD by exchange', desc: 'Net market buying on each exchange, live from the moment you add it', pane: true,
    inputs: [], lines: EX_NAMES, colors: EX_NAMES.map(n => EX_COLS[n] ?? '#9598a1'),
    calc(b) {
      const tf = psParseTf(state.tf); if (!tf || isDex(state.symbol)) return EX_NAMES.map(() => new Float64Array(b.length).fill(NaN));
      flow.follow(peersFor(state.symbol), tf.ms, t => psBucket(tf, t));
      const live = flow.liveCvd(b);
      return EX_NAMES.map(n => live.find(x => x.name === n)?.v ?? new Float64Array(b.length).fill(NaN));
    },
    valueText: (k, i, v) => { const x = v[k]?.[i]; return x === undefined || isNaN(x) ? '' : flowMoney(x); },
  },
  {
    id: 'cvd_div', name: 'CVD Divergence', short: 'CVD Div', desc: 'Marks when price makes a new high or low but real market buying (CVD) does not follow — an early sign the move is weak', pane: true, hideInputs: true,
    inputs: [{ k: 'src', label: 'Source (0 spot+futures, 1 spot, 2 futures)', def: 0, min: 0, max: 2, step: 1 }, { k: 'lbr', label: 'Pivot right', def: 5, min: 1, max: 50, step: 1 }, { k: 'lbl', label: 'Pivot left', def: 5, min: 1, max: 50, step: 1 },
      { k: 'rmax', label: 'Max range', def: 60, min: 2, max: 500, step: 1 }, { k: 'rmin', label: 'Min range', def: 5, min: 1, max: 500, step: 1 }, { k: 'hid', label: 'Hidden (0/1)', def: 0, min: 0, max: 1, step: 1 }],
    lines: ['CVD'], colors: ['#ff9800'],
    calc(b, [src, lbr, lbl, rmax, rmin, hid]) {
      const f = flowNow(b); if (!f) return [];
      const d = new Float64Array(b.length);
      for (let i = 0; i < b.length; i++) { const s = f.spot[i], u = f.fut[i]; const a = src === 2 ? NaN : s, z = src === 1 ? NaN : u; d[i] = isNaN(a) && isNaN(z) ? NaN : (isNaN(a) ? 0 : a) + (isNaN(z) ? 0 : z); }
      const c = flowCum(d), out: Out = [c]; out.segs = divergences(b, c, lbl, lbr, rmin, rmax, hid >= 1); return out;
    },
    valueText: (k, i, v) => flowMoney(v[k]?.[i] ?? NaN),
  },
  {
    id: 'liq_bars', name: 'Liquidations (live)', short: 'Liquidations', desc: 'Forced closes on futures, live: green columns = shorts wiped out (pushes price up), red = longs wiped out (pushes price down)', pane: true,
    inputs: [], lines: ['Shorts liquidated', 'Longs liquidated'], colors: ['#089981', '#f23645'], cols: [0, 1],
    calc(b) {
      const n = b.length, sh = new Float64Array(n).fill(NaN), lo = new Float64Array(n).fill(NaN);
      const tf = psParseTf(state.tf); if (!tf || isDex(state.symbol) || !n) return [sh, lo];
      liqs.follow(nameOf(state.symbol));
      const idx = new Map<number, number>(); b.forEach((x, i) => idx.set(x.t, i));
      for (const e of liqs.events) { const i = idx.get(psBucket(tf, e.t)); if (i === undefined) continue; if (e.long) lo[i] = (isNaN(lo[i]) ? 0 : lo[i]) - e.usd; else sh[i] = (isNaN(sh[i]) ? 0 : sh[i]) + e.usd; }
      return [sh, lo];
    },
    valueText: (k, i, v) => { const x = v[k]?.[i]; return x === undefined || isNaN(x) ? '' : flowMoney(Math.abs(x)).replace('+', ''); },
  },
  {
    id: 'liq_bub', name: 'Liquidation bubbles (live)', short: 'Liq', desc: 'Each forced close on futures as a bubble at its price — the bigger the bubble, the bigger the liquidation', pane: false, hideInputs: true,
    inputs: [{ k: 'min', label: 'Smallest shown ($)', def: 10000, min: 0, max: 10000000, step: 1000 }], lines: ['Shorts liquidated', 'Longs liquidated'], colors: ['#089981', '#f23645'],
    calc() { if (!isDex(state.symbol)) liqs.follow(nameOf(state.symbol)); return []; },
    paint(ctx, ch, col, [min]) {
      const pw = ch.plotWidth; ctx.font = '9px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const e of liqs.events) {
        if (e.usd < min) continue;
        const x = ch.indexToX(Math.floor(ch.timeToIndex(e.t))); if (x < -40 || x > pw + 40) continue;
        const y = ch.py(e.p), r = Math.max(3, Math.min(28, 3 + Math.sqrt(e.usd / 1e4) * 2.2)), c = e.long ? col[1] : col[0];
        ctx.fillStyle = hexA(c, 0.35); ctx.strokeStyle = c; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        if (r >= 16) { ctx.fillStyle = '#fff'; ctx.fillText(flowMoney(e.usd).replace('+', '').replace('$', ''), x, y); }
      }
    },
  },
  {
    id: 'fng', name: 'Fear & Greed Index', short: 'Fear & Greed', desc: 'Crypto market mood each day, 0–100: below 25 extreme fear (often near bottoms), above 75 extreme greed (often near tops)', pane: true,
    inputs: [], lines: ['Fear & Greed'], colors: ['#f7931a'], fixed: [0, 100], levels: [25, 50, 75], decimals: 0,
    calc(b) { return [fng.values(b)]; },
    valueText: (k, i, v) => { const x = v[k]?.[i]; if (x === undefined || isNaN(x)) return '—'; return Math.round(x) + ' · ' + (x < 25 ? 'Extreme fear' : x < 45 ? 'Fear' : x <= 55 ? 'Neutral' : x <= 75 ? 'Greed' : 'Extreme greed'); },
  },
];
for (const d of FLOW_DEFS) { DEFS.push(d); DEF[d.id] = d; }

// ================= Pivra Script: the user's own indicators =================
interface PSRule { a: string; an: number; op: string; b: string; bn: number; act: string }
interface PSModel { lines: { k: string; n: number; c: string; tf?: string }[]; rules: PSRule[] }
interface Script { id: string; name: string; code: string; pane: boolean; model?: PSModel; custom?: boolean }
let scripts: Script[] = store.get<Script[]>('pscripts', []);
const psProgs = new Map<string, PSProgram>();
/** what a script needs to know about the chart: its timeframe, for "on 1D" */
const psOpts = (inp?: number[]): PSRunOpts => ({ inp, flow: (b, tf) => flowNow(b, tf) ?? { spot: new Float64Array(b.length).fill(NaN), fut: new Float64Array(b.length).fill(NaN) }, tf: state.tf, tfMs: s => psParseTf(s)?.ms ?? null, bucket: (s, t) => { const tf = psParseTf(s); return tf ? psBucket(tf, t) : t; } });
function psDef(sc: Script): Def | null {
  let prog: PSProgram; try { prog = compile(sc.code); } catch { return null; }
  psProgs.set(sc.id, prog);
  const hist = sc.pane ? prog.stmts.filter(s => s.k === 'line' || s.k === 'bars').findIndex(s => s.k === 'bars') : -1;
  return {
    id: 'ps_' + sc.id, name: sc.name, short: sc.name, desc: 'My indicator', pane: sc.pane, inputs: prog.inputs.map(d => ({ k: d.name, label: d.label, def: d.def, min: d.min, max: d.max, step: d.step })), lines: prog.plotNames, colors: prog.plotColors,
    levels: sc.pane && prog.levels.length ? prog.levels : undefined, hist: hist >= 0 ? hist : undefined, decimals: 2,
    calc(b: Bar[], p: number[]) {
      try {
        const o = run(prog, b, psOpts(p)), arr = o.plots.map(p => p.v) as Out;
        arr.mks = o.marks.map(m => ({ i: m.i, v: m.buy ? b[m.i].l : b[m.i].h, up: m.buy, col: m.color, text: m.text, pos: m.buy ? 'below' as const : 'above' as const }));
        if (o.candles.size) arr.cc = o.candles;
        if (!sc.pane && o.levels.length) arr.lns = o.levels.map(l => ({ i1: 0, v1: l.v, i2: b.length + 400, v2: l.v, col: l.color, w: 1 }));
        return arr;
      } catch { return []; }
    },
  };
}
function psRegister(sc: Script) { const d = psDef(sc); if (d) DEF[d.id] = d; else delete DEF['ps_' + sc.id]; return !!d; }
for (const sc of scripts) psRegister(sc);

// ================= indicators =================
const inds = new Indicators(chart, store.get<Inst[]>('inds', []));
(window as any).__inds = inds;
const IND_COLS = ['#7b6cff', '#ff9800', '#f23645', '#089981', '#7e57c2', '#00bcd4', '#e91e63', '#ffeb3b', '#9598a1', '#ffffff'];
const eyeSvg = '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 14s4-7.5 11-7.5S25 14 25 14s-4 7.5-11 7.5S3 14 3 14z"/><circle cx="14" cy="14" r="3.6"/></svg>';
const eyeOffSvg = '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 14s4-7.5 11-7.5S25 14 25 14s-4 7.5-11 7.5S3 14 3 14z"/><path d="M5 23 23 5"/></svg>';
const gearSvg = '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="14" cy="14" r="3.5"/><path d="M14 4v3M14 21v3M4 14h3M21 14h3M6.9 6.9l2.1 2.1M19 19l2.1 2.1M6.9 21.1 9 19M19 9l2.1-2.1"/></svg>';
let indCi = -1;
function indLegend(i = indCi) {
  indCi = i;
  const rows = inds.list.filter(x => !DEF[x.id].pane);
  $('lgInd').innerHTML = rows.map(x => `<button class="lgi${x.hide ? ' off' : ''}" data-u="${x.u}"><span>${esc(inds.label(x))}</span><i class="lgx" data-rmu="${x.u}" aria-label="Remove">${svgX}</i>${x.hide ? '' : inds.valuesAt(x, i < 0 ? chart.bars.length - 1 : i).map(a => `<b style="color:${a.c}">${a.t}</b>`).join('')}</button>`).join('');
}
flow.onUpdate = () => inds.recalc(id => id === 'cvd_sf' || id === 'delta_sf' || id === 'cvd_ex' || id === 'cvd_div' || id.startsWith('ps_'));
liqs.onUpdate = () => inds.recalc(id => id === 'liq_bars' || id === 'liq_bub');
fng.onUpdate = () => inds.recalc(id => id === 'fng');
inds.onChange = () => { if (!inds.list.some(x => x.id === 'cvd_ex')) flow.stopLive(); if (!inds.list.some(x => x.id === 'liq_bars' || x.id === 'liq_bub')) liqs.stop(); store.set('inds', inds.list); indLegend(); if ($('indS').classList.contains('open')) renderInds(); };
function renderInds() {
  const q = ($('indQ') as HTMLInputElement).value.trim().toLowerCase();
  const on = inds.list.length && !q ? `<div class="ish">On chart</div>` + inds.list.map(x => `<div class="ion${x.hide ? ' off' : ''}"><span><i class="dotc" style="background:${x.col[DEF[x.id].hist === 0 ? 1 : 0]}"></i>${esc(inds.label(x))}</span><button data-hide="${x.u}" aria-label="Show or hide">${x.hide ? eyeOffSvg : eyeSvg}</button><button data-edit="${x.u}" aria-label="Settings">${gearSvg}</button><button data-rm="${x.u}" aria-label="Remove">${svgX}</button></div>`).join('') : '';
  const defs = DEFS.filter(d => !q || (d.name + ' ' + d.short + ' ' + d.desc).toLowerCase().includes(q));
  const mine = scripts.filter(s => !q || s.name.toLowerCase().includes(q) && DEF['ps_' + s.id]);
  const penSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>';
  const my = `<div class="ish">My indicators</div>` + (q ? '' : `<button class="irow new" data-psnew="1"><span><b>+ New indicator</b><small>Build your own with Pivra Script — no coding needed</small></span></button>`)
    + mine.map(s => `<div class="irow" data-add="ps_${s.id}" role="button" tabindex="0"><span><b>${esc(s.name)}</b><small>${DEF['ps_' + s.id] ? 'Tap to add' : 'Has an error — tap ✎ to fix'}</small></span><i class="tag">${s.pane ? 'Window' : 'On price'}</i><button class="pse" data-psedit="${s.id}" aria-label="Edit ${esc(s.name)}">${penSvg}</button></div>`).join('');
  $('indRes').innerHTML = on + (q && !mine.length ? '' : my) + `<div class="ish">${q ? 'Results' : 'Add indicator'}</div>` + (defs.length ? defs.map(d => `<button class="irow" data-add="${d.id}"><span><b>${esc(d.name)}</b><small>${esc(d.desc)}</small></span><i class="tag">${d.pane ? 'Window' : 'On price'}</i></button>`).join('') : '<div class="empty">Nothing found</div>');
}
let editU = '';
function openIndEdit(u: string) {
  const x = inds.list.find(i => i.u === u); if (!x) return; editU = u;
  const d = DEF[x.id]; $('indETitle').textContent = d.name;
  const fields = d.inputs.map((inp, k) => `<div class="ifield"><span>${esc(inp.label)}</span><div class="istep"><button data-st="${k}" data-d="-1">−</button><input inputmode="decimal" data-in="${k}" value="${x.inp[k]}"><button data-st="${k}" data-d="1">+</button></div></div>`).join('');
  const cols = d.lines.map((ln, k) => `<div class="ifield"><span>${esc(ln)}</span><div class="icols">${IND_COLS.map(c => `<button data-cl="${k}" data-c="${c}" class="${x.col[k].toLowerCase() === c ? 'on' : ''}" style="background:${c}"></button>`).join('')}</div></div>`).join('');
  $('indEBody').innerHTML = fields + cols + `<div class="iacts">${x.id.startsWith('ps_') ? `${(inds.values(x) as Out).mks?.length ? '<button id="indTest">Test</button>' : ''}<button id="indPsEdit">Edit</button>` : '<button id="indReset">Defaults</button>'}<button id="indRm" class="dn">Remove</button></div>`;
  openSheet('indE');
}
function setInput(k: number, raw: number) {
  const x = inds.list.find(i => i.u === editU); if (!x) return; const inp = DEF[x.id].inputs[k];
  const v = Math.min(inp.max, Math.max(inp.min, Math.round(raw / inp.step) * inp.step)); const inpArr = [...x.inp]; inpArr[k] = +v.toFixed(4);
  inds.update(editU, { inp: inpArr }); const el = $('indEBody').querySelector<HTMLInputElement>(`[data-in="${k}"]`); if (el && document.activeElement !== el) el.value = String(inpArr[k]);
}
// ---- ⋯ on the chart bar: everything that is not symbol, timeframe or drawing ----
function closeCMenu() { $('cMenu').classList.remove('open'); }
// ---- Compare symbol (TradingView-style): other coins drawn on the price chart, all starting from the first candle on screen ----
var cmpAdding = false;
const CMP_COL = ['#f7931a', '#7b6cff', '#e91e63', '#00bcd4', '#9c27b0'];
interface Cmp { k: string; col: string; byT: Map<number, number>; tf: string; busy: boolean; minT: number; done: boolean }
const cmps: Cmp[] = store.get<string[]>('cmp', []).map((k, i) => ({ k, col: CMP_COL[i % CMP_COL.length], byT: new Map(), tf: '', busy: false, minT: Infinity, done: false }));
const cmpSave = () => store.set('cmp', cmps.map(c => c.k));
async function cmpLoad(c: Cmp, force = false) {
  if (c.busy || (!force && c.tf === state.tf && c.byT.size)) return;
  c.busy = true; const tf = state.tf;
  try {
    const { src, sym } = parseSym(c.k), bars = await loadBars(src, sym, tf);
    if (tf !== state.tf) return;
    c.byT = new Map(bars.map(b => [b.t, b.c])); c.tf = tf; c.minT = bars.length ? bars[0].t : Infinity; c.done = !bars.length;
    // go back as far as the chart itself goes, so both lines start at the same candle
    const need = chart.bars[0]?.t ?? Infinity;
    for (let n = 0; n < 12 && !c.done && c.minT > need; n++) {
      const more = await loadBars(src, sym, tf, c.minT - 1).catch(() => [] as Bar[]); if (tf !== state.tf) return;
      const older = more.filter(b => b.t < c.minT);
      if (!older.length) { c.done = true; break; }
      for (const b of older) c.byT.set(b.t, b.c); c.minT = older[0].t;
    }
    chart.invalidate(); paintCmp();
  } catch { if (!c.byT.size) toast(`Could not load ${nameOf(c.k)} on ${tfLabel(tf)}`); }
  finally { c.busy = false; }
}
const cmpAll = (force = false) => { for (const c of cmps) void cmpLoad(c, force); };
/** the chart was scrolled further back than a compared coin's history: fetch more of it */
async function cmpMore(c: Cmp) {
  if (c.busy || c.done || c.tf !== state.tf) return;
  c.busy = true; const tf = state.tf;
  try {
    const { src, sym } = parseSym(c.k), need = chart.bars[0]?.t ?? Infinity;
    for (let n = 0; n < 12 && c.minT > need; n++) {
      const more = await loadBars(src, sym, tf, c.minT - 1).catch(() => [] as Bar[]); if (tf !== state.tf) return;
      const older = more.filter(b => b.t < c.minT);
      if (!older.length) { c.done = true; break; }
      for (const b of older) c.byT.set(b.t, b.c); c.minT = older[0].t;
    }
    chart.invalidate();
  } finally { c.busy = false; }
}
function addCmp(k: string) {
  if (k === state.symbol) { toast('That is the symbol on the chart'); return; }
  if (cmps.some(c => c.k === k)) return;
  const used = new Set(cmps.map(c => c.col));
  const c: Cmp = { k, col: CMP_COL.find(x => !used.has(x)) ?? CMP_COL[cmps.length % CMP_COL.length], byT: new Map(), tf: '', busy: false, minT: Infinity, done: false };
  cmps.push(c); cmpSave(); paintCmp(); void cmpLoad(c);
}
function rmCmp(k: string) { const i = cmps.findIndex(c => c.k === k); if (i < 0) return; cmps.splice(i, 1); cmpSave(); paintCmp(); chart.invalidate(); }
/** the compared coin rescaled so it starts at the same point as the chart's first candle on screen */
function cmpSeries(c: Cmp, from: number, to: number): { i: number; v: number }[] {
  // the coin that is on the chart itself is not drawn again
  if (c.k === state.symbol) return [];
  const b = chart.bars; let base = -1;
  for (let i = from; i <= to; i++) { if (b[i] && c.byT.has(b[i].t)) { base = i; break; } }
  if (base < 0) return [];
  const k = b[base].c / c.byT.get(b[base].t)!, out: { i: number; v: number }[] = [];
  for (let i = base; i <= to; i++) { const x = b[i] && c.byT.get(b[i].t); if (x !== undefined && x !== 0) out.push({ i, v: x * k }); }
  return out;
}
const cmpView = () => { const pw = chart.plotWidth; return [Math.max(0, Math.floor(chart.xToIndex(0))), Math.min(chart.bars.length - 1, Math.ceil(chart.xToIndex(pw)))] as const; };
chart.rangeHooks.push((from, to) => {
  let lo = Infinity, hi = -Infinity;
  for (const c of cmps) for (const p of cmpSeries(c, from, to)) { if (p.v < lo) lo = p.v; if (p.v > hi) hi = p.v; }
  return isFinite(lo) ? [lo, hi] : null;
});
chart.mains.push(ctx => {
  if (!cmps.length || !chart.bars.length) return;
  const [from, to] = cmpView();
  ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
  for (const c of cmps) {
    if (chart.bars[from] && chart.bars[from].t < c.minT && !c.done && c.byT.size) void cmpMore(c);
    const s = cmpSeries(c, from, to); if (s.length < 2) continue;
    ctx.strokeStyle = c.col; ctx.beginPath();
    s.forEach((p, n) => { const x = chart.indexToX(p.i), y = chart.py(p.v); if (n) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.stroke();
  }
  paintCmp();
});
/** legend rows: each compared coin with its change since the first candle on screen, next to the chart's own */
let cmpSig = '';
function paintCmp() {
  const el = $('lgCmp');
  if (!cmps.length) { if (cmpSig) { cmpSig = ''; el.innerHTML = ''; } return; }
  const [from, to] = chart.bars.length ? cmpView() : [0, -1];
  const pct = (a: number, z: number) => { const p = (z / a - 1) * 100; return `${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(2)}%`; };
  const b = chart.bars, rows: string[] = [];
  // every change is measured from the same candle: the first one on screen that all compared coins have
  const series = cmps.map(c => c.k === state.symbol ? [] : cmpSeries(c, from, to));
  const start = Math.max(from, ...series.filter(s => s.length).map(s => s[0].i));
  for (const [n, c] of cmps.entries()) {
    if (c.k === state.symbol) continue;
    const s = series[n].filter(p => p.i >= start);
    const txt = s.length > 1 ? pct(s[0].v, s[s.length - 1].v) : '';
    rows.push(`<span class="cmpi" style="--c:${c.col}"><i></i><b>${esc(nameOf(c.k))}</b>${txt ? `<em>${txt}</em>` : ''}<button data-cmprm="${esc(c.k)}" aria-label="Remove ${esc(nameOf(c.k))}">${svgX}</button></span>`);
  }
  const mine = b[start] && b[to] && to > start ? `<span class="cmpi me"><b>${esc(nameOf(state.symbol))}</b><em>${pct(b[start].c, b[to].c)}</em></span>` : '';
  const html = mine + rows.join('');
  if (html !== cmpSig) { cmpSig = html; el.innerHTML = html; }
}
$('lgCmp').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cmprm]'); if (b) { e.stopPropagation(); rmCmp(b.dataset.cmprm!); } });
setInterval(() => { if (cmps.length && document.visibilityState === 'visible' && !homeOpen()) cmpAll(true); }, 30000);

$('moreBtn').addEventListener('click', e => {
  e.stopPropagation(); const m = $('cMenu');
  if (m.classList.contains('open')) { closeCMenu(); return; }
  const inWl = wlCur().items.includes(state.symbol);
  const it = (id: string, ic: string, label: string) => `<button class="hmi" data-cm="${id}">${ic}<span class="grow">${label}</span></button>`;
  m.innerHTML = it('share', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>', 'Share chart image')
    + it('star', MI.wl, inWl ? 'Remove from ' + esc(wlCur().name) : 'Add to ' + esc(wlCur().name))
    + `<div class="hmsep"></div>` + it('cmp', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l5-6 4 3 8-9"/><path d="M3 20l6-4 4 2 8-6" opacity=".5"/></svg>', 'Compare symbol') + it('goto', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>', 'Go to date')
    + it('set', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/></svg>', 'Chart settings');
  m.style.bottom = (($('moreBtn').closest('.top') as HTMLElement)?.offsetHeight ?? 72) + 8 + 'px';
  m.classList.add('open');
});
$('cMenu').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cm]'); if (!b) return; e.stopPropagation(); closeCMenu();
  const c = b.dataset.cm;
  if (c === 'share') { void shareChart(toast); return; }
  if (c === 'ind') $('indBtn').click(); else if (c === 'eye') $('eyeBtn').click(); else if (c === 'star') $('lgStar').click();
  else if (c === 'set') $('setBtn').click();
  else if (c === 'cmp') { if (cmps.length >= 5) toast('Up to 5 symbols at once'); else { cmpAdding = true; openSheet('srch'); } }
  else if (c === 'goto') { const inp = $('gotoDate') as HTMLInputElement; try { (inp as any).showPicker(); } catch { inp.click(); } }
});
document.addEventListener('pointerdown', e => { if (!(e.target as HTMLElement).closest('#cMenu, #moreBtn')) closeCMenu(); }, true);
$('indBtn2').addEventListener('click', e => { e.stopPropagation(); $('indBtn').click(); });
$('eyeBtn2').addEventListener('click', e => { e.stopPropagation(); $('eyeBtn').click(); });
// the bar's eye shows when Market Eye is on, like the old button in the legend
new MutationObserver(() => $('eyeBtn2').classList.toggle('on', $('eyeBtn').classList.contains('on'))).observe($('eyeBtn'), { attributes: true, attributeFilter: ['class'] });
$('indBtn').addEventListener('click', e => { e.stopPropagation(); ($('indQ') as HTMLInputElement).value = ''; renderInds(); openSheet('indS'); });
$('indClose').addEventListener('click', () => closeSheets());
$('indEClose').addEventListener('click', () => closeSheets());
$('indQ').addEventListener('input', renderInds);
$('indRes').addEventListener('click', e => {
  const el = e.target as HTMLElement;
  if (el.closest('[data-psnew]')) { psOpen(null); return; }
  const pe = el.closest<HTMLElement>('[data-psedit]'); if (pe) { psOpen(scripts.find(s => s.id === pe.dataset.psedit) ?? null); return; }
  const a = el.closest<HTMLElement>('[data-add]'); if (a) { const d = DEF[a.dataset.add!]; if (!d) { psOpen(scripts.find(s => 'ps_' + s.id === a.dataset.add) ?? null); return; } inds.add(d.id); closeSheets(); toast(`${d.short} added`); return; }
  const h = el.closest<HTMLElement>('[data-hide]'); if (h) { const x = inds.list.find(i => i.u === h.dataset.hide); if (x) inds.update(x.u, { hide: !x.hide }); return; }
  const ed = el.closest<HTMLElement>('[data-edit]'); if (ed) { openIndEdit(ed.dataset.edit!); return; }
  const rm = el.closest<HTMLElement>('[data-rm]'); if (rm) inds.remove(rm.dataset.rm!);
});
$('lgInd').addEventListener('click', e => { const r = (e.target as HTMLElement).closest<HTMLElement>('[data-rmu]'); if (r) { e.stopPropagation(); inds.remove(r.dataset.rmu!); return; } const b = (e.target as HTMLElement).closest<HTMLElement>('[data-u]'); if (b) { e.stopPropagation(); openIndEdit(b.dataset.u!); } });
$('indEBody').addEventListener('click', e => {
  const el = e.target as HTMLElement, x = inds.list.find(i => i.u === editU); if (!x) return;
  const st = el.closest<HTMLElement>('[data-st]'); if (st) { const k = +st.dataset.st!; setInput(k, x.inp[k] + +st.dataset.d! * DEF[x.id].inputs[k].step); return; }
  const cl = el.closest<HTMLElement>('[data-cl]'); if (cl) { const col = [...x.col]; col[+cl.dataset.cl!] = cl.dataset.c!; inds.update(x.u, { col }); openIndEdit(x.u); return; }
  if (el.id === 'indReset') { const d = DEF[x.id]; inds.update(x.u, { inp: d.inputs.map(i => i.def), col: [...d.colors] }); openIndEdit(x.u); return; }
  if (el.id === 'indRm') { inds.remove(x.u); closeSheets(); }
  if (el.id === 'indPsEdit') psOpen(scripts.find(s => 'ps_' + s.id === x.id) ?? null);
  if (el.id === 'indTest') btOpen(inds.label(x), ((inds.values(x) as Out).mks ?? []).map(m => ({ i: m.i, buy: m.up })));
});
$('indEBody').addEventListener('change', e => { const el = e.target as HTMLInputElement; if (el.dataset.in != null && el.value.trim() !== '' && isFinite(+el.value)) setInput(+el.dataset.in, +el.value); });

// ---- the editor: Build (pick from lists) or Code (write Pivra Script) ----
const PS_LINE_K: [string, string][] = [['EMA', 'EMA'], ['SMA', 'SMA'], ['VWAP', 'VWAP'], ['BB_UPPER', 'BB upper'], ['BB_LOWER', 'BB lower'], ['close', 'Price']];
const PS_OPER: [string, string][] = [['close', 'Price'], ['EMA', 'EMA'], ['SMA', 'SMA'], ['RSI', 'RSI'], ['VWAP', 'VWAP'], ['num', 'Number']];
const PS_OPS: [string, string][] = [['xup', 'crosses above'], ['xdn', 'crosses below'], ['gt', 'is above'], ['lt', 'is below']];
const PS_ACTS: [string, string][] = [['buy', 'Buy mark'], ['sell', 'Sell mark'], ['green', 'Green candles'], ['red', 'Red candles']];
const PS_TFS: [string, string][] = [['', 'Chart TF'], ['4H', '4H'], ['1D', '1D'], ['1W', '1W']];
const PS_LCOLS = ['blue', 'orange', 'purple', 'teal', 'pink', 'green', 'red', 'yellow'];
const psDefModel = (): PSModel => ({ lines: [{ k: 'EMA', n: 20, c: 'blue' }, { k: 'EMA', n: 50, c: 'orange' }], rules: [{ a: 'EMA', an: 20, op: 'xup', b: 'EMA', bn: 50, act: 'buy' }, { a: 'EMA', an: 20, op: 'xdn', b: 'EMA', bn: 50, act: 'sell' }] });
const psNeedsN = (k: string) => ['EMA', 'SMA', 'RSI', 'BB_UPPER', 'BB_LOWER', 'num'].includes(k);
function psOperand(k: string, n: number) { return k === 'close' ? 'close' : k === 'num' ? String(n) : k === 'VWAP' ? 'VWAP()' : k.startsWith('BB_') ? `${k}(${n}, 2)` : `${k}(${n})`; }
function psGen(m: PSModel) {
  const L = m.lines.map(l => `line ${psOperand(l.k, l.n)}${l.tf ? ' on ' + l.tf : ''} color ${l.c}`);
  const R = m.rules.map(r => `when ${psOperand(r.a, r.an)} ${r.op === 'xup' ? 'crosses above' : r.op === 'xdn' ? 'crosses below' : r.op === 'gt' ? '>' : '<'} ${psOperand(r.b, r.bn)}:\n    ${r.act === 'buy' ? 'mark buy' : r.act === 'sell' ? 'mark sell' : 'color candles ' + r.act}`);
  return `# Built with Pivra Build\n${L.join('\n')}${L.length && R.length ? '\n\n' : ''}${R.join('\n')}\n`;
}
let psCur: Script | null = null, psModel: PSModel = psDefModel(), psCustom = false, psView: 'build' | 'code' = 'build';
function psOpen(sc: Script | null) {
  psCur = sc; psModel = sc?.model ? JSON.parse(JSON.stringify(sc.model)) : psDefModel(); psCustom = sc ? !!sc.custom || !sc.model : false;
  ($('psName') as HTMLInputElement).value = sc?.name ?? 'My indicator';
  ($('psCode') as HTMLInputElement).value = sc?.code ?? psGen(psModel);
  $('psFoot').hidden = !sc;
  openSheet('psS'); psSetView(psCustom ? 'code' : 'build'); psCheck();
}
function psSetView(v: 'build' | 'code') {
  psView = v; $('psS').dataset.v = v;
  for (const b of document.querySelectorAll<HTMLElement>('#psTabs [data-v]')) b.classList.toggle('on', b.dataset.v === v);
  requestAnimationFrame(() => { const b = document.querySelector<HTMLElement>(`#psTabs [data-v="${v}"]`), ul = document.querySelector<HTMLElement>('#psTabs .stab-ul'); if (b && ul) { ul.style.left = b.offsetLeft + 'px'; ul.style.width = b.offsetWidth + 'px'; } });
  if (v === 'build') psRenderBuild();
}
function psSel(opts: [string, string][], v: string, data: string) { return `<select ${data}>${opts.map(([k, n]) => `<option value="${k}"${k === v ? ' selected' : ''}>${n}</option>`).join('')}</select>`; }
function psRenderBuild() {
  const x = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>`, plus = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
  if (psCustom) { $('psBuild').innerHTML = `<div class="psnote">This indicator was written as code, so it can't be shown as lists. Keep editing it in Code.<button id="psRestart">Start over with lists (replaces the code)</button></div>`; return; }
  const n = (v: number, d: string) => `<input inputmode="numeric" value="${v}" ${d}>`;
  const lines = psModel.lines.map((l, i) => `<div class="psrow"><span class="w">Line</span>${psSel(PS_LINE_K, l.k, `data-lk="${i}"`)}${psNeedsN(l.k) ? n(l.n, `data-ln="${i}"`) : ''}${l.k === 'close' ? '' : psSel(PS_TFS, l.tf ?? '', `data-ltf="${i}"`)}${psSel(PS_LCOLS.map(c => [c, '● ' + c[0].toUpperCase() + c.slice(1)]), l.c, `data-lc="${i}" style="color:${PS_COLORS[l.c]}"`)}<button class="rm" data-lrm="${i}" aria-label="Remove line">${x}</button></div>`).join('');
  const rules = psModel.rules.map((r, i) => `<div class="psrow"><span class="w">When</span>${psSel(PS_OPER.filter(o => o[0] !== 'num'), r.a, `data-ra="${i}"`)}${psNeedsN(r.a) ? n(r.an, `data-ran="${i}"`) : ''}${psSel(PS_OPS, r.op, `data-rop="${i}"`)}${psSel(PS_OPER, r.b, `data-rb="${i}"`)}${psNeedsN(r.b) ? n(r.bn, `data-rbn="${i}"`) : ''}<span class="arr">→</span>${psSel(PS_ACTS, r.act, `data-ract="${i}"`)}<button class="rm" data-rrm="${i}" aria-label="Remove signal">${x}</button></div>`).join('');
  $('psBuild').innerHTML = `<div class="psh">Lines on the chart</div>${lines}<button class="psadd" data-ladd="1">${plus}Add line</button><div class="psh">Signals</div>${rules}<button class="psadd" data-radd="1">${plus}Add signal</button>`;
}
function psFromBuild() { ($('psCode') as HTMLInputElement).value = psGen(psModel); psCheck(); }
let psCheckT = 0, psLastMarks: { i: number; buy: boolean }[] = [];
/** compile as the user types and show the first problem with its line, or a ready note */
function psCheck(): boolean {
  const code = ($('psCode') as HTMLInputElement).value, m = $('psMsg');
  try {
    const p = compile(code); const o = run(p, chart.bars, psOpts());
    const pane = guessPane(p, o, chart.bars);
    $('psTest').hidden = !(o.marks.some(k => k.buy) && o.marks.some(k => !k.buy)); psLastMarks = o.marks.map(k => ({ i: k.i, buy: k.buy }));
    m.className = 'psmsg'; m.textContent = `✓ Ready · ${o.plots.length} line${o.plots.length === 1 ? '' : 's'}${o.marks.length ? ` · ${o.marks.length} signal${o.marks.length === 1 ? '' : 's'} on this chart` : ''} · ${pane ? 'own window' : 'on the price'}`;
    return true;
  } catch (e) { $('psTest').hidden = true; m.className = 'psmsg err'; m.textContent = e instanceof PSError ? `Line ${e.line}: ${e.message}` : 'Something went wrong with this code.'; return false; }
}
$('psTabs').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-v]'); if (b) psSetView(b.dataset.v as 'build'); });
$('psCancel').addEventListener('click', () => { closeSheets(); renderInds(); openSheet('indS'); });
$('psCode').addEventListener('input', () => { psCustom = true; clearTimeout(psCheckT); psCheckT = window.setTimeout(psCheck, 250); });
$('psCode').addEventListener('keydown', e => {
  const t = e.target as HTMLTextAreaElement;
  if (e.key === 'Tab') { e.preventDefault(); t.setRangeText('    ', t.selectionStart, t.selectionEnd, 'end'); t.dispatchEvent(new Event('input')); }
  if (e.key === 'Enter') { const st = t.value.lastIndexOf('\n', t.selectionStart - 1) + 1, ln = t.value.slice(st, t.selectionStart), ind = /^\s*/.exec(ln)![0] + (/:\s*$/.test(ln) ? '    ' : ''); e.preventDefault(); t.setRangeText('\n' + ind, t.selectionStart, t.selectionEnd, 'end'); t.dispatchEvent(new Event('input')); }
});
// quick keys above the phone keyboard
const PS_KEYS = ['when ', ':', 'crosses above ', 'crosses below ', 'and ', 'or ', 'line ', 'mark buy', 'mark sell', 'color ', 'close', 'EMA(', 'SMA(', 'RSI(', ')', '(', ',', '>', '<', '=', 'input ', ' on 1D', '    '];
$('psKeys').innerHTML = PS_KEYS.map(k => `<button data-k="${esc(k)}">${k === '    ' ? 'tab' : esc(k.trim())}</button>`).join('');
$('psKeys').addEventListener('pointerdown', e => e.preventDefault());
$('psKeys').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-k]'); if (!b) return;
  const t = $('psCode') as HTMLTextAreaElement; t.focus(); t.setRangeText(b.dataset.k!, t.selectionStart, t.selectionEnd, 'end'); t.dispatchEvent(new Event('input'));
});
$('psBuild').addEventListener('click', e => {
  const el = e.target as HTMLElement;
  if (el.closest('#psRestart')) { psCustom = false; psModel = psDefModel(); psRenderBuild(); psFromBuild(); return; }
  const lr = el.closest<HTMLElement>('[data-lrm]'); if (lr) { psModel.lines.splice(+lr.dataset.lrm!, 1); psRenderBuild(); psFromBuild(); return; }
  const rr = el.closest<HTMLElement>('[data-rrm]'); if (rr) { psModel.rules.splice(+rr.dataset.rrm!, 1); psRenderBuild(); psFromBuild(); return; }
  if (el.closest('[data-ladd]')) { psModel.lines.push({ k: 'EMA', n: 100, c: PS_LCOLS[psModel.lines.length % PS_LCOLS.length] }); psRenderBuild(); psFromBuild(); return; }
  if (el.closest('[data-radd]')) { psModel.rules.push({ a: 'RSI', an: 14, op: 'lt', b: 'num', bn: 30, act: 'buy' }); psRenderBuild(); psFromBuild(); }
});
$('psBuild').addEventListener('change', e => {
  const el = e.target as HTMLInputElement, d = el.dataset, v = el.value, num = (x: string) => Math.max(1, Math.min(500, Math.round(+x) || 1));
  if (d.lk) psModel.lines[+d.lk].k = v; else if (d.ltf) psModel.lines[+d.ltf].tf = v || undefined; else if (d.ln) psModel.lines[+d.ln].n = num(v); else if (d.lc) psModel.lines[+d.lc].c = v;
  else if (d.ra) psModel.rules[+d.ra].a = v; else if (d.ran) psModel.rules[+d.ran].an = num(v); else if (d.rop) psModel.rules[+d.rop].op = v;
  else if (d.rb) { const r = psModel.rules[+d.rb]; r.b = v; if (v === 'num' && r.a === 'RSI') r.bn = 30; } else if (d.rbn) psModel.rules[+d.rbn].bn = Math.round(+v) || 0; else if (d.ract) psModel.rules[+d.ract].act = v;
  psRenderBuild(); psFromBuild();
});
$('psSave').addEventListener('click', () => {
  if (!psCheck()) { psSetView('code'); toast('Fix the line shown in red first'); return; }
  const code = ($('psCode') as HTMLInputElement).value, name = ($('psName') as HTMLInputElement).value.trim() || 'My indicator';
  const prog = compile(code), pane = guessPane(prog, run(prog, chart.bars, psOpts()), chart.bars);
  const isNew = !psCur, sc: Script = psCur ?? { id: Date.now().toString(36), name, code, pane };
  Object.assign(sc, { name, code, pane, model: psCustom ? undefined : JSON.parse(JSON.stringify(psModel)), custom: psCustom });
  if (isNew) scripts.push(sc);
  store.set('pscripts', scripts); psRegister(sc);
  if (isNew || !inds.list.some(x => x.id === 'ps_' + sc.id)) inds.add('ps_' + sc.id); else inds.refresh('ps_' + sc.id);
  closeSheets(); toast(isNew ? `${name} added` : `${name} updated`);
});
$('psDel').addEventListener('click', () => {
  if (!psCur || !confirm(`Delete "${psCur.name}"? This can't be undone.`)) return;
  const id = 'ps_' + psCur.id; scripts = scripts.filter(s => s !== psCur); store.set('pscripts', scripts);
  for (const x of inds.list.filter(x => x.id === id)) inds.remove(x.u);
  delete DEF[id]; closeSheets(); renderInds(); openSheet('indS'); toast('Indicator deleted');
});

// ---- backtest: how the buy / sell marks would have done on the loaded candles ----
let btRes: BTResult | null = null, btKey = '', btShow = true, btFromEditor = false;
const btPct = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(2) + '%';
const btCls = (v: number) => v > 0 ? 'up' : v < 0 ? 'dn' : '';
function btDate(t: number) { const daily = /[dwM]$/.test(state.tf); return new Date(t).toLocaleString('en-GB', daily ? { day: 'numeric', month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
function btOpen(name: string, marks: { i: number; buy: boolean }[], fromEditor = false) {
  btFromEditor = fromEditor;
  btRes = backtest(chart.bars, marks); btKey = state.symbol + '|' + state.tf; btShow = true; chart.invalidate();
  $('btTitle').textContent = 'Backtest · ' + name; btRender(); openSheet('btS');
}
function btRender() {
  const r = btRes; if (!r) return;
  const n = r.trades.length, closed = r.trades.filter(t => !t.open).length;
  const eq = r.equity, lo = Math.min(...eq), hi = Math.max(...eq), W = 300, H = 90;
  const path = eq.map((v, i) => `${i ? 'L' : 'M'}${(i / Math.max(1, eq.length - 1) * W).toFixed(1)} ${(H - 4 - (v - lo) / (hi - lo || 1) * (H - 8)).toFixed(1)}`).join('');
  const col = r.ret >= 0 ? '#0a9f77' : '#e5384c', y1 = (H - 4 - (1 - lo) / (hi - lo || 1) * (H - 8)).toFixed(1);
  const sym = esc(state.symbol), tf = tfLabel(state.tf);
  $('btBody').innerHTML = n === 0
    ? `<div class="btsum">${sym} · ${tf} · ${btDate(r.from)} → ${btDate(r.to)}</div><div class="psnote">No trades: there was no buy mark followed by a candle on this chart. Try a longer history (zoom out) or another timeframe.</div>`
    : `<div class="btsum">${sym} · ${tf} · ${btDate(r.from)} → ${btDate(r.to)} · ${chart.bars.length} candles</div>
<div class="btgrid">
<div class="btc big"><span>Total return</span><b class="${btCls(r.ret)}">${btPct(r.ret)}</b><small>Buy and hold: <span class="${btCls(r.hold)}">${btPct(r.hold)}</span></small></div>
<div class="btc"><span>Win rate</span><b>${n ? Math.round(r.wins / n * 100) : 0}%</b><small>${r.wins} of ${n} trades</small></div>
<div class="btc"><span>Max drawdown</span><b class="dn">${r.maxDD ? '−' + (r.maxDD * 100).toFixed(2) + '%' : '0%'}</b><small>Biggest drop from a peak</small></div>
<div class="btc"><span>Average trade</span><b class="${btCls(r.avg)}">${btPct(r.avg)}</b><small>In the market ${Math.round(r.inMarket * 100)}% of the time</small></div>
<div class="btc"><span>Best / worst</span><b class="${btCls(r.best)}">${btPct(r.best)}</b><small class="${btCls(r.worst)}">${btPct(r.worst)}</small></div>
</div>
<div class="bteq"><span>Equity</span><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path d="M0 ${y1}H${W}" stroke="#9aa0ab" stroke-dasharray="3 3" stroke-width="1" fill="none"/><path d="${path}L${W} ${H}L0 ${H}Z" fill="${col}" opacity=".12"/><path d="${path}" fill="none" stroke="${col}" stroke-width="1.8" stroke-linejoin="round"/></svg></div>
<div class="btacts"><button id="btToggle" class="${btShow ? 'on' : ''}">${btShow ? 'Shown on chart' : 'Show on chart'}</button><button id="btDone">Done</button></div>
<div class="ish" style="padding-left:2px">Trades (${closed} closed${n > closed ? ', 1 open' : ''})</div>
<div class="btlist">${[...r.trades].reverse().map(t => `<div class="btt"><span class="d">${btDate(t.t1)} → ${btDate(t.t2)}<small>${chart.fmtP(t.p1)} → ${chart.fmtP(t.p2)}</small></span><b class="${btCls(t.pct)}">${btPct(t.pct)}</b>${t.open ? '<i>open</i>' : ''}</div>`).join('')}</div>`;
  $('btBody').innerHTML += `<div class="btnote">Long only. A buy mark enters at the next candle's open; the next sell mark exits at the open after it. ${(r.fee * 100).toFixed(1)}% fee on each side. Uses only the candles loaded on this chart. Past results don't promise future results, and this is not financial advice.</div>`;
}
function btIdx(t: number) { const b = chart.bars; let lo = 0, hi = b.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (b[m].t < t) lo = m + 1; else hi = m; } return b[lo]?.t === t ? lo : -1; }
chart.mains.push(ctx => {
  if (!btRes || !btShow || btKey !== state.symbol + '|' + state.tf) return;
  ctx.save(); ctx.lineWidth = 1.5; ctx.font = '600 10px Manrope, Inter, system-ui, sans-serif'; ctx.textAlign = 'center';
  for (const t of btRes.trades) {
    const i1 = btIdx(t.t1), i2 = btIdx(t.t2); if (i1 < 0 || i2 < 0) continue;
    const x1 = chart.indexToX(i1), x2 = chart.indexToX(i2), y1 = chart.py(t.p1), y2 = chart.py(t.p2), c = t.pct >= 0 ? '#0a9f77' : '#e5384c';
    if (x2 < -20 || x1 > chart.plotWidth + 20) continue;
    ctx.strokeStyle = c; ctx.fillStyle = c; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
    for (const [x, y] of [[x1, y1], [x2, y2]]) { ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill(); }
    ctx.textBaseline = y2 < y1 ? 'bottom' : 'top'; ctx.fillText(btPct(t.pct), x2, y2 + (y2 < y1 ? -6 : 6));
  }
  ctx.restore();
});
$('btBody').addEventListener('click', e => {
  const el = e.target as HTMLElement;
  if (el.id === 'btToggle') { btShow = !btShow; chart.invalidate(); btRender(); }
  if (el.id === 'btDone') btBack();
});
/** closing the result goes back to the editor when the test started there, so unsaved code isn't lost */
function btBack() { if (btFromEditor) openSheet('psS'); else closeSheets(); }
$('btClose').addEventListener('click', btBack);
$('psTest').addEventListener('click', () => btOpen(($('psName') as HTMLInputElement).value.trim() || 'My indicator', psLastMarks, true));
indLegend();
let indLast = 0; indTick = () => { if (chart.getCross() || !inds.list.length) return; const n = performance.now(); if (n - indLast > 250) { indLast = n; indLegend(-1); } };


// ================= several charts =================
if (CELL) {
  addEventListener('pointerdown', () => parent.postMessage({ pv: 'active' }, '*'), true);
  // computers: the page around the charts holds the toolbars; each chart keeps only its coin and a close button
  if (new URLSearchParams(location.search).has('slim')) {
    document.body.classList.add('slim');
    const x = document.createElement('button'); x.className = 'cellx'; x.title = 'Close this chart'; x.setAttribute('aria-label', 'Close this chart');
    x.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>';
    x.addEventListener('click', e => { e.stopPropagation(); parent.postMessage({ pv: 'close' }, '*'); });
    document.querySelector('.main')!.appendChild(x);
    for (const id of ['lgSym', 'lgLogo']) $(id).addEventListener('click', () => $('symBtn').click());
    let lastSt = '', lastLeft = '';
    setInterval(() => {
      const st = $('lgSym').textContent + '|' + tfLabel(state.tf);
      if (st !== lastSt) { lastSt = st; parent.postMessage({ pv: 'st', s: $('lgSym').textContent, tf: tfLabel(state.tf) }, '*'); }
      const l = $('dLeft').innerHTML; if (l !== lastLeft) { lastLeft = l; parent.postMessage({ pv: 'dleft', html: l }, '*'); }
    }, 400);
  }
  const CMDS = new Set(['symBtn', 'tfBtn', 'indBtn2', 'eyeBtn2', 'setBtn', 'ctBtn', 'rpBtn']);
  addEventListener('message', e => {
    const m = e.data; if (!m || typeof m !== 'object') return;
    if (m.pv === 'cmd' && CMDS.has(m.id)) $(m.id).click();
    else if (m.pv === 'dl' && typeof m.q === 'string' && /^\[data-(open|util|tool)="[\w-]+"\]$|^\[data-(all|cur)\]$/.test(m.q)) $('dLeft').querySelector<HTMLElement>(m.q)?.click();
  });
  addEventListener('message', e => {
    const m = e.data; if (!m || typeof m !== 'object') return;
    if (m.pv === 'setsym' && typeof m.s === 'string') pick(m.s, true);
    else if (m.pv === 'setcross') {
      remoteCross = true;
      try { chart.setCross(m.t == null ? null : { x: chart.timeToX(m.t), y: -1 }); } finally { remoteCross = false; }
    } else if (m.pv === 'sync') renderLayout();
  });
}
const layIcon = (id: string) => {
  const L = LAYOUTS.find(l => l.id === id)!; const cells: string[] = [];
  const cols = L.cols.split(' ').map(x => parseFloat(x)), rows = L.rows.split(' ').map(x => parseFloat(x));
  const W = 30, H = 22, cw = cols.reduce((a, b) => a + b, 0), rh = rows.reduce((a, b) => a + b, 0);
  if (id === '5') { for (let i = 0; i < 3; i++) cells.push(`<rect x="${i * W / 3 + 1}" y="1" width="${W / 3 - 2}" height="${H / 2 - 2}"/>`); for (let i = 0; i < 2; i++) cells.push(`<rect x="${i * W / 2 + 1}" y="${H / 2 + 1}" width="${W / 2 - 2}" height="${H / 2 - 2}"/>`); }
  else if (L.areas) { cells.push(`<rect x="1" y="1" width="${W * 2 / 3 - 2}" height="${H - 2}"/>`, `<rect x="${W * 2 / 3 + 1}" y="1" width="${W / 3 - 2}" height="${H / 2 - 2}"/>`, `<rect x="${W * 2 / 3 + 1}" y="${H / 2 + 1}" width="${W / 3 - 2}" height="${H / 2 - 2}"/>`); }
  else { let y = 0; for (const r of rows) { let x = 0; for (const c of cols) { cells.push(`<rect x="${x / cw * W + 1}" y="${y / rh * H + 1}" width="${c / cw * W - 2}" height="${r / rh * H - 2}"/>`); x += c; } y += r; } }
  return `<svg viewBox="0 0 ${W} ${H}" fill="none" stroke="currentColor" stroke-width="1.3">${cells.join('')}</svg>`;
};
function renderLayout() {
  const cur = activeLayout().id, s = getLayout(), phone = isPhone();
  const list = LAYOUTS.filter(l => phone ? l.mobile : l.desktop);
  $('layGrid').innerHTML = list.map(l => `<button data-lay="${l.id}" class="${l.id === cur ? 'on' : ''}" aria-label="${l.label}">${layIcon(l.id)}<small>${l.n}</small></button>`).join('');
  ($('laySym') as HTMLInputElement).checked = s.sym; ($('layCross') as HTMLInputElement).checked = s.cross;
  $('layLinks').style.display = activeLayout().n > 1 ? '' : 'none';
}
$('layGrid').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-lay]'); if (!b || b.classList.contains('on')) return;
  setLayout({ ...getLayout(), id: b.dataset.lay! });
  if (CELL) parent.postMessage({ pv: 'layout' }, '*'); else { sessionStorage.setItem('pv_chart', '1'); location.reload(); }
});
$('laySym').addEventListener('change', e => { setLayout({ ...getLayout(), sym: (e.target as HTMLInputElement).checked }); if (CELL) parent.postMessage({ pv: 'sync' }, '*'); });
$('layCross').addEventListener('change', e => { setLayout({ ...getLayout(), cross: (e.target as HTMLInputElement).checked }); if (CELL) parent.postMessage({ pv: 'sync' }, '*'); });
$('setBtn').addEventListener('click', renderLayout);
renderLayout();

// ================= Coin page: opens from the lists like a sheet (price, line chart by range, key data, technicals, other markets) =================
type SymRange = '1D' | '1W' | '1M' | '3M' | 'YTD' | '1Y' | '5Y' | 'All';
const SYM_RANGES: { id: SymRange; span: number; tfs: string[]; label: string }[] = [
  { id: '1D', span: 864e5, tfs: ['5m', '15m', '1h'], label: 'today' },
  { id: '1W', span: 7 * 864e5, tfs: ['1h', '4h'], label: 'past week' },
  { id: '1M', span: 30 * 864e5, tfs: ['4h', '1h', '1d'], label: 'past month' },
  { id: '3M', span: 91 * 864e5, tfs: ['1d'], label: 'past 3 months' },
  { id: 'YTD', span: 0, tfs: ['1d'], label: 'year to date' },
  { id: '1Y', span: 365 * 864e5, tfs: ['1d'], label: 'past year' },
  { id: '5Y', span: 5 * 365 * 864e5, tfs: ['1w', '1d'], label: 'past 5 years' },
  { id: 'All', span: Infinity, tfs: ['1w', '1d'], label: 'all time' },
];
const symBarCache = new Map<string, { t: number; b: Bar[] }>();
async function symBars(k: string, tfs: string[]): Promise<Bar[]> {
  const { src, sym } = parseSym(k);
  const tf = tfs.find(t => canTf(src, t)) ?? tfs[tfs.length - 1];
  const ck = k + '|' + tf; let c = symBarCache.get(ck);
  // a coin opened before shows its saved line at once (up to 10 minutes old) while a fresh one is fetched
  if (!c) try { const j = JSON.parse(localStorage.getItem('pivra_sb_' + ck) || 'null'); if (j && Date.now() - j.t < KEEP && j.b?.length) { c = j; symBarCache.set(ck, j); } } catch { /* none */ }
  if (c && Date.now() - c.t < 60000) return c.b;
  const fresh = src.klines(sym, tf).then(b => { const v = { t: Date.now(), b }; symBarCache.set(ck, v); keepBars('pivra_sb_' + ck, v); return b; });
  if (c) { fresh.then(() => { if (symKey === k) { if (tfs.includes('1d') && tfs.length === 1) loadSymDaily(); else loadSymRange(true); } }).catch(() => {}); return c.b; }
  return fresh;
}
const coinName = (k: string) => isDex(k) ? (DEX_POOLS[k]?.base ?? nameOf(k)) : (topList.find(c => c.s === nameOf(k))?.n ?? nameOf(k));
let symKey = '', symRange: SymRange = '1D', symPts: Bar[] = [], symScrub = -1, symTab: 'ov' | 'mk' | 'sf' | 'tr' | 'hd' = 'ov', symDaily: Bar[] = [], symReq = 0;
const symStar = () => `<svg viewBox="0 0 28 28" fill="${wlCur().items.includes(symKey) ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="m14 4 3 6.3 6.8.8-5 4.7 1.3 6.8L14 19.3 7.9 22.6l1.3-6.8-5-4.7 6.8-.8z"/></svg>`;
function openSym(k: string) {
  if (sheetBusy) return;
  symKey = k; symRange = '1D'; symTab = 'ov'; symPts = []; symDaily = []; symScrub = -1;
  const s = $('symS'), d = $('symDim');
  renderSymHead(); renderSymBody(); s.classList.add('open'); d.classList.add('open'); $('symBody').scrollTop = 0;
  if (!calm()) {
    s.animate([{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }], { duration: 440, easing: SHEET_EASE });
    d.animate([{ opacity: 0 }, { opacity: .45 }], { duration: 440, easing: SHEET_EASE, fill: 'forwards' });
  } else d.style.opacity = '.45';
  loadSymRange().then(loadSymDaily);
}
function closeSym(anim = true) {
  const s = $('symS'), d = $('symDim'); if (!s.classList.contains('open')) return;
  const done = () => { s.classList.remove('open'); d.classList.remove('open'); d.getAnimations().forEach(a => a.cancel()); d.style.opacity = ''; s.style.transform = ''; symKey = ''; };
  if (!anim || calm()) { done(); return; }
  const from = s.style.transform || 'translateY(0)';
  s.animate([{ transform: from }, { transform: 'translateY(100%)' }], { duration: 320, easing: SHEET_EASE }).onfinish = done;
  d.getAnimations().forEach(a => a.cancel()); d.animate([{ opacity: .45 }, { opacity: 0 }], { duration: 320, easing: SHEET_EASE, fill: 'forwards' });
}
/** the coin page's full chart button: the page steps aside and the chart rises */
function symToChart() { const k = symKey; closeSym(false); pick(k); }
function renderSymHead() {
  const k = symKey, ex = isDex(k) ? `${DEX_POOLS[k]?.dex ?? 'DEX'} · ${chainName(parseSym(k).sym.split(':')[0])}` : exOf(k).name;
  $('symHead').innerHTML = `${logo(nameOf(k), 'ic', imgOf(k))}<span class="nm"><b>${esc(coinName(k))}${isDex(k) || !quoteOf(k) ? '' : ` / ${esc(quoteOf(k))}`}</b><small>${esc(nameOf(k))}${isDex(k) ? '' : esc(quoteOf(k))} · ${esc(ex)}</small></span>`
    + `<button class="symb" data-sa="star" aria-label="Watchlist">${symStar()}</button><button class="symb" data-sa="close" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></button>`;
}
function symPriceHtml() {
  const k = symKey, t = tickers[k], r = SYM_RANGES.find(x => x.id === symRange)!;
  let p = t?.c ?? symPts[symPts.length - 1]?.c ?? 0, base = 0, lbl = r.label;
  if (symScrub >= 0 && symPts[symScrub]) { p = symPts[symScrub].c; base = symPts[0].c; lbl = new Date(symPts[symScrub].t).toLocaleString('en-US', { month: 'short', day: 'numeric', ...(symRange === '1D' || symRange === '1W' ? { hour: '2-digit', minute: '2-digit' } : { year: 'numeric' }) }); }
  else if (symRange === '1D') base = t?.o ?? symPts[0]?.o ?? 0;
  else base = symPts[0]?.c ?? 0;
  const d = base ? p - base : 0, pc = base ? d / base * 100 : 0, cls = d < 0 ? 'dn' : 'up';
  return `<div class="symprice"><b>${p ? pxOf(k, p) : '—'}</b><small>${isDex(k) ? 'USD' : esc(quoteOf(k))}</small></div>`
    + `<div class="symchg ${cls}">${base ? `${fmtD(d, p)} (${d >= 0 ? '+' : '−'}${Math.abs(pc).toFixed(2)}%)` : ''} <span>${esc(lbl)}</span></div>`;
}
function symChartSvg() {
  const pts = symPts, el = $('symChart'), W = el.clientWidth || 360, H = 230;
  if (pts.length < 2) return `<div class="symload">${symPts === symFail ? 'Could not load the chart' : '<i class="skchart"></i>'}</div>`;
  const cl = pts.map(b => b.c), lo = Math.min(...cl), hi = Math.max(...cl), r = hi - lo || 1, top = 18, bot = 22;
  const X = (i: number) => i / (pts.length - 1) * W, Y = (v: number) => top + (1 - (v - lo) / r) * (H - top - bot);
  const up = symRange === '1D' ? (tickers[symKey] ? tickers[symKey].c >= tickers[symKey].o : cl[cl.length - 1] >= cl[0]) : cl[cl.length - 1] >= cl[0];
  const col = up ? '#0a9f77' : '#e5384c', d = cl.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('');
  const base = symRange === '1D' ? (tickers[symKey]?.o ?? cl[0]) : cl[0], by = Math.max(top, Math.min(H - bot, Y(base)));
  const hiI = cl.indexOf(hi), loI = cl.indexOf(lo);
  const lab = (i: number, v: number, below: boolean) => { const x = Math.max(36, Math.min(W - 36, X(i))); return `<text x="${x}" y="${below ? Y(v) + 15 : Y(v) - 7}" text-anchor="middle">${fmtW(v)}</text>`; };
  let scrub = '';
  if (symScrub >= 0) { const x = X(symScrub), y = Y(cl[symScrub]); scrub = `<line x1="${x}" x2="${x}" y1="0" y2="${H}" class="sx"/><circle cx="${x}" cy="${y}" r="5" fill="${col}" stroke="var(--s-home)" stroke-width="2"/>`; }
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs><linearGradient id="symg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".28"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>`
    + `<line x1="0" x2="${W}" y1="${by}" y2="${by}" class="sbase"/>`
    + `<path d="${d}L${W},${H}L0,${H}Z" fill="url(#symg)"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round"/>`
    + `<g class="shl">${lab(hiI, hi, false)}${lab(loI, lo, true)}</g>${scrub}`
    + (symScrub < 0 ? `<circle cx="${W}" cy="${Y(cl[cl.length - 1])}" r="4" fill="${col}"/>` : '') + `</svg>`;
}
const symFail: Bar[] = [];
async function loadSymRange(keep = false) {
  const my = ++symReq, r = SYM_RANGES.find(x => x.id === symRange)!;
  if (!keep) { symPts = []; paintSymChart(); }
  try {
    const b = await symBars(symKey, r.tfs); if (my !== symReq) return;
    const now = Date.now(), from = r.id === 'YTD' ? new Date(new Date().getFullYear(), 0, 1).getTime() : now - r.span;
    symPts = b.filter(x => x.t >= from); if (symPts.length < 2) symPts = b.slice(-Math.min(b.length, 300));
  } catch { if (my === symReq) symPts = symFail; }
  if (my === symReq) { paintSymChart(); paintSymPrice(); if (symRange === '1D') paintSymData(); }
}
async function loadSymDaily() {
  const k = symKey;
  // a DEX coin younger than a month has too few days for these figures: no call spent on it
  const cr = isDex(k) ? DEX_POOLS[k]?.st?.created ?? 0 : 0; if (cr && Date.now() - cr < 30 * 864e5) return;
  try { const b = await symBars(k, ['1d']); if (k !== symKey) return; symDaily = b; paintSymData(); } catch { /* the page works without it */ }
}
const paintSymChart = () => { const el = document.getElementById('symChart'); if (el) el.innerHTML = symChartSvg(); };
const paintSymPrice = () => { const el = document.getElementById('symPx'); if (el) el.innerHTML = symPriceHtml(); };
/** a TradingView-style rating from the daily candles: moving averages and oscillators vote buy / sell / neutral */
function techRating(b: Bar[]) {
  const c = b.map(x => x.c); if (c.length < 30) return null;
  const last = c[c.length - 1]; let buy = 0, sell = 0, neu = 0;
  const vote = (v: number) => { if (v > 0) buy++; else if (v < 0) sell++; else neu++; };
  const sma = (n: number) => c.length >= n ? c.slice(-n).reduce((a, v) => a + v, 0) / n : NaN;
  const ema = (n: number) => { if (c.length < n) return NaN; const k = 2 / (n + 1); let e = c.slice(0, n).reduce((a, v) => a + v, 0) / n; for (let i = n; i < c.length; i++) e = c[i] * k + e * (1 - k); return e; };
  for (const n of [10, 20, 30, 50, 100, 200]) for (const m of [sma(n), ema(n)]) if (!isNaN(m)) vote(last > m ? 1 : last < m ? -1 : 0);
  // RSI 14
  let g = 0, l = 0; for (let i = c.length - 14; i < c.length; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
  const rsi = l === 0 ? 100 : 100 - 100 / (1 + g / l); vote(rsi < 30 ? 1 : rsi > 70 ? -1 : 0);
  // MACD 12/26/9
  const emaArr = (src: number[], n: number) => { const k = 2 / (n + 1), out: number[] = []; let e = src[0]; for (const v of src) { e = v * k + e * (1 - k); out.push(e); } return out; };
  const e12 = emaArr(c, 12), e26 = emaArr(c, 26), macd = e12.map((v, i) => v - e26[i]), sig = emaArr(macd, 9);
  vote(macd[macd.length - 1] > sig[sig.length - 1] ? 1 : -1);
  // Stochastic %K 14
  const w = b.slice(-14), hh = Math.max(...w.map(x => x.h)), ll = Math.min(...w.map(x => x.l)), k = hh > ll ? (last - ll) / (hh - ll) * 100 : 50;
  vote(k < 20 ? 1 : k > 80 ? -1 : 0);
  // Momentum 10
  vote(Math.sign(last - c[c.length - 11]));
  const n = buy + sell + neu, score = (buy - sell) / n;
  const label = score <= -0.5 ? 'Strong sell' : score < -0.1 ? 'Sell' : score <= 0.1 ? 'Neutral' : score < 0.5 ? 'Buy' : 'Strong buy';
  return { buy, sell, neu, score, label };
}
function gaugeSvg(score: number, label: string) {
  const a = Math.PI * (1 - (score + 1) / 2), cx = 120, cy = 110, R = 86;
  const nx = cx + Math.cos(a) * (R - 14), ny = cy - Math.sin(a) * (R - 14);
  const arc = (a0: number, a1: number, col: string) => `<path d="M${cx + Math.cos(a0) * R},${cy - Math.sin(a0) * R} A${R},${R} 0 0 1 ${cx + Math.cos(a1) * R},${cy - Math.sin(a1) * R}" stroke="${col}" stroke-width="7" fill="none" stroke-linecap="round"/>`;
  const col = score < -0.1 ? '#e5384c' : score > 0.1 ? '#0a9f77' : 'var(--t-4)';
  return `<svg viewBox="0 0 240 150" class="gauge">${arc(Math.PI, Math.PI * .62, '#e5384c')}${arc(Math.PI * .6, Math.PI * .4, 'var(--s-3a)')}${arc(Math.PI * .38, 0, '#0a9f77')}`
    + `<text x="16" y="138" class="gl">Strong sell</text><text x="224" y="138" text-anchor="end" class="gl">Strong buy</text><text x="${cx}" y="14" text-anchor="middle" class="gl">Neutral</text>`
    + `<line x1="${cx}" y1="${cy}" x2="${nx}" y2="${ny}" stroke="var(--t-hi)" stroke-width="3" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="6" fill="var(--t-hi)"/>`
    + `<text x="${cx}" y="142" text-anchor="middle" class="gv" fill="${col}">${label}</text></svg>`;
}
const fmtBig = (v: number) => v >= 1e12 ? (v / 1e12).toFixed(2) + 'T' : v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(2) + 'K' : v.toFixed(2);
function paintSymData() {
  const el = document.getElementById('symData'); if (!el || symTab !== 'ov') return;
  const k = symKey, t = tickers[k], q = isDex(k) ? 'USD' : quoteOf(k), rows: [string, string][] = [], ix = k.startsWith('IDX:');
  const fmtW = (v: number) => pxOf(k, v);
  const top = ix ? -1 : topList.findIndex(c => c.s === nameOf(k)), cap = top >= 0 ? topList[top].m : 0;
  if (cap) rows.push(['Market cap', '$' + fmtBig(cap)], ['Rank', '#' + (top + 1)]);
  if (t) { if (!ix) rows.push(['Volume (24h)', fmtBig(t.v) + ' ' + q]); rows.push(['Open', fmtW(t.o) + (q ? ' ' + q : '')]); }
  const day = symRange === '1D' && symPts.length > 1 ? symPts : [];
  if (day.length) rows.push(["Day's range", `${fmtW(Math.min(...day.map(b => b.l)))} — ${fmtW(Math.max(...day.map(b => b.h)))}`]);
  const yr = symDaily.slice(-365); if (yr.length > 30) rows.push(['52-week range', `${fmtW(Math.min(...yr.map(b => b.l)))} — ${fmtW(Math.max(...yr.map(b => b.h)))}`]);
  if (symDaily.length > 30) { const ath = Math.max(...symDaily.map(b => b.h)), yrs = (symDaily[symDaily.length - 1].t - symDaily[0].t) / (365 * 864e5); rows.push([yrs >= 1.5 ? `Highest (${yrs.toFixed(1)} years)` : 'Highest (listed period)', fmtW(ath) + ' ' + q]); }
  const tr = techRating(symDaily);
  if (isDex(k)) dexRows(k, rows);
  el.innerHTML = (isDex(k) ? sfCardHtml(k) + pulseHtml(k) : '') + `<h3>Key data points</h3>${rows.map(([a, b]) => a === 'Contract' && isDex(k) && DEX_POOLS[k] ? `<div class="kv"><span>${a}</span><button class="cpy" data-copy="${esc(DEX_POOLS[k].token || DEX_POOLS[k].addr)}" aria-label="Copy contract">${esc(b)}${CPY_IC}</button></div>` : `<div class="kv"><span>${a}</span><b>${esc(b)}</b></div>`).join('') || SKEL(5)}`
    + (tr ? `<h3>Technicals</h3><div class="gwrap">${gaugeSvg(tr.score, tr.label)}<div class="gcount"><span class="dn">Sell ${tr.sell}</span><span>Neutral ${tr.neu}</span><span class="up">Buy ${tr.buy}</span></div><small class="gnote">Daily · moving averages and oscillators</small></div>` : '');
}
function symMarketsHtml() {
  const base = nameOf(symKey);
  const list = all.filter(s => nameOf(s) === base).sort((a, b) => vol(b) - vol(a)).slice(0, 30);
  if (!list.length) return '<div class="empty">No other markets found</div>';
  return list.map(s => { const t = tickers[s], p = t && t.o ? (t.c - t.o) / t.o * 100 : 0;
    return `<button class="smr${s === symKey ? ' cur' : ''}" data-sm="${esc(s)}"><span class="ex ex-${exOf(s).id}">${exOf(s).name}</span><span class="q">${esc(base)}/${esc(quoteOf(s))}</span><span class="p">${t ? fmtW(t.c) : '—'}</span><span class="c ${p >= 0 ? 'up' : 'dn'}">${t ? (p >= 0 ? '+' : '') + p.toFixed(2) + '%' : ''}</span></button>`; }).join('');
}
function renderSymBody() {
  $('symBody').innerHTML = `<div id="symPx">${symPriceHtml()}</div><div class="symchart" id="symChart"></div>`
    + `<div class="symranges">${SYM_RANGES.map(r => `<button data-sr="${r.id}" class="${r.id === symRange ? 'on' : ''}">${r.id}</button>`).join('')}<button data-sa="full" class="symfull" aria-label="Full chart"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button></div>`
    + `<button class="symopen" data-sa="full">Open chart</button>`
    + `<div class="symtabs"><button data-st="ov" class="${symTab === 'ov' ? 'on' : ''}">Overview</button>${isDex(symKey) ? ([['sf', 'Safety'], ['tr', 'Trades'], ['hd', 'Holders']] as [string, string][]).map(([id, n]) => `<button data-st="${id}" class="${symTab === id ? 'on' : ''}">${n}</button>`).join('') : `<button data-st="mk" class="${symTab === 'mk' ? 'on' : ''}">Markets</button>`}</div>`
    + (symTab === 'ov' ? '<div id="symData"></div>' : symTab === 'mk' ? `<div class="smlist">${symMarketsHtml()}</div>` : '<div id="symDex"></div>');
  paintSymChart(); paintSymData(); paintSymDex();
}
$('symS').addEventListener('click', e => {
  const el = e.target as HTMLElement;
  const sa = el.closest<HTMLElement>('[data-sa]')?.dataset.sa, sr = el.closest<HTMLElement>('[data-sr]')?.dataset.sr as SymRange | undefined;
  const st = el.closest<HTMLElement>('[data-st]')?.dataset.st as typeof symTab | undefined, sm = el.closest<HTMLElement>('[data-sm]')?.dataset.sm;
  if (sa === 'close') closeSym();
  else if (sa === 'full') symToChart();
  else if (sa === 'star') { if (wlCur().items.includes(symKey)) { wlRemove(symKey); toast(`Removed from ${wlCur().name}`); } else wlAdd(symKey); renderSymHead(); paintBanner(); }
  else if (sr && sr !== symRange) { symRange = sr; symScrub = -1; for (const b of document.querySelectorAll<HTMLElement>('#symS [data-sr]')) b.classList.toggle('on', b.dataset.sr === sr); paintSymPrice(); loadSymRange(); }
  else if (el.closest('[data-pw]')) { pulseW = el.closest<HTMLElement>('[data-pw]')!.dataset.pw as Win; paintSymData(); }
  else if (st && st !== symTab) { symTab = st; renderSymBody(); }
  else if (el.closest('[data-sfgo]')) { symTab = 'sf'; renderSymBody(); }
  else if (sm && sm !== symKey) { symKey = sm; symPts = []; symDaily = []; symTab = 'ov'; renderSymHead(); renderSymBody(); loadSymRange().then(loadSymDaily); $('symBody').scrollTop = 0; }
});
$('symDim').addEventListener('click', () => closeSym());
// touch the line chart: the header shows the price and time under the finger
{
  const at = (e: PointerEvent) => { const el = $('symChart'), r = el.getBoundingClientRect(); return Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (symPts.length - 1)); };
  let on = false;
  $('symS').addEventListener('pointerdown', e => { if (!(e.target as HTMLElement).closest('#symChart') || symPts.length < 2) return; on = true; symScrub = at(e); paintSymChart(); paintSymPrice(); });
  addEventListener('pointermove', e => { if (!on) return; const i = at(e); if (i !== symScrub) { symScrub = i; paintSymChart(); paintSymPrice(); } });
  const end = () => { if (!on) return; on = false; symScrub = -1; paintSymChart(); paintSymPrice(); };
  addEventListener('pointerup', end); addEventListener('pointercancel', end);
}
// pull the page down to close it (from the top bar, or anywhere once the content is scrolled to the top)
{
  const s = $('symS'); let y0 = 0, dy = 0, t0 = 0, drag = false;
  s.addEventListener('touchstart', e => { if ((e.target as HTMLElement).closest('#symChart')) return; const head = (e.target as HTMLElement).closest('.symgrab,#symHead'); if (!head && $('symBody').scrollTop > 0) return; y0 = e.touches[0].clientY; dy = 0; t0 = Date.now(); drag = true; }, { passive: true });
  s.addEventListener('touchmove', e => { if (!drag) return; dy = Math.max(0, e.touches[0].clientY - y0); if (dy > 4) { s.style.transform = `translateY(${dy}px)`; $('symDim').style.opacity = String(.45 * Math.max(0, 1 - dy / 500)); } }, { passive: true });
  s.addEventListener('touchend', () => { if (!drag) return; drag = false; const fast = dy > 60 && Date.now() - t0 < 250;
    if (dy > 140 || fast) closeSym(); else if (dy > 0) { s.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], { duration: 260, easing: SHEET_EASE }); s.style.transform = ''; $('symDim').style.opacity = ''; } });
}
// live price while the page is open
setInterval(() => { if (symKey && symScrub < 0) { paintSymPrice(); if (symRange === '1D' && symPts.length > 1 && tickers[symKey]) { const p = tickers[symKey].c, last = symPts[symPts.length - 1]; if (last.c !== p) { last.c = p; paintSymChart(); } } } }, 1500);
/** tapping a coin in the markets, watchlist or discover pages opens its coin page; elsewhere it goes straight to the chart */
function goSym(k: string) { if (homeOpen() && !CELL && !k.startsWith('IDX:')) openSym(k); else { pick(k); closeSheets(); } }


// ================= chart type =================
type CType = 'candles' | 'hollow' | 'bars' | 'line' | 'area' | 'ha';
var CT_IC: Record<CType, string> = {
  candles: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M9 4v4M9 20v4M19 6v4M19 18v4"/><rect x="6.5" y="8" width="5" height="12" rx="1"/><rect x="16.5" y="10" width="5" height="8" rx="1" fill="currentColor"/></svg>',
  hollow: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M9 4v4M9 20v4M19 6v4M19 18v4"/><rect x="6.5" y="8" width="5" height="12" rx="1"/><rect x="16.5" y="10" width="5" height="8" rx="1"/></svg>',
  bars: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M9 5v18M6 9h3M9 18h3M19 7v15M16 17h3M19 11h3"/></svg>',
  line: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l6-7 5 4 9-11"/></svg>',
  area: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l6-7 5 4 9-11v18H4z" fill="currentColor" fill-opacity=".22" stroke="none"/><path d="M4 20l6-7 5 4 9-11"/></svg>',
  ha: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M9 3v4M9 21v3M19 3v3M19 17v5"/><rect x="6.5" y="7" width="5" height="14" rx="1" fill="currentColor" fill-opacity=".3"/><rect x="16.5" y="6" width="5" height="11" rx="1" fill="currentColor"/></svg>',
};
const CT_NAMES: [CType, string][] = [['candles', 'Candles'], ['hollow', 'Hollow candles'], ['bars', 'Bars'], ['line', 'Line'], ['area', 'Area'], ['ha', 'Heikin Ashi']];
let ctype: CType = store.get<CType>('ctype', 'candles'); if (!CT_IC[ctype]) ctype = 'candles';
function applyCt() {
  chart.setChartType(ctype); store.set('ctype', ctype);
  $('ctBtn').innerHTML = CT_IC[ctype];
  $('ctGrid').innerHTML = CT_NAMES.map(([id, n]) => `<button data-ct="${id}" class="${id === ctype ? 'on' : ''}">${CT_IC[id]}${n}</button>`).join('');
}
applyCt();
$('ctGrid').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ct]'); if (!b) return; ctype = b.dataset.ct as CType; applyCt(); });
{
  const menu = document.createElement('div'); menu.className = 'scmenu'; document.body.appendChild(menu);
  const ok = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  $('ctBtn').addEventListener('click', e => {
    e.stopPropagation();
    if (menu.classList.contains('show')) { menu.classList.remove('show'); return; }
    menu.innerHTML = CT_NAMES.map(([id, n]) => `<button data-ct="${id}"><i style="color:var(--t-hi,var(--ink))">${CT_IC[id]}</i><span style="flex:1">${n}</span>${id === ctype ? `<i>${ok}</i>` : ''}</button>`).join('');
    menu.classList.add('show');
    const r = $('ctBtn').getBoundingClientRect();
    menu.style.left = (r.width ? Math.min(innerWidth - menu.offsetWidth - 8, r.left) : 8) + 'px';
    menu.style.top = (r.height ? r.bottom + 6 : 8) + 'px';
  });
  menu.addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ct]'); if (!b) return; ctype = b.dataset.ct as CType; applyCt(); menu.classList.remove('show'); });
  addEventListener('pointerdown', e => { if (menu.classList.contains('show') && !menu.contains(e.target as Node) && e.target !== $('ctBtn')) menu.classList.remove('show'); }, true);
}

// ================= price scale on the left =================
function setAxLeft(on: boolean) { chart.setAxisLeft(on); store.set('axleft', on); document.querySelector('.main')!.classList.toggle('axl', on); ($('axLeft') as HTMLInputElement).checked = on; }
setAxLeft(store.get('axleft', false));
$('axLeft').addEventListener('change', e => setAxLeft((e.target as HTMLInputElement).checked));

// ================= bar replay =================
const RP_PLAY = '<svg viewBox="0 0 28 28" fill="currentColor"><path d="M9 6.5v15l12-7.5z"/></svg>', RP_PAUSE = '<svg viewBox="0 0 28 28" fill="currentColor"><rect x="8" y="6.5" width="4" height="15" rx="1"/><rect x="16" y="6.5" width="4" height="15" rx="1"/></svg>';
const rp = { picking: false, all: [] as Bar[], i: 0, timer: 0, speed: 1 };
function rpPaint() {
  $('rpBar').classList.toggle('show', rpOn); $('rpBtn').classList.toggle('on', rpOn);
  $('rpPick').classList.toggle('on', rp.picking);
  $('rpPlay').innerHTML = rp.timer ? RP_PAUSE : RP_PLAY; $('rpSpeed').textContent = rp.speed + 'x';
  const t = rp.all[rp.i]?.t;
  $('rpTxt').textContent = rp.picking ? 'Click a candle to start from' : t ? new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
}
function rpEnter() {
  if (!chart.bars.length) return;
  if (!rpOn) { rpOn = true; rp.all = chart.bars.slice(); closeWs(); }
  rpPause(); rp.picking = true; closeSheets(); rpPaint(); toast('Bar replay: click the candle to start from');
}
function rpStartAt(i: number) {
  rp.picking = false; rp.i = Math.max(10, Math.min(rp.all.length - 1, i));
  chart.setData(rp.all.slice(0, rp.i + 1), tfMs(state.tf)); paintLegend(null); rpPaint();
}
function rpStep() {
  if (rp.i >= rp.all.length - 1) { rpPause(); toast('You reached the latest candle'); return; }
  rp.i++; chart.update(rp.all[rp.i]); paintLegend(null); rpPaint();
}
function rpPause() { clearInterval(rp.timer); rp.timer = 0; rpPaint(); }
function rpPlay() { if (rp.picking) return; if (rp.timer) { rpPause(); return; } rp.timer = window.setInterval(rpStep, 1000 / rp.speed); rpPaint(); }
/** leave replay; reload = true brings the live chart back */
function rpQuit(reload = true) { clearInterval(rp.timer); rp.timer = 0; rp.picking = false; rpOn = false; rp.all = []; rpPaint(); if (reload) load(); }
$('rpBtn').addEventListener('click', () => { if (rpOn && !rp.picking) rpQuit(); else rpEnter(); });
$('rpStart').addEventListener('click', rpEnter);
$('rpPick').addEventListener('click', () => { rpPause(); rp.picking = true; if (rp.all.length) chart.setData(rp.all.slice(), tfMs(state.tf)); rpPaint(); });
$('rpPlay').addEventListener('click', rpPlay);
$('rpStep').addEventListener('click', () => { rpPause(); if (!rp.picking) rpStep(); });
$('rpSpeed').addEventListener('click', () => { const S = [1, 2, 5, 10]; rp.speed = S[(S.indexOf(rp.speed) + 1) % S.length]; if (rp.timer) { rpPause(); rpPlay(); } rpPaint(); });
$('rpExit').addEventListener('click', () => rpQuit());
{
  const prev = chart.tapHit;
  chart.tapHit = (p, touch) => { if (rpOn && rp.picking) { rpStartAt(Math.round(chart.xToIndex(p.x))); return true; } return prev ? prev(p, touch) : false; };
}
rpPaint();

// ================= object tree =================
const OT = {
  eye: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 14s4-7 11-7 11 7 11 7-4 7-11 7S3 14 3 14z"/><circle cx="14" cy="14" r="3.5"/></svg>',
  eyeOff: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3 14s4-7 11-7c2.2 0 4.1.7 5.7 1.7M25 14s-4 7-11 7c-2.2 0-4.1-.7-5.7-1.7M5 23 23 5"/></svg>',
  lock: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="7" y="13" width="14" height="11" rx="2"/><path d="M10 13V9a4 4 0 0 1 8 0v4"/></svg>',
  unlock: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="7" y="13" width="14" height="11" rx="2"/><path d="M10 13V9a4 4 0 0 1 7.5-2"/></svg>',
  del: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8h16M11 8V5h6v3M8 8l1 16h10l1-16"/></svg>',
};
function renderOt() {
  const di = inds.list, dl = drawings.list;
  let h = '<div class="otsec">Indicators</div>' + (di.length ? di.map(x => `<div class="otrow${x.hide ? ' off' : ''}"><span class="otn"><i style="background:${x.col[0] ?? '#7b6cff'}"></i>${esc(inds.label(x))}</span>`
    + `<button data-oi="${x.u}" data-a="hide" title="${x.hide ? 'Show' : 'Hide'}">${x.hide ? OT.eyeOff : OT.eye}</button><button class="del" data-oi="${x.u}" data-a="del" title="Remove">${OT.del}</button></div>`).join('') : '<div class="otempty">No indicators on this chart</div>');
  h += '<div class="otsec">Drawings</div>' + (dl.length ? dl.slice().reverse().map(d => { const t = TOOL[d.type];
    return `<div class="otrow${d.hide ? ' off' : ''}"><span class="otn" data-od="${d.id}" data-a="sel"><span style="color:${d.s.c}">${t ? `<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${t.icon}</svg>` : ''}</span>${esc((t?.name ?? d.type) + (d.text ? ' · ' + d.text.slice(0, 24) : ''))}</span>`
    + `<button data-od="${d.id}" data-a="hide" title="${d.hide ? 'Show' : 'Hide'}">${d.hide ? OT.eyeOff : OT.eye}</button><button class="${d.lock ? 'on' : ''}" data-od="${d.id}" data-a="lock" title="${d.lock ? 'Unlock' : 'Lock'}">${d.lock ? OT.lock : OT.unlock}</button><button class="del" data-od="${d.id}" data-a="del" title="Remove">${OT.del}</button></div>`; }).join('') : '<div class="otempty">No drawings on this chart</div>');
  $('otBody').innerHTML = h;
}
function openOt() { renderOt(); openSheet('otS'); }
(drawings as any).onTree = openOt;
$('otOpen').addEventListener('click', openOt);
$('otClose').addEventListener('click', closeSheets);
$('otBody').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]'); if (!b) return;
  const a = b.dataset.a!;
  if (b.dataset.oi) { const u = b.dataset.oi, x = inds.list.find(i => i.u === u); if (!x) return; if (a === 'del') inds.remove(u); else inds.update(u, { hide: !x.hide }); }
  else if (b.dataset.od) { const id = b.dataset.od; if (a === 'del') drawings.remove(id); else if (a === 'hide') drawings.toggleHide(id); else if (a === 'lock') drawings.toggleLock(id); else drawings.select(id); }
  renderOt();
});
{ const prev = drawings.onChange; drawings.onChange = () => { prev(); if ($('otS').classList.contains('open')) renderOt(); }; }

// ================= saved layouts =================
type SavedLayout = { name: string; at: number; data: Record<string, string> };
const LY_KEY = /^pivra_(?:c\d+_)?(?:symbol|tf|inds|eye|axis|tfby|cmp|scale|ctype|axleft)$|^pivra_layout$/;
const lyAll = (): SavedLayout[] => { try { return JSON.parse(localStorage.getItem('pivra_layouts') || '[]'); } catch { return []; } };
const lyPut = (l: SavedLayout[]) => { try { localStorage.setItem('pivra_layouts', JSON.stringify(l)); } catch { toast('Could not save — storage is full'); } };
function renderLy() {
  const l = lyAll();
  $('lyList').innerHTML = l.length ? l.map((x, i) => `<div class="lyrow"><b data-ly="${i}">${esc(x.name)}</b><small>${new Date(x.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</small><button data-lyx="${i}" aria-label="Delete">${OT.del}</button></div>`).join('')
    : '<div class="lyempty">Save the charts you have open now (coins, intervals, indicators and the grid) under a name, and switch back to them anytime.</div>';
}
$('lySave').addEventListener('click', () => {
  const inp = $('lyName') as HTMLInputElement, name = inp.value.trim() || `Layout ${lyAll().length + 1}`;
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (LY_KEY.test(k)) data[k] = localStorage.getItem(k)!; }
  const l = lyAll().filter(x => x.name !== name); l.unshift({ name, at: Date.now(), data }); lyPut(l.slice(0, 20));
  inp.value = ''; renderLy(); toast(`Saved “${name}”`);
});
$('lyList').addEventListener('click', e => {
  const t = e.target as HTMLElement, x = t.closest<HTMLElement>('[data-lyx]'), o = t.closest<HTMLElement>('[data-ly]');
  if (x) { const l = lyAll(); l.splice(+x.dataset.lyx!, 1); lyPut(l); renderLy(); return; }
  if (!o) return;
  const ly = lyAll()[+o.dataset.ly!]; if (!ly) return;
  try {
    const rm: string[] = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (LY_KEY.test(k)) rm.push(k); }
    for (const k of rm) localStorage.removeItem(k);
    for (const [k, v] of Object.entries(ly.data)) localStorage.setItem(k, v);
  } catch { /* ignore */ }
  if (CELL) parent.postMessage({ pv: 'layout' }, '*'); else { sessionStorage.setItem('pv_chart', '1'); location.reload(); }
});
$('setBtn').addEventListener('click', renderLy);
renderLy();

// ================= screener (top 100, daily candles) =================
type ScrK = 'mcap' | 'chg' | 'ch7' | 'rsi' | 'volx';
type ScrM = { rsi: number; ch7: number; volx: number; hi: number; lo: number };
var scrF: string = store.get('scrf', 'all');
var scrSort: { k: ScrK; d: 1 | -1 } = store.get('scrsort', { k: 'mcap', d: 1 });
var scrSig = '';
let scrData: Record<string, ScrM> = {}, scrAt = 0, scrBusy = false, scrDone = 0;
try { const c = JSON.parse(localStorage.getItem('pivra_scrc') || 'null'); if (c && Date.now() - c.t < 30 * 60e3) { scrData = c.d; scrAt = c.t; } } catch { /* ignore */ }
function rsi14(c: number[]) {
  if (c.length < 16) return NaN; let g = 0, l = 0;
  for (let i = 1; i <= 14; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= 14; l /= 14;
  for (let i = 15; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * 13 + Math.max(d, 0)) / 14; l = (l * 13 + Math.max(-d, 0)) / 14; }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}
async function scrLoad() {
  if (scrBusy || (scrAt && Date.now() - scrAt < 30 * 60e3)) return;
  const keys = top100().map(r => r[0]); if (!keys.length) return;
  scrBusy = true; scrDone = 0; const next = [...keys], fresh: Record<string, ScrM> = {};
  const work = async () => {
    for (let k = next.shift(); k; k = next.shift()) {
      try {
        const { src, sym } = parseSym(k); const b = (await loadBars(src, sym, '1d')).slice(-90);
        if (b.length >= 16) {
          const c = b.map(x => x.c), n = b.length, last30 = b.slice(-30), base = b.slice(-23, -2);
          const avgV = base.reduce((a, x) => a + x.v, 0) / Math.max(1, base.length);
          fresh[k] = { rsi: rsi14(c), ch7: n > 8 ? (c[n - 1] / c[n - 8] - 1) * 100 : NaN, volx: avgV > 0 ? b[n - 2].v / avgV : NaN, hi: Math.max(...last30.map(x => x.h)), lo: Math.min(...last30.map(x => x.l)) };
        }
      } catch { /* skip this coin */ }
      scrDone++; scrData = { ...scrData, ...fresh };
      if (scrDone % 8 === 0 && hListKind() === 'scr') { scrSig = ''; renderScr(); }
      await new Promise(r => setTimeout(r, 180));
    }
  };
  await Promise.all([work(), work()]);
  scrAt = Date.now(); scrBusy = false; scrData = fresh;
  try { localStorage.setItem('pivra_scrc', JSON.stringify({ t: scrAt, d: fresh })); } catch { /* ignore */ }
  if (hListKind() === 'scr') { scrSig = ''; renderScr(); }
}
const SCR_F: [string, string, (k: string, m: ScrM | undefined, p: number) => boolean][] = [
  ['all', 'All', () => true],
  ['os', 'Oversold · RSI < 30', (_k, m) => !!m && m.rsi < 30],
  ['ob', 'Overbought · RSI > 70', (_k, m) => !!m && m.rsi > 70],
  ['gain', 'Up 5%+ today', (_k, _m, p) => p >= 5],
  ['lose', 'Down 5%+ today', (_k, _m, p) => p <= -5],
  ['vol', 'Volume spike', (_k, m) => !!m && m.volx >= 2],
  ['hi', 'Near 30-day high', (k, m) => !!m && (tickers[k]?.c ?? 0) >= m.hi * 0.97],
  ['lo', 'Near 30-day low', (k, m) => !!m && (tickers[k]?.c ?? Infinity) <= m.lo * 1.03],
];
function renderScr() {
  if (hListKind() !== 'scr') return;
  scrLoad();
  const box = $('homeList');
  const pct = (k: string) => { const t = tickers[k]; return t && t.o ? (t.c - t.o) / t.o * 100 : 0; };
  const f = SCR_F.find(x => x[0] === scrF) ?? SCR_F[0];
  let rows = top100().filter(([k]) => f[2](k, scrData[k], pct(k)));
  const val = (k: string): number => { const m = scrData[k]; switch (scrSort.k) { case 'chg': return pct(k); case 'ch7': return m?.ch7 ?? -Infinity; case 'rsi': return m?.rsi ?? -Infinity; case 'volx': return m?.volx ?? -Infinity; default: return 0; } };
  if (scrSort.k !== 'mcap') rows = [...rows].sort((a, b) => scrSort.d * (val(b[0]) - val(a[0]))); else if (scrSort.d === -1) rows = [...rows].reverse();
  const n = (v: number, d = 2, sfx = '%') => isFinite(v) ? `<span class="${v >= 0 ? 'up' : 'dn'}">${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}${sfx}</span>` : '<span>—</span>';
  const hd = (k: ScrK, l: string) => `<span data-ss="${k}" class="${scrSort.k === k ? 'on' : ''}">${l}${scrSort.k === k ? (scrSort.d === 1 ? ' ↓' : ' ↑') : ''}</span>`;
  const html = `<div class="scrf">${SCR_F.map(x => `<button data-sf="${x[0]}" class="${x[0] === scrF ? 'on' : ''}">${x[1]}</button>`).join('')}</div>`
    + `<div class="scrhd">${hd('mcap', 'Coin')}<span>Price</span>${hd('chg', '24h')}${hd('ch7', '7d')}${hd('rsi', 'RSI')}${hd('volx', 'Vol ×')}</div>`
    + rows.map(([k, name]) => { const m = scrData[k], t = tickers[k], r = m?.rsi ?? NaN;
      return `<button class="scrow" data-s="${esc(k)}"><span class="sn">${logo(nameOf(k), 'ic', imgOf(k))}<span><b>${esc(nameOf(k))}</b><small>${esc(name)}</small></span></span><span>${t ? fmtW(t.c) : '—'}</span>${n(pct(k))}${n(m?.ch7 ?? NaN, 1)}<span class="rsi${r < 30 ? ' os' : r > 70 ? ' ob' : ''}">${isFinite(r) ? r.toFixed(0) : '…'}</span><span>${m && isFinite(m.volx) ? m.volx.toFixed(1) + '×' : '—'}</span></button>`; }).join('')
    + (rows.length ? '' : '<div class="empty">No coins match this filter right now</div>')
    + `<div class="scrnote">${scrBusy ? `Reading daily candles… ${scrDone} / 100` : 'RSI 14 and volume on daily candles · refreshed every 30 minutes'}</div>`;
  if (html !== scrSig) { scrSig = html; box.innerHTML = html; }
}


// ================= on-chain: safety badges, hide risky, safety / trades / holders pages =================
const SF_IC = { safe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>', warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 6v8M12 18v.5"/></svg>', danger: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>' };
const SF_TXT: Record<string, string> = { safe: 'Safe', warn: 'Caution', danger: 'Risky', unknown: 'Unchecked' };
function sfInner(r: SfReport | undefined) { if (!r) return ['sf-wait', '…']; return [`sf-${r.level}`, (SF_IC as any)[r.level] ? (SF_IC as any)[r.level] + SF_TXT[r.level] : SF_TXT[r.level]]; }
/** the badge next to an on-chain coin; check = start the check if we don't know yet */
function sfBadge(net: string, token: string, check = false) {
  if (!token || !canCheck(net)) return '';
  const r = safetyOf(net, token); if (!r && check) void checkSafety(net, token);
  const [c, h] = sfInner(r); return `<span class="sfb ${c}" data-sft="${esc(net + ':' + token)}" title="Safety check">${h}</span>`;
}
onSafety((net, token, r) => {
  const [c, h] = sfInner(r);
  for (const el of document.querySelectorAll<HTMLElement>(`[data-sft="${CSS.escape(net + ':' + token)}"]`)) { el.className = 'sfb ' + c; el.innerHTML = h; }
  if (symKey && isDex(symKey) && DEX_POOLS[symKey]?.token === token) { paintSymData(); paintSymDex(); }
  paintLgSafe();
});
// hide risky coins in the on-chain lists
let hideRisky = store.get('hiderisky', false);
const paintHide = () => { document.body.classList.toggle('hiderisky', hideRisky); $('sfHide').classList.toggle('on', hideRisky); };
paintHide();
$('sfHide').addEventListener('click', e => { e.stopPropagation(); hideRisky = !hideRisky; store.set('hiderisky', hideRisky); paintHide(); toast(hideRisky ? 'Risky coins are hidden' : 'Showing all coins'); });
// the chart: badge beside the coin's name, tap to see the details
function paintLgSafe() {
  const el = $('lgSafe'), k = state.symbol, p = isDex(k) ? DEX_POOLS[k] : undefined;
  const html = (p && p.token && canCheck(p.net) ? sfBadge(p.net, p.token, true) : '') + (p ? `<button class="cpy lgcpy" data-copy="${esc(p.token || p.addr)}" aria-label="Copy contract" title="Copy contract">${CPY_IC}</button>` : '');
  if (el.innerHTML !== html) el.innerHTML = html;
}
$('lgSafe').addEventListener('click', e => { e.stopPropagation(); if ((e.target as HTMLElement).closest('[data-copy]')) return; const k = state.symbol; if (!isDex(k)) return; openSym(k); symTab = 'sf'; renderSymBody(); });
setInterval(paintLgSafe, 3000); paintLgSafe();

function sfCardHtml(k: string) {
  const p = DEX_POOLS[k]; if (!p?.token || !canCheck(p.net)) return '';
  const r = safetyOf(p.net, p.token); if (!r) void checkSafety(p.net, p.token);
  const col = !r ? 'var(--mute)' : r.level === 'safe' ? '#089981' : r.level === 'warn' ? '#e08600' : r.level === 'danger' ? '#f23645' : 'var(--mute)';
  const bad = r ? r.flags.filter(f => f.ok !== true) : [];
  return `<div class="sfcard" data-sfgo="1"><span class="sfring" style="border:4px solid ${col};color:${col}">${r && r.level !== 'unknown' ? r.score : '…'}</span><span><b style="color:${col}">${r ? (r.level === 'unknown' ? 'Not checked' : SF_TXT[r.level]) : 'Checking safety…'}</b><small>${r ? (bad.length ? esc(bad[0].t) + (bad.length > 1 ? ` · +${bad.length - 1} more` : '') : 'No problems found in the contract') : 'Contract, taxes, liquidity and top wallets'}</small></span></div>`;
}
function dexRows(k: string, rows: [string, string][]) {
  const p = DEX_POOLS[k]; if (!p) return; const st = p.st;
  // liquidity, market cap, age and buys/sells are shown in the Pulse above
  if (st?.fdv && p.mcap && Math.abs(st.fdv - p.mcap) / p.mcap > 0.02) rows.push(['Fully diluted value', '$' + fmtBig(st.fdv)]);
  if (p.dex) rows.push(['Exchange', p.dex]);
  rows.push(['Contract', shortAddr(p.token || p.addr)]);
}

// ---------- Pulse: a DEX coin at a glance — who is winning, how deep the pool is, how old, and its links ----------
let pulseW: Win = 'h24';
const tokenInfo: Record<string, TokenInfo | null | undefined> = {};
const PULSE_W: [Win, string][] = [['m5', '5M'], ['h1', '1H'], ['h6', '6H'], ['h24', '24H']];
const LINK_IC: Record<string, string> = {
  web: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 2.5 15.4 0 18M12 3c-2.5 2.6-2.5 15.4 0 18"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.8 3h3.1l-6.8 7.8L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.3-8.4L2 3h6.4l4.4 5.8L17.8 3Zm-1.1 16.2h1.7L7.4 4.7H5.6l11.1 14.5Z"/></svg>',
  tg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21.4 4.3 18.3 19c-.2 1-.8 1.3-1.7.8l-4.6-3.4-2.2 2.1c-.3.3-.5.5-1 .5l.3-4.7 8.6-7.8c.4-.3-.1-.5-.6-.2L6.5 13 2 11.6c-1-.3-1-1 .2-1.5L20 3.2c.8-.3 1.6.2 1.4 1.1Z"/></svg>',
  dc: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.3 5.3A16.5 16.5 0 0 0 15.2 4l-.5 1a15 15 0 0 0-5.4 0l-.5-1a16.5 16.5 0 0 0-4.1 1.3C2.1 9.2 1.4 13 1.7 16.8a16.6 16.6 0 0 0 5 2.5l1.1-1.7a10.7 10.7 0 0 1-1.7-.8l.4-.3a11.9 11.9 0 0 0 11 0l.4.3-1.7.8 1.1 1.7a16.6 16.6 0 0 0 5-2.5c.4-4.4-.7-8.2-3-11.5ZM8.7 14.5c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Zm6.6 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Z"/></svg>',
};
function pulseHtml(k: string) {
  const p = DEX_POOLS[k]; if (!p) return '';
  const st = p.st, w = pulseW;
  const chips = `<div class="pwin">${PULSE_W.map(([id, n]) => { const c = st ? st.chg[id] : NaN; return `<button data-pw="${id}" class="${id === w ? 'on' : ''}"><span>${n}</span><b class="${c >= 0 ? 'up' : 'dn'}">${isFinite(c) ? (c >= 0 ? '+' : '') + (Math.abs(c) >= 1000 ? Math.round(c).toLocaleString('en-US') : c.toFixed(1)) + '%' : '—'}</b></button>`; }).join('')}</div>`;
  let mood = '';
  if (st) {
    const b = st.buys[w], s = st.sells[w], tot = b + s, pb = tot ? b / tot * 100 : 50;
    const who = !tot ? 'No trades yet' : pb >= 55 ? 'Buyers are in control' : pb <= 45 ? 'Sellers are in control' : 'Buyers and sellers are even';
    const by = st.buyers?.[w], sy = st.sellers?.[w];
    mood = `<div class="pmood"><div class="pmt"><b class="${pb >= 55 ? 'up' : pb <= 45 ? 'dn' : ''}">${who}</b><span>Vol ${money(st.vol[w])}</span></div>`
      + `<div class="pbar"><i class="pb" style="width:${pb.toFixed(1)}%"></i><i class="ps"></i></div>`
      + `<div class="pml"><span class="up">${b.toLocaleString('en-US')} buys${by ? ` · ${by.toLocaleString('en-US')} wallets` : ''}</span><span class="dn">${s.toLocaleString('en-US')} sells${sy ? ` · ${sy.toLocaleString('en-US')} wallets` : ''}</span></div></div>`;
  }
  // depth: a pool much smaller than the coin's value moves a lot on small trades
  const thin = p.liq > 0 && (p.liq < 20000 || (p.mcap > 0 && p.liq / p.mcap < 0.02));
  const tile = (t: string, v: string, note = '', warn = false) => `<div class="ptile${warn ? ' warn' : ''}"><span>${t}</span><b>${v}</b>${note ? `<small>${note}</small>` : ''}</div>`;
  const tiles = `<div class="ptiles">${tile('Liquidity', p.liq ? '$' + fmtBig(p.liq) : '—', thin ? 'Thin — price moves fast' : p.liq ? 'Pool depth' : '', thin)}${tile('Market cap', p.mcap ? '$' + fmtBig(p.mcap) : st?.fdv ? '$' + fmtBig(st.fdv) : '—', p.mcap ? '' : st?.fdv ? 'Fully diluted' : '')}${tile('Age', st?.created ? ageOf(st.created) : '—', st?.created && Date.now() - st.created < 864e5 ? 'Brand new' : '')}</div>`;
  const tok = p.token || '', ti = tok ? tokenInfo[p.net + ':' + tok] : null;
  if (tok && ti === undefined) { tokenInfo[p.net + ':' + tok] = null; void dexTokenInfo(p.net, tok).then(v => { tokenInfo[p.net + ':' + tok] = v; if (v) setLinks(p.net, tok, !!(v.web.length || v.x || v.tg || v.dc)); if (symKey === k) paintSymData(); }); }
  const links: string[] = [];
  if (ti) {
    for (const u of ti.web) links.push(`<a class="plink" href="${esc(u)}" target="_blank" rel="noopener">${LINK_IC.web}<span>${esc(u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, ''))}</span></a>`);
    if (ti.x) links.push(`<a class="plink" href="https://x.com/${esc(ti.x)}" target="_blank" rel="noopener">${LINK_IC.x}<span>@${esc(ti.x)}</span></a>`);
    if (ti.tg) links.push(`<a class="plink" href="https://t.me/${esc(ti.tg)}" target="_blank" rel="noopener">${LINK_IC.tg}<span>Telegram</span></a>`);
    if (ti.dc) links.push(`<a class="plink" href="${esc(ti.dc)}" target="_blank" rel="noopener">${LINK_IC.dc}<span>Discord</span></a>`);
  }
  // what people say about it right now, even when the coin lists no links
  if (tok) links.push(`<a class="plink" href="https://x.com/search?q=${encodeURIComponent(tok)}&f=live" target="_blank" rel="noopener">${LINK_IC.x}<span>Posts about it</span></a>`);
  return `<div class="pulse">${chips}${mood}${tiles}${links.length ? `<div class="plinks">${links.join('')}</div>` : ''}${ti?.desc ? `<p class="pdesc">${esc(ti.desc)}</p>` : ''}</div>`;
}

let trLive: (() => void) | null = null, trTimer = 0, trCache: { k: string; list: DexTrade[]; at: number } = { k: '', list: [], at: 0 };
function paintSymDex() {
  const el = document.getElementById('symDex'); clearInterval(trTimer); trTimer = 0; trLive?.(); trLive = null;
  if (!el || !isDex(symKey)) return;
  const k = symKey, p = DEX_POOLS[k];
  if (!p) { el.innerHTML = SKEL(); return; }
  if (symTab === 'sf') {
    if (!p.token || !canCheck(p.net)) { el.innerHTML = `<div class="sfnote">The safety check does not cover ${esc(chainName(p.net))} yet.</div>`; return; }
    const r = safetyOf(p.net, p.token); if (!r) { void checkSafety(p.net, p.token); el.innerHTML = sfCardHtml(k) + SKEL(4); return; }
    const ord = (f: { ok: true | false | 'warn' }) => f.ok === false ? 0 : f.ok === 'warn' ? 1 : 2;
    el.innerHTML = sfCardHtml(k) + `<div class="sflist">${[...r.flags].sort((a, b) => ord(a) - ord(b)).map(f => `<div class="sfrow"><i class="${f.ok === true ? 'ok' : f.ok === 'warn' ? 'w' : 'no'}">${f.ok === true ? '✓' : f.ok === 'warn' ? '!' : '✕'}</i><span>${esc(f.t)}</span></div>`).join('')}</div>`
      + `<div class="sfnote">${r.holderCount ? r.holderCount.toLocaleString('en-US') + ' holders · ' : ''}Checked ${ageOf(r.at)} ago. A check lowers the risk — it can't promise a coin is safe. Never invest more than you can lose.</div>`;
  } else if (symTab === 'hd') {
    const r = p.token && canCheck(p.net) ? safetyOf(p.net, p.token) : undefined;
    if (!r) { if (p.token && canCheck(p.net)) void checkSafety(p.net, p.token); el.innerHTML = p.token && canCheck(p.net) ? SKEL() : '<div class="sfnote">Holders are not available for this chain yet.</div>'; return; }
    if (!r.holders.length) { el.innerHTML = '<div class="sfnote">No holder list for this coin.</div>'; return; }
    const mx = Math.max(...r.holders.map(h => h.pct), 1);
    el.innerHTML = `<div class="trsum"><div>Top 10 wallets<b>${r.top10.toFixed(1)}%</b></div><div>Holders<b>${r.holderCount ? r.holderCount.toLocaleString('en-US') : '—'}</b></div></div>`
      + `<div class="hdrow trhd"><span>#</span><span style="text-align:left">Wallet</span><span>Share</span><span></span></div>`
      + r.holders.map((h, i) => `<div class="hdrow"><span>${i + 1}</span><span style="text-align:left">${esc(shortAddr(h.addr))}${h.tag ? ` <small style="color:var(--pa)">${esc(h.tag === 'Pool' ? 'Pool · not bought yet' : h.tag)}</small>` : ''}</span><span>${h.pct.toFixed(2)}%</span><span><span class="hdbar"><i style="width:${(h.pct / mx * 100).toFixed(1)}%"></i></span></span></div>`).join('');
  } else if (symTab === 'tr') {
    const draw = () => {
      const box = document.getElementById('symDex'); if (!box || symKey !== k || symTab !== 'tr') { clearInterval(trTimer); return; }
      // live trades read from the chain first, then the older history (each trade once)
      const seen = new Set<string>(), L: DexTrade[] = [];
      for (const t of [...liveRecent(p.net, p.addr), ...(trCache.k === k ? trCache.list : [])]) { const id = t.tx.toLowerCase(); if (t.tx && seen.has(id)) continue; seen.add(id); L.push(t); }
      L.sort((a, b) => b.t - a.t);
      if (!L.length) { box.innerHTML = SKEL(); return; }
      const bu = L.filter(t => t.buy), se = L.filter(t => !t.buy), sum = (a: DexTrade[]) => a.reduce((x, t) => x + t.usd, 0);
      const ago = (t: number) => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? Math.round(s) + 's' : s < 3600 ? Math.round(s / 60) + 'm' : Math.round(s / 3600) + 'h'; };
      box.innerHTML = `<div class="trsum"><div>Bought (last ${L.length} trades)<b style="color:#089981">$${fmtBig(sum(bu))}</b></div><div>Sold<b style="color:#f23645">$${fmtBig(sum(se))}</b></div></div>`
        + `<div class="trrow trhd"><span>Time</span><span>Type · USD</span><span>Price</span><span>Wallet</span></div>`
        + L.slice(0, 60).map(t => `<div class="trrow ${t.buy ? 'b' : 's'}${t.usd >= 10000 ? ' whale' : ''}"><span>${ago(t.t)}</span><span><span class="k">${t.buy ? 'Buy' : 'Sell'}</span> $${fmtBig(t.usd)}${t.usd >= 10000 ? ' 🐋' : ''}</span><span>$${fmtW(t.price)}</span><span>${esc(shortAddr(t.who))}</span></div>`).join('');
    };
    const pull = async () => { try { const L = await dexTrades(p.net, p.addr); if (symKey === k) { trCache = { k, list: L, at: Date.now() }; draw(); } } catch { if (symKey === k && trCache.k !== k) { const b = document.getElementById('symDex'); if (b) b.innerHTML = '<div class="sfnote">Could not load trades right now — retrying</div>'; } } };
    draw(); if (trCache.k !== k || Date.now() - trCache.at > 10000) void pull();
    let dirty = false, n = 0;
    trLive = liveTrades(p.net, p.addr, p.token, () => DEX_POOLS[k]?.price ?? 0, () => { dirty = true; });
    // redraw each second (ages tick, new trades slide in); the history is fetched again only once a minute
    trTimer = window.setInterval(() => { if (symKey !== k || symTab !== 'tr' || !$('symS').classList.contains('open')) { clearInterval(trTimer); trLive?.(); trLive = null; return; } n++; if (dirty || n % 5 === 0) { dirty = false; draw(); } if (n % 300 === 0) void pull(); }, 1000);
  }
}
// a shared chart link lands straight on the chart
if (DEEP) setTimeout(() => hideHome(false), 0);
