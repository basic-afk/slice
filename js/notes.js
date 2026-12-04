// Notes: your own sections and subsections, four note types (text, list, checkbox, drawing). Dark by default.
import { S, save, uid, notePrivate, sectionPrivate } from './store.js';
import { openBoard } from './board.js';
import { icon } from './icons.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TYPES = { text: 'Note', list: 'List', check: 'Checklist', draw: 'Drawing' };
const TICON = { text: icon('text', 16), list: icon('list', 16), check: icon('boxOn', 16), draw: icon('draw', 16) };
const st = { sec: 'all', note: null };
export const openNote = (id) => { const n = S.notes.items.find(i => i.id === id); if (n) { st.sec = n.sectionId; st.note = id; } };
export const openSection = (id) => { st.sec = id; st.note = null; };

function kids(parent) { return S.notes.sections.filter(s => (s.parent || null) === parent); }
function tree(parent, depth) {
  return kids(parent).map(s => `<button class="n-sec${st.sec === s.id ? ' on' : ''}" data-sec="${s.id}" style="padding-left:${14 + depth * 16}px">${esc(s.name)}${sectionPrivate(s.id) ? ' <span class="lock" title="Private: Claude never sees this">' + icon('lock', 13) + '</span>' : ''}<small>${S.notes.items.filter(n => n.sectionId === s.id).length || ''}</small></button>` + tree(s.id, depth + 1)).join('');
}
function preview(n) {
  if (n.type === 'draw') return `${(n.board?.strokes || []).length} strokes`;
  if (n.items) return n.items.slice(0, 3).map(i => (n.type === 'check' ? (i.done ? '[x] ' : '[ ] ') : '• ') + esc(i.t)).join('<br>');
  return esc((n.body || '').slice(0, 110));
}

export function renderNotes(el) {
  const light = S.settings.notes.light;
  const notes = S.notes.items.filter(n => st.sec === 'all' || n.sectionId === st.sec || isUnder(n.sectionId, st.sec)).sort((a, b) => (b.pinned - a.pinned) || b.updated - a.updated);
  const sec = S.notes.sections.find(s => s.id === st.sec), note = S.notes.items.find(n => n.id === st.note);
  el.innerHTML = `<div class="notes${light ? ' light' : ''}" data-level="${note ? 'note' : st.sec === 'pick' ? 'side' : 'list'}">
    <aside class="n-side">
      <button class="n-sec${st.sec === 'all' ? ' on' : ''}" data-sec="all">All notes<small>${S.notes.items.length}</small></button>
      ${tree(null, 0)}
      <button class="n-add" data-act="newsec">+ New section</button>
    </aside>
    <section class="n-list">
      <div class="n-head"><button class="n-crumb" data-act="sections">${icon('menu', 20)} ${esc(sec ? sec.name : 'All notes')}</button>
        ${sec ? `<button class="n-mini" data-act="secmenu" aria-label="Section options">•••</button>` : ''}</div>
      <div class="n-types">${Object.entries(TYPES).map(([k, v]) => `<button data-new="${k}"><b>${TICON[k]}</b>${v}</button>`).join('')}</div>
      <div class="n-cards">${notes.map(n => `<button class="n-card${n.id === st.note ? ' on' : ''}" data-note="${n.id}">
        <span class="n-t">${TICON[n.type]} <span class="n-tt">${esc(n.title || 'Untitled')}</span>${notePrivate(n) ? ' ' + icon('lock', 13) : ''}${n.byClaude ? ' <em>from Claude</em>' : ''}</span>
        <span class="n-p">${preview(n)}</span></button>`).join('') || '<p class="n-empty">No notes here yet. Pick a type above to start one.</p>'}</div>
    </section>
    <section class="n-edit">${note ? editor(note) : '<p class="n-empty">Pick a note</p>'}</section>
  </div>`;
  wire(el);
}
function isUnder(id, top) { let s = S.notes.sections.find(x => x.id === id), g = 0; while (s && g++ < 20) { if (s.parent === top) return true; s = S.notes.sections.find(x => x.id === s.parent); } return false; }

