// Slice app shell: menu, home tiles, sections (tabs), settings, integrations.
import { S, load, save, uid, dayKey, onChange, publicExport, toMarkdown, syncNow, DEBUG } from './store.js';
import { renderNotes, openNote, openSection } from './notes.js';
import * as Tiles from './tiles.js';
import { icon, wxIcon } from './icons.js';

export const BUILD = 16;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (n, d = 2) => '€' + (+n || 0).toFixed(d);
const SL = () => window.slice || {};
const hm = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
const toast = msg => { document.querySelectorAll('.toast').forEach(x => x.remove()); const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.classList.add('out'), 2200); setTimeout(() => t.remove(), 2700); };

// ================= SECTIONS (menu order: important first, Study + Apps at the bottom) =================
const SECTIONS = [
  { id: 'home', name: 'Home', sub: 'Your day at a glance' },
  { id: 'calendar', name: 'Calendar', sub: 'Events, classes, deadlines' },
  { id: 'notes', name: 'Notes', sub: 'Notes, to-do, capture' },
  { id: 'money', name: 'Money', sub: 'Balance, budget, spending' },
  { id: 'calories', name: 'Calories', sub: 'Food, macros, photo estimates' },
  { id: 'weather', name: 'Weather', sub: 'Next hours and days' },
  { id: 'settings', name: 'Settings', sub: 'Home screen, features, debug' },
  { id: 'study', name: 'Study', sub: 'Study notes and deadlines', bottom: true },
  { id: 'apps', name: 'Apps', sub: 'All your apps', bottom: true }
];

function buildMenu() {
  const nav = $('drawer');
  const item = (s, i) => `<button class="glass item" type="button" data-go="${s.id}"><small>${String(i + 1).padStart(2, '0')}</small><b>${s.name}</b></button>`;
  const top = SECTIONS.filter(s => !s.bottom), bottom = SECTIONS.filter(s => s.bottom);
  nav.innerHTML = `<div class="nav-scroll">${top.map(item).join('')}<div class="nav-gap"></div>${bottom.map((s, i) => item(s, top.length + i)).join('')}</div>`;
}

// ================= ROUTER =================
const panel = document.createElement('section');
panel.id = 'panel'; panel.setAttribute('aria-live', 'polite');
panel.innerHTML = '<header class="p-head"><button class="p-back" type="button" aria-label="Back to home">‹</button><div><small id="pNum"></small><h1 id="pTitle"></h1></div><span id="pAct"></span></header><div class="p-body" id="pBody"></div>';
document.body.appendChild(panel);
panel.querySelector('.p-back').onclick = () => go(location.hash.startsWith('#/settings/') ? 'settings' : location.hash.startsWith('#/money/') ? 'money' : 'home');

export function go(id) { const h = id === 'home' ? '' : '#/' + id; if (location.hash !== h) { history.pushState(null, '', h || location.pathname); } route(); document.body.classList.remove('menu'); }
function route() {
  let [, id = 'home', sub] = (location.hash.match(/^#\/([\w-]+)(?:\/([\w-]+))?/) || []);
  if (id === 'todo' || id === 'capture') { sub = id; id = 'notes'; }   // To-do and Capture now live inside Notes
  const s = SECTIONS.find(x => x.id === id) || SECTIONS[0];
  document.body.classList.toggle('panel', s.id !== 'home');
  if (s.id === 'home') { renderHome(); return; }
  $('pNum').textContent = String(SECTIONS.indexOf(s) + 1).padStart(2, '0'); $('pTitle').textContent = sub === 'history' ? 'History' : sub ? SETTINGS_CATS.find(c => c.id === sub)?.name || s.name : s.name; $('pAct').innerHTML = '';
  panel.dataset.section = s.id; panel.classList.toggle('notes-light', s.id === 'notes' && S.settings.notes.light);
  RENDER[s.id]($('pBody'), sub); $('pBody').scrollTop = 0;
}
addEventListener('popstate', route);
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (!g || g.closest('#pBody [data-go-skip]')) return; e.preventDefault(); go(g.dataset.go); });

// ================= DATA HELPERS =================
const SAMPLE_TX = () => { const d = new Date(), r = []; const add = (days, h, store, amt) => { const t = new Date(d); t.setDate(d.getDate() - days); t.setHours(h, 12); r.push({ t: t.getTime(), store, amount: amt, place: 'Leuven' }); };
  add(0, 9, 'Spar', 2.74); add(0, 12, 'NMBS', 2.6); add(1, 18, 'Delhaize', 12.4); add(2, 13, 'Alma', 4.5); add(3, 20, 'Bol.com', 19.99); add(5, 11, 'Spar', 6.3);
  let bal = 62.4; r.forEach(x => { x.balance = bal; bal += x.amount; }); return r; };
function parseTime(s) { if (typeof s === 'number') return s; const m = String(s).match(/^(\d+)\/(\d+)\/(\d{4})\s+(\d+):(\d+)(?::(\d+))?/); if (m) return new Date(+m[3], m[1] - 1, +m[2], +m[4], +m[5], +(m[6] || 0)).getTime(); const t = Date.parse(s); return isNaN(t) ? 0 : t; }
function money() {
  if (DEBUG.fake) return { rows: SAMPLE_TX(), sample: true };
  const m = S.money; if (m && m.rows && m.rows.length) return { rows: m.rows, fetched: m.fetched };
  return { rows: SAMPLE_TX(), sample: true };
}
async function refreshMoney() {
  const s = S.settings.sync; if (!s.url) return false;
  try {
    const r = await fetch(s.url + (s.url.includes('?') ? '&' : '?') + 'action=revolut&token=' + encodeURIComponent(s.token || ''));
    const j = await r.json(); if (!j.rows) throw new Error(j.error || 'no rows');
    S.money = { fetched: Date.now(), rows: j.rows.map(x => ({ t: parseTime(x.time || x.Time), store: x.store || x.Store, amount: +(x.amount ?? x.Amount) || 0, balance: x.balance === '' || x.Balance === '' ? null : +(x.balance ?? x.Balance), place: x.place || x.Place || '' })).filter(x => x.t).sort((a, b) => b.t - a.t) };
    save(); return true;
  } catch (e) { console.warn('money', e); return false; }
}
// Cordel ticks itself: Cordel leaves a "cordel-done-…" file in Google Drive, the Apps Script lists those days
async function refreshCordel() {
  const s = S.settings.sync; if (!s.url) return false;
  try {
    const j = await (await fetch(s.url + (s.url.includes('?') ? '&' : '?') + 'action=cordel&token=' + encodeURIComponent(s.token || ''))).json();
    if (!j.days) return false; let changed = false;
    for (const [k, time] of Object.entries(j.days)) { const d = (S.sessions[k] = S.sessions[k] || {}); if (!d.cordel && !d.cordelOff) { d.cordel = true; d.cordelAt = time; d.cordelAuto = true; changed = true; } }
    if (changed) save(); return changed;
  } catch (e) { return false; }
}
const balanceOf = rows => { const x = rows.find(r => r.balance != null && !isNaN(r.balance)); return x ? x.balance : null; };
function weekStart(d = new Date()) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return x; }
function weekSpend(rows) { const ws = weekStart().getTime(), days = Array(7).fill(0); rows.forEach(r => { if (r.t >= ws && r.t < ws + 7 * 864e5 && r.amount > 0) days[Math.floor((r.t - ws) / 864e5)] += r.amount; }); return days; }
function foodToday() { const k = dayKey(); const list = S.food.filter(f => dayKey(new Date(f.t)) === k); const sum = list.reduce((a, f) => ({ kcal: a.kcal + (+f.kcal || 0), p: a.p + (+f.p || 0), c: a.c + (+f.c || 0), f: a.f + (+f.f || 0) }), { kcal: 0, p: 0, c: 0, f: 0 }); if (DEBUG.fake && !list.length) return { list: [{ t: Date.now() - 4 * 36e5, name: 'Pasta pesto (sample)', kcal: 640, p: 22, c: 80, f: 24 }], sum: { kcal: 1640, p: 82, c: 190, f: 55 } }; return { list, sum }; }
function singing() { try { const s = JSON.parse(localStorage.getItem('sing-course-v1')); const d = s && s.days && s.days[dayKey()]; return { done: !!(d && (d.n > 0 || d.s >= 60)), min: d ? Math.round((d.s || 0) / 60) : 0, known: !!s }; } catch (e) { return { done: false, known: false }; } }
const sess = () => (S.sessions[dayKey()] = S.sessions[dayKey()] || {});

// ================= CALENDAR DATA (local + ICS feeds) =================
function unfold(t) { return t.replace(/\r?\n[ \t]/g, ''); }
function icsDate(v, params) { const m = v.match(/(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/); if (!m) return null;
  if (!m[4]) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: '' };
  const d = m[7] ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])) : new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
  return { date: dayKey(d), time: hm(d) }; }
export function parseICS(text, src, school) {
  const out = []; const blocks = unfold(text).split('BEGIN:VEVENT').slice(1);
  for (const b of blocks) { const get = k => { const m = b.match(new RegExp('^' + k + '(;[^:\\n]*)?:(.*)$', 'm')); return m ? m[2].trim() : ''; };
    const s = icsDate(get('DTSTART')), e = icsDate(get('DTEND') || get('DUE')); const title = get('SUMMARY').replace(/\\,/g, ',').replace(/\\n/g, ' ').replace(/\\;/g, ';');
    if (s) out.push({ id: 'f' + (get('UID') || title + s.date + s.time), title, date: s.date, time: s.time, end: e && e.date === s.date ? e.time : '', where: get('LOCATION').replace(/\\,/g, ','), src, school: !!school }); }
  return out;
}
async function refreshFeeds(force) {
  S.feeds = S.feeds || {}; let n = 0;
  for (const c of S.settings.calendars) {
    const f = S.feeds[c.url]; if (!force && f && Date.now() - f.fetched < 30 * 6e4) continue;
    const url = c.url.replace(/^webcal:/i, 'https:'); let txt = null;
    try { const r = await fetch(url); if (r.ok) txt = await r.text(); } catch (e) {}
    if (!txt && S.settings.sync.url) { try { const r = await fetch(S.settings.sync.url + '?action=ics&token=' + encodeURIComponent(S.settings.sync.token || '') + '&url=' + encodeURIComponent(url)); if (r.ok) txt = await r.text(); } catch (e) {} }
    if (txt && txt.includes('BEGIN:VCALENDAR')) { S.feeds[c.url] = { fetched: Date.now(), events: parseICS(txt, c.name, c.school) }; n++; c.ok = true; } else c.ok = false;
  }
  if (n) save(); return n;
}
function allEvents() { const ev = [...S.events]; for (const f of Object.values(S.feeds || {})) ev.push(...f.events); return ev.sort((a, b) => (a.date + (a.time || '00:00')).localeCompare(b.date + (b.time || '00:00'))); }

