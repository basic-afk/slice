// Hold-and-drag to reorder (like moving apps on iPhone).
// reorderable(box, { item, key, done, grid, skip, compact }) — call it on every render; listeners are only added once.
//   item: CSS selector of the movable children of box · key(el): id for saving · done(keys): new order
//   grid: items sit side by side (decide left/right instead of above/below) · skip: selector inside which a hold is ignored
//   compact: class put on box while dragging (e.g. to fold tall cards)
const HOLD = 430, SLOP = 9;
let D = null, swallowUntil = 0;

document.addEventListener('touchmove', e => { if (D && D.on) { e.preventDefault(); const t = e.touches[0]; if (t) move(t.clientX, t.clientY); } }, { passive: false });
window.addEventListener('click', e => { if (Date.now() < swallowUntil) { e.preventDefault(); e.stopPropagation(); } }, true);
document.addEventListener('contextmenu', e => { if (D) e.preventDefault(); });

export function reorderable(box, opts) {
  if (!box) return;
  box._ro = opts;
  if (box._roOn) return;
  box._roOn = true;
  box.addEventListener('pointerdown', e => {
    const o = box._ro; if (D || e.button > 0) return;
    if (e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (o.skip && e.target.closest(o.skip)) return;
    const el = e.target.closest(o.item); if (!el || !box.contains(el) || el.parentElement !== itemsParent(box, o, el)) return;
    D = { box, o, el, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, on: false, id: e.pointerId };
    D.timer = setTimeout(lift, HOLD);
  });
}
window.addEventListener('pointermove', e => { if (!D) return; if (!D.on) { if (Math.hypot(e.clientX - D.sx, e.clientY - D.sy) > SLOP) cancel(); return; } move(e.clientX, e.clientY); });
const end = () => { if (!D) return; if (D.on) drop(); else cancel(); };
window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
const itemsParent = (box, o, el) => el.parentElement;
const items = () => [...D.el.parentElement.children].filter(x => x.matches(D.o.item) && !x.hidden);
function cancel() { if (D) clearTimeout(D.timer); D = null; }

function lift() {
  const { el, o, box } = D;
  D.on = true;
  try { navigator.vibrate && navigator.vibrate(12); } catch (e) { /* no haptics */ }
  if (o.compact) box.classList.add(o.compact);
  box.classList.add('ro-active');
  el.classList.add('ro-lift');
  const r = base();
  D.ox = Math.min(Math.max(D.x - r.left, 0), r.width); D.oy = o.compact ? Math.min(r.height / 2, 30) : Math.min(Math.max(D.y - r.top, 0), r.height);
  D.scroller = scrollParent(el);
  place();
  D.raf = requestAnimationFrame(autoScroll);
}
// where the item would sit without its drag offset
function base() { const t = D.el.style.transform; D.el.style.transform = 'none'; const r = D.el.getBoundingClientRect(); D.el.style.transform = t; return r; }
function place() { const r = base(); D.el.style.transform = `translate(${D.x - D.ox - r.left}px, ${D.y - D.oy - r.top}px) scale(1.04)`; }

function move(x, y) {
  if (!D || !D.on) return;
  D.x = x; D.y = y;
  const list = items(), me = D.el;
  const t = list.find(z => { if (z === me) return false; const r = z.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
  if (t) {
    const r = t.getBoundingClientRect(), after = D.o.grid ? x > r.left + r.width / 2 : y > r.top + r.height / 2;
    const ref = after ? t.nextElementSibling : t;
    if (ref !== me && ref !== me.nextElementSibling) {
      const before = list.filter(z => z !== me).map(z => [z, z.getBoundingClientRect()]);
      me.parentElement.insertBefore(me, ref);
      for (const [z, b] of before) { const a = z.getBoundingClientRect(), dx = b.left - a.left, dy = b.top - a.top; if (!dx && !dy) continue;
        z.style.transition = 'none'; z.style.transform = `translate(${dx}px, ${dy}px)`; z.getBoundingClientRect();
        z.style.transition = 'transform .18s ease'; z.style.transform = ''; }
    }
  }
  place();
}

function autoScroll() {
  if (!D || !D.on) return;
  const s = D.scroller, r = s === document.scrollingElement ? { top: 0, bottom: innerHeight } : s.getBoundingClientRect(), edge = 70;
  let v = 0;
  if (D.y < r.top + edge) v = -Math.ceil((r.top + edge - D.y) / 6); else if (D.y > r.bottom - edge) v = Math.ceil((D.y - (r.bottom - edge)) / 6);
  if (v) { const was = s.scrollTop; s.scrollTop += v; if (s.scrollTop !== was) move(D.x, D.y); }
  D.raf = requestAnimationFrame(autoScroll);
}
function scrollParent(el) {
  for (let p = el.parentElement; p; p = p.parentElement) { const oy = getComputedStyle(p).overflowY; if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p; }
  return document.scrollingElement;
}

function drop() {
  const { el, o, box } = D;
  cancelAnimationFrame(D.raf);
  swallowUntil = Date.now() + 450;
  el.style.transition = 'transform .2s ease';
  el.style.transform = '';
  const keys = [...el.parentElement.children].filter(x => x.matches(o.item)).map(o.key);
  D = null;
  setTimeout(() => {
    el.classList.remove('ro-lift'); el.style.transition = '';
    box.classList.remove('ro-active'); if (o.compact) box.classList.remove(o.compact);
    o.done(keys);
  }, 200);
}
