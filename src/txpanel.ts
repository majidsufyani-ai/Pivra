// Trades under the chart (on-chain coins): every buy and sell as it happens, read straight from the chain, on top of
// the recent history. Tabs: Trades, Top traders (who bought and sold the most in the trades shown) and Holders.
// Tapping a wallet shows only that wallet's trades. The panel can be closed; a "Trades" button brings it back.
import { DEX_POOLS, dexTrades, type DexTrade } from './sources';
import { liveTrades, liveRecent } from './live';
import { safetyOf, checkSafety, canCheck, onSafety, shortAddr } from './safety';

const $ = (id: string) => document.getElementById(id)!;
const LS = 'pivra_txp', LSH = 'pivra_txh';
let key = '', tab: 'tr' | 'tt' | 'hd' = 'tr', who = '', hist: DexTrade[] = [], stopLive: (() => void) | null = null, timer = 0, dirty = true, histAt = 0;
let open = (() => { try { return localStorage.getItem(LS) !== '0'; } catch { return true; } })();

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const usd = (v: number) => v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : v >= 1 ? v.toFixed(0) : v.toFixed(2);
const px = (v: number) => { if (!(v > 0)) return '—'; if (v >= 1) return v.toLocaleString('en-US', { maximumFractionDigits: 4 }); const z = Math.floor(-Math.log10(v)); return v.toFixed(Math.min(12, z + 4)); };
const amt = (v: number) => v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : v.toFixed(v >= 1 ? 1 : 4);
const ago = (t: number) => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? Math.floor(s) + 's' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : Math.floor(s / 86400) + 'd'; };

function trades(): DexTrade[] {
  const p = DEX_POOLS[key]; if (!p) return [];
  const seen = new Set<string>(), out: DexTrade[] = [];
  for (const t of [...liveRecent(p.net, p.addr), ...hist]) { const id = t.tx.toLowerCase(); if (t.tx && seen.has(id)) continue; seen.add(id); out.push(t); }
  return out.sort((a, b) => b.t - a.t);
}

function paint() {
  lensSoon();
  const box = $('txRows'); if (!open || !key) return;
  const p = DEX_POOLS[key];
  for (const b of document.querySelectorAll<HTMLElement>('#txp [data-tx]')) b.classList.toggle('on', b.dataset.tx === tab);
  if (tab === 'tr') {
    let L = trades(); if (who) L = L.filter(t => t.who === who);
    if (!L.length) { box.innerHTML = `<div class="txnote">${histAt ? (who ? 'No trades from this wallet in the trades loaded' : 'No trades yet — new ones appear here the moment they happen') : 'Loading trades…'}</div>`; return; }
    const head = who ? `<div class="txwho">Only ${esc(shortAddr(who))}<button data-clr>Show all</button></div>` : '';
    box.innerHTML = head + `<div class="txr txh"><span>Age</span><span>Type</span><span>USD</span><span class="txa">Amount</span><span>Price</span><span>Wallet</span></div>`
      + L.slice(0, 120).map(t => `<div class="txr ${t.buy ? 'b' : 's'}${t.usd >= 10000 ? ' w' : ''}"><span>${ago(t.t)}</span><span class="k">${t.buy ? 'Buy' : 'Sell'}</span><span>$${usd(t.usd)}</span><span class="txa">${amt(t.amt)}</span><span>${px(t.price)}</span><span>${t.who ? `<button data-who="${esc(t.who)}">${esc(shortAddr(t.who))}</button>` : '—'}</span></div>`).join('');
  } else if (tab === 'tt') {
    const m = new Map<string, { b: number; s: number; n: number }>();
    for (const t of trades()) { if (!t.who) continue; const x = m.get(t.who) ?? { b: 0, s: 0, n: 0 }; if (t.buy) x.b += t.usd; else x.s += t.usd; x.n++; m.set(t.who, x); }
    const L = [...m.entries()].sort((a, z) => (z[1].b + z[1].s) - (a[1].b + a[1].s)).slice(0, 60);
    if (!L.length) { box.innerHTML = `<div class="txnote">${histAt ? 'No wallets in the trades loaded yet' : 'Loading trades…'}</div>`; return; }
    box.innerHTML = `<div class="txnote sm">From the ${trades().length} latest trades</div><div class="txr txh tt"><span>#</span><span>Wallet</span><span>Bought</span><span>Sold</span><span>Net</span></div>`
      + L.map(([w, x], i) => { const net = x.s - x.b; return `<div class="txr tt"><span>${i + 1}</span><span><button data-who="${esc(w)}">${esc(shortAddr(w))}</button></span><span class="g">$${usd(x.b)}</span><span class="r">$${usd(x.s)}</span><span class="${net >= 0 ? 'g' : 'r'}">${net >= 0 ? '+' : '−'}$${usd(Math.abs(net))}</span></div>`; }).join('');
  } else {
    if (!p?.token || !canCheck(p.net)) { box.innerHTML = '<div class="txnote">Holders are not available for this chain yet</div>'; return; }
    const r = safetyOf(p.net, p.token);
    if (!r) { void checkSafety(p.net, p.token); box.innerHTML = '<div class="txnote">Loading holders…</div>'; return; }
    if (!r.holders.length) { box.innerHTML = '<div class="txnote">No holder list for this coin</div>'; return; }
    box.innerHTML = `<div class="txnote sm">Top 10 hold ${r.top10.toFixed(1)}%${r.holderCount ? ' · ' + r.holderCount.toLocaleString('en-US') + ' holders' : ''}</div><div class="txr txh hd"><span>#</span><span>Wallet</span><span>Share</span></div>`
      + r.holders.map((h, i) => `<div class="txr hd"><span>${i + 1}</span><span><button data-who="${esc(h.addr)}">${esc(shortAddr(h.addr))}</button>${h.tag ? ` <small>${esc(h.tag === 'Pool' ? 'Pool' : h.tag)}</small>` : ''}</span><span>${h.pct.toFixed(2)}%</span></div>`).join('');
  }
}