// ================= HOME =================
function renderHome() {
  const m = money(), bal = balanceOf(m.rows), w = weekSpend(m.rows), F = foodToday(), sg = singing();
  // balance (big euro figure = Revolut balance)
  if (bal != null) { const [a, b] = bal.toFixed(2).split('.'); document.querySelectorAll('#balMain .f, #balMain .s').forEach(e => e.textContent = '€' + a); document.querySelectorAll('#balCents .f, #balCents .s').forEach(e => e.textContent = '.' + b); }
  $('balSub').textContent = m.sample ? 'Revolut · sample until the sheet is connected' : 'Revolut · updated ' + (m.rows[0] ? new Date(m.rows[0].t).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  // calories
  const goal = S.settings.calories.goal; $('calBig').textContent = Math.round(F.sum.kcal); $('calSub').textContent = 'of ' + goal + ' kcal';
  $('calLeft').textContent = F.sum.kcal <= goal ? Math.round(goal - F.sum.kcal) + ' to go' : Math.round(F.sum.kcal - goal) + ' over';
  // sessions
  const cord = !!sess().cordel;
  $('cordTick').classList.toggle('off', !cord); $('cordTick').setAttribute('aria-label', cord ? 'Cordel done, tap to undo' : 'Mark Cordel done');
  $('singRow').innerHTML = sg.done ? `Singing <span class="tick" role="img" aria-label="Done">${TICK}</span>` : 'Singing <span class="start">Start</span>';
  // spending this week
  const tot = w.reduce((a, b) => a + b, 0), max = Math.max(S.settings.money.weekly / 7, ...w), today = (new Date().getDay() + 6) % 7;
  $('spendTotal').textContent = eur(tot) + ' of ' + eur(S.settings.money.weekly, 0);
  $('spendBars').innerHTML = w.map((v, i) => `<div${i === today ? ' style="color:var(--card);font-weight:700"' : ''}>${i <= today && v ? (v < 10 ? v.toFixed(1) : Math.round(v)) : ''}<i style="height:${Math.max(4, v / max * 60)}px${i === today ? ';background:#E8590C;opacity:1' : i > today ? ';opacity:.3' : ''}"></i>${'MTWTFSS'[i]}</div>`).join('');
  $('spendBars').setAttribute('aria-label', 'Spent this week: ' + w.map((v, i) => 'MTWTFSS'[i] + ' ' + eur(v)).join(', '));
  // today so far
  const k = dayKey(), ev = [];
  if (sg.done) ev.push({ t: '', h: 'Singing done', s: 'Strum & Sing · ' + sg.min + ' min', tick: 1 });
  if (cord) ev.push({ t: sess().cordelAt || '', h: 'Cordel session done', s: sess().cordelAuto ? 'Cordel · ticked by itself' : 'Cordel', tick: 1 });
  F.list.forEach(f => ev.push({ t: hm(new Date(f.t)), h: (f.name || 'Food') + ' · ' + Math.round(f.kcal) + ' kcal', s: 'Calories', go: 'calories' }));
  m.rows.filter(r => dayKey(new Date(r.t)) === k && r.amount > 0).forEach(r => ev.push({ t: hm(new Date(r.t)), h: 'Spent ' + eur(r.amount) + ' at ' + r.store, s: 'Revolut' + (m.sample ? ' (sample)' : ''), go: 'money' }));
  S.todos.filter(t => t.done && t.doneAt && dayKey(new Date(t.doneAt)) === k).forEach(t => ev.push({ t: hm(new Date(t.doneAt)), h: t.text, s: 'To-do done', tick: 1, go: 'todo' }));
  const now = hm(new Date()), upcoming = allEvents().filter(e => e.date === k && (e.time || '99') >= now).slice(0, 3);
  allEvents().filter(e => e.date === k && e.time && e.time < now).forEach(e => ev.push({ t: e.time, h: e.title, s: e.src || 'Calendar', go: 'calendar' }));
  ev.sort((a, b) => (a.t || '00').localeCompare(b.t || '00'));
  let html = ev.map(e => `<div class="ev" data-go="${e.go || 'calendar'}"><div class="rail">${e.tick ? `<span class="tick" style="width:20px;height:20px">${TICK}</span>` : '<span class="dot"></span>'}<i></i></div><div class="txt"><span class="t">${e.t || 'Today'}</span><span class="h">${esc(e.h)}</span><span class="t">${esc(e.s)}</span></div></div>`).join('');
  html += upcoming.map(e => `<div class="ev up" data-go="calendar"><div class="rail"><span class="dash"></span><i></i></div><div class="txt"><span class="t">${e.time || 'All day'} · coming up</span><span class="h">${esc(e.title)}</span><span class="t">${esc(e.where || e.src || '')}</span></div></div>`).join('');
  if (!sg.done) html += `<div class="ev"><div class="rail"><span class="dash"></span></div><div class="txt row"><span style="display:flex;flex-direction:column;gap:2px"><span class="h">Singing isn't done yet</span><span class="t">About 10 minutes</span></span><a class="start big" href="https://basic-afk.github.io/strum-and-sing/">Start</a></div></div>`;
  $('todayList').innerHTML = html || '<p class="sub">Nothing yet today.</p>';
  // small tiles for every other tab
  const open = S.todos.filter(t => !t.done), next = allEvents().find(e => (e.date + (e.time || '')) >= k + now);
  const lastNote = [...S.notes.items].sort((a, b) => b.updated - a.updated)[0];
  const studyN = S.notes.items.filter(n => n.sectionId === 'sec-study').length + S.todos.filter(t => !t.done && t.study).length;
  const tiles = [
    ['calendar', 'Calendar', next ? esc(next.title) : 'Nothing planned', next ? (next.date === k ? 'Today ' : new Date(next.date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }) + ' ') + (next.time || '') : 'Add events or feeds'],
    ['todo', 'To-do', open.length + ' open', open[0] ? esc(open[0].text) : 'All clear'],
    ['notes', 'Notes', S.notes.items.length + ' notes', lastNote ? esc(lastNote.title || 'Untitled') : ''],
    ['capture', 'Capture', 'Speak or type', 'Sorted for you'],
    ['money', 'Money', bal != null ? eur(bal) : '–', eur(S.settings.money.weekly - tot) + ' left this week'],
    ['calories', 'Calories', Math.round(F.sum.kcal) + ' kcal', Math.round(F.sum.p) + 'g protein'],
    ['study', 'Study', studyN + ' items', 'Notes & deadlines'],
    ['apps', 'Apps', S.settings.apps.length + ' apps', 'Open anything']
  ];
  $('homeTiles').innerHTML = tiles.map(([id, n, b, s], i) => `<button class="glass mini" type="button" data-go="${id}"><span class="lbl">${String(i + 6).padStart(2, '0')} — ${n}</span><b>${b}</b><span class="sub">${s}</span></button>`).join('');
  // music
  $('musicTile').hidden = !SP.now; if (SP.now) $('musicTile').innerHTML = `<span class="lbl">Now playing</span><div class="np">${SP.now.img ? `<img src="${esc(SP.now.img)}" alt="">` : ''}<span><b>${esc(SP.now.title)}</b><span class="sub">${esc(SP.now.artist)}</span></span></div>`;
  layoutHome();
  $('buildLbl').textContent = 'Test build ' + BUILD + (DEBUG.fake ? ' · fake data on' : '') + (m.sample ? ' · money is sample data' : '');
}
const TICK = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="stroke:var(--tint)"><path d="M20 6 9 17l-5-5"/></svg>';
function layoutHome() {
  const wrap = document.querySelector('#app .wrap'), H = S.settings.home;
  for (const id of H.order) { const el = wrap.querySelector(`[data-tile="${id}"]`); if (el) { wrap.insertBefore(el, $('buildLbl')); el.hidden = H.hidden.includes(id) || (id === 'music' && !SP.now); } }
}
$('cordTick').addEventListener('click', e => { e.stopPropagation(); const s = sess(); s.cordel = !s.cordel; s.cordelAt = s.cordel ? hm(new Date()) : ''; s.cordelOff = !s.cordel; s.cordelAuto = false; save(); renderHome(); });
$('cordRow').addEventListener('click', e => { if (e.target.closest('#cordTick')) return; const u = S.settings.cordelUrl; if (u) location.href = u; else { toast('Add the Cordel link in Settings → Features'); } });

