/**
 * Several charts at once. Each chart is a full Pivra app in its own frame (?cell=N),
 * so every chart keeps its own coin, timeframe, indicators and Market Eye.
 * The page around them only lays the frames out and passes messages between them
 * (linked symbol, synced crosshair).
 */
export interface LayoutDef { id: string; n: number; cols: string; rows: string; areas?: string[]; label: string; mobile: boolean; desktop: boolean }
export const LAYOUTS: LayoutDef[] = [
  { id: '1', n: 1, cols: '1fr', rows: '1fr', label: '1 chart', mobile: true, desktop: true },
  { id: '2v', n: 2, cols: '1fr', rows: '1fr 1fr', label: '2 stacked', mobile: true, desktop: true },
  { id: '2h', n: 2, cols: '1fr 1fr', rows: '1fr', label: '2 side by side', mobile: false, desktop: true },
  { id: '3v', n: 3, cols: '1fr', rows: '1fr 1fr 1fr', label: '3 stacked', mobile: true, desktop: false },
  { id: '3h', n: 3, cols: '1fr 1fr 1fr', rows: '1fr', label: '3 side by side', mobile: false, desktop: true },
  { id: '3l', n: 3, cols: '2fr 1fr', rows: '1fr 1fr', areas: ['"a b" "a c"'], label: '1 big + 2', mobile: false, desktop: true },
  { id: '4', n: 4, cols: '1fr 1fr', rows: '1fr 1fr', label: '2 × 2', mobile: true, desktop: true },
  { id: '4v', n: 4, cols: '1fr', rows: '1fr 1fr 1fr 1fr', label: '4 stacked', mobile: true, desktop: false },
  { id: '4h', n: 4, cols: '1fr 1fr 1fr 1fr', rows: '1fr', label: '4 side by side', mobile: false, desktop: true },
  { id: '5', n: 5, cols: 'repeat(6,1fr)', rows: '1fr 1fr', areas: ['"a a b b c c" "d d d e e e"'], label: '3 + 2', mobile: false, desktop: true },
  { id: '6', n: 6, cols: '1fr 1fr 1fr', rows: '1fr 1fr', label: '3 × 2', mobile: false, desktop: true },
];
export interface LayoutState { id: string; sym: boolean; cross: boolean }
const KEY = 'pivra_layout';
export function getLayout(): LayoutState {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v && LAYOUTS.some(l => l.id === v.id)) return { sym: false, cross: true, ...v }; } catch { /* ignore */ }
  return { id: '1', sym: false, cross: true };
}
export function setLayout(s: LayoutState) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ } }
export const isPhone = () => { let w = innerWidth; try { w = (window.top ?? window).innerWidth; } catch { /* other origin */ } return Math.min(screen.width, screen.height) < 600 || w < 700; };
/** this frame's chart number (0 = the page itself) */
export const CELL = +(new URLSearchParams(location.search).get('cell') || 0);
export const layoutDef = (id: string) => LAYOUTS.find(l => l.id === id) ?? LAYOUTS[0];
/** a layout that fits this screen (a 6-chart desktop layout opened on a phone falls back to 2×2) */
export function activeLayout(): LayoutDef {
  const l = layoutDef(getLayout().id), phone = isPhone();
  if (phone ? l.mobile : l.desktop) return l;
  return phone ? (l.n >= 4 ? layoutDef('4') : l.n >= 2 ? layoutDef('2v') : LAYOUTS[0]) : (l.n >= 4 ? layoutDef('4') : l.n >= 2 ? layoutDef('2h') : LAYOUTS[0]);
}
export const isContainer = () => CELL === 0 && window.top === window && activeLayout().n > 1;

/** Lays the chart frames out over the page (the markets home and its tabs stay on top of them).
 *  onMsg gets the messages the frames send; it returns true when it handled one itself. */
export function mountGrid(onMsg: (m: any, from: number) => boolean, shared = false) {
  const L = activeLayout();
  document.body.classList.add('split'); if (shared) document.body.classList.add('gshared');
  const st = document.createElement('style');
  st.textContent = `body.split .app{display:none!important}
.lgrid{position:fixed;inset:env(safe-area-inset-top) 0 0 0;z-index:5;display:grid;gap:3px;padding:0;background:#000}
.lgrid>div{position:relative;overflow:hidden;min-height:0;min-width:0;border-radius:6px}
.lgrid iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block;border-radius:6px;background:#0f1218;outline:1px solid transparent;outline-offset:-1px;transition:outline-color .15s}
.lgrid iframe.act{outline-color:#7b6cff}
body.gshared .lgrid{inset:48px 0 0 52px;background:var(--line,#1f2731)}body.gshared.side .lgrid{right:var(--sidew,300px)}
body.gshared .lgrid iframe{border-radius:0}body.gshared .lgrid>div{border-radius:0}`;
  document.head.appendChild(st);
  const g = document.createElement('div'); g.className = 'lgrid';
  g.style.gridTemplateColumns = L.cols; g.style.gridTemplateRows = L.rows;
  if (L.areas) g.style.gridTemplateAreas = L.areas[0];
  const frames: HTMLIFrameElement[] = [];
  for (let k = 1; k <= L.n; k++) {
    const f = document.createElement('iframe');
    f.setAttribute('scrolling', 'no'); const src = `${location.pathname}?cell=${k}${shared ? '&slim=1' : ''}&b=${encodeURIComponent(document.lastModified)}`; setTimeout(() => { f.src = src; }, (k - 1) * 900); // the page's own date: frames never run an older cached build f.title = `Chart ${k}`;
    if (L.areas) f.style.gridArea = 'abcdef'[k - 1];
    const box = document.createElement('div'); if (L.areas) { box.style.gridArea = f.style.gridArea; f.style.gridArea = ''; }
    box.appendChild(f); g.appendChild(box); frames.push(f);
  }
  document.body.appendChild(g);
  let active = 0; frames[0].classList.add('act');
  const send = (to: number, msg: unknown) => frames[to]?.contentWindow?.postMessage(msg, location.origin === 'null' || location.protocol === 'file:' ? '*' : location.origin);
  window.addEventListener('message', e => {
    const m = e.data; if (!m || typeof m !== 'object' || !m.pv) return;
    const from = frames.findIndex(f => f.contentWindow === e.source); if (from < 0) return;
    if (m.pv === 'active' && from !== active) { frames[active].classList.remove('act'); active = from; frames[from].classList.add('act'); }
    if (onMsg(m, from)) return;
    const s = getLayout();
    if (m.pv === 'sym' && s.sym) frames.forEach((_, i) => { if (i !== from) send(i, { pv: 'setsym', s: m.s }); });
    else if (m.pv === 'cross' && s.cross) frames.forEach((_, i) => { if (i !== from) send(i, { pv: 'setcross', t: m.t }); });
    else if (m.pv === 'sync') frames.forEach((_, i) => { if (i !== from) send(i, { pv: 'sync' }); });
  });
  /** open a coin on the chart the user last touched */
  return { openOnActive: (s: string) => send(active, { pv: 'setsym', s }), toActive: (msg: unknown) => send(active, msg), active: () => active, n: L.n };
}