function layout() {
  const main = document.querySelector<HTMLElement>('.main'); if (!main) return;
  const on = !!key && open;
  main.classList.toggle('txon', on);
  $('txp').hidden = !on;
  $('txOpen').hidden = !key || open;
  window.dispatchEvent(new Event('resize'));
}

async function pullHist() {
  const k = key, p = DEX_POOLS[k]; if (!p) return;
  try { const L = await dexTrades(p.net, p.addr); if (k === key) { hist = L; histAt = Date.now(); dirty = true; } }
  catch { if (k === key && !histAt) { histAt = Date.now(); dirty = true; } }
}

function start() {
  stopLive?.(); stopLive = null; clearInterval(timer);
  const p = DEX_POOLS[key]; if (!p || !open) return;
  stopLive = liveTrades(p.net, p.addr, p.token, () => DEX_POOLS[key]?.price ?? 0, () => { dirty = true; });
  if (!histAt || Date.now() - histAt > 60000) void pullHist();
  let n = 0;
  // ages tick every second; new trades slide in as they arrive; the older history is fetched again every 5 minutes
  timer = window.setInterval(() => { n++; if (dirty || n % 2 === 0) { dirty = false; paint(); } if (n % 300 === 0) void pullHist(); }, 1000);
  paint();
}

/** the coin the chart shows (an on-chain pool key), or '' for any other chart */
export function txShow(k: string) {
  const dex = k.startsWith('DEX:') ? k : '';
  if (dex === key) { layout(); return; }
  key = dex; who = ''; hist = []; histAt = 0; tab = 'tr';
  stopLive?.(); stopLive = null; clearInterval(timer);
  layout();
  if (key) start();
}

function setOpen(v: boolean) {
  open = v; try { localStorage.setItem(LS, v ? '1' : '0'); } catch { /* storage off */ }
  layout();
  if (open) start(); else { stopLive?.(); stopLive = null; clearInterval(timer); }
  window.dispatchEvent(new Event('resize'));
}