// ================= MONEY =================
const RENDER = {};
// spending categories from the store name (simple keywords; "Other" when unsure)
const CATS = [
  { k: 'groceries', n: 'Groceries', ic: 'cart', c: '#3DBE7A', re: /spar|delhaize|colruyt|aldi|lidl|albert heijn|\bah\b|carrefour|okay|intermarch|jumbo|proxy|supermar/i },
  { k: 'transport', n: 'Transport', ic: 'train', c: '#3B82F6', re: /nmbs|sncb|de lijn|ns\b|uber|bolt|velo|blue-bike|bluebike|tier|lime|shell|esso|total|q8|parking|trein|bus/i },
  { k: 'food', n: 'Food & drink', ic: 'cup', c: '#E8590C', re: /alma|caf[eé]|coffee|starbucks|mcdonald|burger|pizza|domino|kebab|frit|bakker|boulang|resto|restaurant|bar\b|pub|deliveroo|takeaway|uber eats/i },
  { k: 'subs', n: 'Subscriptions', ic: 'repeat', c: '#A06CFF', re: /spotify|netflix|apple|icloud|google|disney|youtube|prime|claude|anthropic|openai|adobe|microsoft|proximus|telenet|orange|base\b/i },
  { k: 'shopping', n: 'Shopping', ic: 'bag', c: '#F2A93B', re: /bol\.com|amazon|zara|h&m|primark|action|kruidvat|hema|ikea|decathlon|mediamarkt|coolblue|fnac|zalando/i },
  { k: 'health', n: 'Health', ic: 'heart', c: '#EF4444', re: /apotheek|pharma|apothic|dokter|doctor|tandarts|gym|basic-fit|fitness/i }
];
const OTHER = { k: 'other', n: 'Other', ic: 'dot', c: '#9CA3AF' };
const catOf = store => CATS.find(c => c.re.test(store || '')) || OTHER;
const catIcon = (c, size = 40) => `<span class="cat-ic" style="--cc:${c.c};width:${size}px;height:${size}px">${icon(c.ic, Math.round(size * .5))}</span>`;
const dayName = k => { const t = dayKey(), y = new Date(); y.setDate(y.getDate() - 1); return k === t ? 'Today' : k === dayKey(y) ? 'Yesterday' : new Date(k).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }); };

let moneyView = 'days';
RENDER.money = async (el, sub) => {
  const draw = () => {
    const m = money(), bal = balanceOf(m.rows), w = weekSpend(m.rows), tot = w.reduce((a, b) => a + b, 0), B = S.settings.money.weekly, left = B - tot, daily = B / 7;
    const rows = m.rows.map((r, i) => ({ ...r, i })).sort((a, b) => b.t - a.t);
    // week money left after each item (like the budget app): budget minus everything spent that week up to and including it
    const cum = {}; [...rows].reverse().forEach(r => { const wk = dayKey(weekStart(new Date(r.t))); cum[wk] = (cum[wk] || 0) + Math.max(0, r.amount); r.weekLeft = B - cum[wk]; });
    const row = r => { const c = catOf(r.store); return `<button class="txr" data-tx="${r.i}">${catIcon(c)}<span class="txr-m"><b>${esc(r.store)}</b><small>${hm(new Date(r.t))} · ${c.n}</small></span><span class="txr-a"><b>${r.amount < 0 ? '+' + eur(-r.amount) : '−' + eur(r.amount)}</b><small class="${r.weekLeft < 0 ? 'neg' : ''}">${r.weekLeft < 0 ? eur(-r.weekLeft) + ' over' : eur(r.weekLeft) + ' left'}</small></span></button>`; };
    const byDay = (list) => { const out = []; let last = ''; list.forEach(r => { const k = dayKey(new Date(r.t)); if (k !== last) { out.push(`<div class="txh">${dayName(k)}</div>`); last = k; } out.push(row(r)); }); return out.join(''); };

    if (sub === 'history') {                          // the whole history, behind the button
      el.innerHTML = `<div class="glass card"><span class="lbl" style="display:flex;justify-content:space-between">All spending <span>${rows.length} items</span></span>${byDay(rows) || '<p class="sub">No spending yet.</p>'}</div><div id="mSheet"></div>`;
    } else {
      // graph data: days (8 weeks, a page per week) or weeks (16 weeks in one strip)
      const ws = weekStart(), todayK = dayKey(), spentOn = {}; rows.forEach(r => { const k = dayKey(new Date(r.t)); spentOn[k] = (spentOn[k] || 0) + Math.max(0, r.amount); });
      let chart = '';
      if (moneyView === 'days') {
        const weeks = []; for (let i = 7; i >= 0; i--) { const s0 = new Date(ws); s0.setDate(s0.getDate() - i * 7); weeks.push({ s0, days: [...Array(7)].map((_, d) => { const x = new Date(s0); x.setDate(x.getDate() + d); const k = dayKey(x); return { k, d: x, v: spentOn[k] || 0 }; }) }); }
        const max = Math.max(daily * 1.25, ...weeks.flatMap(x => x.days.map(d => d.v))), H = 150, px = v => Math.max(3, Math.round(v / max * H));
        chart = weeks.map((wk, i) => { const sum = wk.days.reduce((a, x) => a + x.v, 0); return `<div class="mweek"><div class="mwk"><b>${i === weeks.length - 1 ? 'This week' : 'Week of ' + wk.s0.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</b><span>${eur(sum)} of ${eur(B, 0)}</span></div>
          <div class="mbars" style="--h:${H}px"><span class="mline" style="bottom:${px(daily) + 36}px"></span>
          ${wk.days.map(x => { const fut = x.k > todayK; return `<button class="mcol${x.k === todayK ? ' today' : ''}${fut ? ' fut' : ''}" data-sel="${x.k}" data-v="${x.v}" data-lab="${x.d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}"><span class="mv">${eur(x.v)}</span><i class="${x.v > daily ? 'over' : ''}" style="height:${fut ? 3 : px(x.v)}px"></i><span class="md"><b>${'MTWTFSS'[(x.d.getDay() + 6) % 7]}</b>${x.d.getDate()}</span></button>`; }).join('')}</div></div>`; }).join('');
      } else {
        const wks = []; for (let i = 15; i >= 0; i--) { const s0 = new Date(ws); s0.setDate(s0.getDate() - i * 7); let v = 0; for (let d = 0; d < 7; d++) { const x = new Date(s0); x.setDate(x.getDate() + d); v += spentOn[dayKey(x)] || 0; } wks.push({ s0, v, k: dayKey(s0) }); }
        const max = Math.max(B * 1.2, ...wks.map(x => x.v)), H = 150, px = v => Math.max(3, Math.round(v / max * H));
        chart = `<div class="mweek wide"><div class="mbars" style="--h:${H}px"><span class="mline" style="bottom:${px(B) + 36}px"></span>
          ${wks.map((x, i) => `<button class="mcol${i === wks.length - 1 ? ' today' : ''}" data-sel="w${x.k}" data-v="${x.v}" data-lab="${i === wks.length - 1 ? 'This week' : 'Week of ' + x.s0.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}"><span class="mv">${eur(x.v)}</span><i class="${x.v > B ? 'over' : ''}" style="height:${px(x.v)}px"></i><span class="md"><b>${x.s0.getDate()}</b>${x.s0.toLocaleDateString('en-GB', { month: 'short' })}</span></button>`).join('')}</div></div>`;
      }
      el.innerHTML = `
        ${m.sample ? `<div class="glass warn"><b>Sample data.</b> Connect the "Slice – Revolut" sheet: Settings → Connections (needs the Apps Script step on a computer, see the Slice notes).</div>` : ''}
        <div class="glass card"><span class="lbl">Balance</span><span class="huge">${bal != null ? eur(bal) : '–'}</span><span class="sub">${m.fetched ? 'Updated ' + new Date(m.fetched).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : 'Revolut'}</span></div>
        <div class="glass card"><span class="lbl" style="display:flex;justify-content:space-between">This week <span>${eur(tot)} / ${eur(B, 0)}</span></span>
          <div class="meter"><i style="width:${Math.min(100, tot / B * 100)}%;${tot > B ? 'background:#ef4444' : ''}"></i></div>
          <p class="big2">${left >= 0 ? eur(left) + ' left' : eur(-left) + ' over budget'}</p>
          <div class="mseg" role="tablist"><button data-mv="days" aria-pressed="${moneyView === 'days'}">Days</button><button data-mv="weeks" aria-pressed="${moneyView === 'weeks'}">Weeks</button></div>
          ${moneyView === 'weeks' ? `<div class="mwk"><b>Last 16 weeks</b><span>budget ${eur(B, 0)} a week</span></div>` : ''}<div class="mchart" id="mChart">${chart}</div>
          <p class="mpick" id="mPick">Tap a bar to see the amount</p></div>
        <div class="glass card"><span class="lbl">Recent spending</span>${byDay(rows.slice(0, 8)) || '<p class="sub">No spending yet.</p>'}
          ${rows.length ? `<button class="go wide" data-go="money/history">See all history (${rows.length})</button>` : ''}</div>
        <div id="mSheet"></div>`;
      const c = $('mChart'); c.scrollLeft = c.scrollWidth;
      el.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { moneyView = b.dataset.mv; draw(); });
      el.querySelectorAll('[data-sel]').forEach(b => b.onclick = () => { const on = !b.classList.contains('sel'); el.querySelectorAll('.mcol.sel').forEach(x => x.classList.remove('sel')); b.classList.toggle('sel', on);
        $('mPick').innerHTML = on ? `<b>${esc(b.dataset.lab)}</b> · ${eur(+b.dataset.v)} spent` : 'Tap a bar to see the amount'; });
    }
    // tap an item → more information
    el.querySelectorAll('[data-tx]').forEach(b => b.onclick = () => {
      const r = rows.find(x => x.i === +b.dataset.tx), c = catOf(r.store), d = new Date(r.t), mStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
      const same = rows.filter(x => x.store === r.store && x.t >= mStart && x.amount > 0), sameSum = same.reduce((a, x) => a + x.amount, 0);
      $('mSheet').innerHTML = `<div class="sheet-bg"></div><div class="sheet glass txd"><button class="txd-x" aria-label="Close">${icon('close', 22)}</button>
        <div class="txd-top">${catIcon(c, 56)}<div><h2>${esc(r.store)}</h2><span class="sub">${c.n}</span></div></div>
        <span class="huge">${r.amount < 0 ? '+' + eur(-r.amount) : '−' + eur(r.amount)}</span>
        <div class="txd-rows">
          <div><span>When</span><b>${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} · ${hm(d)}</b></div>
          ${r.place ? `<div><span>Where</span><b>${esc(r.place)}</b></div>` : ''}
          <div><span>Week left after this</span><b class="${r.weekLeft < 0 ? 'neg' : ''}">${r.weekLeft < 0 ? eur(-r.weekLeft) + ' over' : eur(r.weekLeft)}</b></div>
          ${r.balance != null && !isNaN(r.balance) ? `<div><span>Revolut balance after</span><b>${eur(r.balance)}</b></div>` : ''}
          <div><span>${esc(r.store)} this month</span><b>${eur(sameSum)} · ${same.length} ${same.length === 1 ? 'time' : 'times'}</b></div>
        </div></div>`;
      const close = () => $('mSheet').innerHTML = ''; $('mSheet').querySelector('.sheet-bg').onclick = close; $('mSheet').querySelector('.txd-x').onclick = close;
    });
  };
  draw();
  if (sub !== 'history') { $('pAct').innerHTML = '<button class="plain" id="mRef">Refresh</button>'; $('mRef').onclick = async () => { toast((await refreshMoney()) ? 'Updated' : 'Could not reach the sheet'); draw(); }; }
  if (await refreshMoney() && panel.dataset.section === 'money') draw();
};

