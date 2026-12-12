// Slice data store: everything lives on this device (IndexedDB, with a localStorage fallback).
// Private rule: any section or note with "private" in its name/title (or the lock switch on) is never exported or synced.
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const dayKey = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

const DEF_SETTINGS = {
  home: { order: ['clock', 'balance', 'calsess', 'today', 'spend', 'shortcuts', 'music'], hidden: [] },
  notes: { light: false },
  calories: { goal: 2880, protein: 130, carbs: 300, fat: 129 },
  money: { weekly: 70, url: '', token: '' },
  capture: { lang: 'en-GB' },
  board: { fingerDraws: false, pressure: true },
  look: { parallax: true, effects: 1 },
  claude: { key: '', model: 'claude-sonnet-5-5' },
  spotify: { clientId: '' },
  calendars: [],                       // [{name, url, school}]
  sync: { url: '', token: '', auto: true, last: 0 },
  apps: [
    { n: 'Strum & Sing', u: 'https://basic-afk.github.io/strum-and-sing/' },
    { n: 'Revolut', u: 'https://app.revolut.com/' },
    { n: 'Spotify', u: 'https://open.spotify.com/' },
    { n: 'Toledo', u: 'https://toledo.kuleuven.be/' },
    { n: 'KU Leuven mail', u: 'https://outlook.office.com/mail/' },
    { n: 'KU Loket', u: 'https://kuloket.be/' },
    { n: 'Google Drive', u: 'https://drive.google.com/' },
    { n: 'Claude', u: 'https://claude.ai/' }
  ]
};

const seed = () => {
  const app = { id: 'sec-app', name: 'App', parent: null, fixed: true };
  const study = { id: 'sec-study', name: 'Study', parent: null };
  const inbox = { id: 'sec-inbox', name: 'Inbox', parent: null };
  return {
    v: 1,
    notes: {
      sections: [app, study, inbox],
      items: [{ id: uid(), sectionId: 'sec-app', type: 'text', title: 'App ideas', body: 'Write ideas for Slice here. Claude can read this section (unless it is private).', updated: Date.now() }]
    },
    todos: [], events: [], capture: [], food: [], sessions: {},
    fit: { foods: {}, meals: [], workouts: [], routines: [], weights: {}, uses: {}, removed: [], custom: {}, active: null, rev: 0 },
    settings: structuredClone(DEF_SETTINGS)
  };
};

// ---------- IndexedDB ----------
const DB = 'slice-db';
function idb() { return new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function get(k) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction('kv').objectStore('kv').get(k); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); }); }
async function put(k, v) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }

export let S = null;
const subs = new Set();
export const onChange = fn => subs.add(fn);

function merge(base, add) { for (const k in add) { if (add[k] && typeof add[k] === 'object' && !Array.isArray(add[k]) && base[k] && typeof base[k] === 'object') merge(base[k], add[k]); else if (!(k in base)) base[k] = add[k]; } return base; }

export async function load() {
  let d = null;
  try { d = await get('data'); } catch (e) { try { d = JSON.parse(localStorage.getItem('slice.data')); } catch (e2) {} }
  S = d ? merge(d, seed()) : seed();
  merge(S.settings, structuredClone(DEF_SETTINGS));
  if (!S.notes.sections.find(s => s.id === 'sec-app')) S.notes.sections.unshift({ id: 'sec-app', name: 'App', parent: null, fixed: true });
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
  await mergeClaudeNotes();
  return S;
}

let tSave = 0;
export function save() {
  clearTimeout(tSave);
  tSave = setTimeout(async () => {
    try { await put('data', S); } catch (e) { try { localStorage.setItem('slice.data', JSON.stringify(S)); } catch (e2) {} }
    autoSync();
  }, 250);
  subs.forEach(f => { try { f(); } catch (e) { console.warn(e); } });
}