// the panel's height, as a share of the chart area: dragged with the bar on top, kept for next time
function setH(pct: number) {
  const main = document.querySelector<HTMLElement>('.main'); if (!main) return;
  pct = Math.max(14, Math.min(78, pct));
  main.style.setProperty('--txh', pct.toFixed(1) + '%');
  try { localStorage.setItem(LSH, pct.toFixed(1)); } catch { /* storage off */ }
}
function grab() {
  const g = $('txGrab'); let y0 = 0, h0 = 0, H = 1, on = false;
  g.addEventListener('pointerdown', e => {
    const main = document.querySelector<HTMLElement>('.main')!; H = main.clientHeight || 1; h0 = $('txp').offsetHeight; y0 = e.clientY; on = true;
    g.classList.add('drag'); g.setPointerCapture(e.pointerId); e.preventDefault();
  });
  g.addEventListener('pointermove', e => { if (on) setH((h0 + y0 - e.clientY) / H * 100); });
  const end = (e: PointerEvent) => { if (!on) return; on = false; g.classList.remove('drag'); try { g.releasePointerCapture(e.pointerId); } catch { /* released */ } window.dispatchEvent(new Event('resize')); };
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
}

export function txInit() {
  try { const h = +(localStorage.getItem(LSH) || 0); if (h) setH(h); } catch { /* storage off */ }
  grab();
  $('txClose').addEventListener('click', () => setOpen(false));
  $('txOpen').addEventListener('click', () => setOpen(true));
  $('txp').addEventListener('click', e => {
    const el = e.target as HTMLElement;
    const t = el.closest<HTMLElement>('[data-tx]'); if (t) { tab = t.dataset.tx as typeof tab; paint(); return; }
    const w = el.closest<HTMLElement>('[data-who]'); if (w) { who = who === w.dataset.who ? '' : w.dataset.who!; tab = 'tr'; $('txRows').scrollTop = 0; paint(); return; }
    if (el.closest('[data-clr]')) { who = ''; paint(); }
  });
  onSafety(() => { if (tab === 'hd') paint(); });
}

// Real glass over the trades: each bar button carries a magnified, darkened copy of the rows behind it,
// so the numbers slide behind the glass and bend through it like a lens (works on iPhone Safari too).
let lensHtml = '';
function lensOn() { return open && document.body.classList.contains('txunder'); }
function lensPlace() {
  const rows = $('txRows'); const rr = rows.getBoundingClientRect(); const st = rows.scrollTop;
  for (const b of document.querySelectorAll<HTMLElement>('.top .tb')) {
    const L = b.querySelector<HTMLElement>(':scope>.lens>.lensin'); if (!L) continue;
    const r = b.getBoundingClientRect();
    L.style.width = rr.width + 'px';
    L.style.left = (rr.left - r.left) + 'px'; L.style.top = (rr.top - r.top - st) + 'px';
    L.style.transformOrigin = `${r.left + r.width / 2 - rr.left}px ${r.top + r.height / 2 - rr.top + st}px`;
  }
}
function lens() {
  const bs = document.querySelectorAll<HTMLElement>('.top .tb');
  if (!lensOn()) { for (const b of bs) b.querySelector(':scope>.lens')?.remove(); lensHtml = ''; return; }
  const html = $('txRows').innerHTML;
  for (const b of bs) {
    if (!b.offsetParent) continue;
    let w = b.querySelector<HTMLElement>(':scope>.lens');
    if (!w) { w = document.createElement('i'); w.className = 'lens'; w.setAttribute('aria-hidden', 'true'); w.inert = true; w.innerHTML = '<div class="lensin txrows"></div>'; b.prepend(w); }
    const L = w.firstElementChild as HTMLElement; if (L.innerHTML !== html || !lensHtml) L.innerHTML = html;
  }
  lensHtml = html; lensPlace();
}
let lensRaf = 0;
function lensSoon() { if (!lensRaf) lensRaf = requestAnimationFrame(() => { lensRaf = 0; lens(); }); }

setTimeout(() => {
  $('txRows').addEventListener('scroll', () => requestAnimationFrame(lensPlace), { passive: true });
  addEventListener('resize', lensSoon);
  new MutationObserver(lensSoon).observe(document.body, { attributes: true, attributeFilter: ['class'] });
}, 0);