// ================= CALORIES =================
RENDER.calories = (el) => {
  const F = foodToday(), G = S.settings.calories, pct = (v, g) => Math.min(100, v / g * 100);
  el.innerHTML = `
    <div class="glass card"><span class="lbl">Today</span>
      <div class="kcal"><span class="huge">${Math.round(F.sum.kcal)}</span><span class="sub">of ${G.goal} kcal · ${F.sum.kcal <= G.goal ? Math.round(G.goal - F.sum.kcal) + ' to go' : Math.round(F.sum.kcal - G.goal) + ' over'}</span></div>
      <div class="meter"><i style="width:${pct(F.sum.kcal, G.goal)}%"></i></div>
      <div class="macros">${[['Protein', F.sum.p, G.protein, '#3B82F6'], ['Carbs', F.sum.c, G.carbs, '#F2C94C'], ['Fat', F.sum.f, G.fat, '#E8590C']].map(([n, v, g, c]) => `<div><b>${Math.round(v)}<small>/${g}g</small></b><span>${n}</span><div class="meter thin"><i style="width:${pct(v, g)}%;background:${c}"></i></div></div>`).join('')}</div>
    </div>
    <div class="glass card"><span class="lbl">Eaten today</span>
      ${F.list.map(f => `<div class="tx">${f.thumb ? `<img class="thumb" src="${f.thumb}" alt="">` : ''}<span><b>${esc(f.name)}</b><small>${hm(new Date(f.t))} · P ${Math.round(f.p || 0)} · C ${Math.round(f.c || 0)} · F ${Math.round(f.f || 0)}</small></span><span class="amt">${Math.round(f.kcal)}</span>${f.id ? `<button class="n-x" data-del="${f.id}" aria-label="Remove">×</button>` : ''}</div>`).join('') || '<p class="sub">Nothing logged yet. Tap + to add a photo.</p>'}
    </div>
    <button class="fab" id="calAdd" aria-label="Add food"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
    <div id="calFlow"></div>`;
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { S.food = S.food.filter(f => f.id !== b.dataset.del); save(); RENDER.calories(el); });
  $('calAdd').onclick = () => foodFlow($('calFlow'), () => RENDER.calories(el));
};
async function shrink(file, max = 1024, q = .82) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', q);
}
async function askClaude(content, maxTokens = 1200) {
  const C = S.settings.claude; if (!C.key) throw new Error('nokey');
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': C.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: C.model || 'claude-sonnet-5-5', max_tokens: maxTokens, messages: [{ role: 'user', content }] }) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || 'Claude error');
  const t = j.content.map(c => c.text || '').join(''); return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
}
function foodFlow(box, done) {
  let photos = [], est = null;
  const sheet = inner => { box.innerHTML = `<div class="sheet-bg"></div><div class="sheet glass">${inner}</div>`; box.querySelector('.sheet-bg').onclick = () => box.innerHTML = ''; };
  const step1 = () => {
    sheet(`<h2>Add food</h2>
      <label class="photo-pick">${icon('camera', 20)}&nbsp;Add photos<input type="file" accept="image/*" multiple id="fPh" hidden></label>
      <div class="thumbs" id="fTh">${photos.map(p => `<img src="${p}" alt="">`).join('')}</div>
      <textarea id="fDesc" placeholder="Optional: say what it is (e.g. pasta pesto, big plate)"></textarea>
      <div class="row2"><button class="plain" id="fManual">Type it in myself</button><button class="go" id="fNext" ${photos.length ? '' : 'disabled'}>Estimate</button></div>
      ${S.settings.claude.key ? '' : '<p class="sub">Photo estimates need your Claude API key (Settings → Connections). You can still type food in yourself.</p>'}`);
    $('fPh').onchange = async e => { for (const f of e.target.files) photos.push(await shrink(f)); step1(); };
    $('fManual').onclick = () => manual({});
    $('fNext').onclick = async () => {
      const desc = $('fDesc').value; box.querySelector('.sheet').innerHTML = '<p class="busy">Looking at your photos…</p>';
      try {
        est = await askClaude([...photos.map(p => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: p.split(',')[1] } })),
          { type: 'text', text: `Estimate the food in these photos for a calorie log. ${desc ? 'The user says: ' + desc : ''}\nReply ONLY with JSON: {"dish":"short name","assumptions":["..."],"questions":[{"id":"q1","q":"short question","options":["a","b","c"],"default":"b"}]}.\nAsk at most 4 questions and ONLY about real doubts that change the calories (portion size, hidden ingredients, cooking oil/butter, sauce, drink, how much was eaten). Short, simple English.` }]);
        est.desc = desc; quiz();
      } catch (e) { if (e.message === 'nokey') manual({}); else { box.querySelector('.sheet').innerHTML = `<p>Could not estimate: ${esc(e.message)}</p><button class="plain" id="fBack">Back</button>`; $('fBack').onclick = step1; } }
    };
  };
  const quiz = () => {
    sheet(`<h2>${esc(est.dish || 'Your food')}</h2>${(est.assumptions || []).length ? `<p class="sub">I assumed: ${est.assumptions.map(esc).join(' · ')}</p>` : ''}
      ${(est.questions || []).map(q => `<div class="q"><b>${esc(q.q)}</b><div class="chips">${q.options.map(o => `<button type="button" data-q="${esc(q.id)}" data-o="${esc(o)}" aria-pressed="${o === q.default}">${esc(o)}</button>`).join('')}</div></div>`).join('')}
      <button class="go" id="fCalc">Get calories</button>`);
    box.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { box.querySelectorAll(`[data-q="${b.dataset.q}"]`).forEach(x => x.setAttribute('aria-pressed', x === b)); });
    $('fCalc').onclick = async () => {
      const ans = (est.questions || []).map(q => { const b = box.querySelector(`[data-q="${q.id}"][aria-pressed=true]`); return q.q + ' → ' + (b ? b.dataset.o : q.default); });
      box.querySelector('.sheet').innerHTML = '<p class="busy">Counting…</p>';
      try {
        const r = await askClaude([...photos.map(p => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: p.split(',')[1] } })),
          { type: 'text', text: `Food: ${est.dish}. ${est.desc || ''}\nAssumptions: ${(est.assumptions || []).join('; ')}\nAnswers: ${ans.join('; ')}\nReply ONLY with JSON: {"name":"short name","kcal":0,"protein":0,"carbs":0,"fat":0,"fibre":0,"sugar":0,"note":"one short line on the biggest uncertainty"}` }], 600);
        manual({ name: r.name, kcal: r.kcal, p: r.protein, c: r.carbs, f: r.fat, note: r.note });
      } catch (e) { manual({ name: est.dish }); }
    };
  };
  const manual = v => {
    sheet(`<h2>${v.kcal ? 'Check and save' : 'Add food'}</h2>${v.note ? `<p class="sub">${esc(v.note)}</p>` : ''}
      <label>Name<input id="mN" value="${esc(v.name || '')}"></label>
      <div class="grid4"><label>kcal<input id="mK" inputmode="decimal" value="${v.kcal ?? ''}"></label><label>Protein g<input id="mP" inputmode="decimal" value="${v.p ?? ''}"></label><label>Carbs g<input id="mC" inputmode="decimal" value="${v.c ?? ''}"></label><label>Fat g<input id="mF" inputmode="decimal" value="${v.f ?? ''}"></label></div>
      <button class="go" id="mSave">Save</button>`);
    $('mSave').onclick = async () => {
      const thumb = photos[0] ? await (async () => { const r = await fetch(photos[0]); return shrink(await r.blob(), 120, .7); })() : '';
      S.food.push({ id: uid(), t: Date.now(), name: $('mN').value || 'Food', kcal: +$('mK').value || 0, p: +$('mP').value || 0, c: +$('mC').value || 0, f: +$('mF').value || 0, thumb });
      save(); box.innerHTML = ''; toast('Saved'); done();
    };
  };
  step1();
}

// ================= NOTES =================
RENDER.notes = (el, sub) => {
  const tabs = [['notes', 'Notes'], ['notes/todo', 'To-do'], ['notes/capture', 'Capture']], on = sub ? 'notes/' + sub : 'notes';
  el.innerHTML = `<nav class="seg" aria-label="Notes parts">${tabs.map(([g, n]) => `<button type="button" data-go="${g}" aria-pressed="${g === on}">${n}</button>`).join('')}</nav><div id="nBody"${sub ? ' class="n-pad"' : ''}></div>`;
  const b = $('nBody');
  if (sub === 'todo') RENDER.todo(b); else if (sub === 'capture') RENDER.capture(b); else renderNotes(b);
};

