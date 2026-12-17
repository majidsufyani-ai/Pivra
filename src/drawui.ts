import { Drawings, TOOLS, TOOL, CATS, Store, Tool } from './drawings';
import type { Chart } from './engine';

const $ = (id: string) => document.getElementById(id)!;
const svg = (inner: string, cls = 'tic') => `<svg class="${cls}" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
/** TradingView's colour palette: greys, main colours, then six shades of each from light to dark */
const PAL_ROWS = [
  ['#ffffff', '#d1d4dc', '#b2b5be', '#9598a1', '#787b86', '#5d606b', '#434651', '#2a2e39', '#131722', '#000000'],
  ['#f23645', '#ff9800', '#ffeb3b', '#4caf50', '#089981', '#00bcd4', '#2962ff', '#673ab7', '#9c27b0', '#e91e63'],
  ['#fccbcd', '#ffe0b2', '#fff9c4', '#c8e6c9', '#ace5dc', '#b2ebf2', '#bbd9fb', '#d1c4e9', '#e1bee7', '#f8bbd0'],
  ['#faa1a4', '#ffcc80', '#fff59d', '#a5d6a7', '#70ccbd', '#80deea', '#90bff9', '#b39ddb', '#ce93d8', '#f48fb1'],
  ['#f77c80', '#ffb74d', '#fff176', '#81c784', '#42bda8', '#4dd0e1', '#5b9cf6', '#9575cd', '#ba68c8', '#f06292'],
  ['#f7525f', '#ffa726', '#ffee58', '#66bb6a', '#22ab94', '#26c6da', '#3179f5', '#7e57c2', '#ab47bc', '#ec407a'],
  ['#b22833', '#f57c00', '#fbc02d', '#388e3c', '#056656', '#0097a7', '#1848cc', '#512da8', '#7b1fa2', '#c2185b'],
  ['#801922', '#e65100', '#f57f17', '#1b5e20', '#00332a', '#006064', '#0c3299', '#311b92', '#4a148c', '#880e4f'],
];

const UTIL: Record<string, string> = {
  measure: '<path d="M4 19 19 4l5 5L9 24zM8 15l2 2M11 12l2 2M14 9l2 2M17 6l2 2"/>',
  eraser: '<path d="M10 23h14M5 17 15 7l6 6-8 8H9z M10 12l6 6"/>',
  keep: '<path d="M5 23l1-5L18 6l4 4-12 12zM15 9l4 4"/><rect x="18" y="18" width="7" height="6" rx="1"/><path d="M19.5 18v-2a2 2 0 0 1 4 0v2"/>',
  hide: '<path d="M3 14s4-7 11-7 11 7 11 7-4 7-11 7S3 14 3 14z"/><circle cx="14" cy="14" r="3.5"/>',
  lock: '<rect x="7" y="13" width="14" height="11" rx="2"/><path d="M10 13V9a4 4 0 0 1 8 0v4"/>',
  magnet: '<path d="M7 5h5v10a2 2 0 0 0 4 0V5h5v10a7 7 0 0 1-14 0zM7 10h5M16 10h5"/>',
  trash: '<path d="M6 8h16M11 8V5h6v3M8 8l1 16h10l1-16"/>',
  zin: '<circle cx="12" cy="12" r="8"/><path d="m18 18 6 6M12 8v8M8 12h8"/>',
  zout: '<circle cx="12" cy="12" r="8"/><path d="m18 18 6 6M8 12h8"/>',
  star: '<path d="m14 4 3 6.3 6.8.8-5 4.7 1.3 6.8L14 19.3 7.9 22.6l1.3-6.8-5-4.7 6.8-.8z"/>',
  pencil: '<path d="M5 23l1.5-5.5L18 6l4 4L10.5 21.5zM15.5 8.5l4 4"/>',
  undo: '<path d="M9 9H18a6 6 0 0 1 0 12h-6M9 9l4-4M9 9l4 4"/>',
  redo: '<path d="M19 9H10a6 6 0 0 0 0 12h6M19 9l-4-4M19 9l-4 4"/>',
  clone: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M6 18V8a2 2 0 0 1 2-2h10"/>',
  close: '<path d="M7 7l14 14M21 7 7 21"/>',
  cross: '<path d="M14 4v20M4 14h20"/>',
  tree: '<path d="M5 6h6v5H5zM5 17h6v5H5zM17 9h6v5h-6zM8 11v6M11 8.5h3.5v3H17M11 19.5h3.5v-6"/>',
  unlock: '<rect x="7" y="13" width="14" height="11" rx="2"/><path d="M10 13V9a4 4 0 0 1 7.5-2"/>',
};

/** tap that works reliably on iPhone even right after a drag: act on pointerup, ignore the click that may follow */
function onTap(el: HTMLElement, fn: (e: Event) => void) {
  let sx = 0, sy = 0, down = false, last = 0;
  el.addEventListener('pointerdown', e => { down = true; sx = e.clientX; sy = e.clientY; });
  el.addEventListener('pointerup', e => { if (!down) return; down = false; if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) return; last = Date.now(); fn(e); });
  el.addEventListener('pointercancel', () => { down = false; });
  el.addEventListener('click', e => { if (Date.now() - last < 700) return; fn(e); });
}

export function mountDrawingUI(ch: Chart, store: Store, toast: (m: string) => void) {
  const dw = new Drawings(ch, store);
  ch.overlay = dw;
  let tab = store.get('dtab', 'trend');
  let favs: string[] = store.get<string[]>('dfav', []);
  let favBar: boolean = store.get('dfavbar', false);
  let query = '';
  let confirmRemove = 0;

  // ---------- DOM ----------
  const host = document.createElement('div');
  host.innerHTML = `
  <div class="dsheet" id="dsheet">
    <div class="dgrab"></div>
    <div class="dhead"><b>Drawings</b><button class="dx" id="dClose" aria-label="Close">${svg(UTIL.close)}</button></div>
    <div class="dsrch">${svg('<circle cx="12" cy="12" r="7"/><path d="m17 17 6 6"/>')}<input id="dQ" placeholder="Search" autocomplete="off" spellcheck="false"></div>
    <div class="dtabs" id="dTabs"></div>
    <div class="dbody" id="dBody"></div>
    <label class="dfoot"><span>${svg(UTIL.pencil)}Show favorites on chart</span><input type="checkbox" id="dFavBar"><i class="sw"></i></label>
  </div>
  <div class="dfavs" id="dFavs"></div>
  <div class="dleft" id="dLeft"></div>
  <div class="dpill" id="dPill"><span id="dPillTxt"></span><button class="ddone" id="dDone">Done</button><button id="dPillX" aria-label="Cancel">${svg(UTIL.close)}</button></div>
  <div class="dbar" id="dBar">
    <span class="dgrip" id="dbGrip" aria-label="Move toolbar"><i></i><i></i><i></i><i></i><i></i><i></i></span>
    <button id="dbColor" aria-label="Colour" class="ul">${svg('<path d="M6 20.5l1.2-4.6L18.5 4.6l3.4 3.4L10.6 19.3zM16.4 6.7l3.4 3.4"/>')}<i class="und" id="dbSw"></i></button>
    <button id="dbText" aria-label="Edit text" class="ul">${svg('<path d="M7 6h14M14 6v15M11 21h6"/>')}<i class="und" id="dbTw"></i></button>
    <button id="dbWidth" aria-label="Line width" class="wide"><b id="dbLw">1px</b></button>
    <button id="dbDash" aria-label="Line style">${svg('<path d="M4 14h20"/>')}</button>
    <button id="dbDel" aria-label="Delete">${svg(UTIL.trash)}</button>
    <button id="dbMore" aria-label="More">${svg('<circle cx="7" cy="14" r="1.8"/><circle cx="14" cy="14" r="1.8"/><circle cx="21" cy="14" r="1.8"/>')}</button>
    <div class="dbmenu" id="dbMenu">
      <button id="dbLock"></button>
      <button id="dbClone">${svg(UTIL.clone)}<span>Clone</span></button>
    </div>
  </div>
  <div class="dsnack" id="dSnack"><span id="dSnackTxt"></span><button id="dSnackUndo">Undo</button></div>
  <div class="dsheet dsmall" id="dText"><div class="dgrab"></div><div class="dhead"><b id="dTextH">Text</b><button class="dx" id="dTextX" aria-label="Close">${svg(UTIL.close)}</button></div>
    <div class="dtxt"><textarea id="dTextIn" rows="4" spellcheck="false"></textarea><p class="dhint" id="dTextHint"></p><button class="dok" id="dTextOk">Save</button></div></div>
  <div class="dsheet dsmall" id="dPick"><div class="dgrab"></div><div class="dhead"><b id="dPickH">Emojis</b><button class="dx" id="dPickX" aria-label="Close">${svg(UTIL.close)}</button></div><div class="dpick" id="dPickG"></div></div>
  <input type="file" id="dImg" accept="image/*" style="display:none">
  <div class="dpal" id="dPal"><div class="pgrid" id="dPalG"></div><div class="psep"></div><div class="pcust" id="dPalC"></div>
    <div class="pop"><span>Opacity</span><div class="prow"><input type="range" id="dOp" min="0" max="100" step="1"><b id="dOpV">100%</b></div></div>
    <input type="color" id="dCol" class="pcolor"></div>`;
  const main = document.querySelector('.main')!;
  for (const el of Array.from(host.children)) (el.classList.contains('dsheet') || el.tagName === 'INPUT' ? document.body : main).appendChild(el);

  // ---------- sheet ----------
  const card = (tl: Tool) => {
    const fav = favs.includes(tl.id);
    return `<button class="dcard${tl.ready ? '' : ' soon'}${dw.tool === tl.id ? ' on' : ''}" data-tool="${tl.id}">
      ${svg(tl.icon)}<span>${esc(tl.name)}</span>
      <i class="dstar${fav ? ' fav' : ''}" data-star="${tl.id}">${svg(UTIL.star, 'st')}</i>${tl.ready ? '' : '<em>Soon</em>'}</button>`;
  };
  const util = (id: string, icon: string, label: string, on = false, extra = '') =>
    `<button class="dcard util${on ? ' on' : ''}" data-util="${id}">${svg(icon)}<span>${label}</span>${extra}</button>`;
  function renderTabs() {
    const tabs: [string, string][] = [...(favs.length ? [['fav', 'Favorites'] as [string, string]] : []), ['tools', 'Tools'], ...CATS];
    if (tab === 'fav' && !favs.length) tab = 'trend';
    $('dTabs').innerHTML = tabs.map(([id, n]) => `<button class="${id === tab && !query ? 'on' : ''}" data-tab="${id}">${n}</button>`).join('');
  }
  function renderBody() {
    renderTabs();
    let html = '';
    if (query) {
      const q = query.toLowerCase();
      const hits = TOOLS.filter(x => x.name.toLowerCase().includes(q));
      html = hits.length ? `<div class="dgrid">${hits.map(card).join('')}</div>` : '<div class="dempty">No tools found</div>';
    } else if (tab === 'fav') {
      for (const [cid, cn] of CATS) { const items = TOOLS.filter(x => x.cat === cid && favs.includes(x.id)); if (items.length) html += `<div class="dsec">${cn}</div><div class="dgrid">${items.map(card).join('')}</div>`; }
    } else if (tab === 'tools') {
      const mag = dw.magnet === 2 ? 'Strong magnet' : dw.magnet === 1 ? 'Weak magnet' : 'Magnet';
      const n = dw.list.length;
      html = `<div class="dgrid">${[
        util('measure', UTIL.measure, 'Measure', dw.tool === 'measure'),
        util('eraser', UTIL.eraser, 'Eraser', dw.eraser),
        util('keep', UTIL.keep, 'Keep drawing', dw.keep),
        util('hide', UTIL.hide, dw.hidden ? 'Show drawings' : 'Hide drawings', dw.hidden),
        util('lock', dw.lockAll ? UTIL.lock : UTIL.unlock, dw.lockAll ? 'Unlock drawings' : 'Lock all drawings', dw.lockAll),
        util('magnet', UTIL.magnet, mag, dw.magnet > 0, `<i class="dmore" data-util="magmenu">⋮</i>`),
        util('remove', UTIL.trash, confirmRemove > Date.now() ? `Tap again: remove ${n}` : `Remove ${n} drawing${n === 1 ? '' : 's'}`, false),
        util('zin', UTIL.zin, 'Zoom in'), util('zout', UTIL.zout, 'Zoom out'),
      ].join('')}</div>`;
    } else html = `<div class="dgrid">${TOOLS.filter(x => x.cat === tab).map(card).join('')}</div>`;
    $('dBody').innerHTML = html;
    ($('dFavBar') as HTMLInputElement).checked = favBar;
    renderLeft();
  }
  const open = () => { query = ''; ($('dQ') as HTMLInputElement).value = ''; renderBody(); $('dsheet').classList.add('open'); $('veil').classList.add('open'); requestAnimationFrame(() => $('dTabs').querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' })); };
  const close = () => { $('dsheet').classList.remove('open'); $('veil').classList.remove('open'); };
  // the tap that opened a sheet also sends a click to the backdrop right after: ignore it
  let sheetAt = 0;
  $('veil').addEventListener('click', () => { if (Date.now() - sheetAt < 500) return; close(); for (const id of ['dText', 'dPick']) document.getElementById(id)?.classList.remove('open'); });
  $('dClose').addEventListener('click', close);
  $('dQ').addEventListener('input', e => { query = (e.target as HTMLInputElement).value.trim(); renderBody(); });
  $('dTabs').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]'); if (!b) return; tab = b.dataset.tab!; store.set('dtab', tab); query = ''; ($('dQ') as HTMLInputElement).value = ''; renderBody(); });
  $('dFavBar').addEventListener('change', e => { favBar = (e.target as HTMLInputElement).checked; store.set('dfavbar', favBar); renderFavs(); });
  $('dBody').addEventListener('click', e => {
    const el = e.target as HTMLElement;
    const star = el.closest<HTMLElement>('[data-star]');
    if (star) {
      const id = star.dataset.star!; favs = favs.includes(id) ? favs.filter(x => x !== id) : [...favs, id]; store.set('dfav', favs); renderBody(); renderFavs(); return;
    }
    const u = el.closest<HTMLElement>('[data-util]');
    if (u) { utilAction(u.dataset.util!); return; }
    const c = el.closest<HTMLElement>('[data-tool]');
    if (c) {
      const tl = TOOL[c.dataset.tool!];
      if (!tl.ready) { toast(`${tl.name} — coming in the next update`); return; }
      close(); begin(tl);
    }
  });
  /** start a tool; emoji, sticker, icon and image tools ask for their choice first */
  function begin(tl: Tool) {
    store.set('dlast_' + tl.cat, tl.id); renderLeft();
    if (tl.pick === 'image') { ($('dImg') as HTMLInputElement).value = ''; $('dImg').click(); return; }
    if (tl.pick) { openPick(tl); return; }
    dw.startTool(tl.id);
  }
  const PICKS: Record<string, string[]> = {
    emoji: ['🚀', '🔥', '💎', '🌙', '📈', '📉', '💰', '🐂', '🐻', '🐋', '⚡', '✅', '❌', '⚠️', '🎯', '👀', '😀', '😂', '😎', '🤔', '😱', '😭', '🥳', '🙏', '👍', '👎', '💪', '🤝', '🎉', '⭐', '❤️', '💔', '🧠', '🦄', '🏆', '⏰', '📌', '📊', '💡', '🔔', '💸', '🪙', '🤑', '😴', '🤯', '🫡', '🙈', '🛑'],
    sticker: ['🚀', '🐂', '🐻', '🐋', '💎', '🔥', '🌙', '📈', '📉', '🎯', '🏆', '💰', '🦄', '⚡', '🤑', '😱'],
    icon: ['★', '☆', '♥', '✓', '✕', '✚', '⚑', '▲', '▼', '◆', '●', '■', '⚠', '⚡', '☀', '☾', '♛', '⊕', '⊗', '↑', '↓', '→', '←', '$'],
  };
  let pickTool: Tool | null = null;
  function openPick(tl: Tool) {
    pickTool = tl; $('dPickH').textContent = tl.name;
    $('dPickG').innerHTML = PICKS[tl.pick!].map(g => `<button data-g="${esc(g)}" class="${tl.pick === 'icon' ? 'mono' : ''}">${esc(g)}</button>`).join('');
    $('dPick').classList.add('open'); $('veil').classList.add('open'); sheetAt = Date.now();
  }
  const closePick = () => { $('dPick').classList.remove('open'); $('veil').classList.remove('open'); };
  $('dPickX').addEventListener('click', closePick);
  $('dPickG').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-g]'); if (!b || !pickTool) return; dw.glyph = b.dataset.g!; closePick(); dw.startTool(pickTool.id); });
  // image: shrink it (max 480px) so it fits in the browser's storage, then place it
  $('dImg').addEventListener('change', () => {
    const f = ($('dImg') as HTMLInputElement).files?.[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => { const im = new Image(); im.onload = () => { const k = Math.min(1, 480 / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height); dw.glyph = c.toDataURL('image/jpeg', 0.82); dw.startTool('image'); toast('Tap where the image should go'); }; im.src = String(r.result); };
    r.readAsDataURL(f);
  });

  // ---------- text editor ----------
  let textId = '';
  dw.onNeedText = (d, fresh) => {
    textId = d.id; const tl = TOOL[d.type];
    $('dTextH').textContent = tl.name; ($('dTextIn') as HTMLTextAreaElement).value = fresh && d.text === tl.text && d.type !== 'table' ? '' : d.text ?? '';
    ($('dTextIn') as HTMLTextAreaElement).placeholder = tl.text || 'Text';
    $('dTextHint').textContent = d.type === 'table' ? 'One row per line · separate cells with |' : '';
    $('dText').classList.add('open'); $('veil').classList.add('open'); sheetAt = Date.now();
    setTimeout(() => $('dTextIn').focus(), 260);
  };
  const closeText = () => { $('dText').classList.remove('open'); $('veil').classList.remove('open'); (document.activeElement as HTMLElement)?.blur?.(); };
  $('dTextX').addEventListener('click', closeText);
  $('dTextOk').addEventListener('click', () => { const v = ($('dTextIn') as HTMLTextAreaElement).value; const d = dw.list.find(x => x.id === textId); if (d) dw.setText(d.id, v.trim() ? v : (TOOL[d.type].text ?? '')); closeText(); });
  onTap($('dbText'), () => { const d = dw.selected(); if (d) dw.onNeedText(d, false); });
  $('dDone').addEventListener('click', () => dw.finishOpen());
  function utilAction(id: string) {
    switch (id) {
      case 'measure': dw.startTool('measure'); close(); return;
      case 'eraser': dw.setEraser(!dw.eraser); close(); return;
      case 'keep': dw.setKeep(!dw.keep); break;
      case 'hide': dw.setHidden(!dw.hidden); break;
      case 'lock': dw.setLockAll(!dw.lockAll); break;
      case 'magnet': dw.setMagnet(dw.magnet ? 0 : 1); break;
      case 'magmenu': dw.setMagnet(dw.magnet === 2 ? 1 : 2); toast(dw.magnet === 2 ? 'Strong magnet: points always stick to candles' : 'Weak magnet: points stick when close to a candle'); break;
      case 'remove':
        if (!dw.list.length) return;
        if (confirmRemove > Date.now()) { const n = dw.list.length; dw.removeAll(); confirmRemove = 0; void n; }
        else { confirmRemove = Date.now() + 3000; setTimeout(renderBody, 3100); }
        break;
      case 'zin': ch.zoomBy(1.25); return;
      case 'tree': (dw as any).onTree?.(); return;
      case 'zout': ch.zoomBy(0.8); return;
    }
    renderBody();
  }

  // ---------- left toolbar (computers): cursor, one button per tool group, then the helpers ----------
  function renderLeft() {
    const el = document.getElementById('dLeft'); if (!el) return;
    const pick = (cat: string) => TOOL[store.get('dlast_' + cat, '')] ?? TOOLS.find(x => x.cat === cat && x.ready) ?? TOOLS.find(x => x.cat === cat)!;
    const curCat = dw.tool ? TOOL[dw.tool]?.cat : '';
    const u = (id: string, icon: string, title: string, on: boolean) => `<button data-util="${id}" class="${on ? 'on' : ''}" title="${esc(title)}">${svg(icon)}</button>`;
    el.innerHTML = `<button data-cur class="${!dw.tool && !dw.eraser ? 'on' : ''}" title="Cross">${svg(UTIL.cross)}</button><i class="dsep"></i>`
      + CATS.map(([cat, name]) => { const tl = pick(cat); return `<button data-tool="${tl.id}" class="${curCat === cat ? 'on' : ''}${tl.ready ? '' : ' soon'}" title="${esc(tl.name)}">${svg(tl.icon)}<i class="dla" data-open="${cat}" title="${esc(name)}"></i></button>`; }).join('')
      + '<i class="dsep"></i>'
      + u('measure', UTIL.measure, 'Measure', dw.tool === 'measure')
      + u('zin', UTIL.zin, 'Zoom in', false)
      + '<i class="dsep"></i>'
      + u('magnet', UTIL.magnet, 'Magnet', dw.magnet > 0)
      + u('keep', UTIL.keep, 'Keep drawing', dw.keep)
      + u('lock', dw.lockAll ? UTIL.lock : UTIL.unlock, dw.lockAll ? 'Unlock drawings' : 'Lock all drawings', dw.lockAll)
      + u('hide', UTIL.hide, dw.hidden ? 'Show drawings' : 'Hide drawings', dw.hidden)
      + '<i class="dsep"></i>'
      + u('remove', UTIL.trash, confirmRemove > Date.now() ? 'Click again to remove all' : 'Remove drawings', confirmRemove > Date.now())
      + u('tree', UTIL.tree, 'Object tree', false)
      + `<button data-all title="All drawing tools">${svg('<path d="M6 6h6v6H6zM16 6h6v6h-6zM6 16h6v6H6zM16 16h6v6h-6z"/>')}</button>`;
  }
  $('dLeft').addEventListener('click', e => {
    const t = e.target as HTMLElement;
    const op = t.closest<HTMLElement>('[data-open]');
    if (op) { tab = op.dataset.open!; store.set('dtab', tab); open(); sheetAt = Date.now(); return; }
    if (t.closest('[data-all]')) { open(); sheetAt = Date.now(); return; }
    if (t.closest('[data-cur]')) { if (dw.eraser) dw.setEraser(false); dw.startTool(null); renderLeft(); return; }
    const u = t.closest<HTMLElement>('[data-util]'); if (u) { utilAction(u.dataset.util!); renderLeft(); return; }
    const b = t.closest<HTMLElement>('[data-tool]'); if (!b) return;
    const tl = TOOL[b.dataset.tool!];
    if (!tl.ready) { toast(`${tl.name} — coming in the next update`); return; }
    if (dw.tool === tl.id) dw.startTool(null); else begin(tl);
    renderLeft();
  });

  // ---------- favorites bar on the chart ----------
  function renderFavs() {
    const el = $('dFavs');
    const items = favs.map(id => TOOL[id]).filter(Boolean);
    el.classList.toggle('show', favBar && items.length > 0); renderLeft();
    el.innerHTML = items.map(tl => `<button class="${dw.tool === tl.id ? 'on' : ''}${tl.ready ? '' : ' soon'}" data-tool="${tl.id}" title="${esc(tl.name)}">${svg(tl.icon)}</button>`).join('');
  }
  $('dFavs').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tool]'); if (!b) return;
    const tl = TOOL[b.dataset.tool!];
    if (!tl.ready) { toast(`${tl.name} — coming in the next update`); return; }
    if (dw.tool === tl.id) dw.startTool(null); else begin(tl);
  });

  // ---------- hint pill + selection toolbar ----------
  $('dPillX').addEventListener('click', () => { if (dw.eraser) dw.setEraser(false); else dw.startTool(null); });
  const bar = $('dBar'), pal = $('dPal');
  onTap($('dbColor'), () => { $('dbMenu').classList.remove('show'); renderPal(); placePal(); pal.classList.toggle('show'); });
  onTap($('dbMore'), () => { pal.classList.remove('show'); const m = $('dbMenu'); m.classList.toggle('below', bar.offsetTop < 130); m.classList.toggle('show'); });
  // ---- the toolbar can be dragged anywhere by its grip (TradingView-style); its place is remembered ----
  const placeBar = (x: number, y: number) => {
    const host = bar.parentElement!.getBoundingClientRect(), w = bar.offsetWidth, h = bar.offsetHeight;
    x = Math.max(4, Math.min(host.width - w - 4, x)); y = Math.max(4, Math.min(host.height - h - 4, y));
    bar.style.left = x + 'px'; bar.style.top = y + 'px'; bar.style.transform = 'none';
    return { x, y };
  };
  function placePal() { const r = bar.getBoundingClientRect(), host = bar.parentElement!.getBoundingClientRect(); const below = r.top - host.top < host.height / 2; pal.style.left = Math.max(8, Math.min(host.width - Math.min(250, host.width - 16) - 8, r.left - host.left)) + 'px'; pal.style.transform = 'none'; pal.style.top = below ? (r.bottom - host.top + 6) + 'px' : 'auto'; pal.style.bottom = below ? 'auto' : (host.bottom - r.top + 6) + 'px'; }
  let barPos: { x: number; y: number } | null = store.get('dbarpos', null);
  const grip = $('dbGrip');
  grip.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId);
    const r = bar.getBoundingClientRect(), host = bar.parentElement!.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
    pal.classList.remove('show'); $('dbMenu').classList.remove('show');
    const mv = (ev: PointerEvent) => { barPos = placeBar(ev.clientX - host.left - ox, ev.clientY - host.top - oy); };
    const upf = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', upf); if (barPos) store.set('dbarpos', barPos); };
    grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', upf);
  });
  const positionBar = () => { if (barPos) placeBar(barPos.x, barPos.y); else { const host = bar.parentElement!.getBoundingClientRect(); placeBar((host.width - bar.offsetWidth) / 2, host.height * 0.74); } };
  addEventListener('resize', () => { if (bar.classList.contains('show')) positionBar(); });
  let custom: string[] = store.get<string[]>('dcustom', []);
  function renderPal() {
    const d = dw.selected(); const cur = d?.s.c?.toLowerCase();
    $('dPalG').innerHTML = PAL_ROWS.map((row, i) => row.map(c => `<button data-c="${c}" class="${c === cur ? 'on' : ''}" style="background:${c}"></button>`).join('') + (i === 1 ? '<i class="gap"></i>' : '')).join('');
    $('dPalC').innerHTML = custom.map(c => `<button data-c="${c}" class="${c === cur ? 'on' : ''}" style="background:${c}"></button>`).join('') + `<button class="padd" id="dAdd" aria-label="Add custom colour">${svg('<path d="M14 6v16M6 14h16"/>')}</button>`;
    const o = Math.round((d?.s.o ?? 1) * 100); ($('dOp') as HTMLInputElement).value = String(o); $('dOpV').textContent = o + '%';
    ($('dOp') as HTMLInputElement).style.setProperty('--c', d?.s.c ?? '#7b6cff');
  }
  onTap(pal, e => {
    const el = e.target as HTMLElement;
    if (el.closest('#dAdd')) { const ci = $('dCol') as HTMLInputElement; ci.value = dw.selected()?.s.c ?? '#7b6cff'; try { (ci as any).showPicker(); } catch { ci.click(); } return; }
    const b = el.closest<HTMLElement>('[data-c]'); if (b) { dw.styleSel({ c: b.dataset.c! }); renderPal(); }
  });
  $('dCol').addEventListener('change', e => { const c = (e.target as HTMLInputElement).value.toLowerCase(); custom = [c, ...custom.filter(x => x !== c)].slice(0, 10); store.set('dcustom', custom); dw.styleSel({ c }); renderPal(); });
  $('dOp').addEventListener('input', e => { const v = +(e.target as HTMLInputElement).value; $('dOpV').textContent = v + '%'; dw.styleSel({ o: v / 100 }); });
  onTap($('dbWidth'), () => { const d = dw.selected(); if (d) dw.styleSel({ w: d.s.w >= 4 ? 1 : d.s.w + 1 }); });
  onTap($('dbDash'), () => { const d = dw.selected(); if (d) dw.styleSel({ d: ((d.s.d + 1) % 3) as 0 | 1 | 2 }); });
  onTap($('dbLock'), () => { dw.toggleLockSel(); $('dbMenu').classList.remove('show'); });
  onTap($('dbClone'), () => { dw.cloneSel(); $('dbMenu').classList.remove('show'); });
  onTap($('dbDel'), () => { const d = dw.selected(); if (d) dw.remove(d.id); });

  function sync() {
    const hint = dw.hintText();
    $('dPill').classList.toggle('show', !!hint);
    $('dDone').style.display = dw.canFinish() ? '' : 'none';
    $('dPillTxt').textContent = hint;
    const d = dw.selected();
    const was = bar.classList.contains('show');
    bar.classList.toggle('show', !!d);
    if (!d) { pal.classList.remove('show'); $('dbMenu').classList.remove('show'); }
    if (d && !was) requestAnimationFrame(positionBar);
    if (d) {
      $('dbSw').style.background = d.s.c;
      $('dbLw').textContent = d.s.w + 'px';
      $('dbTw').style.background = d.s.c;
      $('dbDash').innerHTML = svg(`<path d="M4 14h20" stroke-width="2" ${d.s.d === 1 ? 'stroke-dasharray="5 3"' : d.s.d === 2 ? 'stroke-dasharray="1.5 3"' : ''}/>`);
      $('dbLock').innerHTML = svg(d.lock ? UTIL.lock : UTIL.unlock) + `<span>${d.lock ? 'Unlock' : 'Lock'}</span>`; $('dbLock').classList.toggle('on', !!d.lock);
      $('dbText').style.display = TOOL[d.type]?.text != null ? '' : 'none';
    }
    renderFavs();
  }
  dw.onChange = sync;
  renderLeft();
  $('drawBtn').addEventListener('click', open);
  // no permanent undo button: after a delete, a short bar offers Undo (like TradingView)
  let snackT = 0;
  dw.onRemoved = n => {
    $('dSnackTxt').textContent = n === 1 ? 'Drawing removed' : `${n} drawings removed`;
    $('dSnack').classList.add('show'); clearTimeout(snackT); snackT = window.setTimeout(() => $('dSnack').classList.remove('show'), 4500);
  };
  $('dSnackUndo').addEventListener('click', () => { dw.undo(); $('dSnack').classList.remove('show'); });
  addEventListener('keydown', e => {
    if (document.activeElement?.tagName === 'INPUT') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? dw.redo() : dw.undo(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && dw.selected()) dw.remove(dw.selected()!.id);
    else if (e.key === 'Enter' && dw.canFinish()) dw.finishOpen();
    else if (e.key === 'Escape') { if (dw.tool || dw.eraser) { dw.startTool(null); dw.setEraser(false); } close(); }
  });
  sync();
  return dw;
}
