// Infinite whiteboard for drawing notes. Pen draws (pressure-sensitive), fingers pan/zoom (palm rejection).
// Tools: pen, pencil, marker, eraser, lasso (select & move), shapes (line, rectangle, ellipse, arrow), colours, sizes, undo/redo.
import { uid } from './store.js';

const COLORS = ['ink', '#E8590C', '#F2C94C', '#3DBE7A', '#3B82F6', '#A06CFF', '#EF4444', '#9CA3AF'];
const ICON = {
  pen: '<path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/>',
  pencil: '<path d="M4 20l1.5-4.5L16 5l3 3L8.5 18.5z"/><path d="M5.5 15.5l3 3"/>',
  marker: '<path d="M7 21h10"/><path d="M9 17l-2-2 9-9 4 4-9 9z"/>',
  eraser: '<path d="M7 21h12"/><path d="M4 15l9-9 6 6-7 7H8z"/>',
  lasso: '<ellipse cx="12" cy="10" rx="8" ry="5" stroke-dasharray="3 2.5"/><path d="M8 14c-1 2 0 5 3 5"/>',
  line: '<path d="M5 19L19 5"/>', rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>', ellipse: '<ellipse cx="12" cy="12" rx="8" ry="6"/>', arrow: '<path d="M5 19L19 5M10 5h9v9"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>', redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 000 12h3"/>',
  back: '<path d="M15 18l-6-6 6-6"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'
};
const svg = k => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