// ================= TO-DO =================
RENDER.todo = (el) => {
  const k = dayKey(), open = S.todos.filter(t => !t.done), groups = [['Overdue', open.filter(t => t.due && t.due < k)], ['Today', open.filter(t => t.due === k)], ['Coming up', open.filter(t => t.due > k).sort((a, b) => a.due.localeCompare(b.due))], ['No date', open.filter(t => !t.due)], ['Done', S.todos.filter(t => t.done).slice(-15).reverse()]];
  el.innerHTML = `<form class="glass addrow" id="tAdd"><input id="tTxt" placeholder="Add a to-do…" aria-label="New to-do"><input type="date" id="tDue" aria-label="Due date"><label class="chk"><input type="checkbox" id="tStudy"> Study</label><button class="go">Add</button></form>
    ${groups.filter(g => g[1].length).map(([n, l]) => `<div class="glass card"><span class="lbl">${n} · ${l.length}</span>${l.map(t => `<label class="todo${t.done ? ' done' : ''}"><input type="checkbox" data-t="${t.id}"${t.done ? ' checked' : ''}><span>${esc(t.text)}<small>${t.due ? new Date(t.due).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : ''}${t.study ? ' · Study' : ''}${t.from ? ' · from ' + t.from : ''}</small></span><button type="button" class="n-x" data-rm="${t.id}" aria-label="Delete">×</button></label>`).join('')}</div>`).join('') || '<p class="sub pad">Nothing to do. Nice.</p>'}`;
  $('tAdd').onsubmit = e => { e.preventDefault(); const v = $('tTxt').value.trim(); if (!v) return; S.todos.push({ id: uid(), text: v, due: $('tDue').value, study: $('tStudy').checked, done: false, created: Date.now() }); save(); RENDER.todo(el); $('tTxt').focus(); };
  el.querySelectorAll('[data-t]').forEach(c => c.onchange = () => { const t = S.todos.find(x => x.id === c.dataset.t); t.done = c.checked; t.doneAt = c.checked ? Date.now() : 0; save(); setTimeout(() => RENDER.todo(el), 300); });
  el.querySelectorAll('[data-rm]').forEach(b => b.onclick = e => { e.preventDefault(); S.todos = S.todos.filter(x => x.id !== b.dataset.rm); save(); RENDER.todo(el); });
};

// ================= CALENDAR =================
let calMonth = new Date(); calMonth.setDate(1); let calDay = dayKey();
RENDER.calendar = (el) => {
  const ev = allEvents(), y = calMonth.getFullYear(), mo = calMonth.getMonth(), first = (new Date(y, mo, 1).getDay() + 6) % 7, days = new Date(y, mo + 1, 0).getDate();
  const has = new Set(ev.map(e => e.date)), dl = S.todos.filter(t => t.due && !t.done);
  let cells = ''; for (let i = 0; i < first; i++) cells += '<span></span>';
  for (let d = 1; d <= days; d++) { const k = dayKey(new Date(y, mo, d)); cells += `<button data-d="${k}" class="${k === calDay ? 'on' : ''}${k === dayKey() ? ' today' : ''}">${d}${has.has(k) || dl.some(t => t.due === k) ? '<i></i>' : ''}</button>`; }
  const list = ev.filter(e => e.date === calDay), todos = dl.filter(t => t.due === calDay);
  el.innerHTML = `<div class="cal-grid-wrap"><div class="glass card"><div class="cal-head"><button class="plain" id="cPrev" aria-label="Previous month">‹</button><b>${calMonth.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</b><button class="plain" id="cNext" aria-label="Next month">›</button></div>
      <div class="cal-grid">${'MTWTFSS'.split('').map(c => `<small>${c}</small>`).join('')}${cells}</div></div>
    <div class="glass card"><span class="lbl">${new Date(calDay).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      ${list.map(e => `<div class="tx"><span><b>${esc(e.title)}</b><small>${e.time || 'All day'}${e.end ? '–' + e.end : ''}${e.where ? ' · ' + esc(e.where) : ''} · ${esc(e.src || 'Slice')}</small></span>${e.src === 'local' || !e.src ? `<button class="n-x" data-rm="${e.id}" aria-label="Delete">×</button>` : ''}</div>`).join('')}
      ${todos.map(t => `<div class="tx"><span><b>${icon('box', 16)} ${esc(t.text)}</b><small>To-do due</small></span></div>`).join('')}
      ${list.length + todos.length ? '' : '<p class="sub">Nothing on this day.</p>'}
      <form class="addrow" id="eAdd"><input id="eT" placeholder="New event…" aria-label="Event title"><input type="time" id="eTime" aria-label="Time"><button class="go">Add</button></form></div></div>
    <div class="glass card"><span class="lbl">Calendars</span>
      ${S.settings.calendars.map(c => `<div class="tx"><span><b>${esc(c.name)}</b><small>${c.ok === false ? icon('alert', 14) + ' could not load (needs the Apps Script helper)' : (S.feeds?.[c.url]?.events.length || 0) + ' events'}${c.school ? ' · school' : ''}</small></span></div>`).join('') || '<p class="sub">Add your iPhone calendar or your KU Leuven timetable as a link in Settings → Connections, or import a .ics file.</p>'}
      <div class="row2"><label class="plain photo-pick">Import .ics file<input type="file" accept=".ics,text/calendar" id="icsF" hidden></label><button class="plain" id="cRef">Refresh</button></div></div>`;
  el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { calDay = b.dataset.d; RENDER.calendar(el); });
  $('cPrev').onclick = () => { calMonth.setMonth(calMonth.getMonth() - 1); RENDER.calendar(el); }; $('cNext').onclick = () => { calMonth.setMonth(calMonth.getMonth() + 1); RENDER.calendar(el); };
  $('eAdd').onsubmit = e => { e.preventDefault(); const t = $('eT').value.trim(); if (!t) return; S.events.push({ id: uid(), title: t, date: calDay, time: $('eTime').value, src: 'local' }); save(); RENDER.calendar(el); };
  el.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { S.events = S.events.filter(x => x.id !== b.dataset.rm); save(); RENDER.calendar(el); });
  $('icsF').onchange = async e => { const f = e.target.files[0]; if (!f) return; const got = parseICS(await f.text(), f.name.replace(/\.ics$/i, ''), /kul|toledo|uurrooster|timetable/i.test(f.name)); S.feeds = S.feeds || {}; S.feeds['file:' + f.name] = { fetched: Date.now(), events: got }; save(); toast(got.length + ' events imported'); RENDER.calendar(el); };
  $('cRef').onclick = async () => { const n = await refreshFeeds(true); toast(n ? 'Calendars updated' : 'Nothing new'); RENDER.calendar(el); };
};

