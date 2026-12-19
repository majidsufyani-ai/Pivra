/**
 * Share the chart as a picture: the chart as it is on screen, with a Pivra header
 * (logo, coin, timeframe, price, change), a faint Pivra mark in the middle and the link at the bottom.
 * On phones it opens the share sheet; elsewhere the picture is downloaded.
 */
const LOGO_PATHS = ['M18 54V12', 'M18 42 L30 30 L38 36 L50 16', 'M40 16h10v10'];

function drawLogo(g: CanvasRenderingContext2D, x: number, y: number, s: number, bg: string, ink: string, alpha = 1) {
  g.save(); g.globalAlpha = alpha; g.translate(x, y); g.scale(s / 64, s / 64);
  g.fillStyle = bg; g.beginPath(); (g as any).roundRect ? (g as any).roundRect(0, 0, 64, 64, 18) : g.rect(0, 0, 64, 64); g.fill();
  g.translate(9, 9); g.scale(0.72, 0.72);
  g.strokeStyle = ink; g.lineWidth = 7; g.lineCap = 'round'; g.lineJoin = 'round';
  for (const p of LOGO_PATHS) g.stroke(new Path2D(p));
  g.restore();
}

/** the document whose chart is shown: in a multi-chart layout, the chosen chart's frame */
function chartDoc(): Document {
  if (document.body.classList.contains('split')) {
    const f = document.querySelector<HTMLIFrameElement>('.lgrid iframe.act') ?? document.querySelector<HTMLIFrameElement>('.lgrid iframe');
    try { if (f?.contentDocument?.getElementById('chart')) return f.contentDocument; } catch { /* other origin */ }
  }
  return document;
}

const txt = (d: Document, id: string) => (d.getElementById(id)?.textContent ?? '').replace(/^[·\s]+/, '').trim();

/** the background colour as [r,g,b] */
function rgbOf(css: string): [number, number, number] {
  const t = document.createElement('canvas').getContext('2d')!; t.fillStyle = css; t.fillRect(0, 0, 1, 1);
  const p = t.getImageData(0, 0, 1, 1).data; return [p[0], p[1], p[2]];
}
function behindMark(c: HTMLCanvasElement, k: number, W: number, top: number, h: number, bg: string, light: boolean) {
  const x0 = 0, y0 = Math.round(top * k), w = c.width, hh = Math.round(h * k);
  const m = document.createElement('canvas'); m.width = w; m.height = hh;
  const mg = m.getContext('2d')!; mg.scale(k, k);
  const ms = Math.min(W, h) * 0.16;
  mg.font = `800 ${Math.round(ms * 0.72)}px -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif`;
  const tw = mg.measureText('Pivra').width, gap = ms * 0.25, wx = (W - ms - gap - tw) / 2, wy = (h - ms) / 2;
  drawLogo(mg, wx, wy, ms, '#000', '#fff');   // the arrow is cut out of the square (white = no tint)
  mg.fillStyle = '#000'; mg.textBaseline = 'middle'; mg.fillText('Pivra', wx + ms + gap, wy + ms / 2);
  const g = c.getContext('2d')!, img = g.getImageData(x0, y0, w, hh), mk = mg.getImageData(0, 0, w, hh).data, px = img.data;
  const [br, bgg, bb] = rgbOf(bg), tint: [number, number, number] = light ? [107, 114, 128] : [156, 163, 175], a = light ? 0.07 : 0.06;
  for (let i = 0; i < px.length; i += 4) {
    const m4 = mk[i + 3]; if (!m4) continue;
    if (Math.abs(px[i] - br) > 6 || Math.abs(px[i + 1] - bgg) > 6 || Math.abs(px[i + 2] - bb) > 6) continue;   // something is drawn here: leave it
    const f = a * m4 / 255 * (1 - mk[i] / 255);
    px[i] += (tint[0] - px[i]) * f; px[i + 1] += (tint[1] - px[i + 1]) * f; px[i + 2] += (tint[2] - px[i + 2]) * f;
  }
  g.putImageData(img, x0, y0);
}
/** the coin's own logo in the header (BTC for BTC/USDT), round; a coloured letter when it cannot be drawn */
async function coinLogo(g: CanvasRenderingContext2D, d: Document, x: number, y: number, s: number, fallback: string) {
  const el = d.getElementById('lgLogo'), src = el?.querySelector('img')?.src, letter = (el?.querySelector<HTMLElement>('[data-l]')?.dataset.l || el?.textContent || '').trim().charAt(0);
  const color = el?.querySelector<HTMLElement>('[data-c]')?.dataset.c || fallback;
  if (src) {
    const img = new Image(); img.crossOrigin = 'anonymous';
    const ok = await new Promise<boolean>(res => { img.onload = () => res(true); img.onerror = () => res(false); img.src = src; setTimeout(() => res(false), 2500); });
    if (ok) {
      // a picture from a site that does not allow it would block the whole image: test first
      try { const t = document.createElement('canvas'); t.width = t.height = 2; const tg = t.getContext('2d')!; tg.drawImage(img, 0, 0, 2, 2); tg.getImageData(0, 0, 1, 1);
        g.save(); g.beginPath(); g.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2); g.clip(); g.drawImage(img, x, y, s, s); g.restore(); return; } catch { /* fall through */ }
    }
  }
  g.save(); g.fillStyle = color; g.beginPath(); g.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fff'; g.font = `700 ${Math.round(s * 0.45)}px -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText((letter || '?').toUpperCase(), x + s / 2, y + s / 2 + 1); g.restore();
}

