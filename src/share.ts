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

export async function buildChartImage(): Promise<{ blob: Blob; name: string; title: string }> {
  const d = chartDoc(), host = d.getElementById('chart');
  if (!host) throw new Error('no chart');
  const r = host.getBoundingClientRect(); if (r.width < 50 || r.height < 50) throw new Error('chart hidden');
  const cs = getComputedStyle(d.documentElement);
  const v = (n: string, f: string) => cs.getPropertyValue(n).trim() || f;
  const light = d.documentElement.classList.contains('th-light');
  const bg = light ? '#ffffff' : v('--bg', '#0b0f14'), ink = v('--t-hi', light ? '#12141a' : '#e8edf3'), mute = v('--t-5', '#8a94a3');
  const pa = '#7b6cff', up = v('--up', '#0a9f77'), dn = v('--dn', '#e5384c');
  // sharp image: the chart is redrawn at 3× (2× on wide screens) just for the picture, whatever the screen's own density
  const k = r.width > 1000 ? 2 : 3, ch = ((d.defaultView ?? window) as any).__chart;
  try { ch?.hiRes?.(k); } catch { /* draw what is on screen */ }
  const W = Math.round(r.width), headH = 64, footH = 34, H = Math.round(r.height) + headH + footH;
  const c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k);
  const g = c.getContext('2d')!; g.scale(k, k); g.imageSmoothingQuality = 'high';
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  // the chart: every canvas layer, where it sits on screen
  for (const cv of Array.from(host.querySelectorAll('canvas'))) {
    const b = cv.getBoundingClientRect(); if (!b.width || !b.height || getComputedStyle(cv).display === 'none') continue;
    try { g.drawImage(cv, b.left - r.left, b.top - r.top + headH, b.width, b.height); } catch { /* tainted layer */ }
  }
  try { ch?.endHiRes?.(); } catch { /* back to screen density */ }
  // a very faint grey Pivra mark in the middle of the chart
  const wm = light ? '#6b7280' : '#9ca3af', wa = light ? 0.06 : 0.07;
  const ms = Math.min(W, r.height) * 0.16;
  g.save(); g.font = `800 ${Math.round(ms * 0.72)}px -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif`;
  const tw = g.measureText('Pivra').width, gap = ms * 0.25, wx = (W - ms - gap - tw) / 2, wy = headH + (r.height - ms) / 2;
  drawLogo(g, wx, wy, ms, wm, bg, wa);
  g.globalAlpha = wa; g.fillStyle = wm; g.textBaseline = 'middle'; g.fillText('Pivra', wx + ms + gap, wy + ms / 2); g.restore();
  // header
  g.fillStyle = bg; g.fillRect(0, 0, W, headH);
  g.fillStyle = light ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.08)'; g.fillRect(0, headH - 1, W, 1);
  drawLogo(g, 14, 14, 36, pa, '#fff');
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
  return { blob, name: `Pivra-${safe}.png`, title: `${sym}${tf ? ' · ' + tf : ''} — Pivra` };
}

export async function shareChart(toast: (m: string) => void) {
  let img: Awaited<ReturnType<typeof buildChartImage>>;
  try { img = await buildChartImage(); } catch { toast('Could not capture the chart'); return; }
  const file = new File([img.blob], img.name, { type: 'image/png' });
  const nav = navigator as any;
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: img.title, text: img.title + '\n' + location.origin + location.pathname }); return; }
    catch (e: any) { if (e?.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(img.blob); a.download = img.name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Chart image saved');
}