function editor(n) {
  const secOpts = S.notes.sections.map(s => `<option value="${s.id}"${s.id === n.sectionId ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
  let body = '';
  if (n.type === 'text') body = `<textarea class="n-body" data-f="body" placeholder="Write…">${esc(n.body || '')}</textarea>`;
  else if (n.type === 'draw') body = `<button class="n-open-board" data-act="board"><span>${icon('draw', 40)}</span>Open the whiteboard<small>${(n.board?.strokes || []).length} strokes · pen draws, fingers move</small></button>`;
  else {
    const items = n.items || [];
    const order = n.type === 'check' ? [...items.keys()].sort((a, b) => items[a].done - items[b].done) : [...items.keys()];
    body = `<div class="n-items">${order.map(i => `<div class="n-item${items[i].done ? ' done' : ''}">${n.type === 'check' ? `<input type="checkbox" data-chk="${i}"${items[i].done ? ' checked' : ''} aria-label="Done">` : '<span class="dot">•</span>'}
      <input class="n-it" data-it="${i}" value="${esc(items[i].t)}" aria-label="Item"><button class="n-x" data-rm="${i}" aria-label="Remove">×</button></div>`).join('')}
      <input class="n-it n-new" data-act="additem" placeholder="+ Add item" aria-label="New item"></div>`;
  }
  return `<div class="n-ehead"><button class="n-back" data-act="close">‹ Back</button>
      <span class="n-tools"><button data-act="pin" aria-pressed="${!!n.pinned}" aria-label="Pin">${icon('pin', 20)}</button><button data-act="priv" aria-pressed="${!!n.private}" title="Private: Claude never reads it" aria-label="Private">${icon('lock', 20)}</button><button data-act="del" aria-label="Delete note">${icon('trash', 20)}</button></span></div>
    <input class="n-title" data-f="title" value="${esc(n.title || '')}" placeholder="Title">
    <div class="n-meta"><select data-act="move" aria-label="Section">${secOpts}</select> · ${TYPES[n.type]}${notePrivate(n) ? ' · <b>private</b> (never synced)' : ''}</div>
    ${body}`;
}

function touch(n) { n.updated = Date.now(); save(); }
function wire(el) {
  const rerender = () => renderNotes(el);
  const note = () => S.notes.items.find(n => n.id === st.note);
  el.querySelectorAll('[data-sec]').forEach(b => b.onclick = () => { st.sec = b.dataset.sec; st.note = null; rerender(); });
  el.querySelectorAll('[data-note]').forEach(b => b.onclick = () => { st.note = b.dataset.note; rerender(); });
  el.querySelectorAll('[data-new]').forEach(b => b.onclick = () => {
    const secId = st.sec === 'all' || st.sec === 'pick' ? 'sec-inbox' : st.sec, t = b.dataset.new;
    const n = { id: uid(), sectionId: S.notes.sections.find(s => s.id === secId) ? secId : S.notes.sections[0].id, type: t, title: '', updated: Date.now() };
    if (t === 'text') n.body = ''; if (t === 'list' || t === 'check') n.items = [];
    S.notes.items.push(n); st.note = n.id; touch(n); rerender();
    if (t === 'draw') boardFor(n, rerender); else setTimeout(() => el.querySelector('.n-title')?.focus(), 50);
  });
  const act = (k, fn) => el.querySelectorAll(`[data-act=${k}]`).forEach(b => b.addEventListener(b.tagName === 'SELECT' ? 'change' : 'click', fn));
  act('sections', () => { st.sec = 'pick'; st.note = null; rerender(); });
  act('newsec', () => {
    const name = prompt('Name of the new section (e.g. Groceries). Put "private" in the name to keep it away from Claude.'); if (!name) return;
    const parent = st.sec !== 'all' && st.sec !== 'pick' && confirm('Make it a subsection of "' + (S.notes.sections.find(s => s.id === st.sec) || {}).name + '"?') ? st.sec : null;
    const s = { id: uid(), name: name.trim(), parent }; S.notes.sections.push(s); st.sec = s.id; save(); rerender();
  });
  act('secmenu', () => {
    const s = S.notes.sections.find(x => x.id === st.sec); if (!s) return;
    const c = prompt(`Section "${s.name}"\nType: 1 = rename · 2 = private on/off (now ${s.private ? 'on' : 'off'}) · 3 = delete`); if (!c) return;
    if (c.trim() === '1') { const nn = prompt('New name', s.name); if (nn) s.name = nn.trim(); }
    else if (c.trim() === '2') s.private = !s.private;
    else if (c.trim() === '3') { if (s.fixed) return alert('The App section stays: Claude reads your app ideas there.');
      if (confirm('Delete this section? Its notes move to Inbox.')) { S.notes.items.forEach(n => { if (n.sectionId === s.id) n.sectionId = 'sec-inbox'; }); S.notes.sections.forEach(x => { if (x.parent === s.id) x.parent = s.parent; }); S.notes.sections = S.notes.sections.filter(x => x !== s); st.sec = 'all'; } }
    save(); rerender();
  });
  act('close', () => { st.note = null; rerender(); });
  act('pin', () => { const n = note(); n.pinned = !n.pinned; touch(n); rerender(); });
  act('priv', () => { const n = note(); n.private = !n.private; touch(n); rerender(); });
  act('del', () => { const n = note(); if (!confirm('Delete "' + (n.title || 'Untitled') + '"?')) return; S.notes.items = S.notes.items.filter(x => x !== n); st.note = null; save(); rerender(); });
  act('move', e => { const n = note(); n.sectionId = e.target.value; touch(n); });
  act('board', () => boardFor(note(), rerender));
  el.querySelectorAll('[data-f]').forEach(i => i.addEventListener('input', () => { const n = note(); n[i.dataset.f] = i.value; touch(n); }));
  el.querySelectorAll('[data-f=title]').forEach(i => i.addEventListener('input', () => { const c = el.querySelector(`[data-note="${st.note}"] .n-tt`); if (c) c.textContent = i.value || 'Untitled'; }));
  el.querySelectorAll('[data-it]').forEach(i => {
    i.addEventListener('input', () => { const n = note(); n.items[+i.dataset.it].t = i.value; touch(n); });
    i.addEventListener('keydown', e => { const n = note(), k = +i.dataset.it;
      if (e.key === 'Enter') { e.preventDefault(); n.items.splice(k + 1, 0, { t: '', done: false }); touch(n); rerender(); el.querySelector(`[data-it="${k + 1}"]`)?.focus(); }
      if (e.key === 'Backspace' && !i.value) { e.preventDefault(); n.items.splice(k, 1); touch(n); rerender(); el.querySelector(`[data-it="${Math.max(0, k - 1)}"]`)?.focus(); } });
  });
  el.querySelectorAll('[data-chk]').forEach(c => c.onchange = () => { const n = note(); n.items[+c.dataset.chk].done = c.checked; touch(n); setTimeout(rerender, 250); });
  el.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { const n = note(); n.items.splice(+b.dataset.rm, 1); touch(n); rerender(); });
  const add = el.querySelector('[data-act=additem]');
  if (add) add.addEventListener('keydown', e => { if (e.key === 'Enter' && add.value.trim()) { const n = note(); n.items.push({ t: add.value.trim(), done: false }); add.value = ''; touch(n); rerender(); el.querySelector('[data-act=additem]')?.focus(); } });
  if (add) add.addEventListener('blur', () => { if (add.value.trim()) { const n = note(); n.items.push({ t: add.value.trim(), done: false }); add.value = ''; touch(n); rerender(); } });
}
function boardFor(n, after) {
  openBoard(n, { light: S.settings.notes.light, fingerDraws: S.settings.board.fingerDraws, onSave: () => touch(n), onClose: after });
}