export async function buildChartImage(): Promise<{ blob: Blob; name: string; title: string; url: string }> {
  const d = chartDoc(), host = d.getElementById('chart');
  if (!host) throw new Error('no chart');
  const r = host.getBoundingClientRect(); if (r.width < 50 || r.height < 50) throw new Error('chart hidden');
  const cs = getComputedStyle(d.documentElement);
  const v = (n: string, f: string) => cs.getPropertyValue(n).trim() || f;
  const light = d.documentElement.classList.contains('th-light');
  const bg = light ? '#ffffff' : v('--bg', '#0b0f14'), ink = v('--t-hi', light ? '#12141a' : '#e8edf3'), mute = v('--t-5', '#8a94a3');
  const pa = '#7b6cff', up = v('--up', '#0a9f77'), dn = v('--dn', '#e5384c');
  // full detail: the picture uses the chart's own pixel density (3× on most phones), never less than 2×
  const layers = Array.from(host.querySelectorAll('canvas')).filter(cv => { const b = cv.getBoundingClientRect(); return b.width && b.height && getComputedStyle(cv).display !== 'none'; });
  const k = Math.max(2, ...layers.map(cv => cv.width / cv.getBoundingClientRect().width).filter(isFinite));
  const W = Math.round(r.width), headH = 64, footH = 34, H = Math.round(r.height) + headH + footH;
  const c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k);
  const g = c.getContext('2d')!; g.scale(k, k); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  // the chart: every canvas layer, where it sits on screen
  for (const cv of layers) {
    const b = cv.getBoundingClientRect();
    try { g.drawImage(cv, b.left - r.left, b.top - r.top + headH, b.width, b.height); } catch { /* tainted layer */ }
  }
  // a very faint grey Pivra mark BEHIND the chart: it only tints the empty background, never a candle, line or label
  try { behindMark(c, k, W, headH, r.height, bg, light); } catch { /* no mark */ }
  // header
  g.fillStyle = bg; g.fillRect(0, 0, W, headH);
  g.fillStyle = light ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.08)'; g.fillRect(0, headH - 1, W, 1);
  await coinLogo(g, d, 14, 14, 36, pa);
  const font = (w: number, s: number) => `${w} ${s}px -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif`;
  const sym = txt(d, 'lgSym') || 'Chart', tf = txt(d, 'lgTf'), ex = txt(d, 'lgEx'), last = txt(d, 'lgLast'), chg = txt(d, 'lgChg');
  g.textBaseline = 'alphabetic';
  g.font = font(700, 18); g.fillStyle = ink; g.fillText(sym, 62, 31);
  const sw = g.measureText(sym).width;
  g.font = font(500, 13); g.fillStyle = mute; g.fillText([tf, ex].filter(Boolean).join(' · '), 62 + sw + 8, 31);
  g.font = font(600, 14); g.fillStyle = ink; g.fillText(last, 62, 51);
  if (chg) { const lw = g.measureText(last).width; g.fillStyle = chg.trim().startsWith('-') || chg.includes('−') ? dn : up; g.fillText(chg, 62 + lw + 8, 51); }
  g.textAlign = 'right'; g.font = font(800, 20); g.fillStyle = ink; g.fillText('Pivra', W - 14, 39); g.textAlign = 'left';
  // footer
  const fy = headH + r.height;
  g.fillStyle = bg; g.fillRect(0, fy, W, footH);
  g.fillStyle = light ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.08)'; g.fillRect(0, fy, W, 1);
  const link = (location.host + location.pathname).replace(/\/$/, '');
  const when = new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  g.font = font(600, 12); g.fillStyle = pa; g.fillText(link, 14, fy + 22);
  g.textAlign = 'right'; g.fillStyle = mute; g.font = font(500, 12); g.fillText(when, W - 14, fy + 22); g.textAlign = 'left';
  const blob: Blob = await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('no image')), 'image/png'));
  const safe = (sym + (tf ? '-' + tf : '')).replace(/[^A-Za-z0-9._-]+/g, '-');
  const st = ((d.defaultView ?? window) as any).__state, base = location.origin + location.pathname;
  const url = st?.symbol ? `${base}?c=${encodeURIComponent(st.symbol)}&tf=${encodeURIComponent(st.tf || '')}` : base;
  return { blob, name: `Pivra-${safe}.png`, title: `${sym}${tf ? ' · ' + tf : ''} — Pivra`, url };
}

export async function shareChart(toast: (m: string) => void) {
  let img: Awaited<ReturnType<typeof buildChartImage>>;
  try { img = await buildChartImage(); } catch { toast('Could not capture the chart'); return; }
  const file = new File([img.blob], img.name, { type: 'image/png' });
  const nav = navigator as any;
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: img.title, text: img.title + '\nLive chart: ' + img.url }); return; }
    catch (e: any) { if (e?.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(img.blob); a.download = img.name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Chart image saved');
}