// ================= CAPTURE (type or speak → sorted) =================
const WD = { monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, sunday: 0, maandag: 1, dinsdag: 2, woensdag: 3, donderdag: 4, vrijdag: 5, zaterdag: 6, zondag: 0 };
const MON = { jan: 0, feb: 1, mar: 2, maa: 2, apr: 3, may: 4, mei: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, okt: 9, nov: 10, dec: 11 };
export function parseWhen(t) {
  t = t.toLowerCase(); let d = null, time = '';
  const now = new Date();
  if (/\b(today|vandaag|tonight|vanavond)\b/.test(t)) d = new Date(now);
  else if (/\b(day after tomorrow|overmorgen)\b/.test(t)) { d = new Date(now); d.setDate(d.getDate() + 2); }
  else if (/\b(tomorrow|morgen)\b/.test(t)) { d = new Date(now); d.setDate(d.getDate() + 1); }
  else { const w = Object.keys(WD).find(k => new RegExp('\\b' + k + '\\b').test(t)); if (w) { d = new Date(now); const add = (WD[w] - d.getDay() + 7) % 7 || 7; d.setDate(d.getDate() + add); } }
  let m = t.match(/\b(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?\b/); if (m && !d && +m[2] <= 12) { d = new Date(m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : now.getFullYear(), m[2] - 1, +m[1]); }
  m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|maa|apr|may|mei|jun|jul|aug|sep|oct|okt|nov|dec)\w*/); if (m && !d) { d = new Date(now.getFullYear(), MON[m[2]], +m[1]); if (d < now - 864e5) d.setFullYear(d.getFullYear() + 1); }
  m = t.match(/\b(?:at|om|@)\s*(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm|u)?\b/) || t.match(/\b(\d{1,2})[:.](\d{2})\b/) || t.match(/\b(\d{1,2})\s*(am|pm)\b/) || t.match(/\b(\d{1,2})u(\d{2})?\b/);
  if (m) { let h = +m[1]; const mi = m[2] && /^\d+$/.test(m[2]) ? +m[2] : 0, ap = (m[3] || m[2] || '').toString(); if (/pm/.test(ap) && h < 12) h += 12; if (/am/.test(ap) && h === 12) h = 0; if (h < 24) time = String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0'); if (!d) d = new Date(now); }
  return d ? { date: dayKey(d), time } : null;
}
export function classify(text) {
  const t = text.toLowerCase().trim(), when = parseWhen(t);
  const groceries = S.notes.items.find(n => /grocer|boodschap/i.test(n.title || '') && n.items);
  if (groceries && /^(buy|get|koop|kopen|we need)\b/.test(t)) return { dest: 'notes', note: groceries.id, item: text.replace(/^(buy|get|koop|kopen|we need)\s+/i, '') };
  if (/^(todo|to do|to-do|task|taak)\b|^(i )?(need|have|must|should|got) to\b|\b(remember to|don't forget|niet vergeten|moet nog)\b|^(buy|call|email|mail|text|send|pay|book|finish|submit|study|learn|clean|fix|bel|betaal|maak|stuur|leer)\b/.test(t)) return { dest: 'todo', due: when ? when.date : '' };
  if (when && (when.time || /\b(meeting|appointment|class|lecture|les|afspraak|party|dinner|lunch|exam|examen|deadline|birthday|verjaardag)\b/.test(t))) return { dest: 'calendar', ...when };
  if (when) return { dest: 'todo', due: when.date };
  const sec = S.notes.sections.find(s => t.startsWith(s.name.toLowerCase() + ':'));
  return { dest: 'notes', section: sec ? sec.id : 'sec-inbox' };
}
function file(entry, c) {
  const text = entry.text.replace(/^(todo|to do|to-do|task|taak)[:,]?\s*/i, '');
  if (c.dest === 'todo') { const t = { id: uid(), text, due: c.due || '', done: false, created: Date.now(), from: 'Capture', study: /\b(study|exam|toledo|course|les|examen|assignment|opdracht)\b/i.test(text) }; S.todos.push(t); entry.ref = t.id; }
  else if (c.dest === 'calendar') { const e = { id: uid(), title: text, date: c.date, time: c.time || '', src: 'local' }; S.events.push(e); entry.ref = e.id; }
  else if (c.note) { const n = S.notes.items.find(x => x.id === c.note); n.items.push({ t: c.item, done: false }); n.updated = Date.now(); entry.ref = n.id; }
  else { const n = { id: uid(), sectionId: c.section || 'sec-inbox', type: 'text', title: text.split(/[.!?\n]/)[0].slice(0, 60), body: text, updated: Date.now(), from: 'Capture' }; S.notes.items.push(n); entry.ref = n.id; }
  entry.dest = c.dest;
}
function unfile(entry) { if (entry.dest === 'todo') S.todos = S.todos.filter(t => t.id !== entry.ref); else if (entry.dest === 'calendar') S.events = S.events.filter(t => t.id !== entry.ref); else { const n = S.notes.items.find(x => x.id === entry.ref); if (n && n.from === 'Capture') S.notes.items = S.notes.items.filter(x => x !== n); else if (n && n.items) n.items = n.items.filter(i => !entry.text.toLowerCase().includes(i.t.toLowerCase())); } }
RENDER.capture = (el) => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  el.innerHTML = `<div class="glass card cap"><textarea id="capT" placeholder="Type anything… e.g. “dentist tomorrow at 15:00”, “buy oat milk”, “idea: dark map at night”"></textarea>
      <div class="row2">${SR ? '<button class="plain mic" id="capMic" aria-label="Speak">' + icon('mic') + '&nbsp;Speak</button>' : '<span class="sub">Speaking needs Safari or Chrome</span>'}<button class="go" id="capSave">Save & sort</button></div></div>
    <div class="glass card"><span class="lbl">Log · everything you captured</span>${[...S.capture].reverse().slice(0, 80).map(c => `<div class="cap-row"><small>${new Date(c.t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${c.voice ? ' · ' + icon('mic', 13) : ''}</small><p>${esc(c.text)}</p>
      <div class="chips small">${['notes', 'calendar', 'todo'].map(d => `<button data-c="${c.id}" data-d="${d}" aria-pressed="${c.dest === d}">${d === 'notes' ? 'Notes' : d === 'todo' ? 'To-do' : 'Calendar'}</button>`).join('')}</div></div>`).join('') || '<p class="sub">Nothing captured yet.</p>'}</div>`;
  const saveIt = (voice) => { const v = $('capT').value.trim(); if (!v) return; const e = { id: uid(), t: Date.now(), text: v, voice: !!voice }; const c = classify(v); file(e, c); S.capture.push(e); save(); toast('Saved to ' + (c.dest === 'todo' ? 'To-do' : c.dest === 'calendar' ? 'Calendar' + (c.date ? ' · ' + c.date : '') : 'Notes')); RENDER.capture(el); };
  $('capSave').onclick = () => saveIt(false);
  $('capT').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveIt(false); });
  el.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { const e = S.capture.find(x => x.id === b.dataset.c); unfile(e); const d = b.dataset.d, w = parseWhen(e.text) || { date: calDay, time: '' };
    file(e, d === 'todo' ? { dest: 'todo', due: w.date } : d === 'calendar' ? { dest: 'calendar', date: w.date, time: w.time } : { dest: 'notes', section: 'sec-inbox' }); save(); RENDER.capture(el); });
  if (SR) { let rec = null, voiced = false; $('capMic').onclick = () => {
    if (rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = S.settings.capture.lang; rec.interimResults = true; rec.continuous = false; const before = $('capT').value;
    rec.onresult = e => { $('capT').value = (before ? before + ' ' : '') + [...e.results].map(r => r[0].transcript).join(''); voiced = true; };
    rec.onend = () => { rec = null; $('capMic').innerHTML = icon('mic') + '&nbsp;Speak'; $('capMic').classList.remove('on'); if (voiced && $('capT').value.trim()) saveIt(true); };
    rec.onerror = e => toast('Mic: ' + e.error);
    rec.start(); $('capMic').textContent = '■ Stop'; $('capMic').classList.add('on'); }; }
  if (location.hash.includes('capture')) setTimeout(() => $('capT')?.focus(), 200);
};

// ================= WEATHER =================
RENDER.weather = async (el) => {
  const p = SL().best?.() || { lat: 50.8798, lng: 4.7005 };
  el.innerHTML = '<p class="sub pad">Loading…</p>';
  try {
    const d = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat.toFixed(3)}&longitude=${p.lng.toFixed(3)}&hourly=temperature_2m,precipitation_probability,precipitation,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code,sunrise,sunset&forecast_days=7&timezone=auto`)).json();
    if (panel.dataset.section !== 'weather') return;
    const i0 = d.hourly.time.findIndex(t => t >= new Date().toISOString().slice(0, 13)) || 0, code = c => wxIcon(c, 22);
    const hours = d.hourly.time.slice(Math.max(0, i0), Math.max(0, i0) + 24).map((t, k) => { const i = Math.max(0, i0) + k; return `<div class="hr"><small>${t.slice(11, 16)}</small><span>${code(d.hourly.weather_code[i])}</span><b>${Math.round(d.hourly.temperature_2m[i])}°</b><small>${d.hourly.precipitation_probability[i] ?? 0}%</small></div>`; }).join('');
    el.innerHTML = `<div class="glass card"><span class="lbl">Next 24 hours</span><div class="hours">${hours}</div></div>
      <div class="glass card"><span class="lbl">This week</span>${d.daily.time.map((t, i) => `<div class="tx"><span><b>${i ? new Date(t).toLocaleDateString('en-GB', { weekday: 'long' }) : 'Today'}</b><small>${d.daily.precipitation_sum[i] ? d.daily.precipitation_sum[i].toFixed(1) + ' mm rain' : 'Dry'} · sunset ${d.daily.sunset[i].slice(11, 16)}</small></span><span class="amt">${wxIcon(d.daily.weather_code[i], 18)} ${Math.round(d.daily.temperature_2m_min[i])}° / ${Math.round(d.daily.temperature_2m_max[i])}°</span></div>`).join('')}</div>
      <p class="sub pad">Data: Open-Meteo. Test other weather looks in Settings → Debug.</p>`;
  } catch (e) { if (panel.dataset.section === 'weather') el.innerHTML = '<p class="sub pad">Weather unavailable right now.</p>'; }
};

// ================= STUDY =================
RENDER.study = (el) => {
  const k = dayKey(), notes = S.notes.items.filter(n => n.sectionId === 'sec-study' || S.notes.sections.find(s => s.id === n.sectionId && s.parent === 'sec-study'));
  const todos = S.todos.filter(t => t.study && !t.done), school = allEvents().filter(e => e.school && e.date >= k).slice(0, 20);
  el.innerHTML = `<div class="glass card"><span class="lbl">Deadlines & classes</span>${school.map(e => `<div class="tx"><span><b>${esc(e.title)}</b><small>${new Date(e.date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} ${e.time}${e.where ? ' · ' + esc(e.where) : ''}</small></span></div>`).join('') || '<p class="sub">Add your KU Leuven timetable link in Settings → Connections (tick “school”). Toledo deadlines: see the Slice notes.</p>'}</div>
    <div class="glass card"><span class="lbl">Study to-dos · ${todos.length}</span>${todos.map(t => `<div class="tx"><span><b>${esc(t.text)}</b><small>${t.due || 'No date'}</small></span></div>`).join('') || '<p class="sub">None. Tick “Study” when you add a to-do.</p>'}</div>
    <div class="glass card"><span class="lbl">Study notes · ${notes.length}</span>${notes.map(n => `<button class="tx linkrow" data-n="${n.id}"><span><b>${esc(n.title || 'Untitled')}</b><small>${new Date(n.updated).toLocaleDateString('en-GB')}</small></span>›</button>`).join('') || '<p class="sub">Notes in the “Study” section show up here.</p>'}
      <button class="plain" id="stNew">+ New study note</button></div>`;
  el.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { openNote(b.dataset.n); go('notes'); });
  $('stNew').onclick = () => { openSection('sec-study'); go('notes'); };
};

// ================= APPS =================
RENDER.apps = (el, sub, edit) => {
  el.innerHTML = `<div class="apps">${S.settings.apps.map((a, i) => `<a class="glass app" href="${esc(a.u)}" ${edit ? `data-i="${i}"` : ''}><span class="ic">${esc(a.n[0])}</span><b>${esc(a.n)}</b>${edit ? '<em>Remove</em>' : ''}</a>`).join('')}</div>
    <div class="row2 pad"><button class="plain" id="aEdit">${edit ? 'Done' : 'Edit'}</button><button class="plain" id="aAdd">+ Add app</button></div>`;
  $('aEdit').onclick = () => RENDER.apps(el, sub, !edit);
  $('aAdd').onclick = () => { const n = prompt('App name'); if (!n) return; const u = prompt('Link (https://…)'); if (!u) return; S.settings.apps.push({ n, u }); save(); RENDER.apps(el, sub, edit); };
  if (edit) el.querySelectorAll('[data-i]').forEach(a => a.onclick = e => { e.preventDefault(); S.settings.apps.splice(+a.dataset.i, 1); save(); RENDER.apps(el, sub, true); });
};

// ================= SETTINGS =================
const SETTINGS_CATS = [
  { id: 'home', name: 'Home screen', sub: 'Which tiles show and their order' },
  { id: 'features', name: 'Features', sub: 'Notes, drawing, calories, money, capture' },
  { id: 'look', name: 'Look & weather', sub: 'Parallax, weather effects' },
  { id: 'connections', name: 'Connections', sub: 'Revolut sheet, Claude, Spotify, calendars' },
  { id: 'data', name: 'Data & privacy', sub: 'Save for Claude, backup, storage' },
  { id: 'debug', name: 'Debug', sub: 'Test things without changing anything' },
  { id: 'about', name: 'About', sub: 'Build number' }
];
const TILE_NAMES = { clock: 'Time & weather', balance: 'Revolut balance', calsess: 'Calories + sessions', today: 'Today so far', spend: 'Spending this week', shortcuts: 'Small tiles for every tab', music: 'Now playing (Spotify)' };
const field = (label, key, val, type = 'text', hint = '') => `<label class="set"><span>${label}${hint ? `<small>${hint}</small>` : ''}</span><input data-k="${key}" type="${type}" value="${esc(val)}"></label>`;
const toggle = (label, key, val, hint = '') => `<label class="set"><span>${label}${hint ? `<small>${hint}</small>` : ''}</span><input data-k="${key}" type="checkbox" class="sw"${val ? ' checked' : ''}></label>`;
function setPath(path, v) { const ks = path.split('.'); let o = S.settings; while (ks.length > 1) o = o[ks.shift()]; o[ks[0]] = v; save(); }
RENDER.settings = (el, sub) => {
  if (!sub) { el.innerHTML = `<div class="glass list">${SETTINGS_CATS.map(c => `<button class="tx linkrow" data-go="settings/${c.id}"><span><b>${c.name}</b><small>${c.sub}</small></span>›</button>`).join('')}</div>`; return; }
  const s = S.settings; let h = '';
  if (sub === 'home') {
    h = `<div class="glass list">${s.home.order.map((id, i) => `<div class="tx"><span><b>${TILE_NAMES[id]}</b></span><span class="ord"><button data-up="${i}" aria-label="Move up">↑</button><button data-dn="${i}" aria-label="Move down">↓</button><input type="checkbox" class="sw" data-show="${id}"${s.home.hidden.includes(id) ? '' : ' checked'} aria-label="Show"></span></div>`).join('')}</div><p class="sub pad">Tap any tile on the home screen to open its tab.</p>`;
  } else if (sub === 'features') {
    h = `<h3>Notes</h3><div class="glass list">${toggle('Light mode', 'notes.light', s.notes.light, 'Notes are dark by default')}</div>
      <h3>Drawing</h3><div class="glass list">${toggle('Finger draws too', 'board.fingerDraws', s.board.fingerDraws, 'Off = only the S Pen draws, fingers move (palm rejection). Turn on for iPhone.')}</div>
      <h3>Calories</h3><div class="glass list">${field('Daily goal (kcal)', 'calories.goal', s.calories.goal, 'number')}${field('Protein (g)', 'calories.protein', s.calories.protein, 'number')}${field('Carbs (g)', 'calories.carbs', s.calories.carbs, 'number')}${field('Fat (g)', 'calories.fat', s.calories.fat, 'number')}</div>
      <h3>Money</h3><div class="glass list">${field('Weekly budget (€)', 'money.weekly', s.money.weekly, 'number')}</div>
      <h3>Capture</h3><div class="glass list"><label class="set"><span>Speaking language</span><select data-k="capture.lang">${[['en-GB', 'English'], ['nl-BE', 'Dutch (Belgium)'], ['pt-PT', 'Portuguese'], ['nb-NO', 'Norwegian']].map(([v, n]) => `<option value="${v}"${s.capture.lang === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
      <h3>Sessions</h3><div class="glass list">${field('Cordel app link', 'cordelUrl', s.cordelUrl || '', 'url', 'Tapping “Cordel” on the home screen opens this')}</div>`;
  } else if (sub === 'look') {
    h = `<div class="glass list">${toggle('Parallax', 'look.parallax', s.look.parallax, 'Map scrolls slower than the content')}
      <label class="set"><span>Weather effects</span><select data-k="look.effects">${[[1, 'Full'], [.5, 'Soft'], [0, 'Off']].map(([v, n]) => `<option value="${v}"${+s.look.effects === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>`;
  } else if (sub === 'connections') {
    h = `<h3>Apps Script helper (Revolut sheet, sync, calendar links)</h3><div class="glass list">${field('Web app address', 'sync.url', s.sync.url, 'url', 'From your “Slice – Revolut” Apps Script (see Slice notes)')}${field('Secret word', 'sync.token', s.sync.token, 'text', 'Same word as in the script')}${toggle('Auto-sync notes', 'sync.auto', s.sync.auto, 'Non-private notes only')}</div>
      <h3>Claude (photo calorie estimates)</h3><div class="glass list">${field('API key', 'claude.key', s.claude.key, 'password', 'Stays on this device only')}${field('Model', 'claude.model', s.claude.model)}</div>
      <h3>Spotify (now playing)</h3><div class="glass list">${field('Client ID', 'spotify.clientId', s.spotify.clientId, 'text', 'From developer.spotify.com')}<div class="tx"><span><b>${SP.tok() ? 'Connected' : 'Not connected'}</b><small>Redirect URI: ${esc(location.origin + location.pathname)}</small></span><button class="plain" id="spBtn">${SP.tok() ? 'Disconnect' : 'Connect'}</button></div></div>
      <h3>Calendars (.ics links)</h3><div class="glass list">${s.calendars.map((c, i) => `<div class="tx"><span><b>${esc(c.name)}</b><small>${esc(c.url.slice(0, 48))}…${c.school ? ' · school' : ''}</small></span><button class="n-x" data-rmcal="${i}" aria-label="Remove">×</button></div>`).join('')}
        <form class="addrow" id="calAddF"><input id="cN" placeholder="Name (e.g. iPhone, KU Leuven)"><input id="cU" placeholder="webcal:// or https:// link"><label class="chk"><input type="checkbox" id="cS"> school</label><button class="go">Add</button></form></div>`;
  } else if (sub === 'data') {
    const priv = S.notes.items.length - publicExport().notes.length;
    h = `<div class="glass list"><div class="tx"><span><b>Save notes for Claude</b><small>Saves a file without private notes (${priv} private left out). Save it to Google Drive → folder “Slice” and Claude can read it.</small></span><button class="plain" id="dShare">Save</button></div>
      <div class="tx"><span><b>Copy notes for Claude</b><small>Copies them as text to paste in a chat</small></span><button class="plain" id="dCopy">Copy</button></div>
      <div class="tx"><span><b>Sync now</b><small>${s.sync.url ? 'Last: ' + (s.sync.last ? new Date(s.sync.last).toLocaleString('en-GB') : 'never') : 'Needs the Apps Script address (Connections)'}</small></span><button class="plain" id="dSync">Sync</button></div></div>
      <h3>Backup (only for you, includes private notes)</h3><div class="glass list"><div class="tx"><span><b>Export everything</b></span><button class="plain" id="dExp">Export</button></div><div class="tx"><span><b>Import a backup</b></span><label class="plain photo-pick">Import<input type="file" accept=".json" id="dImp" hidden></label></div></div>
      <h3>Storage</h3><div class="glass list"><div class="tx"><span><b>Used on this device</b><small id="dSt">…</small></span></div><div class="tx"><span><b>Erase all Slice data</b><small>Notes, to-dos, food, settings</small></span><button class="plain danger" id="dErase">Erase</button></div></div>`;
  } else if (sub === 'debug') {
    const W = DEBUG.weather;
    h = `<p class="sub pad">Nothing here is saved. Everything goes back to normal when you close the app, or tap “Reset debug”.</p>
      <h3>Force weather</h3><div class="chips pad">${[['live', 'Live'], ['sun', 'Sun'], ['clouds', 'Clouds'], ['rain:light', 'Rain · light'], ['rain:medium', 'Rain · medium'], ['rain:heavy', 'Rain · heavy'], ['thunder', 'Thunder'], ['snow', 'Snow'], ['night', 'Night']].map(([v, n]) => `<button data-wx="${v}" aria-pressed="${(W || 'live') === v}">${n}</button>`).join('')}</div>
      <h3>Force location</h3><div class="chips pad">${[['live', 'Live'], ['50.8798,4.7005', 'Leuven'], ['52.3676,4.9041', 'Amsterdam'], ['50.8466,4.3528', 'Brussels'], ['59.9139,10.7522', 'Oslo'], ['custom', 'Custom…']].map(([v, n]) => `<button data-loc="${v}" aria-pressed="${(DEBUG.loc ? DEBUG.loc.key : 'live') === v}">${n}</button>`).join('')}</div>
      <h3>Test</h3><div class="chips pad"><button id="dbIntro">Replay intro</button><button id="dbFake" aria-pressed="${DEBUG.fake}">Fake data</button><button id="dbCap">Test capture sorting</button><button id="dbReset">Reset debug</button></div>
      <h3>Map cache</h3><div class="glass list" id="dbLocs"><p class="sub pad">Loading…</p></div>
      <div class="chips pad"><button id="dbClr">Clear visited places</button><button id="dbClrAll">Clear all map tiles</button><button id="dbDl">Download Leuven again</button></div>
      <h3>Storage</h3><div class="glass list"><div class="tx"><span><b>Total used</b><small id="dSt">…</small></span></div></div>`;
  } else if (sub === 'about') {
    h = `<div class="glass card"><span class="lbl">Slice</span><span class="huge">Test build ${BUILD}</span><span class="sub">Made with Claude · data stays on this device unless you sync it. Private notes never leave.</span></div>`;
  }
  el.innerHTML = h;
  // generic fields
  el.querySelectorAll('[data-k]').forEach(i => i.addEventListener('change', () => { setPath(i.dataset.k, i.type === 'checkbox' ? i.checked : i.type === 'number' ? +i.value : i.dataset.k === 'look.effects' ? +i.value : i.value.trim()); applyLookSettings(); }));
  if (sub === 'home') {
    const O = s.home.order, mv = (i, d) => { const j = i + d; if (j < 0 || j >= O.length) return; [O[i], O[j]] = [O[j], O[i]]; save(); RENDER.settings(el, sub); };
    el.querySelectorAll('[data-up]').forEach(b => b.onclick = () => mv(+b.dataset.up, -1)); el.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => mv(+b.dataset.dn, 1));
    el.querySelectorAll('[data-show]').forEach(c => c.onchange = () => { const id = c.dataset.show; s.home.hidden = c.checked ? s.home.hidden.filter(x => x !== id) : [...s.home.hidden, id]; save(); });
  }
  if (sub === 'connections') {
    $('spBtn').onclick = () => { if (SP.tok()) { SP.logout(); RENDER.settings(el, sub); } else SP.login(); };
    $('calAddF').onsubmit = async e => { e.preventDefault(); const u = $('cU').value.trim(); if (!u) return; s.calendars.push({ name: $('cN').value.trim() || 'Calendar', url: u, school: $('cS').checked }); save(); toast((await refreshFeeds(true)) ? 'Calendar added' : 'Added, but it could not load yet'); RENDER.settings(el, sub); };
    el.querySelectorAll('[data-rmcal]').forEach(b => b.onclick = () => { const c = s.calendars.splice(+b.dataset.rmcal, 1)[0]; if (S.feeds) delete S.feeds[c.url]; save(); RENDER.settings(el, sub); });
  }
  if (sub === 'data' || sub === 'debug') storageInfo();
  if (sub === 'data') {
    $('dShare').onclick = async () => { const x = publicExport(), f = new File([JSON.stringify(x, null, 1)], 'slice-notes.json', { type: 'application/json' }), md = new File([toMarkdown(x)], 'slice-notes.md', { type: 'text/markdown' });
      if (navigator.canShare && navigator.canShare({ files: [f, md] })) { try { await navigator.share({ files: [f, md], title: 'Slice notes' }); } catch (e) {} } else download(md); };
    $('dCopy').onclick = async () => { try { await navigator.clipboard.writeText(toMarkdown()); toast('Copied'); } catch (e) { toast('Could not copy'); } };
    $('dSync').onclick = async () => { try { await syncNow(); toast('Synced'); RENDER.settings(el, sub); } catch (e) { toast(e.message); } };
    $('dExp').onclick = () => download(new File([JSON.stringify(S)], 'slice-backup-' + dayKey() + '.json', { type: 'application/json' }));
    $('dImp').onchange = async e => { const f = e.target.files[0]; if (!f || !confirm('Replace everything with this backup?')) return; const j = JSON.parse(await f.text()); Object.keys(S).forEach(k => delete S[k]); Object.assign(S, j); save(); toast('Backup loaded'); };
    $('dErase').onclick = async () => { if (!confirm('Erase all Slice data on this device?') || !confirm('Really? This cannot be undone.')) return; indexedDB.deleteDatabase('slice-db'); localStorage.removeItem('slice.data'); location.reload(); };
  }
  if (sub === 'debug') {
    el.querySelectorAll('[data-wx]').forEach(b => b.onclick = () => { const v = b.dataset.wx; DEBUG.weather = v === 'live' ? null : v; const [k, lvl] = v.split(':'); SL().setForced?.(k, lvl); RENDER.settings(el, sub); });
    el.querySelectorAll('[data-loc]').forEach(b => b.onclick = () => { let v = b.dataset.loc;
      if (v === 'custom') { v = prompt('Latitude, longitude (e.g. 48.8566, 2.3522)'); if (!v) return; }
      if (v === 'live') { DEBUG.loc = null; SL().forceLoc?.(null); } else { const [lat, lng] = v.split(',').map(Number); if (isNaN(lat) || isNaN(lng)) return toast('That is not a location'); DEBUG.loc = { key: b.dataset.loc, lat, lng }; SL().forceLoc?.({ lat, lng, acc: 50, src: 'debug' }); }
      RENDER.settings(el, sub); });
    $('dbIntro').onclick = () => { go('home'); setTimeout(() => SL().replay?.(), 200); };
    $('dbFake').onclick = () => { DEBUG.fake = !DEBUG.fake; RENDER.settings(el, sub); renderHome(); };
    $('dbCap').onclick = () => { const t = prompt('Type something to see where it would go', 'dentist tomorrow at 15:00'); if (t) { const c = classify(t); alert('→ ' + c.dest + (c.date ? ' · ' + c.date : '') + (c.time ? ' ' + c.time : '') + (c.due ? ' · due ' + c.due : '')); } };
    $('dbReset').onclick = () => { DEBUG.fake = false; DEBUG.weather = null; DEBUG.loc = null; SL().setForced?.('live'); SL().forceLoc?.(null); RENDER.settings(el, sub); renderHome(); toast('Debug reset'); };
    $('dbClr').onclick = async () => { await Tiles.clear(false); toast('Visited places cleared (Leuven kept)'); RENDER.settings(el, sub); };
    $('dbClrAll').onclick = async () => { if (!confirm('Delete all saved map tiles, also Leuven? It downloads again next time.')) return; await Tiles.clear(true); toast('Map cache cleared'); RENDER.settings(el, sub); };
    $('dbDl').onclick = () => { Tiles.visit({ lat: 50.8798, lng: 4.7005 }).then(() => RENDER.settings(el, sub)); toast('Downloading Leuven in the background'); };
    Tiles.usage().then(list => { $('dbLocs').innerHTML = list.map(x => `<div class="tx"><span><b>${esc(x.name || (x.lat.toFixed(3) + ', ' + x.lng.toFixed(3)))}</b><small>${x.status} · ${x.n} tiles ≈ ${(x.bytes / 1e6).toFixed(1)} MB${x.opens ? ' · opened ' + x.opens + '×' : ''}</small></span></div>`).join('') || '<p class="sub pad">No places yet.</p>'; });
  }
};
function download(file) { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
async function storageInfo() { try { const e = await navigator.storage.estimate(); const t = $('dSt'); if (t) t.textContent = (e.usage / 1e6).toFixed(1) + ' MB used' + (e.quota ? ' of ' + (e.quota / 1e9).toFixed(1) + ' GB available' : '') + (navigator.storage.persisted && (await navigator.storage.persisted()) ? ' · kept permanently' : ''); } catch (e) {} }
function applyLookSettings() { const L = S.settings.look; document.body.classList.toggle('no-parallax', !L.parallax); document.body.dataset.fx = L.effects; SL().setParallax?.(L.parallax); }

// ================= SPOTIFY (now playing, PKCE sign-in, no secret needed) =================
const SP = {
  now: null,
  tok() { try { return JSON.parse(localStorage.getItem('slice.sp')); } catch (e) { return null; } },
  redirect: () => location.origin + location.pathname,
  async login() {
    const id = S.settings.spotify.clientId; if (!id) return toast('Add your Spotify Client ID first');
    const v = Array.from(crypto.getRandomValues(new Uint8Array(48)), b => ('0' + b.toString(16)).slice(-2)).join('');
    const ch = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    localStorage.setItem('slice.sp.v', v);
    location.href = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({ client_id: id, response_type: 'code', redirect_uri: SP.redirect(), code_challenge_method: 'S256', code_challenge: ch, state: 'spotify', scope: 'user-read-currently-playing user-read-playback-state' });
  },
  logout() { localStorage.removeItem('slice.sp'); SP.now = null; },
  async token(body) { const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: S.settings.spotify.clientId, ...body }) }); const j = await r.json(); if (!j.access_token) throw new Error('spotify');
    const old = SP.tok() || {}; localStorage.setItem('slice.sp', JSON.stringify({ a: j.access_token, r: j.refresh_token || old.r, exp: Date.now() + j.expires_in * 1000 - 6e4 })); },
  async finish() { const q = new URLSearchParams(location.search); if (q.get('state') !== 'spotify' || !q.get('code')) return;
    history.replaceState(null, '', location.pathname); try { await SP.token({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: SP.redirect(), code_verifier: localStorage.getItem('slice.sp.v') }); toast('Spotify connected'); } catch (e) { toast('Spotify sign-in failed'); } },
  async poll() { let t = SP.tok(); if (!t) return; try { if (Date.now() > t.exp) { await SP.token({ grant_type: 'refresh_token', refresh_token: t.r }); t = SP.tok(); }
    const r = await fetch('https://api.spotify.com/v1/me/player/currently-playing', { headers: { Authorization: 'Bearer ' + t.a } });
    const was = JSON.stringify(SP.now); if (r.status === 204) SP.now = null; else { const j = await r.json(); SP.now = j.item && j.is_playing ? { title: j.item.name, artist: (j.item.artists || []).map(a => a.name).join(', '), img: j.item.album?.images?.slice(-1)[0]?.url } : null; }
    if (was !== JSON.stringify(SP.now) && !document.body.classList.contains('panel')) renderHome(); } catch (e) {} }
};

// ================= START =================
(async () => {
  await load();
  buildMenu(); applyLookSettings();
  await SP.finish();
  { const q = new URLSearchParams(location.search);              // one-tap connect link: ?sync=<web app URL>&key=<secret word>
    if (q.get('sync') && /^https:\/\/script\.google(usercontent)?\.com\//.test(q.get('sync'))) { S.settings.sync.url = q.get('sync'); S.settings.sync.token = q.get('key') || ''; save(); history.replaceState(null, '', location.pathname); setTimeout(() => toast('Connected to your Google Sheet'), 800); } }
  route();
  onChange(() => { if (!document.body.classList.contains('panel')) renderHome(); });
  document.addEventListener('slice:loc', e => { if (!DEBUG.loc) Tiles.visit(e.detail).catch(() => {}); });
  document.addEventListener('slice:place', e => Tiles.nameHere(e.detail));
  refreshMoney().then(ok => ok && renderHome()); refreshCordel().then(ok => ok && renderHome()); setInterval(() => refreshCordel().then(ok => ok && renderHome()), 5 * 60000); refreshFeeds().then(n => n && renderHome());
  SP.poll(); setInterval(SP.poll, 30000);
  setInterval(() => { if (!document.body.classList.contains('panel')) renderHome(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshMoney().then(ok => ok && renderHome()); refreshCordel().then(ok => ok && renderHome()); SP.poll(); } });
  window.sliceApp = { go, S, BUILD, classify, parseWhen, parseICS, save, refreshCordel, renderHome };
})();