// ---------- Claude's lists in the "App" section ----------
// data/app-notes.json is updated by Claude each run; your ticks on those items are kept.
async function mergeClaudeNotes() {
  try {
    const r = await fetch('data/app-notes.json', { cache: 'no-store' }); if (!r.ok) return;
    const j = await r.json();
    for (const n of j.notes) {
      const id = 'claude-' + n.key, old = S.notes.items.find(i => i.id === id);
      if (old && old.rev >= j.rev) continue;
      const done = new Set(old ? old.items.filter(i => i.done).map(i => i.t) : []);
      const item = { id, sectionId: 'sec-app', type: 'check', title: n.title, rev: j.rev, byClaude: true, updated: Date.now(), items: n.items.map(t => ({ t, done: done.has(t) })) };
      if (old) Object.assign(old, item); else S.notes.items.push(item);
    }
  } catch (e) {}
}

// ---------- privacy ----------
const PRIV = /private/i;
export function sectionPrivate(id) {
  let s = S.notes.sections.find(x => x.id === id), guard = 0;
  while (s && guard++ < 20) { if (s.private || PRIV.test(s.name)) return true; s = S.notes.sections.find(x => x.id === s.parent); }
  return false;
}
export const notePrivate = n => !!(n.private || PRIV.test(n.title || '') || sectionPrivate(n.sectionId));

// What Claude may read: everything that is not private. Drawings are left out (size); keys/tokens never leave the device.
// Other parts of Slice (Fitness) add their own summary here: extraExport.name = () => data (or undefined to leave it out).
export const extraExport = {};
export function publicExport() {
  const secs = S.notes.sections.filter(s => !sectionPrivate(s.id));
  const items = S.notes.items.filter(n => !notePrivate(n)).map(n => ({ id: n.id, section: (secs.find(s => s.id === n.sectionId) || {}).name || '', type: n.type, title: n.title, body: n.type === 'draw' ? '[drawing]' : n.body || '', items: n.items || [], updated: n.updated }));
  const extra = {}; for (const [k, f] of Object.entries(extraExport)) { try { const v = f(); if (v !== undefined) extra[k] = v; } catch (e) {} }
  return {
    exported: new Date().toISOString(), app: 'Slice',
    sections: secs.map(s => ({ id: s.id, name: s.name, parent: s.parent })), notes: items,
    todos: S.todos.filter(t => !PRIV.test(t.text)), events: S.events.filter(e => !PRIV.test(e.title)),
    capture: S.capture.filter(c => !c.private && !PRIV.test(c.text)).slice(-300),
    ...extra
  };
}
export function toMarkdown(x = publicExport()) {
  let md = `# Slice notes (exported ${x.exported.slice(0, 16).replace('T', ' ')})\n\n`;
  for (const s of x.sections) {
    const ns = x.notes.filter(n => n.section === s.name); if (!ns.length) continue;
    md += `## ${s.name}\n\n`;
    for (const n of ns) { md += `### ${n.title || 'Untitled'}\n`; if (n.body) md += n.body + '\n'; for (const i of n.items) md += (n.type === 'check' ? `- [${i.done ? 'x' : ' '}] ` : '- ') + i.t + '\n'; md += '\n'; }
  }
  if (x.todos.length) { md += '## To-do\n'; for (const t of x.todos) md += `- [${t.done ? 'x' : ' '}] ${t.text}${t.due ? ' (due ' + t.due + ')' : ''}\n`; }
  return md;
}

// ---------- sync to Dani's Apps Script (optional) ----------
let tSync = 0;
function autoSync() { const s = S.settings.sync; if (!s.url || !s.auto) return; clearTimeout(tSync); tSync = setTimeout(syncNow, 8000); }
export async function syncNow() {
  const s = S.settings.sync; if (!s.url) throw new Error('No sync address yet');
  await fetch(s.url, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ kind: 'slice-sync', token: s.token, data: publicExport() }) });
  s.last = Date.now(); try { await put('data', S); } catch (e) {}
}

// ---------- debug overrides: live only until the app restarts ----------
export const DEBUG = { fake: false, weather: null, time: null, loc: null };
