/** Small logo of the exchange (DEX) a pool trades on, e.g. Raydium, PumpSwap, Uniswap.
 *  Tries a few spellings of the DEX id, remembers the one that worked, and falls back to a lettered badge. */
const BASE = 'https://dd.dexscreener.com/ds-data/dexes/';
const KEY = 'pivra_dxi4';
let known: Record<string, string> = {};
try { known = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* ignore */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(known)); } catch { /* full */ } };

function candidates(id: string): string[] {
  const a = id.toLowerCase(), b = a.replace(/[^a-z0-9]/g, ''), c = a.split(/[-_]/)[0], d = a.replace(/[-_](v\d+|clmm|cpmm|amm|dlmm|dbc|damm.*|launchlab|pro|solana|bsc|base|ethereum|arbitrum|polygon|avalanche|robinhood|infinity).*$/, '');
  // the family name first (raydium-clmm → raydium, pump-fun → pumpfun): unknown names get a '?' picture, not an error
  return [...new Set([d.replace(/[^a-z0-9]/g, ''), d, a, b, c])].filter(Boolean);
}
const hue = (s: string) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
const letter = (id: string, name: string) =>
  `<span class="dxi dxl" style="background:hsl(${hue(id)} 55% 45%)">${(name || id || '?').replace(/[^A-Za-z0-9]/g, '').charAt(0).toUpperCase() || '?'}</span>`;

(window as any).__dxNext = (img: HTMLImageElement) => {
  const id = img.dataset.dx!, list = candidates(id), i = +(img.dataset.i || 0) + 1;
  if (i < list.length) { img.dataset.i = String(i); img.src = BASE + list[i] + '.png'; return; }
  known[id] = ''; save(); img.outerHTML = letter(id, img.alt);
};
(window as any).__dxOk = (img: HTMLImageElement) => {
  // the image service answers unknown names with a small 64px '?' picture: treat that as not found
  if (img.naturalWidth === 64 && img.naturalHeight === 64) { (window as any).__dxNext(img); return; }
  const id = img.dataset.dx!, n = candidates(id)[+(img.dataset.i || 0)];
  if (known[id] !== n) { known[id] = n; save(); }
};

export const dexLetter = (id: string, name = '') => letter(id, name);
export function dexIcon(id: string | undefined, name = ''): string {
  if (!id) return '';
  const k = known[id];
  if (k === '') return letter(id, name);
  const n = k ?? candidates(id)[0], i = k ? candidates(id).indexOf(k) : 0;
  return `<img class="dxi" alt="${name.replace(/"/g, '')}" data-dx="${id.replace(/"/g, '')}" data-i="${Math.max(0, i)}" src="${BASE}${n}.png" loading="lazy" onload="__dxOk(this)" onerror="__dxNext(this)">`;
}