export function openBoard(note, { light = false, fingerDraws = false, onSave = () => {}, onClose = () => {} } = {}) {
  note.board = note.board || { strokes: [], view: { x: innerWidth / 2, y: innerHeight / 2, s: 1 } };
  const B = note.board, V = B.view;
  const root = document.createElement('div');
  root.className = 'board' + (light ? ' light' : '');
  root.innerHTML = `
    <canvas class="b-base"></canvas><canvas class="b-live"></canvas>
    <div class="b-bar" role="toolbar" aria-label="Drawing tools">
      <button data-a="back" aria-label="Back">${svg('back')}</button>
      <button data-a="undo" aria-label="Undo">${svg('undo')}</button><button data-a="redo" aria-label="Redo">${svg('redo')}</button>
      <span class="b-sep"></span>
      ${['pen', 'pencil', 'marker', 'eraser', 'lasso'].map(t => `<button data-t="${t}" aria-label="${t}">${svg(t)}</button>`).join('')}
      <button data-t="shape" aria-label="Shapes" class="b-shape">${svg('rect')}</button>
      <span class="b-sep"></span>
      ${COLORS.map(c => `<button data-c="${c}" class="b-col" aria-label="Colour ${c}"><i style="background:${c === 'ink' ? 'var(--ink)' : c}"></i></button>`).join('')}
      <span class="b-sep"></span>
      <input type="range" min="1" max="24" step="1" value="3" aria-label="Thickness" class="b-size">
      <button data-a="fit" aria-label="Reset zoom" class="b-zoom">100%</button>
      <button data-a="del" aria-label="Delete selection" class="b-del" hidden>${svg('trash')}</button>
    </div>
    <div class="b-shapes" hidden>${['line', 'rect', 'ellipse', 'arrow'].map(k => `<button data-s="${k}" aria-label="${k}">${svg(k)}</button>`).join('')}</div>
    <div class="b-hint">${fingerDraws ? 'Finger or pen draws · two fingers move & zoom' : 'Pen draws · fingers move & zoom'}</div>`;
  document.body.appendChild(root);
  const base = root.querySelector('.b-base'), live = root.querySelector('.b-live'), bx = base.getContext('2d'), lx = live.getContext('2d');
  const $$ = s => root.querySelectorAll(s), q = s => root.querySelector(s);
  let DPR = 1, W = 0, H = 0;
  const st = { tool: 'pen', shape: 'rect', color: 'ink', size: { pen: 3, pencil: 2, marker: 14, eraser: 16, shape: 3, lasso: 1 } };
  const undo = [], redo = [];
  let sel = new Set(), dirty = true, penSeen = false, saveT = 0;
  const inkColor = () => getComputedStyle(root).getPropertyValue('--ink').trim() || '#fff';
  const col = c => c === 'ink' ? inkColor() : c;

  function size() { DPR = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; for (const c of [base, live]) { c.width = W * DPR; c.height = H * DPR; c.style.width = W + 'px'; c.style.height = H + 'px'; } dirty = true; }
  const toWorld = (sx, sy) => [(sx - V.x) / V.s, (sy - V.y) / V.s];
  const bbox = s => { if (s.bb) return s.bb; let a = 1e9, b = 1e9, c = -1e9, d = -1e9; const p = s.pts; for (let i = 0; i < p.length; i += 3) { a = Math.min(a, p[i]); b = Math.min(b, p[i + 1]); c = Math.max(c, p[i]); d = Math.max(d, p[i + 1]); } return (s.bb = [a, b, c, d]); };

  // ---------- drawing ----------
  function drawStroke(g, s, highlight) {
    const p = s.pts, n = p.length / 3; if (!n) return;
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = col(s.color);
    if (highlight) { g.shadowColor = '#3B82F6'; g.shadowBlur = 8 / V.s; }
    if (s.tool === 'shape') {
      const [x0, y0] = [p[0], p[1]], [x1, y1] = [p[p.length - 3], p[p.length - 2]]; g.lineWidth = s.size; g.beginPath();
      if (s.shape === 'rect') g.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      else if (s.shape === 'ellipse') g.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2 || .1, Math.abs(y1 - y0) / 2 || .1, 0, 0, 7);
      else { g.moveTo(x0, y0); g.lineTo(x1, y1); if (s.shape === 'arrow') { const a = Math.atan2(y1 - y0, x1 - x0), L = 10 + s.size * 3; g.moveTo(x1, y1); g.lineTo(x1 - L * Math.cos(a - .45), y1 - L * Math.sin(a - .45)); g.moveTo(x1, y1); g.lineTo(x1 - L * Math.cos(a + .45), y1 - L * Math.sin(a + .45)); } }
      g.stroke(); g.restore(); return;
    }
    if (s.tool === 'marker') {                                     // flat, see-through, no darker overlaps
      g.globalAlpha = .38; g.lineWidth = s.size; g.lineCap = 'square'; g.beginPath(); g.moveTo(p[0], p[1]);
      for (let i = 3; i < p.length; i += 3) g.lineTo(p[i], p[i + 1]); if (n === 1) g.lineTo(p[0] + .1, p[1]); g.stroke(); g.restore(); return;
    }
    if (s.tool === 'pencil') g.globalAlpha = .78;
    if (n === 1) { g.beginPath(); g.arc(p[0], p[1], s.size * (.3 + .7 * p[2]) / 2, 0, 7); g.fill(); g.restore(); return; }
    const w = i => s.size * (s.pressure === false ? 1 : (s.tool === 'pencil' ? .5 + .6 * p[i + 2] : .3 + 1.1 * p[i + 2]));
    let mx = p[0], my = p[1];
    for (let i = 3; i < p.length; i += 3) {                        // smooth: curve through midpoints, width follows pressure
      const nx = (p[i] + p[i - 3]) / 2, ny = (p[i + 1] + p[i - 2]) / 2;
      g.beginPath(); g.lineWidth = w(i - 3); g.moveTo(mx, my); g.quadraticCurveTo(p[i - 3], p[i - 2], nx, ny); g.stroke(); mx = nx; my = ny;
    }
    g.beginPath(); g.lineWidth = w(p.length - 3); g.moveTo(mx, my); g.lineTo(p[p.length - 3], p[p.length - 2]); g.stroke();
    g.restore();
  }
  function grid(g) {
    const step = 40 * V.s; if (step < 12) return; g.fillStyle = getComputedStyle(root).getPropertyValue('--dot').trim();
    const ox = ((V.x % step) + step) % step, oy = ((V.y % step) + step) % step;
    for (let x = ox; x < W; x += step) for (let y = oy; y < H; y += step) g.fillRect(x - 1, y - 1, 2, 2);
  }
  function render() {
    if (dirty) {
      bx.setTransform(DPR, 0, 0, DPR, 0, 0); bx.clearRect(0, 0, W, H); grid(bx);
      bx.setTransform(DPR * V.s, 0, 0, DPR * V.s, DPR * V.x, DPR * V.y);
      const [wx0, wy0] = toWorld(0, 0), [wx1, wy1] = toWorld(W, H);
      for (const s of B.strokes) { const b = bbox(s), m = s.size; if (b[2] + m < wx0 || b[0] - m > wx1 || b[3] + m < wy0 || b[1] - m > wy1) continue; drawStroke(bx, s, sel.has(s)); }
      dirty = false; q('.b-zoom').textContent = Math.round(V.s * 100) + '%';
    }
    lx.setTransform(DPR, 0, 0, DPR, 0, 0); lx.clearRect(0, 0, W, H);
    if (cur) { lx.setTransform(DPR * V.s, 0, 0, DPR * V.s, DPR * V.x, DPR * V.y); drawStroke(lx, cur); }
    if (lasso) { lx.setTransform(DPR * V.s, 0, 0, DPR * V.s, DPR * V.x, DPR * V.y); lx.setLineDash([6 / V.s, 5 / V.s]); lx.lineWidth = 1.5 / V.s; lx.strokeStyle = '#3B82F6'; lx.beginPath(); for (let i = 0; i < lasso.length; i += 2) lx[i ? 'lineTo' : 'moveTo'](lasso[i], lasso[i + 1]); lx.stroke(); lx.setLineDash([]); }
    if (eraserAt) { lx.setTransform(DPR, 0, 0, DPR, 0, 0); lx.strokeStyle = 'rgba(150,150,150,.8)'; lx.lineWidth = 1; lx.beginPath(); lx.arc(eraserAt[0], eraserAt[1], st.size.eraser, 0, 7); lx.stroke(); }
    raf = requestAnimationFrame(render);
  }

  // ---------- history ----------
  function commit(op) { undo.push(op); redo.length = 0; dirty = true; queueSave(); }
  function apply(op, back) {
    if (op.t === 'add') { if (back) B.strokes = B.strokes.filter(s => !op.s.includes(s)); else B.strokes.push(...op.s); }
    else if (op.t === 'del') { if (back) B.strokes.push(...op.s); else B.strokes = B.strokes.filter(s => !op.s.includes(s)); }
    else if (op.t === 'move') { const k = back ? -1 : 1; for (const s of op.s) { for (let i = 0; i < s.pts.length; i += 3) { s.pts[i] += op.dx * k; s.pts[i + 1] += op.dy * k; } s.bb = null; } }
    dirty = true; queueSave();
  }
  function queueSave() { clearTimeout(saveT); saveT = setTimeout(() => { for (const s of B.strokes) delete s.bb; onSave(); }, 600); }

  // ---------- input ----------
  const ptrs = new Map(); let cur = null, lasso = null, eraserAt = null, drag = null, pinch = null, erased = null, raf = 0;
  const drawsWith = e => e.pointerType === 'pen' || e.pointerType === 'mouse' || (e.pointerType === 'touch' && fingerDraws && !penSeen && ptrs.size <= 1);
  function down(e) {
    if (e.pointerType === 'pen') penSeen = true;
    live.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    if (e.pointerType === 'touch' && (ptrs.size >= 2 || !drawsWith(e))) { cancelDraw(); startPinch(); return; }
    if (e.button === 1 || (e.pointerType === 'mouse' && spaceDown)) { startPinch(); return; }
    if (!drawsWith(e)) return;
    const [x, y] = toWorld(e.clientX, e.clientY), p = e.pointerType === 'pen' ? (e.pressure || .5) : .5;
    if (st.tool === 'eraser') { erased = []; eraseAt(e.clientX, e.clientY); return; }
    if (st.tool === 'lasso') {
      if (sel.size && inSelBox(x, y)) { drag = { x, y, dx: 0, dy: 0 }; return; }
      sel.clear(); dirty = true; q('.b-del').hidden = true; lasso = [x, y]; return;
    }
    cur = { id: uid(), tool: st.tool, shape: st.shape, color: st.color, size: st.size[st.tool], pressure: e.pointerType === 'pen', pts: [x, y, p] };
  }
  function move(e) {
    const P = ptrs.get(e.pointerId); if (!P) { if (st.tool === 'eraser' && e.pointerType !== 'touch') { eraserAt = [e.clientX, e.clientY]; } return; }
    P.x = e.clientX; P.y = e.clientY;
    if (pinch) { doPinch(); return; }
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    if (st.tool === 'eraser' && erased) { for (const c of evs) eraseAt(c.clientX, c.clientY); return; }
    if (drag) { const [x, y] = toWorld(e.clientX, e.clientY), ddx = x - drag.x, ddy = y - drag.y; drag.x = x; drag.y = y; drag.dx += ddx; drag.dy += ddy;
      for (const s of sel) { for (let i = 0; i < s.pts.length; i += 3) { s.pts[i] += ddx; s.pts[i + 1] += ddy; } s.bb = null; } dirty = true; return; }
    if (lasso) { const [x, y] = toWorld(e.clientX, e.clientY); lasso.push(x, y); return; }
    if (!cur) return;
    for (const c of evs) { const [x, y] = toWorld(c.clientX, c.clientY), p = c.pointerType === 'pen' ? (c.pressure || .5) : .5;
      if (cur.tool === 'shape') { cur.pts = [cur.pts[0], cur.pts[1], 1, x, y, 1]; continue; }
      const n = cur.pts.length; if (Math.hypot(x - cur.pts[n - 3], y - cur.pts[n - 2]) * V.s < .8) continue; cur.pts.push(x, y, p); }
  }
  function up(e) {
    ptrs.delete(e.pointerId);
    if (pinch) { if (ptrs.size < 1) pinch = null; else startPinch(); return; }
    if (erased) { if (erased.length) commit({ t: 'del', s: erased }); erased = null; eraserAt = null; return; }
    if (drag) { if (drag.dx || drag.dy) commit({ t: 'move', s: [...sel], dx: drag.dx, dy: drag.dy }); drag = null; return; }
    if (lasso) { selectLasso(); lasso = null; return; }
    if (cur) { const s = cur; cur = null; B.strokes.push(s); commit({ t: 'add', s: [s] }); }
  }
  function cancelDraw() { cur = null; lasso = null; }
  function eraseAt(sx, sy) {
    eraserAt = [sx, sy]; const [x, y] = toWorld(sx, sy), r = st.size.eraser / V.s;
    const hit = B.strokes.filter(s => { const b = bbox(s), m = r + s.size; if (x < b[0] - m || x > b[2] + m || y < b[1] - m || y > b[3] + m) return false;
      if (s.tool === 'shape') return true; for (let i = 0; i < s.pts.length; i += 3) if (Math.hypot(s.pts[i] - x, s.pts[i + 1] - y) < r + s.size / 2) return true; return false; });
    if (hit.length) { B.strokes = B.strokes.filter(s => !hit.includes(s)); erased.push(...hit); dirty = true; }
  }
  function inPoly(x, y, poly) { let c = false; for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) { const xi = poly[i], yi = poly[i + 1], xj = poly[j], yj = poly[j + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
  function selectLasso() {
    if (lasso.length < 6) return; sel = new Set(B.strokes.filter(s => { let inn = 0, tot = 0; for (let i = 0; i < s.pts.length; i += 3) { tot++; if (inPoly(s.pts[i], s.pts[i + 1], lasso)) inn++; } return inn / tot > .6; }));
    q('.b-del').hidden = !sel.size; dirty = true;
  }
  function inSelBox(x, y) { for (const s of sel) { const b = bbox(s), m = 20 / V.s; if (x > b[0] - m && x < b[2] + m && y > b[1] - m && y < b[3] + m) return true; } return false; }
  function startPinch() { const ps = [...ptrs.values()]; const c = ps.reduce((a, p) => [a[0] + p.x / ps.length, a[1] + p.y / ps.length], [0, 0]);
    const d = ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0; pinch = { c, d, v: { ...V } }; }
  function doPinch() {
    const ps = [...ptrs.values()]; if (!ps.length) return; const c = ps.reduce((a, p) => [a[0] + p.x / ps.length, a[1] + p.y / ps.length], [0, 0]);
    let s = pinch.v.s; if (ps.length > 1 && pinch.d) s = Math.min(8, Math.max(.1, pinch.v.s * Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) / pinch.d));
    const wx = (pinch.c[0] - pinch.v.x) / pinch.v.s, wy = (pinch.c[1] - pinch.v.y) / pinch.v.s;
    V.s = s; V.x = c[0] - wx * s; V.y = c[1] - wy * s; dirty = true; queueSave();
    if (ps.length !== (pinch.n || ps.length)) startPinch(); pinch.n = ps.length;
  }
  let spaceDown = false;
  const key = e => { spaceDown = e.type === 'keydown' && e.code === 'Space';
    if (e.type === 'keydown' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    if (e.type === 'keydown' && (e.key === 'Delete' || e.key === 'Backspace') && sel.size) delSel(); };
  function wheel(e) { e.preventDefault();
    if (e.ctrlKey || e.metaKey) { const k = Math.exp(-e.deltaY * .01), s = Math.min(8, Math.max(.1, V.s * k)); const wx = (e.clientX - V.x) / V.s, wy = (e.clientY - V.y) / V.s; V.s = s; V.x = e.clientX - wx * s; V.y = e.clientY - wy * s; }
    else { V.x -= e.deltaX; V.y -= e.deltaY; } dirty = true; queueSave(); }
  const doUndo = () => { const op = undo.pop(); if (op) { apply(op, true); redo.push(op); } };
  const doRedo = () => { const op = redo.pop(); if (op) { apply(op, false); undo.push(op); } };
  function delSel() { const s = [...sel]; B.strokes = B.strokes.filter(x => !sel.has(x)); sel.clear(); q('.b-del').hidden = true; commit({ t: 'del', s }); }

  live.addEventListener('pointerdown', down); live.addEventListener('pointermove', move);
  live.addEventListener('pointerup', up); live.addEventListener('pointercancel', up);
  live.addEventListener('pointerleave', () => { if (!ptrs.size) eraserAt = null; });
  live.addEventListener('wheel', wheel, { passive: false });
  addEventListener('keydown', key); addEventListener('keyup', key); addEventListener('resize', size);

  // ---------- toolbar ----------
  const pick = t => { st.tool = t; $$('[data-t]').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === t)); q('.b-size').value = st.size[t] || 3; if (t !== 'lasso') { sel.clear(); q('.b-del').hidden = true; dirty = true; } q('.b-shapes').hidden = t !== 'shape' || !q('.b-shapes').hidden; };
  $$('[data-t]').forEach(b => b.addEventListener('click', () => pick(b.dataset.t)));
  $$('[data-s]').forEach(b => b.addEventListener('click', () => { st.shape = b.dataset.s; q('.b-shape').innerHTML = svg(st.shape); q('.b-shapes').hidden = true; st.tool = 'shape'; }));
  $$('[data-c]').forEach(b => b.addEventListener('click', () => { st.color = b.dataset.c; $$('[data-c]').forEach(x => x.setAttribute('aria-pressed', x === b));
    if (sel.size) { for (const s of sel) s.color = st.color; dirty = true; queueSave(); } if (st.tool === 'eraser' || st.tool === 'lasso') pick('pen'); }));
  q('.b-size').addEventListener('input', e => { st.size[st.tool] = +e.target.value; });
  q('[data-a=undo]').onclick = doUndo; q('[data-a=redo]').onclick = doRedo; q('[data-a=del]').onclick = delSel;
  q('[data-a=fit]').onclick = () => { V.s = 1; if (B.strokes.length) { let a = 1e9, b = 1e9; for (const s of B.strokes) { const bb = bbox(s); a = Math.min(a, bb[0]); b = Math.min(b, bb[1]); } V.x = 40 - a; V.y = 120 - b; } dirty = true; };
  q('[data-a=back]').onclick = close;
  function close() { cancelAnimationFrame(raf); removeEventListener('keydown', key); removeEventListener('keyup', key); removeEventListener('resize', size); clearTimeout(saveT); for (const s of B.strokes) delete s.bb; onSave(); root.remove(); onClose(); }
  pick('pen'); q('[data-c=ink]').setAttribute('aria-pressed', 'true');
  size(); raf = requestAnimationFrame(render);
  return { close };
}
