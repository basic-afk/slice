// Slice → Fitness: Food (calories with as little typing as possible), Gym (sets, reps, weight, cardio), Progress (weight, targets).
// Everything is stored in Slice's own data (S.food, S.fit, S.settings.calories / .fitness) on this device.
import { S, save, uid, dayKey, extraExport } from './store.js';
import { icon } from './icons.js';
import { reorderable } from './reorder.js';
import { FOODS, EXERCISES, CARDIO, EFFORT } from './fitdata.js';
import { STRETCHES } from './stretches.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(String(v ?? '').trim().replace(',', '.')); return isFinite(n) ? n : 0; };
const r0 = n => Math.round(+n || 0), r1 = n => Math.round((+n || 0) * 10) / 10;
const hm = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
const DAY = 864e5;
const kgTxt = n => String(r1(n)).replace(/\.0$/, '');
const plural = (n, w, p) => `${n} ${n === 1 ? w : p || w + 's'}`;

// ================= setup =================
const NEW_TARGETS = { goal: 2880, protein: 130, carbs: 300, fat: 129 };
export async function initFitness() {
  S.fit = S.fit || {};
  const F = S.fit;
  F.foods = F.foods || {}; F.meals = F.meals || []; F.workouts = F.workouts || []; F.routines = F.routines || [];
  F.weights = F.weights || {}; F.uses = F.uses || {}; F.removed = F.removed || []; F.custom = F.custom || {}; F.rev = F.rev || 0;
  if (F.active === undefined) F.active = null;
  S.settings.fitness = Object.assign({ gym: 4, cardio: 2, addBack: 0.5, rest: 90, dayStart: 6, share: true, plan: { start: '2026-12-08', kg: 63, perWeek: 0.3, end: '2027-02-28' } }, S.settings.fitness || {});
  const C = S.settings.calories;   // the old Slice defaults → the bulk plan from 8 December
  if (!F.targetsSet) { if (C.goal === 2400 && C.protein === 140 && C.carbs === 280 && C.fat === 80) Object.assign(C, NEW_TARGETS); F.targetsSet = true; }
  // routines and foods Claude adds to data/fitness.json
  try {
    const j = await (await fetch('data/fitness.json', { cache: 'no-store' })).json();
    if (j.stretchRoutines) F.stretchR = j.stretchRoutines;
    if (j.rev > F.rev) {
      for (const k of j.remove || []) F.routines = F.routines.filter(x => x.id !== 'c-' + k);
      for (const r of j.routines || []) { const id = 'c-' + r.key; if (F.removed.includes(id)) continue; const old = F.routines.find(x => x.id === id); if (old && old.edited && !r.replace) continue;
        const x = { id, name: r.name, extra: !!r.extra, addon: !!r.addon, circuit: !!r.circuit, note: r.note || '', ex: r.exercises.map(e => ({ name: e.name, sets: e.sets || 3, reps: e.reps || 10, effort: e.effort || '', note: e.note || '', ...(e.equip ? { equip: e.equip } : {}) })), byClaude: true, edited: false };
        if (old) Object.assign(old, x); else F.routines.push(x); }
      const order = (j.routines || []).map(r => 'c-' + r.key), pos = id => { const i = order.indexOf(id); return i < 0 ? 999 : i; };
      if (!F.ownOrder) F.routines.sort((a, b) => pos(a.id) - pos(b.id));
      if (j.settings && j.settings.gymPerWeek && j.settings.rev === j.rev) S.settings.fitness = Object.assign(S.settings.fitness || {}, { gym: j.settings.gymPerWeek });
      for (const f of j.foods || []) { const id = 'c:' + f.key; if (F.removed.includes(id) || F.foods[id]) continue; F.foods[id] = { id, name: f.name, brand: f.brand || '', per: f.per, portion: f.portion || { label: 'portion', g: 100 }, pack: f.pack || 0 }; }
      F.rev = j.rev;
    }
  } catch (e) {}
  save();
  extraExport.fitness = () => S.settings.fitness.share ? exportData() : undefined;
}

// ================= shared helpers =================
// A food day runs from 06:00 to 06:00 (setting), so dinner after midnight counts for the evening before.
export const fitDay = (t = Date.now()) => dayKey(new Date(+t - (S.settings.fitness?.dayStart ?? 6) * 36e5));
const foodsOn = k => S.food.filter(f => fitDay(f.t) === k).sort((a, b) => a.t - b.t);
const sums = list => list.reduce((a, f) => ({ kcal: a.kcal + (+f.kcal || 0), p: a.p + (+f.p || 0), c: a.c + (+f.c || 0), f: a.f + (+f.f || 0) }), { kcal: 0, p: 0, c: 0, f: 0 });
const workoutsOn = k => S.fit.workouts.filter(w => fitDay(w.t) === k);
const cardioKcal = k => workoutsOn(k).filter(w => w.kind === 'cardio').reduce((a, w) => a + (+w.cardio?.kcal || 0), 0);
export const dayTarget = (k = fitDay()) => (+S.settings.calories.goal || 2880) + r0(cardioKcal(k) * (+S.settings.fitness?.addBack || 0));
function weekStart(d = new Date()) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return x; }
const keyAdd = (k, n) => { const d = new Date(k + 'T12:00'); d.setDate(d.getDate() + n); return dayKey(d); };
function weekCounts() { const ws = weekStart().getTime(); const w = S.fit.workouts.filter(x => x.t >= ws); return { gym: w.filter(x => x.kind === 'gym').length, cardio: w.filter(x => x.kind === 'cardio').length }; }
const weighKeys = () => Object.keys(S.fit.weights).sort();
const lastWeight = () => { const k = weighKeys(); return k.length ? S.fit.weights[k[k.length - 1]] : S.settings.fitness.plan.kg; };
function avgWeight(endK, days = 7) { const v = []; for (let i = 0; i < days; i++) { const x = S.fit.weights[keyAdd(endK, -i)]; if (x) v.push(x); } return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; }
const exInfo = name => EXERCISES.find(e => e.name.toLowerCase() === String(name).toLowerCase()) || { name, t: S.fit.custom[name] || 'w', group: 'Mine' };
const e1rm = (s, t) => t === 'w' ? num(s.w) * (1 + num(s.r) / 30) : t === 'bw' ? num(s.r) * (1 + num(s.w) / 40) : num(s.r);
const EFF = { warmup: 'Warm-up', light: 'Light', medium: 'Medium', intense: 'Intense' };
const EFF_HOW = { warmup: 'easy, get warm', light: 'lower weight, full range, feel the muscle', medium: 'good effort, drop set optional', intense: 'max effort + drop sets' };
const effLine = e => { const p = String(e || '').split('/').filter(x => EFF[x]); if (!p.length) return ''; return p.map(x => EFF[x]).join(' / ') + ' · ' + EFF_HOW[p[p.length - 1]]; };
const effCls = e => /intense/.test(e || '') ? 'int' : /medium/.test(e || '') ? 'med' : /light/.test(e || '') ? 'lig' : /warmup/.test(e || '') ? 'wu' : '';
const work = sets => sets.filter(s => !s.d);   // drop sets don't count for bests or progression
const fmtSet0 = (s, t) => t === 's' ? `${num(s.r)}s` : t === 'bw' ? (num(s.w) ? `+${kgTxt(num(s.w))}kg×${num(s.r)}` : `${num(s.r)} reps`) : `${kgTxt(num(s.w))}×${num(s.r)}`;
const fmtSet = (s, t) => (s.d ? '↓' : '') + fmtSet0(s, t);

function note(msg, undo) {
  document.querySelectorAll('.toast').forEach(x => x.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Undo</button>' : ''}`;
  document.body.appendChild(t);
  if (undo) t.querySelector('button').onclick = () => { undo(); t.remove(); };
  setTimeout(() => t.classList.add('out'), undo ? 4200 : 2400); setTimeout(() => t.remove(), undo ? 4700 : 2900);
}
function sheet(inner, cls = '') {
  const box = $('fitSheet'); if (!box) return null;
  document.querySelectorAll('.toast').forEach(x => x.remove());
  box.innerHTML = `<div class="sheet-bg"></div><div class="sheet glass fsh ${cls}"><button class="txd-x" type="button" aria-label="Close">${icon('close', 22)}</button>${inner}</div>`;
  box.querySelector('.sheet-bg').onclick = closeSheet; box.querySelector('.txd-x').onclick = closeSheet;
  return box.querySelector('.sheet');
}
function closeSheet() { const b = $('fitSheet'); if (b) b.innerHTML = ''; }
const busy = (sh, txt) => { sh.querySelectorAll(':scope > :not(.txd-x)').forEach(x => x.remove()); sh.insertAdjacentHTML('beforeend', `<p class="busy">${esc(txt)}</p>`); };

// ================= Claude (photo and "describe it" estimates) =================
const hasKey = () => !!S.settings.claude.key;
async function askClaude(content, maxTokens = 1200) {
  const C = S.settings.claude; if (!C.key) throw new Error('Add your Claude API key in Settings → Connections');
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': C.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: C.model || 'claude-sonnet-5-5', max_tokens: maxTokens, messages: [{ role: 'user', content }] }) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || 'Claude error');
  const t = j.content.map(c => c.text || '').join(''); return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
}
async function shrink(file, max = 1024, q = .82) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = typeof file === 'string' ? file : URL.createObjectURL(file); });
  const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', q);
}
const ESTIMATE_JSON = `Reply ONLY with JSON: {"name":"short plain name for the whole meal","items":[{"name":"food","grams":0,"kcal":0,"protein":0,"carbs":0,"fat":0}],"confidence":"low|medium|high","questions":[{"id":"q1","q":"very short question","options":["a","b","c"],"default":"b"}]}
Give your single best estimate even when unsure. Only when confidence is low, add at most 2 questions about things that change the calories a lot (portion size, oil or butter, sauce, filling). Otherwise "questions" is []. Use simple English.`;
const targetsLine = () => { const C = S.settings.calories; return `The user is bulking (gaining weight and muscle): about ${C.goal} kcal, ${C.protein} g protein, ${C.carbs} g carbs a day.`; };

// ================= render entry =================
let CUR = { el: null, sub: 'food' };
export function renderFitness(el, sub) {
  sub = ['food', 'gym', 'progress'].includes(sub) ? sub : (S.fit.active && sub !== 'food' ? 'gym' : 'food');
  CUR = { el, sub };
  const tabs = [['food', 'Food'], ['gym', S.fit.active ? 'Gym ●' : 'Gym'], ['progress', 'Progress']];
  el.innerHTML = `<nav class="fseg" aria-label="Fitness parts">${tabs.map(([k, n]) => `<button type="button" data-go="fitness/${k}" aria-pressed="${k === sub}">${n}</button>`).join('')}</nav><div id="fitBody" class="fit-body"></div><div id="fitSheet"></div>`;
  const b = $('fitBody');
  if (sub === 'gym') (S.fit.active ? activeView : gymTab)(b); else if (sub === 'progress') progressTab(b); else foodTab(b);
}
const rerender = () => { if (CUR.el && CUR.el.isConnected && document.body.classList.contains('panel')) renderFitness(CUR.el, CUR.sub); };

// ================= FOOD =================
let dayOff = 0;  // 0 = today, -1 = yesterday …
const viewKey = () => keyAdd(fitDay(), dayOff);
const entryTime = () => Date.now() + dayOff * DAY;   // same clock time on the day shown
function ring(frac, over) {
  const R = 52, C = 2 * Math.PI * R, f = Math.max(0, Math.min(1, frac));
  return `<svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true"><circle cx="60" cy="60" r="${R}" fill="none" stroke="var(--edge)" stroke-width="11"/>${f > 0 ? `<circle cx="60" cy="60" r="${R}" fill="none" stroke="${over ? '#ef4444' : '#E8590C'}" stroke-width="11" stroke-linecap="round" stroke-dasharray="${(f * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 60 60)"/>` : ''}</svg>`;
}
function foodTab(b) {
  const k = viewKey(), list = foodsOn(k), s = sums(list), C = S.settings.calories, tgt = dayTarget(k), burn = cardioKcal(k), left = tgt - s.kcal;
  const dayLbl = dayOff === 0 ? 'Today' : dayOff === -1 ? 'Yesterday' : new Date(k + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
  const again = againList();
  b.innerHTML = `
    <div class="glass card ftop">
      <div class="fday"><button class="plain" data-day="-1" aria-label="Day before">‹</button><b>${dayLbl}</b><button class="plain" data-day="1" aria-label="Day after" ${dayOff >= 0 ? 'disabled' : ''}>›</button></div>
      <div class="fhero"><div class="fring">${ring(s.kcal / tgt, left < 0)}<span><b>${r0(Math.abs(left))}</b><small>${left >= 0 ? 'kcal left' : 'kcal over'}</small></span></div>
        <div class="fmac">${[['Protein', s.p, C.protein, '#3B82F6'], ['Carbs', s.c, C.carbs, '#F2C94C'], ['Fat', s.f, C.fat, '#E8590C']].map(([n, v, g, c]) => `<div><span class="fml"><b>${n}</b><span>${r0(v)} / ${g} g</span></span><div class="meter thin"><i style="width:${Math.min(100, v / g * 100)}%;background:${c}"></i></div></div>`).join('')}</div></div>
      <p class="sub fline">Eaten ${r0(s.kcal)} of ${tgt} kcal${burn ? ` · includes +${tgt - C.goal} for cardio` : ''}${s.p < C.protein && dayOff === 0 && new Date().getHours() >= 16 ? ` · <b>${r0(C.protein - s.p)} g protein to go</b>` : ''}</p>
    </div>
    <div class="fquick">
      <button type="button" data-q="photo">${icon('camera', 26)}<b>Photo</b></button>
      <button type="button" data-q="scan">${icon('barcode', 26)}<b>Scan</b></button>
      <button type="button" data-q="search">${icon('search', 26)}<b>Search</b></button>
      <button type="button" data-q="say">${icon('mic', 26)}<b>Say it</b></button>
      <button type="button" data-q="kcal">${icon('plus', 26)}<b>Number</b></button>
    </div>
    <input type="file" accept="image/*" id="fPhoto" hidden>
    ${again.length ? `<div class="glass card"><span class="lbl">Tap to log again</span><div class="fagain">${again.map((a, i) => `<button type="button" data-ag="${i}">${a.meal ? icon('list', 14) + ' ' : ''}<b>${esc(a.name)}</b><span>${r0(a.kcal)}</span></button>`).join('')}</div></div>` : ''}
    <div class="glass card"><span class="lbl" style="display:flex;justify-content:space-between">${dayLbl === 'Today' ? 'Eaten today' : 'Eaten · ' + dayLbl}<span>${list.length ? r0(s.kcal) + ' kcal' : ''}</span></span>
      ${list.map(f => `<button type="button" class="txr" data-ed="${f.id}">${f.thumb ? `<img class="thumb" src="${f.thumb}" alt="">` : `<span class="cat-ic" style="--cc:${f.items ? '#A06CFF' : '#E8590C'};width:40px;height:40px">${icon(f.items ? 'list' : f.src === 'barcode' ? 'barcode' : f.src === 'quick' ? 'plus' : 'food', 18)}</span>`}
        <span class="txr-m"><b>${esc(f.name)}</b><small>${hm(new Date(f.t))}${f.qty ? ' · ' + esc(f.qty) : ''} · P ${r0(f.p)} C ${r0(f.c)} F ${r0(f.f)}</small></span><span class="txr-a"><b>${r0(f.kcal)}</b><small>kcal</small></span></button>`).join('') || `<p class="sub">Nothing yet. Use the buttons above${again.length ? ', or tap something you ate before' : ''}.</p>`}
      ${list.length > 1 ? `<button class="plain fwide" id="fMeal">Save some of these as a meal</button>` : ''}
    </div>
    ${weekChart()}
    <div class="row2 pad"><button class="plain" id="fMine">My foods & meals</button><span class="sub">Targets: Progress tab</span></div>`;
  b.querySelectorAll('[data-day]').forEach(x => x.onclick = () => { dayOff = Math.min(0, dayOff + +x.dataset.day); rerender(); });
  const Q = { photo: () => $('fPhoto').click(), scan: scanSheet, search: () => searchSheet(), say: () => describeSheet(), kcal: quickSheet };
  b.querySelectorAll('[data-q]').forEach(x => x.onclick = () => Q[x.dataset.q]());
  $('fPhoto').onchange = async e => { const files = [...e.target.files]; e.target.value = ''; if (!files.length) return; const photos = []; for (const f of files) photos.push(await shrink(f)); estimate({ photos, text: '' }); };
  b.querySelectorAll('[data-ag]').forEach(x => x.onclick = () => { const a = again[+x.dataset.ag]; if (a.meal) logMeal(a.meal); else { const { id, t, ...rest } = a.e; logFood({ ...rest, src: 'again' }); } });
  b.querySelectorAll('[data-ed]').forEach(x => x.onclick = () => editSheet(S.food.find(f => f.id === x.dataset.ed)));
  if ($('fMeal')) $('fMeal').onclick = () => mealSheet(list);
  $('fMine').onclick = mineSheet;
}
function weekChart() {
  const tk = fitDay(), days = [...Array(7)].map((_, i) => { const k = keyAdd(tk, i - 6), s = sums(foodsOn(k)); return { k, ...s, t: dayTarget(k) }; });
  const logged = days.filter(d => d.kcal > 0), max = Math.max(...days.map(d => Math.max(d.kcal, d.t))) * 1.05, H = 110;
  const avg = logged.length ? logged.reduce((a, d) => a + d.kcal, 0) / logged.length : 0, avgP = logged.length ? logged.reduce((a, d) => a + d.p, 0) / logged.length : 0;
  return `<div class="glass card"><span class="lbl" style="display:flex;justify-content:space-between">Last 7 days<span>${logged.length ? `avg ${r0(avg)} kcal · ${r0(avgP)} g protein` : ''}</span></span>
    <div class="fbars" style="--h:${H}px"><span class="mline" style="bottom:${Math.round(S.settings.calories.goal / max * H) + 22}px"></span>${days.map(d => `<div class="${d.k === tk ? 'today' : ''}"><small>${d.kcal ? r0(d.kcal) : ''}</small><i class="${d.kcal > d.t * 1.08 ? 'over' : d.kcal && d.kcal < d.t * .85 ? 'under' : ''}" style="height:${Math.max(3, Math.round(d.kcal / max * H))}px"></i><span>${'MTWTFSS'[(new Date(d.k + 'T12:00').getDay() + 6) % 7]}</span></div>`).join('')}</div>
    <p class="sub" style="margin:6px 0 0">Dashed line = your target. Grey = under by more than 15%.</p></div>`;
}
function againList() {
  const since = Date.now() - 45 * DAY, m = new Map();
  for (const f of S.food) { if (f.t < since || !f.name) continue; const key = f.name.toLowerCase(); const x = m.get(key) || { n: 0, last: 0 }; x.n++; if (f.t > x.last) { x.last = f.t; x.e = f; } m.set(key, x); }
  const out = [...m.values()].map(x => ({ name: x.e.name, kcal: x.e.kcal, e: x.e, score: x.n + (x.last > Date.now() - 2 * DAY ? 1.5 : 0) }));
  for (const ml of S.fit.meals) { const k = ml.name.toLowerCase(); if (!m.has(k)) out.push({ name: ml.name, kcal: sums(ml.items).kcal, meal: ml, score: (ml.uses || 0) + 1.2 }); }
  return out.sort((a, b) => b.score - a.score).slice(0, 12);
}
function logFood(e, quiet) {
  const entry = { id: uid(), t: entryTime(), ...e }; S.food.push(entry);
  if (e.ref) S.fit.uses[e.ref] = (S.fit.uses[e.ref] || 0) + 1;
  save(); closeSheet(); rerender();
  if (!quiet) note(`Logged ${e.name} · ${r0(e.kcal)} kcal`, () => { S.food = S.food.filter(x => x.id !== entry.id); save(); rerender(); });
  return entry;
}
function logMeal(ml) { const s = sums(ml.items); ml.uses = (ml.uses || 0) + 1; logFood({ name: ml.name, kcal: s.kcal, p: s.p, c: s.c, f: s.f, items: ml.items.map(i => ({ name: i.name, kcal: i.kcal, p: i.p, c: i.c, f: i.f, qty: i.qty || '' })), qty: plural(ml.items.length, 'item'), src: 'meal', meal: ml.id }); }

// ----- search (built-in list + your foods + products online) -----
function foodMatches(q) {
  const toks = q.toLowerCase().split(/\s+/).filter(Boolean); if (!toks.length) return [];
  const mine = Object.values(S.fit.foods), all = [...mine, ...FOODS];
  return all.map(f => { const hay = (f.name + ' ' + (f.brand || '') + ' ' + (f.words || '') + ' ' + (f.barcode || '')).toLowerCase(); if (!toks.every(t => hay.includes(t))) return null;
    return { f, s: (f.name.toLowerCase().startsWith(toks[0]) ? 3 : 0) + (f.builtin ? 0 : 1) + Math.min(5, S.fit.uses[f.id] || 0) }; }).filter(Boolean).sort((a, b) => b.s - a.s).slice(0, 30).map(x => x.f);
}
const portionText = f => { const g = f.portion?.g || 100; return `${f.portion?.label ? '1 ' + f.portion.label + ' · ' : ''}${r0(g)} g · ${r0(f.per.kcal * g / 100)} kcal`; };
function searchSheet(q = '') {
  const sh = sheet(`<h2>Find food</h2><input id="fsQ" type="search" placeholder="egg, rice, skyr, pizza…" autocomplete="off" enterkeyhint="search" value="${esc(q)}"><div id="fsR" class="fs-res"></div>`, 'tall'); if (!sh) return;
  const draw = () => {
    const v = $('fsQ').value.trim(), res = foodMatches(v);
    const recent = !v ? Object.values(S.fit.foods).sort((a, b) => (S.fit.uses[b.id] || 0) - (S.fit.uses[a.id] || 0)).slice(0, 8) : [];
    const rows = (v ? res : recent).map(f => `<button type="button" class="txr" data-f="${esc(f.id)}"><span class="txr-m"><b>${esc(f.name)}</b><small>${f.brand ? esc(f.brand) + ' · ' : ''}${esc(portionText(f))}</small></span><span class="txr-a"><b>${r0(f.per.kcal)}</b><small>per 100 g</small></span></button>`).join('');
    $('fsR').innerHTML = (v ? '' : recent.length ? '<span class="txh">Your foods</span>' : '<p class="sub">Type a few letters. Common foods are built in; scanned products are saved here too.</p>') + rows
      + (v ? `${res.length ? '' : '<p class="sub">Not in the list.</p>'}<div class="fs-more">${v.length >= 3 ? `<button class="plain" id="fsOn">${icon('search', 16)}&nbsp;Search shop products online</button>` : ''}<button class="plain" id="fsSay">${icon('mic', 16)}&nbsp;Describe “${esc(v.slice(0, 24))}”</button><button class="plain" id="fsK">${icon('plus', 16)}&nbsp;Just enter calories</button></div>` : '');
    sh.querySelectorAll('[data-f]').forEach(x => x.onclick = () => { const f = S.fit.foods[x.dataset.f] || FOODS.find(y => y.id === x.dataset.f); portionSheet(f); });
    if ($('fsOn')) $('fsOn').onclick = () => onlineSearch(v);
    if ($('fsSay')) $('fsSay').onclick = () => describeSheet(v);
    if ($('fsK')) $('fsK').onclick = () => quickSheet(v);
  };
  $('fsQ').oninput = draw; draw(); setTimeout(() => $('fsQ')?.focus(), 80);
}
async function onlineSearch(q) {
  const box = $('fsR'); box.innerHTML = '<p class="busy">Searching Open Food Facts…</p>';
  try {
    const r = await fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=20&fields=code,product_name,product_name_en,brands,nutriments,serving_quantity,serving_size,product_quantity`);
    const j = await r.json(); const list = (j.products || []).map(offFood).filter(f => f && f.per.kcal > 0);
    box.innerHTML = list.map((f, i) => `<button type="button" class="txr" data-o="${i}"><span class="txr-m"><b>${esc(f.name)}</b><small>${esc(f.brand || '')}${f.pack ? ' · pack ' + r0(f.pack) + ' g' : ''}</small></span><span class="txr-a"><b>${r0(f.per.kcal)}</b><small>per 100 g</small></span></button>`).join('') || '<p class="sub">Nothing found online. Try fewer words, or scan the barcode.</p>';
    box.querySelectorAll('[data-o]').forEach(x => x.onclick = () => { const f = list[+x.dataset.o]; S.fit.foods[f.id] = f; save(); portionSheet(f); });
  } catch (e) { box.innerHTML = '<p class="sub">Could not reach Open Food Facts. Check your internet and try again.</p>'; }
}

// ----- portion: how much did you eat -----
function portionSheet(f, startG) {
  const unitG = f.portion?.g || f.serving?.g || 100, label = f.portion?.label || f.serving?.label || 'portion';
  let g = startG || unitG;
  const sh = sheet(`<h2>${esc(f.name)}</h2>${f.brand ? `<span class="sub" style="margin-top:-8px">${esc(f.brand)}</span>` : ''}
    <div class="fpbig"><b id="ppK">0</b><span>kcal</span><small id="ppM"></small></div>
    <span class="lbl2">How much</span>
    <div class="chips" id="ppC">${[.5, 1, 1.5, 2, 3].map(m => `<button type="button" data-m="${m}">${m === .5 ? '½' : m === 1.5 ? '1½' : m} ${esc(m > 1 && !/s$/.test(label) && /^[a-z]+$/i.test(label) ? label + 's' : label)}</button>`).join('')}
      ${f.pack && f.pack !== unitG ? [.25, .5, 1].map(m => `<button type="button" data-pk="${m}">${m === .25 ? '¼' : m === .5 ? '½' : 'Whole'} pack</button>`).join('') : ''}</div>
    <label>Or grams<input id="ppG" inputmode="decimal" value="${r0(g)}"></label>
    <button class="go" id="ppLog">Log it</button>`); if (!sh) return;
  const upd = (src) => { if (src !== 'g') $('ppG').value = r0(g); const k = f.per.kcal * g / 100; $('ppK').textContent = r0(k); $('ppM').textContent = `P ${r1(f.per.p * g / 100)} · C ${r1(f.per.c * g / 100)} · F ${r1(f.per.f * g / 100)} g`;
    sh.querySelectorAll('[data-m]').forEach(x => x.setAttribute('aria-pressed', Math.abs(+x.dataset.m * unitG - g) < .5)); sh.querySelectorAll('[data-pk]').forEach(x => x.setAttribute('aria-pressed', Math.abs(+x.dataset.pk * f.pack - g) < .5)); };
  sh.querySelectorAll('[data-m]').forEach(x => x.onclick = () => { g = +x.dataset.m * unitG; upd(); });
  sh.querySelectorAll('[data-pk]').forEach(x => x.onclick = () => { g = +x.dataset.pk * f.pack; upd(); });
  $('ppG').oninput = () => { g = num($('ppG').value); upd('g'); };
  $('ppLog').onclick = () => {
    if (!(g > 0)) return; const m = g / unitG, cnt = Math.abs(m - Math.round(m * 2) / 2) < .01 ? Math.round(m * 2) / 2 : 0;
    if (!f.builtin && !S.fit.foods[f.id]) S.fit.foods[f.id] = f;
    logFood({ name: f.name, kcal: f.per.kcal * g / 100, p: f.per.p * g / 100, c: f.per.c * g / 100, f: f.per.f * g / 100, g, per: f.per, ref: f.id, src: f.barcode ? 'barcode' : 'search',
      qty: cnt && f.portion?.label ? `${cnt === .5 ? '½' : cnt === 1.5 ? '1½' : cnt} ${label} · ${r0(g)} g` : `${r0(g)} g` });
  };
  upd();
}

// ----- barcode -----
function offFood(p) {
  if (!p) return null; const n = p.nutriments || {};
  const kcal = n['energy-kcal_100g'] ?? (n['energy_100g'] ? n['energy_100g'] / 4.184 : null); if (kcal == null) return null;
  const sq = num(p.serving_quantity), pq = num(p.product_quantity), code = String(p.code || p._id || '');
  return { id: 'bc:' + (code || uid()), barcode: code, name: (p.product_name_en || p.product_name || p.product_name_nl || p.product_name_fr || 'Product').trim(), brand: String(p.brands || '').split(',')[0].trim(),
    per: { kcal: +kcal, p: num(n.proteins_100g), c: num(n.carbohydrates_100g), f: num(n.fat_100g) }, portion: sq ? { label: 'serving', g: sq } : pq ? { label: 'pack', g: pq } : { label: 'portion', g: 100 }, pack: pq || 0 };
}
let zx = null;
async function loadZXing() { if (window.ZXing) return window.ZXing; if (!zx) zx = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js'; s.onload = () => res(window.ZXing); s.onerror = rej; document.head.appendChild(s); }); return zx; }
async function decodeBarcode(file) {
  if ('BarcodeDetector' in window) { try { const d = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] }); const r = await d.detect(await createImageBitmap(file)); if (r[0]) return r[0].rawValue; } catch (e) {} }
  try {
    const Z = await loadZXing(), hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E, Z.BarcodeFormat.CODE_128]); hints.set(Z.DecodeHintType.TRY_HARDER, true);
    for (const size of [1600, 1000, 700]) { try { const r = await new Z.BrowserMultiFormatReader(hints).decodeFromImageUrl(await shrink(file, size, .92)); if (r) return r.getText(); } catch (e) {} }
  } catch (e) {}
  return null;
}
function scanSheet() {
  const sh = sheet(`<h2>Scan a barcode</h2>
    <label class="photo-pick big">${icon('camera', 22)}&nbsp;Take a photo of the barcode<input type="file" accept="image/*" capture="environment" id="bcF" hidden></label>
    <p class="sub">Hold the phone close so the stripes fill most of the photo.</p>
    <form class="addrow" id="bcT" style="padding:0"><input id="bcN" inputmode="numeric" placeholder="or type the number" aria-label="Barcode number"><button class="go">Look up</button></form>
    <p class="sub" id="bcMsg"></p>`); if (!sh) return;
  $('bcF').onchange = async e => { const f = e.target.files[0]; if (!f) return; $('bcMsg').textContent = 'Reading the barcode…'; const code = await decodeBarcode(f);
    if (code) lookupCode(code); else $('bcMsg').textContent = 'Could not read it. Try again closer and sharper, or type the number under the stripes.'; };
  $('bcT').onsubmit = e => { e.preventDefault(); const v = $('bcN').value.replace(/\D/g, ''); if (v.length < 6) { $('bcMsg').textContent = 'Type the full number (usually 13 digits).'; return; } lookupCode(v); };
}
async function lookupCode(code) {
  const have = Object.values(S.fit.foods).find(f => f.barcode === code); if (have) { portionSheet(have); return; }
  const msg = $('bcMsg'); if (msg) msg.textContent = `Looking up ${code}…`;
  try {
    const j = await (await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=code,product_name,product_name_en,product_name_nl,product_name_fr,brands,nutriments,serving_quantity,serving_size,product_quantity`)).json();
    const f = j.status === 1 ? offFood({ ...j.product, code }) : null;
    if (f) { S.fit.foods[f.id] = f; save(); portionSheet(f); return; }
  } catch (e) { if (msg) { msg.textContent = 'Could not reach the product database. Check your internet.'; return; } }
  newProductSheet(code);
}
function newProductSheet(code) {
  const sh = sheet(`<h2>New product</h2><p class="sub">${code ? `Barcode ${esc(code)} isn't in the database yet. ` : ''}Copy the numbers from the label once; next time a scan is enough.</p>
    ${hasKey() ? `<label class="photo-pick">${icon('camera', 20)}&nbsp;Photo of the nutrition label (fills it in)<input type="file" accept="image/*" capture="environment" id="npF" hidden></label>` : ''}
    <label>Name<input id="npN"></label>
    <span class="lbl2">Per 100 g</span>
    <div class="grid4"><label>kcal<input id="npK" inputmode="decimal"></label><label>Protein g<input id="npP" inputmode="decimal"></label><label>Carbs g<input id="npC" inputmode="decimal"></label><label>Fat g<input id="npFa" inputmode="decimal"></label></div>
    <label>Pack size in grams (optional)<input id="npS" inputmode="decimal"></label>
    <button class="go" id="npSave">Save and continue</button>`); if (!sh) return;
  if ($('npF')) $('npF').onchange = async e => { const f = e.target.files[0]; if (!f) return; const img = await shrink(f, 1400, .9); const btn = $('npSave'); btn.textContent = 'Reading the label…'; btn.disabled = true;
    try { const r = await askClaude([{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img.split(',')[1] } }, { type: 'text', text: 'Read this food label. Reply ONLY with JSON: {"name":"short generic English name","per100":{"kcal":0,"protein":0,"carbs":0,"fat":0},"packGrams":null}. Use kcal not kJ; if only per serving is printed, convert to per 100 g.' }], 400);
      $('npN').value = r.name || ''; $('npK').value = r0(r.per100?.kcal); $('npP').value = r1(r.per100?.protein); $('npC').value = r1(r.per100?.carbs); $('npFa').value = r1(r.per100?.fat); if (r.packGrams) $('npS').value = r.packGrams;
    } catch (err) { note(err.message); } btn.textContent = 'Save and continue'; btn.disabled = false; };
  $('npSave').onclick = () => { const n = $('npN').value.trim(), k = num($('npK').value); if (!n || !(k >= 0) || !$('npK').value) { note('Add at least a name and kcal'); return; }
    const pack = num($('npS').value), f = { id: code ? 'bc:' + code : 'm:' + uid(), barcode: code || '', name: n, brand: '', per: { kcal: k, p: num($('npP').value), c: num($('npC').value), f: num($('npFa').value) }, portion: pack ? { label: 'pack', g: pack } : { label: 'portion', g: 100 }, pack };
    S.fit.foods[f.id] = f; save(); portionSheet(f); };
}

// ----- photo / say it (Claude estimates) -----
function describeSheet(text = '') {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const sh = sheet(`<h2>What did you eat?</h2>
    <textarea id="dT" placeholder="e.g. 2 eggs on toast with butter and a glass of milk">${esc(text)}</textarea>
    <div class="row2">${SR ? `<button class="plain" id="dMic">${icon('mic', 18)}&nbsp;Speak</button>` : '<span></span>'}<button class="go" id="dGo">Count it</button></div>
    ${hasKey() ? '<p class="sub">Say amounts if you know them (“big plate”, “200 g”). Claude counts the rest.</p>' : '<p class="sub">This needs your Claude API key (Settings → Connections). Until then use Search or Number.</p>'}`); if (!sh) return;
  $('dGo').onclick = () => { const v = $('dT').value.trim(); if (v) estimate({ photos: [], text: v }); };
  if (SR && $('dMic')) { let rec = null; $('dMic').onclick = () => { if (rec) { rec.stop(); return; } rec = new SR(); rec.lang = S.settings.capture?.lang || 'en-GB'; rec.interimResults = true; const before = $('dT').value;
    rec.onresult = e => { $('dT').value = (before ? before + ' ' : '') + [...e.results].map(r => r[0].transcript).join(''); };
    rec.onend = () => { rec = null; if ($('dMic')) { $('dMic').innerHTML = icon('mic', 18) + '&nbsp;Speak'; $('dMic').classList.remove('on'); } };
    rec.onerror = e => note('Mic: ' + e.error); rec.start(); $('dMic').textContent = '■ Stop'; $('dMic').classList.add('on'); }; }
  if (!text) setTimeout(() => $('dT')?.focus(), 80);
}
async function estimate(ctx, answers) {
  const sh = sheet('<p class="busy">Counting…</p>'); if (!sh) return;
  if (!hasKey()) { sheet(`<h2>Needs your Claude key</h2><p class="sub">Photo and spoken estimates use your Claude API key (Settings → Connections). Without it: Search, Scan, or type a Number.</p><button class="go" id="nkS">Search instead</button>`); $('nkS').onclick = () => searchSheet(ctx.text || ''); return; }
  try {
    const content = [...ctx.photos.map(p => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: p.split(',')[1] } })),
      { type: 'text', text: `Estimate this food for a calorie log. ${ctx.photos.length ? 'The photos show the meal.' : ''} ${ctx.text ? 'The user says: "' + ctx.text.slice(0, 400) + '".' : ''} ${answers ? 'The user answered: ' + answers : ''}\n${targetsLine()}\n${ESTIMATE_JSON}` }];
    const r = await askClaude(content); r.items = (r.items || []).filter(i => i && i.name);
    if (!r.items.length) throw new Error('Could not see any food there');
    showEstimate(r, ctx);
  } catch (e) { const s2 = sheet(`<h2>Could not count it</h2><p class="sub">${esc(e.message)}</p><div class="row2"><button class="plain" id="eB">Search instead</button><button class="go" id="eR">Try again</button></div>`); if (s2) { $('eB').onclick = () => searchSheet(ctx.text || ''); $('eR').onclick = () => estimate(ctx, answers); } }
}
function showEstimate(r, ctx) {
  let mult = 1; const items = r.items.map(i => ({ name: i.name, g: num(i.grams), kcal: num(i.kcal), p: num(i.protein), c: num(i.carbs), f: num(i.fat), on: true }));
  const sh = sheet(`<h2>${esc(r.name || 'Your food')}</h2>
    ${ctx.photos[0] ? `<img src="${ctx.photos[0]}" alt="" class="fphoto">` : ''}
    <div class="fpbig"><b id="esK">0</b><span>kcal</span><small id="esM"></small></div>
    <div id="esI"></div>
    <span class="lbl2">How much of it did you eat?</span>
    <div class="chips" id="esX">${[[.5, 'Half'], [.75, '¾'], [1, 'All'], [1.5, '1½']].map(([m, n]) => `<button type="button" data-x="${m}" aria-pressed="${m === 1}">${n}</button>`).join('')}</div>
    ${(r.questions || []).length ? `<details class="fdet"><summary>Not sure about something? Answer to make it more exact</summary>${r.questions.map(q => `<div class="q"><b>${esc(q.q)}</b><div class="chips">${(q.options || []).map(o => `<button type="button" data-q="${esc(q.id)}" data-o="${esc(o)}" aria-pressed="${o === q.default}">${esc(o)}</button>`).join('')}</div></div>`).join('')}<button class="plain" id="esU">Update the estimate</button></details>` : ''}
    <details class="fdet"><summary>Something wrong? Tell Claude</summary><textarea id="esT" placeholder="e.g. it was chicken, not tofu; I left the rice"></textarea><button class="plain" id="esR">Count again</button></details>
    <button class="go" id="esLog">Log it</button>`); if (!sh) return;
  const draw = () => {
    $('esI').innerHTML = items.map((i, n) => `<div class="tx esi${i.on ? '' : ' off'}"><span><b>${esc(i.name)}</b><small>${i.g ? r0(i.g * mult) + ' g · ' : ''}P ${r0(i.p * mult)} C ${r0(i.c * mult)} F ${r0(i.f * mult)}</small></span><span class="amt">${r0(i.kcal * mult)}</span><button class="n-x" data-off="${n}" aria-label="${i.on ? 'Leave out' : 'Put back'}">${i.on ? '×' : '+'}</button></div>`).join('');
    const s = sums(items.filter(i => i.on)); $('esK').textContent = r0(s.kcal * mult); $('esM').textContent = `P ${r0(s.p * mult)} · C ${r0(s.c * mult)} · F ${r0(s.f * mult)} g`;
    sh.querySelectorAll('[data-off]').forEach(x => x.onclick = () => { items[+x.dataset.off].on = !items[+x.dataset.off].on; draw(); });
  };
  sh.querySelectorAll('[data-x]').forEach(x => x.onclick = () => { mult = +x.dataset.x; sh.querySelectorAll('[data-x]').forEach(y => y.setAttribute('aria-pressed', y === x)); draw(); });
  sh.querySelectorAll('[data-q]').forEach(x => x.onclick = () => sh.querySelectorAll(`[data-q="${x.dataset.q}"]`).forEach(y => y.setAttribute('aria-pressed', y === x)));
  if ($('esU')) $('esU').onclick = () => { const a = (r.questions || []).map(q => { const b = sh.querySelector(`[data-q="${q.id}"][aria-pressed=true]`); return q.q + ' → ' + (b ? b.dataset.o : q.default); }).join('; '); estimate(ctx, a); };
  $('esR').onclick = () => { const t = $('esT').value.trim(); if (t) estimate({ ...ctx, text: (ctx.text ? ctx.text + '. ' : '') + t }); };
  $('esLog').onclick = async () => {
    const on = items.filter(i => i.on); if (!on.length) return; const s = sums(on);
    const thumb = ctx.photos[0] ? await shrink(ctx.photos[0], 120, .7) : '';
    logFood({ name: r.name || on.map(i => i.name).join(', '), kcal: s.kcal * mult, p: s.p * mult, c: s.c * mult, f: s.f * mult, items: on.map(i => ({ name: i.name, kcal: i.kcal * mult, p: i.p * mult, c: i.c * mult, f: i.f * mult, qty: i.g ? r0(i.g * mult) + ' g' : '' })), qty: mult === 1 ? '' : mult === .5 ? 'half' : mult === .75 ? '¾' : '1½ ×', src: ctx.photos.length ? 'photo' : 'say', thumb });
  };
  draw();
}

// ----- just a number -----
function quickSheet(name = '') {
  const sh = sheet(`<h2>Just the number</h2>
    <label>kcal<input id="qK" inputmode="decimal" class="bignum" placeholder="0"></label>
    <div class="grid4"><label>Protein g<input id="qP" inputmode="decimal" placeholder="optional"></label><label>Carbs g<input id="qC" inputmode="decimal" placeholder="optional"></label><label>Fat g<input id="qF" inputmode="decimal" placeholder="optional"></label></div>
    <label>Name<input id="qN" value="${esc(name)}" placeholder="Quick add"></label>
    <button class="go" id="qLog">Log it</button>`); if (!sh) return;
  setTimeout(() => $('qK')?.focus(), 80);
  $('qLog').onclick = () => { const k = num($('qK').value); if (!(k > 0)) { $('qK').focus(); return; } logFood({ name: $('qN').value.trim() || 'Quick add', kcal: k, p: num($('qP').value), c: num($('qC').value), f: num($('qF').value), src: 'quick' }); };
}

// ----- edit a logged item -----
function editSheet(e) {
  if (!e) return; const base = { kcal: +e.kcal || 0, p: +e.p || 0, c: +e.c || 0, f: +e.f || 0 }, hasG = e.per && e.g;
  const sh = sheet(`<h2>Edit</h2>
    <label>Name<input id="eN" value="${esc(e.name)}"></label>
    ${hasG ? `<label>Grams<input id="eG" inputmode="decimal" value="${r0(e.g)}"></label>` : `<div class="chips">${[[.5, '½ ×'], [1.5, '1½ ×'], [2, '2 ×']].map(([m, n]) => `<button type="button" data-mm="${m}">${n}</button>`).join('')}</div>`}
    <div class="grid4"><label>kcal<input id="eK" inputmode="decimal" value="${r0(e.kcal)}"></label><label>Protein g<input id="eP" inputmode="decimal" value="${r1(e.p)}"></label><label>Carbs g<input id="eC" inputmode="decimal" value="${r1(e.c)}"></label><label>Fat g<input id="eF" inputmode="decimal" value="${r1(e.f)}"></label></div>
    ${e.items ? `<div class="sub">${e.items.map(i => `${esc(i.name)} ${r0(i.kcal)}`).join(' · ')}</div>` : ''}
    <div class="row2"><button class="plain danger" id="eDel">Delete</button><button class="go" id="eSave">Save</button></div>`); if (!sh) return;
  const fill = m => { $('eK').value = r0(base.kcal * m); $('eP').value = r1(base.p * m); $('eC').value = r1(base.c * m); $('eF').value = r1(base.f * m); };
  if (hasG) $('eG').oninput = () => { const g = num($('eG').value); $('eK').value = r0(e.per.kcal * g / 100); $('eP').value = r1(e.per.p * g / 100); $('eC').value = r1(e.per.c * g / 100); $('eF').value = r1(e.per.f * g / 100); };
  sh.querySelectorAll('[data-mm]').forEach(x => x.onclick = () => { fill(+x.dataset.mm); sh.querySelectorAll('[data-mm]').forEach(y => y.setAttribute('aria-pressed', y === x)); });
  $('eSave').onclick = () => { Object.assign(e, { name: $('eN').value.trim() || e.name, kcal: num($('eK').value), p: num($('eP').value), c: num($('eC').value), f: num($('eF').value) });
    if (hasG) { e.g = num($('eG').value); e.qty = r0(e.g) + ' g'; } save(); closeSheet(); rerender(); };
  $('eDel').onclick = () => { const was = e; S.food = S.food.filter(x => x.id !== e.id); save(); closeSheet(); rerender(); note('Deleted ' + was.name, () => { S.food.push(was); save(); rerender(); }); };
}
function mealSheet(list) {
  const sh = sheet(`<h2>Save as a meal</h2><p class="sub">Next time it's one tap in “Tap to log again”.</p>
    <div>${list.map(f => `<label class="todo"><input type="checkbox" data-mi="${f.id}" checked><span>${esc(f.name)}<small>${r0(f.kcal)} kcal</small></span></label>`).join('')}</div>
    <label>Meal name<input id="mlN" placeholder="e.g. Usual breakfast"></label><button class="go" id="mlS">Save meal</button>`); if (!sh) return;
  $('mlS').onclick = () => { const n = $('mlN').value.trim(); if (!n) { $('mlN').focus(); return; } const pick = list.filter(f => sh.querySelector(`[data-mi="${f.id}"]`).checked); if (!pick.length) return;
    S.fit.meals.push({ id: uid(), name: n, uses: 0, items: pick.flatMap(f => f.items && f.src === 'meal' ? f.items : [{ name: f.name, kcal: f.kcal, p: f.p, c: f.c, f: f.f, qty: f.qty || '' }]) }); save(); closeSheet(); rerender(); note('Meal saved: ' + n); };
}
function mineSheet() {
  const foods = Object.values(S.fit.foods).sort((a, b) => a.name.localeCompare(b.name));
  const sh = sheet(`<h2>My foods & meals</h2>
    <span class="lbl2">Meals</span>${S.fit.meals.map(m => `<div class="tx"><span><b>${esc(m.name)}</b><small>${r0(sums(m.items).kcal)} kcal · ${m.items.map(i => esc(i.name)).join(', ')}</small></span><button class="n-x" data-rmm="${m.id}" aria-label="Delete meal">×</button></div>`).join('') || '<p class="sub">None yet. Log a few things, then “Save some of these as a meal”.</p>'}
    <span class="lbl2">Foods (scanned, searched, added)</span>${foods.map(f => `<div class="tx"><span><b>${esc(f.name)}</b><small>${f.brand ? esc(f.brand) + ' · ' : ''}${r0(f.per.kcal)} kcal / 100 g${f.barcode ? ' · ' + esc(f.barcode) : ''}</small></span><button class="n-x" data-rmf="${esc(f.id)}" aria-label="Delete food">×</button></div>`).join('') || '<p class="sub">Scanned and online products are kept here.</p>'}
    <button class="plain" id="mnAdd">+ Add a food by hand</button>`, 'tall'); if (!sh) return;
  sh.querySelectorAll('[data-rmm]').forEach(x => x.onclick = () => { S.fit.meals = S.fit.meals.filter(m => m.id !== x.dataset.rmm); save(); mineSheet(); });
  sh.querySelectorAll('[data-rmf]').forEach(x => x.onclick = () => { delete S.fit.foods[x.dataset.rmf]; if (x.dataset.rmf.startsWith('c:')) S.fit.removed.push(x.dataset.rmf); save(); mineSheet(); });
  $('mnAdd').onclick = () => newProductSheet('');
}

// ================= GYM =================
// Machine (pin / weight stack, cables) · Weighted machine (you load plates) · Weights (dumbbells, barbell). Their kg can't be compared, so each is tracked on its own.
const EQ = [['m', 'Machine'], ['wm', 'Weighted machine'], ['fw', 'Weights']];
const eqName = k => (EQ.find(e => e[0] === k) || [, ''])[1];
function guessEq(name) {
  if (S.fit.equip && S.fit.equip[name]) return S.fit.equip[name];
  const n = name.toLowerCase();
  if (/leg press|hack squat|smith|plate|t-bar|hip thrust machine/.test(n)) return 'wm';
  if (/machine|pulldown|cable|pushdown|leg curl|leg extension|abduction|adduction|pec deck|face pull|pullover|seated .*row|calf raise/.test(n)) return 'm';
  return 'fw';
}
const eqOf = (x, name) => x.equip || guessEq(name || x.name);
function lastSession(name, beforeT = Infinity, eq) {
  const n = name.toLowerCase();
  for (let i = S.fit.workouts.length - 1; i >= 0; i--) { const w = S.fit.workouts[i]; if (w.kind !== 'gym' || w.t >= beforeT) continue; const x = (w.ex || []).find(e => e.name.toLowerCase() === n && (!eq || exInfo(name).t !== 'w' || eqOf(e, name) === eq)); if (x && x.sets.length) return { w, x }; }
  return null;
}
function suggestion(name, target, eq) {
  const L = lastSession(name, Infinity, eq), t = exInfo(name).t; if (!L || t !== 'w' || !target) return '';
  const sets = work(L.x.sets), w = Math.max(0, ...sets.map(s => num(s.w))); if (!(w > 0)) return '';
  const hit = sets.filter(s => num(s.w) >= w).every(s => num(s.r) >= target.reps);
  const small = /curl|raise|fly|extension|pushdown|face pull|rear|rotation|pullover/i.test(name), step = eq === 'm' || eq === 'wm' ? (small ? 2.5 : 5) : (small ? 1 : 2.5);
  return hit ? `You hit ${target.reps} reps on every set last time: try ${kgTxt(w + step)} kg` : `Stay at ${kgTxt(w)} kg until you get ${target.reps} reps on every set`;
}
function gymTab(b) {
  const wc = weekCounts(), G = S.settings.fitness, ws = weekStart(), tk = dayKey();
  const days = [...Array(7)].map((_, i) => { const d = new Date(ws); d.setDate(d.getDate() + i); const k = dayKey(d), w = S.fit.workouts.filter(x => dayKey(new Date(x.t)) === k); return { k, gym: w.some(x => x.kind === 'gym'), cardio: w.some(x => x.kind === 'cardio') }; });
  const hist = [...S.fit.workouts].sort((a, b) => b.t - a.t);
  const lastOf = r => { const w = hist.find(x => x.routine === r.id); return w ? new Date(w.t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : 'not done yet'; };
  const main = S.fit.routines.filter(r => !r.addon), addons = S.fit.routines.filter(r => r.addon), mains = main.filter(r => !r.extra), extras = main.filter(r => r.extra);
  const nextR = (() => { const rot = main.filter(r => !r.extra), last = hist.find(x => x.kind === 'gym' && rot.some(r => r.id === x.routine)); if (!last) return rot[0]?.id; const i = rot.findIndex(r => r.id === last.routine); return rot[(i + 1) % rot.length]?.id; })();
  const exNames = [...new Set(hist.filter(w => w.kind === 'gym').flatMap(w => w.ex.map(e => e.name)))].slice(0, 30);
  const card = r => `<button type="button" class="rbtn${r.id === nextR ? ' next' : ''}" data-r="${r.id}"><b>${esc(r.name)}${isShort() ? ' · short' : ''}</b><small>${isShort() ? shortEx(r).length + ' exercises · ' + shortEx(r).reduce((a, e) => a + (e.sets || 3), 0) + ' sets' : r.ex.length + ' exercises'} · ${lastOf(r)}</small>${r.id === nextR ? '<em>Next up</em>' : ''}</button>`;
  b.innerHTML = `
    <div class="glass card"><span class="lbl" style="display:flex;justify-content:space-between">This week<span>gym ${wc.gym}/${G.gym} · cardio ${wc.cardio}/${G.cardio}</span></span>
      <div class="wkdays">${days.map((d, i) => `<div class="${d.k === tk ? 'today' : ''}"><span>${'MTWTFSS'[i]}</span><i class="${d.gym ? 'g' : ''}">${d.gym ? icon('dumbbell', 16) : ''}</i><i class="${d.cardio ? 'c' : ''}">${d.cardio ? icon('run', 16) : ''}</i></div>`).join('')}</div>
      <div class="meter thin"><i style="width:${Math.min(100, wc.gym / G.gym * 100)}%"></i></div></div>
    <div class="glass card"><span class="lbl">Start a workout</span>
      <div class="eqrow lenrow" role="group" aria-label="Workout length"><button type="button" data-len="full" aria-pressed="${!isShort()}">Full</button><button type="button" data-len="short" aria-pressed="${isShort()}">Short</button></div>
      <p class="sub" style="margin:6px 0 10px">${isShort() ? 'Short: only Intense and Medium (2 sets). No warm-up, light or abs.' : 'Full: every exercise, Abs circuit added at the end.'}</p>
      <div class="rgrid">${mains.map(card).join('')}
        <button type="button" class="rbtn ghost" data-r=""><b>Empty workout</b><small>Add exercises as you go</small></button></div>
      ${extras.length ? `<span class="lbl2" style="display:block;margin-top:14px">Extra routines</span><div class="rgrid" style="margin-top:6px">${extras.map(card).join('')}</div>` : ''}
      ${addons.length ? `<div class="chips" style="margin-top:8px">${addons.map(r => `<button type="button" data-r="${r.id}">${esc(r.name)} on its own</button>`).join('')}</div>` : ''}
      <button class="go wide" id="gCardio">${icon('run', 18)}&nbsp;Log cardio</button>
      <button class="plain fwide" id="gRout">Edit routines</button></div>
    ${stretchCard()}
    <div class="glass card"><span class="lbl">History</span>${hist.slice(0, 12).map(w => `<button type="button" class="txr" data-w="${w.id}"><span class="cat-ic" style="--cc:${w.kind === 'gym' ? '#E8590C' : '#3B82F6'};width:40px;height:40px">${icon(w.kind === 'gym' ? 'dumbbell' : 'run', 18)}</span>
      <span class="txr-m"><b>${esc(w.name)}</b><small>${new Date(w.t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · ${w.kind === 'gym' ? `${w.ex.length} exercises · ${w.ex.reduce((a, e) => a + e.sets.length, 0)} sets` : `${w.cardio.min} min${w.cardio.km ? ' · ' + kgTxt(w.cardio.km) + ' km' : ''} · ${EFFORT[w.cardio.effort]}`}</small></span>
      <span class="txr-a"><b>${w.kind === 'gym' ? (w.end ? r0((w.end - w.t) / 6e4) + "'" : '') : r0(w.cardio.kcal)}</b><small>${w.kind === 'gym' ? (w.end ? 'min' : '') : 'kcal'}</small></span></button>`).join('') || '<p class="sub">No workouts yet. Pick one above.</p>'}</div>
    ${exNames.length ? `<div class="glass card"><span class="lbl">Exercise progress</span><div class="chips">${exNames.map(n => `<button type="button" data-ex="${esc(n)}">${esc(n)}</button>`).join('')}</div></div>` : ''}`;
  b.querySelectorAll('[data-r]').forEach(x => x.onclick = () => startWorkout(S.fit.routines.find(r => r.id === x.dataset.r)));
  // hold a routine card and drag it to change the order (also changes the Next up order)
  b.querySelectorAll('.rgrid').forEach(g => reorderable(g, { item: '.rbtn[data-r]:not([data-r=""])', grid: true, key: x => x.dataset.r, done: ids => {
    const q = [...ids], set = new Set(ids), old = S.fit.routines; S.fit.routines = old.map(r => { if (!set.has(r.id)) return r; const id = q.shift(); return old.find(x => x.id === id); }); S.fit.ownOrder = true; save(); rerender(); } }));
  bindStretchCard(b);
  b.querySelectorAll('[data-len]').forEach(x => x.onclick = () => { S.settings.fitness.short = x.dataset.len === 'short'; save(); rerender(); });
  $('gCardio').onclick = () => cardioSheet();
  $('gRout').onclick = routinesSheet;
  b.querySelectorAll('[data-w]').forEach(x => x.onclick = () => workoutSheet(S.fit.workouts.find(w => w.id === x.dataset.w)));
  b.querySelectorAll('[data-ex]').forEach(x => x.onclick = () => exerciseSheet(x.dataset.ex));
}
function setsFor(name, target, eq) {
  const L = lastSession(name, Infinity, eq || (exInfo(name).t === 'w' ? guessEq(name) : '')), t = exInfo(name).t;
  if (L && work(L.x.sets).length) return work(L.x.sets).map(s => ({ r: s.r, w: s.w, done: false }));
  return [...Array(target?.sets || 3)].map(() => ({ r: target?.reps || (t === 's' ? 45 : 10), w: '', done: false }));
}
const routineEx = name => { for (const r of S.fit.routines) { const x = r.ex.find(e => e.name === name); if (x) return x; } return null; };
function addAddon(r) { const A = S.fit.active; for (const e of r.ex) A.ex.push({ equip: exInfo(e.name).t === 'w' ? guessEq(e.name) : '', name: e.name, target: { sets: e.sets, reps: e.reps }, effort: e.effort, note: e.note, circuit: !!r.circuit, sets: setsFor(e.name, e) }); save(); rerender(); }
// Short workout: Intense exercises as planned, Medium ones with 2 sets, no warm-up / light. Full workout: everything + the Abs circuit.
function shortEx(r) { return r.ex.filter(e => !e.effort || /intense|medium/.test(e.effort)).map(e => !e.effort || /intense/.test(e.effort) ? e : { ...e, sets: Math.min(2, e.sets || 2), short: true }); }
const isShort = () => !!(S.settings.fitness && S.settings.fitness.short);
function startWorkout(r, from) {
  const short = !from && r && !r.addon && isShort();
  const src = from ? from.ex.map(e => ({ name: e.name, sets: e.sets.length, reps: Math.max(...e.sets.map(s => num(s.r))) })) : (r ? (short ? shortEx(r) : r.ex) : []);
  S.fit.active = { id: uid(), start: Date.now(), short, name: from ? from.name : r ? r.name + (short ? ' (short)' : '') : 'Workout', routine: from ? from.routine || '' : r ? r.id : '',
    ex: src.map(e => ({ name: e.name, equip: exInfo(e.name).t === 'w' ? (from ? eqOf(from.ex.find(x => x.name === e.name), e.name) : (S.fit.equip?.[e.name] || e.equip || guessEq(e.name))) : '', target: { sets: e.sets, reps: e.reps }, effort: e.effort || routineEx(e.name)?.effort || '', note: e.note || routineEx(e.name)?.note || '', circuit: !!(r && r.circuit),
      sets: from ? work(from.ex.find(x => x.name === e.name).sets).map(s => ({ r: s.r, w: s.w, done: false })) : (e.short ? setsFor(e.name, e).slice(0, e.sets) : setsFor(e.name, e)) })) };
  if (r && !r.addon && !from && !short) { const abs = S.fit.routines.find(x => x.addon); if (abs) for (const e of abs.ex) S.fit.active.ex.push({ equip: exInfo(e.name).t === 'w' ? guessEq(e.name) : '', name: e.name, target: { sets: e.sets, reps: e.reps }, effort: e.effort, note: e.note, circuit: !!abs.circuit, sets: setsFor(e.name, e) }); }
  save(); closeSheet(); if (location.hash !== '#/fitness/gym') history.pushState(null, '', '#/fitness/gym'); CUR.sub = 'gym'; rerender();
}
let restEnd = 0, tick = null;
function runTick() {
  if (tick) return;
  tick = setInterval(() => {
    const el = $('wkTime'), rp = $('restPill'); if (!el && !rp) { clearInterval(tick); tick = null; return; }
    if (el && S.fit.active) { const m = Math.floor((Date.now() - S.fit.active.start) / 6e4); el.textContent = m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; }
    if (rp) { const left = Math.ceil((restEnd - Date.now()) / 1000); if (left > 0) { rp.hidden = false; rp.querySelector('b').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; rp.classList.remove('done'); }
      else if (left > -4 && restEnd) { rp.hidden = false; rp.querySelector('b').textContent = 'Go'; rp.classList.add('done'); } else rp.hidden = true; }
  }, 500);
}
function activeView(b) {
  const A = S.fit.active, done = A.ex.reduce((a, e) => a + e.sets.filter(s => s.done).length, 0), all = A.ex.reduce((a, e) => a + e.sets.length, 0);
  b.innerHTML = `
    <div class="glass card wkhead"><input id="wkName" class="wkname" value="${esc(A.name)}" aria-label="Workout name"><span class="sub"><span id="wkTime">0 min</span> · ${done}/${all} sets done</span>
      <div class="row2"><button class="plain danger" id="wkX">Discard</button><button class="go" id="wkFin">Finish</button></div></div>
    ${A.ex.map((e, i) => { const t = exInfo(e.name).t, eq = t === 'w' ? (e.equip || guessEq(e.name)) : '', L = lastSession(e.name, Infinity, eq), sg = suggestion(e.name, e.target, eq);
      return `<div class="glass card wkex" data-i="${i}">
        <div class="wkex-h"><b>${esc(e.name)}</b><button class="n-x" data-rmex="${i}" aria-label="Remove exercise">×</button></div>
        ${t === 'w' ? `<div class="eqrow" role="group" aria-label="Equipment">${EQ.map(([k, n]) => `<button type="button" data-eq="${i}|${k}" aria-pressed="${eq === k}">${n}</button>`).join('')}</div>` : ''}
        ${e.effort ? `<span class="eff ${effCls(e.effort)}">${esc(effLine(e.effort))}</span>` : ''}${e.note ? `<small class="sub enote">${esc(e.note)}</small>` : ''}
        <small class="sub">${L ? 'Last time' + (eq ? ' (' + eqName(eq).toLowerCase() + ')' : '') + ': ' + L.x.sets.map(s => fmtSet(s, t)).join(' · ') : (eq ? 'First time on ' + eqName(eq).toLowerCase() + ': ' : 'First time: ') + 'pick a weight you can do ' + (e.target?.reps || 10) + ' times'}${e.target ? ` · goal ${e.target.sets}×${e.target.reps}${t === 's' ? 's' : ''}` : ''}</small>
        ${sg ? `<small class="sg">${icon('up', 13)} ${esc(sg)}</small>` : ''}
        <div class="setrow head"><span>Set</span><span>${t === 'w' ? 'kg' : t === 'bw' ? '+kg' : ''}</span><span>${t === 's' ? 'Seconds' : 'Reps'}</span><span></span><span></span></div>
        ${e.sets.map((s, j) => `<div class="setrow${s.done ? ' on' : ''}${s.d ? ' drop' : ''}"><span>${s.d ? '↓' : e.sets.slice(0, j + 1).filter(x => !x.d).length}</span>${t === 's' ? '<span></span>' : `<input inputmode="decimal" data-sw="${i}.${j}" value="${esc(s.w)}" placeholder="${t === 'bw' ? '0' : 'kg'}" aria-label="Weight set ${j + 1}">`}<input inputmode="numeric" data-sr="${i}.${j}" value="${esc(s.r)}" aria-label="${t === 's' ? 'Seconds' : 'Reps'} set ${j + 1}"><button type="button" class="sdone" data-sd="${i}.${j}" aria-pressed="${s.done}" aria-label="Set done">${icon('check', 18)}</button>${s.d ? `<button type="button" class="sx" data-dx="${i}.${j}" aria-label="Remove drop set">×</button>` : t === 'w' ? `<button type="button" class="sx dr" data-di="${i}.${j}" aria-label="Add a drop set after set ${j + 1}">↓</button>` : '<span></span>'}</div>`).join('')}
        <div class="row2"><button class="plain" data-rms="${i}" ${e.sets.length ? '' : 'disabled'}>− Set</button><button class="plain" data-adds="${i}">+ Set</button></div></div>`; }).join('')}
    ${S.fit.routines.filter(r => r.addon && !r.ex.every(x => A.ex.some(y => y.name === x.name))).map(r => `<button class="go wide" data-addon="${r.id}">+ ${esc(r.name)}</button>`).join('')}
    <button class="plain fwide" id="wkAdd">+ Add exercise</button>
    <div class="restpill" id="restPill" hidden>Rest <b>1:30</b><button type="button" id="rpSkip">Skip</button></div>`;
  runTick();
  const at = s => s.split('.').map(Number);
  $('wkName').oninput = e => { A.name = e.target.value; save(); };
  b.querySelectorAll('[data-sw]').forEach(x => x.oninput = () => { const [i, j] = at(x.dataset.sw); A.ex[i].sets[j].w = x.value; save(); });
  b.querySelectorAll('[data-sr]').forEach(x => x.oninput = () => { const [i, j] = at(x.dataset.sr); A.ex[i].sets[j].r = x.value; save(); });
  b.querySelectorAll('[data-sd]').forEach(x => x.onclick = () => { const [i, j] = at(x.dataset.sd), s = A.ex[i].sets[j]; s.done = !s.done; x.setAttribute('aria-pressed', s.done); x.closest('.setrow').classList.toggle('on', s.done);
    if (s.done && !A.ex[i].circuit && !s.d) { restEnd = Date.now() + (S.settings.fitness.rest || 90) * 1000; runTick(); } save(); });
  // ↓ on a set: a drop set right after it (after any drops already there), at 75 % of that set's weight
  b.querySelectorAll('[data-di]').forEach(x => x.onclick = () => { const [i, j] = at(x.dataset.di), e = A.ex[i], w = num(e.sets[j].w); let k = j + 1; while (e.sets[k] && e.sets[k].d) k++;
    const from = num((e.sets[k - 1] || {}).w) || w; e.sets.splice(k, 0, { r: '', w: from ? Math.max(0, Math.round(from * .75 / 2.5) * 2.5) : '', done: false, d: true }); save(); rerender(); });
  b.querySelectorAll('[data-dx]').forEach(x => x.onclick = () => { const [i, j] = at(x.dataset.dx); A.ex[i].sets.splice(j, 1); save(); rerender(); });
  b.querySelectorAll('[data-eq]').forEach(x => x.onclick = () => { const [i, k] = x.dataset.eq.split('|'), e = A.ex[+i]; if (e.equip === k) return; e.equip = k; S.fit.equip = S.fit.equip || {}; S.fit.equip[e.name] = k;
    if (!e.sets.some(z => z.done)) e.sets = setsFor(e.name, e.target, k); save(); rerender(); });
  b.querySelectorAll('[data-addon]').forEach(x => x.onclick = () => addAddon(S.fit.routines.find(r => r.id === x.dataset.addon)));
  b.querySelectorAll('[data-adds]').forEach(x => x.onclick = () => { const e = A.ex[+x.dataset.adds], l = work(e.sets).at(-1); e.sets.push({ r: l ? l.r : e.target?.reps || 10, w: l ? l.w : '', done: false }); save(); rerender(); });
  b.querySelectorAll('[data-rms]').forEach(x => x.onclick = () => { A.ex[+x.dataset.rms].sets.pop(); save(); rerender(); });
  b.querySelectorAll('[data-rmex]').forEach(x => x.onclick = () => { const i = +x.dataset.rmex, was = A.ex[i]; A.ex.splice(i, 1); save(); rerender(); note('Removed ' + was.name, () => { A.ex.splice(i, 0, was); save(); rerender(); }); });
  $('wkAdd').onclick = () => pickExercise(name => { A.ex.push({ name, equip: exInfo(name).t === 'w' ? guessEq(name) : '', target: null, sets: setsFor(name, null) }); save(); closeSheet(); rerender(); setTimeout(() => $('pBody') && ($('pBody').scrollTop = 1e6), 50); });
  $('rpSkip').onclick = () => { restEnd = 0; $('restPill').hidden = true; };
  $('wkX').onclick = () => { if (!confirm('Throw away this workout?')) return; S.fit.active = null; save(); rerender(); };
  $('wkFin').onclick = finishWorkout;
  // hold an exercise and drag it to change the order (cards fold to their names while you drag)
  reorderable(b, { item: '.wkex', key: x => +x.dataset.i, compact: 'ro-fold', done: idx => { A.ex = idx.map(i => A.ex[i]); save(); rerender(); } });
}
function finishWorkout() {
  const A = S.fit.active, ex = A.ex.map(e => ({ name: e.name, ...(e.equip ? { equip: e.equip } : {}), sets: e.sets.filter(s => s.done).map(s => s.d ? { r: num(s.r), w: num(s.w), d: true } : { r: num(s.r), w: num(s.w) }) })).filter(e => e.sets.length);
  if (!ex.length) { if (confirm('No sets are ticked yet. Tick the sets you did (✓). Discard the workout instead?')) { S.fit.active = null; save(); rerender(); } return; }
  const w = { id: A.id, kind: 'gym', t: A.start, end: Date.now(), name: A.name.trim() || 'Workout', routine: A.routine, ex };
  // new bests (estimated one-rep max) compared with everything before
  const bests = ex.map(e => { const t = exInfo(e.name).t, prev = S.fit.workouts.filter(x => x.kind === 'gym').flatMap(x => (x.ex || []).filter(y => y.name === e.name && (t !== 'w' || eqOf(y, e.name) === eqOf(e, e.name))).flatMap(y => work(y.sets))); if (!prev.length || !work(e.sets).length) return null;
    const pb = Math.max(...prev.map(s => e1rm(s, t))), top = work(e.sets).reduce((a, s) => e1rm(s, t) > e1rm(a, t) ? s : a, work(e.sets)[0]); return e1rm(top, t) > pb + .01 ? `${e.name} ${fmtSet(top, t)}${t === 'w' ? ' · ' + eqName(eqOf(e, e.name)).toLowerCase() : ''}` : null; }).filter(Boolean);
  S.fit.workouts.push(w); S.fit.active = null; restEnd = 0; save();
  const vol = ex.reduce((a, e) => a + e.sets.reduce((b, s) => b + s.r * s.w, 0), 0), mins = r0((w.end - w.t) / 6e4);
  const r = S.fit.routines.find(x => x.id === w.routine), changed = r && (r.ex.map(e => e.name).join('|') !== ex.map(e => e.name).join('|'));
  rerender();
  const sh = sheet(`<h2>Workout saved</h2><div class="fpbig"><b>${mins}</b><span>min</span><small>${plural(ex.reduce((a, e) => a + e.sets.length, 0), 'set')} · ${r0(vol).toLocaleString('en-GB')} kg moved</small></div>
    ${bests.length ? `<span class="lbl2">New bests</span>${bests.map(x => `<div class="tx"><span><b>${icon('star', 16)} ${esc(x)}</b></span></div>`).join('')}` : ''}
    ${!r ? `<label>Save as a routine?<input id="srN" placeholder="Routine name (optional)" value=""></label>` : changed ? `<button class="plain" id="srU">Update “${esc(r.name)}” with today's exercises</button>` : ''}
    <button class="go" id="srOk">Done</button>`);
  if (!sh) return;
  $('srOk').onclick = () => { const n = $('srN')?.value.trim(); if (n) { S.fit.routines.push({ id: 'r-' + uid(), name: n, ex: ex.map(e => ({ name: e.name, sets: e.sets.length, reps: Math.max(...e.sets.map(s => s.r)) })) }); save(); rerender(); } closeSheet(); };
  if ($('srU')) $('srU').onclick = () => { r.ex = ex.map(e => ({ name: e.name, sets: e.sets.length, reps: r.ex.find(x => x.name === e.name)?.reps || Math.max(...e.sets.map(s => s.r)) })); r.edited = true; save(); note('Routine updated'); closeSheet(); rerender(); };
}
function pickExercise(onPick) {
  const groups = [...new Set(EXERCISES.map(e => e.group))], mine = Object.keys(S.fit.custom);
  const sh = sheet(`<h2>Add exercise</h2><input id="pxQ" type="search" placeholder="Search or type a new one" autocomplete="off"><div id="pxR" class="fs-res"></div>`, 'tall'); if (!sh) return;
  const draw = () => {
    const q = $('pxQ').value.trim().toLowerCase(), list = [...mine.map(n => ({ name: n, group: 'Mine' })), ...EXERCISES].filter(e => !q || e.name.toLowerCase().includes(q));
    const by = q ? [['', list]] : [['Mine', list.filter(e => e.group === 'Mine')], ...groups.map(g => [g, list.filter(e => e.group === g)])];
    $('pxR').innerHTML = by.filter(([, l]) => l.length).map(([g, l]) => `${g ? `<span class="txh">${g}</span>` : ''}<div class="chips">${l.map(e => `<button type="button" data-px="${esc(e.name)}">${esc(e.name)}</button>`).join('')}</div>`).join('')
      + (q && !list.some(e => e.name.toLowerCase() === q) ? `<div class="newex"><b>New: “${esc($('pxQ').value.trim())}”</b><div class="chips">${[['w', 'Weight × reps'], ['bw', 'Body weight'], ['s', 'Time']].map(([t, n]) => `<button type="button" data-nt="${t}">${n}</button>`).join('')}</div></div>` : '');
    sh.querySelectorAll('[data-px]').forEach(x => x.onclick = () => onPick(x.dataset.px));
    sh.querySelectorAll('[data-nt]').forEach(x => x.onclick = () => { const n = $('pxQ').value.trim(); S.fit.custom[n] = x.dataset.nt; save(); onPick(n); });
  };
  $('pxQ').oninput = draw; draw();
}
function cardioSheet() {
  let type = 'walk', effort = 0, min = 30, day = 0, kcalEdited = false;
  const lastC = [...S.fit.workouts].reverse().find(w => w.kind === 'cardio'); if (lastC) { type = lastC.cardio.type; effort = lastC.cardio.effort; min = lastC.cardio.min; }
  const sh = sheet(`<h2>Log cardio</h2>
    <div class="chips" id="cT">${CARDIO.map(c => `<button type="button" data-ct="${c.k}">${c.n}</button>`).join('')}</div>
    <span class="lbl2">How hard</span><div class="chips" id="cE">${EFFORT.map((n, i) => `<button type="button" data-ce="${i}">${n}</button>`).join('')}</div>
    <span class="lbl2">Minutes</span><div class="chips">${[10, 20, 30, 45, 60, 90].map(m => `<button type="button" data-cm="${m}">${m}</button>`).join('')}</div>
    <div class="grid4"><label>Minutes<input id="cMin" inputmode="numeric" value="${min}"></label><label>Km (optional)<input id="cKm" inputmode="decimal"></label><label>kcal burned<input id="cK" inputmode="decimal"></label></div>
    <div class="chips"><button type="button" data-cd="0" aria-pressed="true">Today</button><button type="button" data-cd="-1">Yesterday</button></div>
    <p class="sub" id="cNote"></p>
    <button class="go" id="cLog">Log it</button>`); if (!sh) return;
  const kg = lastWeight();
  const upd = () => {
    sh.querySelectorAll('[data-ct]').forEach(x => x.setAttribute('aria-pressed', x.dataset.ct === type)); sh.querySelectorAll('[data-ce]').forEach(x => x.setAttribute('aria-pressed', +x.dataset.ce === effort));
    sh.querySelectorAll('[data-cm]').forEach(x => x.setAttribute('aria-pressed', +x.dataset.cm === min)); sh.querySelectorAll('[data-cd]').forEach(x => x.setAttribute('aria-pressed', +x.dataset.cd === day));
    const met = CARDIO.find(c => c.k === type).met[effort], k = r0(met * kg * min / 60); if (!kcalEdited) $('cK').value = k;
    const add = r0(num($('cK').value) * (S.settings.fitness.addBack || 0));
    $('cNote').textContent = add ? `Estimate for ${kgTxt(kg)} kg. Your food target goes up by ${add} kcal that day, so the bulk keeps going.` : '';
  };
  sh.querySelectorAll('[data-ct]').forEach(x => x.onclick = () => { type = x.dataset.ct; upd(); });
  sh.querySelectorAll('[data-ce]').forEach(x => x.onclick = () => { effort = +x.dataset.ce; upd(); });
  sh.querySelectorAll('[data-cm]').forEach(x => x.onclick = () => { min = +x.dataset.cm; $('cMin').value = min; upd(); });
  sh.querySelectorAll('[data-cd]').forEach(x => x.onclick = () => { day = +x.dataset.cd; upd(); });
  $('cMin').oninput = () => { min = num($('cMin').value); upd(); }; $('cK').oninput = () => { kcalEdited = true; upd(); };
  $('cLog').onclick = () => { if (!(min > 0)) return; const t = day ? Date.now() - DAY : Date.now(), kcal = num($('cK').value);
    const w = { id: uid(), kind: 'cardio', t, name: CARDIO.find(c => c.k === type).n, cardio: { type, min, km: num($('cKm').value), effort, kcal } };
    S.fit.workouts.push(w); save(); closeSheet(); rerender(); note(`Logged ${w.name} · ${min} min · ${r0(kcal)} kcal`, () => { S.fit.workouts = S.fit.workouts.filter(x => x.id !== w.id); save(); rerender(); }); };
  upd();
}
function workoutSheet(w) {
  if (!w) return;
  const sh = sheet(`<h2>${esc(w.name)}</h2><span class="sub" style="margin-top:-8px">${new Date(w.t).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${w.end ? ' · ' + r0((w.end - w.t) / 6e4) + ' min' : ''}</span>
    ${w.kind === 'gym' ? w.ex.map(e => { const t = exInfo(e.name).t; return `<div class="tx"><span><b>${esc(e.name)}</b><small>${t === 'w' ? eqName(eqOf(e, e.name)) + ' · ' : ''}${e.sets.map(s => fmtSet(s, t)).join(' · ')}</small></span></div>`; }).join('')
      : `<div class="txd-rows"><div><span>Time</span><b>${w.cardio.min} min</b></div>${w.cardio.km ? `<div><span>Distance</span><b>${kgTxt(w.cardio.km)} km${w.cardio.type === 'run' || w.cardio.type === 'walk' ? ` · ${(w.cardio.min / w.cardio.km).toFixed(1)} min/km` : ''}</b></div>` : ''}<div><span>Effort</span><b>${EFFORT[w.cardio.effort]}</b></div><div><span>Burned</span><b>${r0(w.cardio.kcal)} kcal</b></div></div>`}
    <div class="row2"><button class="plain danger" id="wsDel">Delete</button>${w.kind === 'gym' ? '<button class="go" id="wsAgain">Do this again</button>' : ''}</div>`); if (!sh) return;
  $('wsDel').onclick = () => { if (!confirm('Delete this workout?')) return; S.fit.workouts = S.fit.workouts.filter(x => x.id !== w.id); save(); closeSheet(); rerender(); };
  if ($('wsAgain')) $('wsAgain').onclick = () => { if (S.fit.active && !confirm('Replace the workout in progress?')) return; startWorkout(null, w); };
}
function exerciseSheet(name, eqPick) {
  const t = exInfo(name).t, all = S.fit.workouts.filter(w => w.kind === 'gym').map(w => (w.ex || []).find(e => e.name === name)).filter(Boolean);
  const eqs = t === 'w' ? [...new Set(all.map(x => eqOf(x, name)))] : [], eq = eqPick || (eqs.length ? eqOf(all[all.length - 1], name) : '');
  const rows = S.fit.workouts.filter(w => w.kind === 'gym').map(w => { const x = (w.ex || []).find(e => e.name === name && (!eq || eqOf(e, name) === eq)); if (!x || !work(x.sets).length) return null; const top = work(x.sets).reduce((a, s) => e1rm(s, t) > e1rm(a, t) ? s : a, work(x.sets)[0]); return { t: w.t, top, v: e1rm(top, t), sets: x.sets }; }).filter(Boolean);
  const W = 320, H = 120, vs = rows.map(r => r.v), lo = Math.min(...vs) * .95, hi = Math.max(...vs) * 1.05 || 1, X = i => rows.length < 2 ? W / 2 : 12 + i / (rows.length - 1) * (W - 24), Y = v => H - 10 - (v - lo) / (hi - lo || 1) * (H - 20);
  const sh = sheet(`<h2>${esc(name)}</h2>${eqs.length > 1 ? `<div class="eqrow">${eqs.map(k => `<button type="button" data-xq="${k}" aria-pressed="${k === eq}">${eqName(k)}</button>`).join('')}</div>` : eq ? `<span class="sub" style="margin-top:-8px">${eqName(eq)}</span>` : ''}<span class="sub">${t === 'w' ? 'Line = estimated best single lift (from your top set)' : t === 's' ? 'Line = longest hold' : 'Line = most reps'}</span>
    ${rows.length > 1 ? `<svg viewBox="0 0 ${W} ${H}" class="fchart" role="img" aria-label="Progress for ${esc(name)}"><polyline fill="none" stroke="#E8590C" stroke-width="3" stroke-linejoin="round" points="${rows.map((r, i) => X(i).toFixed(1) + ',' + Y(r.v).toFixed(1)).join(' ')}"/>${rows.map((r, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(r.v).toFixed(1)}" r="4" fill="#E8590C"/>`).join('')}</svg>` : '<p class="sub">Do it one more time and a progress line shows here.</p>'}
    ${[...rows].reverse().map(r => `<div class="tx"><span><b>${new Date(r.t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</b><small>${r.sets.map(s => fmtSet(s, t)).join(' · ')}</small></span><span class="amt">${t === 'w' ? r0(r.v) + ' kg' : fmtSet(r.top, t)}</span></div>`).join('')}`, 'tall');
  if (sh) sh.querySelectorAll('[data-xq]').forEach(x => x.onclick = () => exerciseSheet(name, x.dataset.xq));
}
function routinesSheet() {
  const sh = sheet(`<h2>Routines</h2><p class="sub">Tap one to change its exercises. Your plan: push, pull, legs, upper, lower.</p>
    ${S.fit.routines.map(r => `<button type="button" class="txr" data-er="${r.id}"><span class="txr-m"><b>${esc(r.name)}</b><small>${r.ex.map(e => esc(e.name)).join(', ')}</small></span>›</button>`).join('')}
    <button class="plain fwide" id="nrAdd">+ New routine</button>`, 'tall'); if (!sh) return;
  sh.querySelectorAll('[data-er]').forEach(x => x.onclick = () => routineEdit(S.fit.routines.find(r => r.id === x.dataset.er)));
  $('nrAdd').onclick = () => { const r = { id: 'r-' + uid(), name: 'New routine', ex: [], edited: true, extra: true }; S.fit.routines.push(r); save(); routineEdit(r); };
}
function routineEdit(r) {
  const sh = sheet(`<h2>Edit routine</h2><label>Name<input id="reN" value="${esc(r.name)}"></label>
    ${r.addon ? '' : `<div class="eqrow" role="group" aria-label="Where it shows"><button type="button" data-rx="0" aria-pressed="${!r.extra}">Main (in Next up)</button><button type="button" data-rx="1" aria-pressed="${!!r.extra}">Extra</button></div>`}
    ${r.ex.map((e, i) => `<div class="rerow" data-i="${i}"><b>${esc(e.name)}</b><label>Sets<input inputmode="numeric" data-res="${i}" value="${e.sets}"></label><label>${exInfo(e.name).t === 's' ? 'Sec' : 'Reps'}<input inputmode="numeric" data-rer="${i}" value="${e.reps}"></label><button class="n-x" data-rex="${i}" aria-label="Remove">×</button>
      <select data-ref="${i}" aria-label="Effort for ${esc(e.name)}">${['', 'warmup', 'light', 'medium/light', 'medium', 'medium/intense', 'intense', 'warmup/medium'].map(v => `<option value="${v}"${(e.effort || '') === v ? ' selected' : ''}>${v ? v.split('/').map(x => EFF[x]).join(' / ') : 'No effort level'}</option>`).join('')}</select></div>`).join('')}
    <button class="plain" id="reAdd">+ Add exercise</button>
    <div class="row2"><button class="plain danger" id="reDel">Delete routine</button><button class="go" id="reOk">Done</button></div>`, 'tall'); if (!sh) return;
  const mark = () => { r.edited = true; save(); };
  $('reN').oninput = e => { r.name = e.target.value; mark(); };
  sh.querySelectorAll('[data-res]').forEach(x => x.oninput = () => { r.ex[+x.dataset.res].sets = Math.max(1, num(x.value)); mark(); });
  sh.querySelectorAll('[data-rer]').forEach(x => x.oninput = () => { r.ex[+x.dataset.rer].reps = Math.max(1, num(x.value)); mark(); });
  sh.querySelectorAll('[data-rex]').forEach(x => x.onclick = () => { r.ex.splice(+x.dataset.rex, 1); mark(); routineEdit(r); });
  sh.querySelectorAll('[data-rx]').forEach(x => x.onclick = () => { r.extra = x.dataset.rx === '1'; mark(); routineEdit(r); });
  sh.querySelectorAll('[data-ref]').forEach(x => x.onchange = () => { r.ex[+x.dataset.ref].effort = x.value; mark(); });
  $('reAdd').onclick = () => pickExercise(name => { r.ex.push({ name, sets: 3, reps: exInfo(name).t === 's' ? 45 : 10 }); mark(); routineEdit(r); });
  $('reDel').onclick = () => { if (!confirm(`Delete “${r.name}”?`)) return; S.fit.routines = S.fit.routines.filter(x => x !== r); if (r.byClaude) S.fit.removed.push(r.id); save(); routinesSheet(); rerender(); };
  $('reOk').onclick = () => { closeSheet(); rerender(); };
  reorderable(sh, { item: '.rerow', key: x => +x.dataset.i, done: idx => { r.ex = idx.map(i => r.ex[i]); mark(); routineEdit(r); } });
}

// ================= STRETCHING =================
// 123 stretches with photos (js/stretches.js) · stretch routines come from data/fitness.json · sessions go to S.fit.stretchLog
const ST = Object.fromEntries(STRETCHES.map(s => [s.id, s]));
const stImg = (s, k = 0) => `assets/stretch/${s.id}-${Math.min(k, s.img - 1)}.webp`;
const KINDS = { hold: 'Hold', move: 'Moving', roller: 'Foam roller' };
const stMin = r => Math.max(1, Math.round(r.items.reduce((a, x) => a + (x.sec + 8) * (x.sides ? 2 : 1), 0) / 60));
const daysAgo = t => { const n = Math.round((new Date(fitDay()) - new Date(fitDay(t))) / DAY); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago'; };
const LIB = { area: '', kind: '', q: '', solo: false };
function stretchCard() {
  const R = (S.fit.stretchR || []).filter(r => r.items.every(x => ST[x.id])), log = S.fit.stretchLog || [], wk = log.filter(x => x.t >= weekStart().getTime()).length;
  return `<div class="glass card"><span class="lbl" style="display:flex;justify-content:space-between">Stretching<span>${wk} this week</span></span>
    ${R.map(r => { const last = [...log].reverse().find(x => x.key === r.key); return `<button type="button" class="strow" data-str="${r.key}"><img src="${stImg(ST[r.items[7] ? r.items[7].id : r.items[0].id], 1)}" alt=""><span><b>${esc(r.name)}</b><small>${r.items.length} stretches · about ${stMin(r)} min · ${last ? 'last ' + daysAgo(last.t) : 'not done yet'}</small></span>${icon('play', 20)}</button>`; }).join('')}
    <button class="plain fwide" id="stLib">${icon('stretch', 18)}&nbsp;All stretches (${STRETCHES.length})</button></div>`;
}
function bindStretchCard(b) {
  b.querySelectorAll('[data-str]').forEach(x => x.onclick = () => stretchIntro((S.fit.stretchR || []).find(r => r.key === x.dataset.str)));
  const l = $('stLib'); if (l) l.onclick = stretchLib;
}
function stretchIntro(r) {
  if (!r) return;
  const sh = sheet(`<h2>${esc(r.name)}</h2><p class="sub">${esc(r.about || '')}</p>
    <div class="stlist">${r.items.map((x, i) => { const s = ST[x.id]; return `<button type="button" class="stli" data-sid="${s.id}"><img src="${stImg(s, 1)}" alt="" loading="lazy"><span><b>${i + 1}. ${esc(s.name)}</b><small>${x.sides ? '2 × ' + x.sec + ' s (each side)' : x.sec + ' s'}${x.note ? ' · ' + esc(x.note) : ''}</small></span></button>`; }).join('')}</div>
    <p class="sub">Hold each stretch still and breathe slowly. A stretch should pull, never hurt.</p>
    <button class="go" id="stGo">${icon('play', 18)}&nbsp;Start · about ${stMin(r)} min</button>`, 'tall'); if (!sh) return;
  sh.querySelectorAll('[data-sid]').forEach(x => x.onclick = () => stretchInfo(x.dataset.sid, () => stretchIntro(r)));
  $('stGo').onclick = () => stretchPlay(r);
}
function stretchLib() {
  const areas = [...new Set(STRETCHES.map(s => s.area))].sort();
  const sh = sheet(`<h2>All stretches</h2><input id="slQ" type="search" placeholder="Search stretches" value="${esc(LIB.q)}" autocomplete="off">
    <div class="chips" id="slA">${['', ...areas].map(a => `<button type="button" data-sa="${a}">${a || 'All areas'}</button>`).join('')}</div>
    <div class="chips" id="slK">${[['', 'Any type'], ['hold', 'Hold'], ['move', 'Moving'], ['roller', 'Foam roller']].map(([k, n]) => `<button type="button" data-sk="${k}">${n}</button>`).join('')}<button type="button" id="slS">On my own (no partner)</button></div>
    <p class="sub" id="slN"></p><div class="stgrid" id="slR"></div>`, 'tall'); if (!sh) return;
  const draw = () => {
    sh.querySelectorAll('[data-sa]').forEach(x => x.setAttribute('aria-pressed', x.dataset.sa === LIB.area)); sh.querySelectorAll('[data-sk]').forEach(x => x.setAttribute('aria-pressed', x.dataset.sk === LIB.kind)); $('slS').setAttribute('aria-pressed', LIB.solo);
    const q = LIB.q.trim().toLowerCase(), list = STRETCHES.filter(s => (!LIB.area || s.area === LIB.area) && (!LIB.kind || s.kind === LIB.kind) && (!LIB.solo || !s.partner) && (!q || (s.name + ' ' + s.area + ' ' + s.muscles.join(' ')).toLowerCase().includes(q)));
    $('slN').textContent = plural(list.length, 'stretch', 'stretches');
    $('slR').innerHTML = list.map(s => `<button type="button" class="stc" data-sid="${s.id}"><img src="${stImg(s, 1)}" alt="" loading="lazy"><b>${esc(s.name)}</b><small>${esc(s.area)}${s.kind !== 'hold' ? ' · ' + KINDS[s.kind] : ''}${s.partner ? ' · partner' : ''}</small></button>`).join('');
    sh.querySelectorAll('#slR [data-sid]').forEach(x => x.onclick = () => stretchInfo(x.dataset.sid, stretchLib));
  };
  sh.querySelectorAll('[data-sa]').forEach(x => x.onclick = () => { LIB.area = x.dataset.sa; draw(); });
  sh.querySelectorAll('[data-sk]').forEach(x => x.onclick = () => { LIB.kind = x.dataset.sk; draw(); });
  $('slS').onclick = () => { LIB.solo = !LIB.solo; draw(); };
  $('slQ').oninput = e => { LIB.q = e.target.value; draw(); };
  draw();
}
function stretchInfo(id, back) {
  const s = ST[id]; if (!s) return;
  const sh = sheet(`${back ? `<button type="button" class="sback" id="siB">${icon('prev', 18)} Back</button>` : ''}<h2>${esc(s.name)}</h2>
    <div class="stpics">${[...Array(s.img)].map((_, k) => `<figure><img src="${stImg(s, k)}" alt=""><figcaption>${k ? 'Stretch' : 'Start'}</figcaption></figure>`).join('')}</div>
    <div class="sttags"><span>${esc(s.area)}</span><span>${KINDS[s.kind]}</span><span>${esc(s.level)}</span>${s.partner ? '<span class="warn">Needs a partner</span>' : ''}${s.equip && s.equip !== 'body only' && s.equip !== 'other' ? `<span>${esc(s.equip)}</span>` : ''}</div>
    <ol class="steps">${s.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>
    <small class="sub">Muscles: ${esc(s.muscles.join(', '))}</small>
    <div class="row2"><button class="plain" id="siOne">${icon('play', 16)}&nbsp;30 s</button><button class="go" id="siTwo">${icon('play', 16)}&nbsp;Both sides · 2 × 30 s</button></div>`, 'tall'); if (!sh) return;
  if (back) $('siB').onclick = back;
  const one = sides => stretchPlay({ key: 'one', name: s.name, items: [{ id, sec: 30, sides }] }, back);
  $('siOne').onclick = () => one(false); $('siTwo').onclick = () => one(true);
}
// guided session: get ready → hold → (switch sides) → next … with a beep at each change
let stTimer = null, stAudio = null, stLock = null;
function beep(hi) {
  try { stAudio = stAudio || new (window.AudioContext || window.webkitAudioContext)(); const o = stAudio.createOscillator(), g = stAudio.createGain(); o.frequency.value = hi ? 880 : 620; g.gain.setValueAtTime(.0001, stAudio.currentTime);
    g.gain.exponentialRampToValueAtTime(.25, stAudio.currentTime + .02); g.gain.exponentialRampToValueAtTime(.0001, stAudio.currentTime + .25); o.connect(g).connect(stAudio.destination); o.start(); o.stop(stAudio.currentTime + .3); } catch (e) { /* no sound */ }
  try { navigator.vibrate && navigator.vibrate(hi ? [80, 60, 80] : 60); } catch (e) { /* no vibration */ }
}
function stretchPlay(r, back) {
  const steps = r.items.flatMap(x => x.sides ? [{ x, side: 1 }, { x, side: 2 }] : [{ x, side: 0 }]);
  const P = { i: 0, phase: 'ready', end: 0, left: 0, paused: false, start: Date.now() };
  try { stAudio = stAudio || new (window.AudioContext || window.webkitAudioContext)(); stAudio.resume && stAudio.resume(); } catch (e) { /* no sound */ }
  try { navigator.wakeLock && navigator.wakeLock.request('screen').then(l => { stLock = l; }).catch(() => {}); } catch (e) { /* screen may sleep */ }
  const readyFor = i => i === 0 ? 6 : steps[i].side === 2 ? 4 : 8;
  const begin = (i, phase) => { P.i = i; P.phase = phase; P.end = Date.now() + (phase === 'ready' ? readyFor(i) : steps[i].x.sec) * 1000; P.paused = false; draw(); };
  const stop = () => { clearInterval(stTimer); stTimer = null; try { stLock && stLock.release(); } catch (e) { /* fine */ } stLock = null; };
  const finish = () => {
    stop(); const min = Math.max(1, Math.round((Date.now() - P.start) / 6e4));
    S.fit.stretchLog = S.fit.stretchLog || []; S.fit.stretchLog.push({ id: uid(), t: P.start, key: r.key, name: r.name, min, n: r.items.length }); save();
    const sh = sheet(`<h2>Done ${icon('check', 24)}</h2><p class="sub">${esc(r.name)} · ${plural(r.items.length, 'stretch', 'stretches')} · ${min} min. Saved to this week.</p><button class="go" id="spOk">Close</button>`); if (!sh) return;
    beep(true); $('spOk').onclick = () => { closeSheet(); rerender(); };
  };
  const draw = () => {
    const st = steps[P.i], s = ST[st.x.id], next = steps[P.i + 1], ready = P.phase === 'ready';
    const sh = sheet(`<div class="sphead"><span>${P.i + 1} / ${steps.length}</span><span>${esc(r.name)}</span></div>
      <div class="spbar"><i style="width:${P.i / steps.length * 100}%"></i></div>
      <div class="stpics big">${[...Array(s.img)].map((_, k) => `<figure><img src="${stImg(s, k)}" alt=""><figcaption>${k ? 'Stretch' : 'Start'}</figcaption></figure>`).join('')}</div>
      <h2 class="spname">${esc(s.name)}</h2>
      ${st.side ? `<span class="spside">${st.side === 1 ? 'First side' : 'Other side'}</span>` : ''}
      <div class="sptime${ready ? ' ready' : ''}"><small id="spPh">${ready ? (st.side === 2 ? 'Switch sides' : 'Get into position') : 'Hold'}</small><b id="spT"></b></div>
      ${st.x.note ? `<p class="spnote">${esc(st.x.note)}</p>` : ''}
      <details class="sphow"><summary>How to do it</summary><ol class="steps">${s.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol></details>
      ${next ? `<small class="sub">Next: ${esc(ST[next.x.id].name)}${next.side === 2 ? ' (other side)' : ''}</small>` : '<small class="sub">Last one</small>'}
      <div class="spctl"><button type="button" class="plain" id="spPrev" aria-label="Previous" ${P.i ? '' : 'disabled'}>${icon('prev', 22)}</button><button type="button" class="go" id="spPause" aria-label="Pause">${icon(P.paused ? 'play' : 'pause', 24)}</button><button type="button" class="plain" id="spNext" aria-label="Skip">${icon('next', 22)}</button></div>
      <button type="button" class="plain danger fwide" id="spStop">Stop</button>`, 'tall'); if (!sh) return;
    sh.querySelector('.txd-x').onclick = sh.parentElement.querySelector('.sheet-bg').onclick = () => { stop(); back ? back() : closeSheet(); };
    $('spPrev').onclick = () => begin(Math.max(0, P.i - 1), 'ready');
    $('spNext').onclick = () => P.i + 1 < steps.length ? begin(P.i + 1, 'ready') : finish();
    $('spPause').onclick = () => { if (P.paused) { P.end = Date.now() + P.left; P.paused = false; } else { P.left = P.end - Date.now(); P.paused = true; } draw(); };
    $('spStop').onclick = () => { stop(); back ? back() : closeSheet(); };
    tick();
  };
  const tick = () => {
    const t = $('spT'); if (!t) { stop(); return; }
    const left = P.paused ? P.left : P.end - Date.now(), sec = Math.max(0, Math.ceil(left / 1000));
    t.textContent = sec;
    if (P.paused || left > 0) return;
    if (P.phase === 'ready') { beep(false); begin(P.i, 'go'); }
    else if (P.i + 1 < steps.length) { beep(true); begin(P.i + 1, 'ready'); }
    else finish();
  };
  clearInterval(stTimer); stTimer = setInterval(tick, 250);
  begin(0, 'ready');
}

// ================= PROGRESS =================
function progressTab(b) {
  const G = S.settings.fitness, P = G.plan, C = S.settings.calories, tk = dayKey(), keys = weighKeys();
  const now = avgWeight(tk), prev = avgWeight(keyAdd(tk, -7)), rate = now != null && prev != null ? now - prev : null;
  const planAt = k => P.kg + P.perWeek * ((new Date(k + 'T12:00') - new Date(P.start + 'T12:00')) / (7 * DAY));
  const endKg = planAt(P.end), daysLeft = Math.max(0, Math.round((new Date(P.end + 'T12:00') - new Date(tk + 'T12:00')) / DAY));
  let verdict = '', fix = 0;
  if (rate == null) verdict = keys.length ? 'Keep weighing in. After two weeks you see how fast you gain.' : 'Weigh in a few mornings a week. The weekly average is what counts, not one day.';
  else if (rate < .15) { verdict = `<b>Gaining ${r1(rate)} kg a week: a bit slow.</b> Eat about 150 kcal more a day.`; fix = 150; }
  else if (rate > .5) { verdict = `<b>Gaining ${r1(rate)} kg a week: faster than needed.</b> More of it is fat. Eat about 150 kcal less a day.`; fix = -150; }
  else verdict = `<b>Gaining ${r1(rate)} kg a week: on track.</b> Keep going.`;
  const last7 = [...Array(7)].map((_, i) => keyAdd(fitDay(), -i - 1)).map(k => sums(foodsOn(k))).filter(s => s.kcal > 0), wc = weekCounts();
  b.innerHTML = `
    <div class="glass card"><span class="lbl">Weigh-in · ${S.fit.weights[tk] ? 'saved today' : 'today'}</span>
      <div class="wstep"><button type="button" class="plain" data-wd="-0.1">−</button><input id="wIn" inputmode="decimal" value="${kgTxt(S.fit.weights[tk] || lastWeight())}" aria-label="Weight in kg"><span>kg</span><button type="button" class="plain" data-wd="0.1">+</button></div>
      <button class="go wide" id="wSave">${S.fit.weights[tk] ? 'Update' : 'Save'} weight</button>
      <p class="sub" style="margin:8px 0 0">Morning, after the toilet, before eating. Same time each day.</p></div>
    <div class="glass card"><span class="lbl" style="display:flex;justify-content:space-between">Bulk plan<span>${kgTxt(P.kg)} → ${kgTxt(endKg)} kg by ${new Date(P.end + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span></span>
      ${weightChart(planAt)}
      <div class="pstats"><div><b>${now != null ? kgTxt(now) : '–'}</b><span>7-day average</span></div><div><b>${kgTxt(planAt(tk))}</b><span>plan for today</span></div><div><b>${daysLeft}</b><span>days left</span></div></div>
      <p class="pverd">${verdict}</p>${fix ? `<button class="plain fwide" id="wFix">${fix > 0 ? 'Add' : 'Take off'} 150 kcal (carbs) on my target</button>` : ''}</div>
    <div class="glass card"><span class="lbl">Last 7 days</span>
      <div class="pstats"><div><b>${last7.length ? r0(last7.reduce((a, s) => a + s.kcal, 0) / last7.length) : '–'}</b><span>avg kcal / ${C.goal}</span></div><div><b>${last7.length ? r0(last7.reduce((a, s) => a + s.p, 0) / last7.length) : '–'}</b><span>avg protein / ${C.protein}</span></div><div><b>${wc.gym}/${G.gym}</b><span>gym this week</span></div></div>
      ${last7.length < 7 ? `<p class="sub" style="margin:8px 0 0">${7 - last7.length} of the last 7 days have no food logged.</p>` : ''}</div>
    <h3>Daily targets</h3><div class="glass list">
      ${[['Calories (kcal)', 'goal'], ['Protein (g)', 'protein'], ['Carbs (g)', 'carbs'], ['Fat (g)', 'fat']].map(([n, k]) => `<label class="set"><span>${n}</span><input data-tg="${k}" inputmode="decimal" value="${C[k]}"></label>`).join('')}
      <label class="set"><span>Eat back cardio<small>Part of the cardio calories added to that day's target</small></span><select id="tgAdd">${[[0, 'None'], [.5, 'Half'], [1, 'All']].map(([v, n]) => `<option value="${v}"${+G.addBack === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="set"><span>New food day starts at<small>Food after midnight counts for the day before, until this time</small></span><select id="tgDay">${[0, 3, 4, 5, 6, 7].map(h => `<option value="${h}"${(G.dayStart ?? 6) === h ? ' selected' : ''}>${String(h).padStart(2, '0')}:00${h === 0 ? ' (midnight)' : ''}</option>`).join('')}</select></label>
      <label class="set"><span>Gym days a week</span><input data-tf="gym" inputmode="numeric" value="${G.gym}"></label>
      <label class="set"><span>Cardio a week</span><input data-tf="cardio" inputmode="numeric" value="${G.cardio}"></label>
      <label class="set"><span>Rest timer (seconds)</span><input data-tf="rest" inputmode="numeric" value="${G.rest}"></label>
      <label class="set"><span>Plan: start weight (kg)</span><input data-tp="kg" inputmode="decimal" value="${P.kg}"></label>
      <label class="set"><span>Plan: gain per week (kg)</span><input data-tp="perWeek" inputmode="decimal" value="${P.perWeek}"></label>
      <label class="set"><span>Plan: end date</span><input data-tp="end" type="date" value="${P.end}"></label></div>
    <h3>Claude</h3><div class="glass list">
      <div class="tx"><span><b>Copy a summary for Claude</b><small>Last 7 days of food, training and weight, to paste in a chat</small></span><button class="plain" id="pCopy">Copy</button></div>
      <label class="set"><span>Include fitness when Slice syncs<small>Goes to your Google Drive with your notes, so Claude can read it</small></span><input type="checkbox" class="sw" id="pShare"${G.share ? ' checked' : ''}></label></div>`;
  b.querySelectorAll('[data-wd]').forEach(x => x.onclick = () => { $('wIn').value = kgTxt(num($('wIn').value) + +x.dataset.wd); });
  $('wSave').onclick = () => { const v = num($('wIn').value); if (!(v > 25 && v < 250)) { note('That weight looks wrong'); return; } S.fit.weights[tk] = r1(v); save(); rerender(); note('Weight saved: ' + kgTxt(v) + ' kg'); };
  if ($('wFix')) $('wFix').onclick = () => { C.goal += fix; C.carbs += Math.round(fix / 4); save(); rerender(); note(`Target is now ${C.goal} kcal`); };
  b.querySelectorAll('[data-tg]').forEach(x => x.onchange = () => { C[x.dataset.tg] = r0(num(x.value)); save(); });
  b.querySelectorAll('[data-tf]').forEach(x => x.onchange = () => { G[x.dataset.tf] = Math.max(0, r0(num(x.value))); save(); });
  b.querySelectorAll('[data-tp]').forEach(x => x.onchange = () => { P[x.dataset.tp] = x.type === 'date' ? x.value : num(x.value); save(); rerender(); });
  $('tgAdd').onchange = e => { G.addBack = +e.target.value; save(); };
  $('tgDay').onchange = e => { G.dayStart = +e.target.value; save(); note('Food day now starts at ' + String(G.dayStart).padStart(2, '0') + ':00'); };
  $('pShare').onchange = e => { G.share = e.target.checked; save(); };
  $('pCopy').onclick = async () => { try { await navigator.clipboard.writeText(summaryText()); note('Copied. Paste it in a Claude chat.'); } catch (e) { note('Could not copy'); } };
}
function weightChart(planAt) {
  const P = S.settings.fitness.plan, keys = weighKeys(), start = keys[0] && keys[0] < P.start ? keys[0] : P.start, end = P.end;
  const t0 = new Date(start + 'T12:00').getTime(), t1 = new Date(end + 'T12:00').getTime(), W = 340, H = 150, pad = 26;
  const vals = [...keys.map(k => S.fit.weights[k]), planAt(start), planAt(end)], lo = Math.floor(Math.min(...vals) - .5), hi = Math.ceil(Math.max(...vals) + .5);
  const X = k => pad + (new Date(k + 'T12:00').getTime() - t0) / (t1 - t0 || 1) * (W - pad - 8), Y = v => 8 + (hi - v) / (hi - lo || 1) * (H - 30);
  const avg = keys.map(k => [k, avgWeight(k)]).filter(([, v]) => v != null), tk = dayKey();
  let grid = ''; for (let v = lo; v <= hi; v++) grid += `<line x1="${pad}" x2="${W - 8}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="var(--edge)"/><text x="${pad - 5}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${v}</text>`;
  const months = []; for (let d = new Date(t0); d <= t1; d.setDate(d.getDate() + 1)) if (d.getDate() === 1) months.push(dayKey(d));
  return `<svg viewBox="0 0 ${W} ${H}" class="fchart wchart" role="img" aria-label="Weight compared with the plan">${grid}
    ${months.map(k => `<text x="${X(k).toFixed(1)}" y="${H - 4}" text-anchor="middle">${new Date(k + 'T12:00').toLocaleDateString('en-GB', { month: 'short' })}</text>`).join('')}
    <line x1="${X(P.start).toFixed(1)}" y1="${Y(planAt(P.start)).toFixed(1)}" x2="${X(end).toFixed(1)}" y2="${Y(planAt(end)).toFixed(1)}" stroke="var(--card)" stroke-opacity=".55" stroke-width="2" stroke-dasharray="5 5"/>
    ${tk >= start && tk <= end ? `<line x1="${X(tk).toFixed(1)}" x2="${X(tk).toFixed(1)}" y1="8" y2="${H - 22}" stroke="#E8590C" stroke-opacity=".5"/>` : ''}
    ${keys.map(k => `<circle cx="${X(k).toFixed(1)}" cy="${Y(S.fit.weights[k]).toFixed(1)}" r="3" fill="var(--card)" fill-opacity=".55"/>`).join('')}
    ${avg.length > 1 ? `<polyline fill="none" stroke="#E8590C" stroke-width="3" stroke-linejoin="round" points="${avg.map(([k, v]) => X(k).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ')}"/>` : ''}</svg>
    <div class="mkey"><span><i class="k3"></i>Plan</span><span><i style="background:#E8590C;height:3px"></i>7-day average</span><span><i class="k1" style="border-radius:50%;width:8px;height:8px"></i>Weigh-ins</span></div>`;
}

// ================= home screen + Claude =================
export function fitnessHome() {
  const tk = fitDay(), wc = weekCounts();
  const today = workoutsOn(tk).map(w => ({ t: hm(new Date(w.t)), h: w.kind === 'gym' ? `${w.name} · ${plural(w.ex.reduce((a, e) => a + e.sets.length, 0), 'set')}` : `${w.name} · ${w.cardio.min} min · ${r0(w.cardio.kcal)} kcal`, s: w.kind === 'gym' ? 'Gym' : 'Cardio', go: 'fitness/gym', tick: 1 }));
  (S.fit.stretchLog || []).filter(x => fitDay(x.t) === tk).forEach(x => today.push({ t: hm(new Date(x.t)), h: `${x.name} · ${x.min} min`, s: 'Stretching', go: 'fitness/gym' }));
  if (S.fit.active) today.push({ t: hm(new Date(S.fit.active.start)), h: S.fit.active.name + ' · in progress', s: 'Gym', go: 'fitness/gym' });
  const A = S.fit.active, active = A ? { name: A.name || 'Workout', min: Math.max(0, Math.floor((Date.now() - A.start) / 6e4)), done: A.ex.reduce((a, e) => a + e.sets.filter(s => s.done).length, 0), all: A.ex.reduce((a, e) => a + e.sets.length, 0) } : null;
  return { active, today, line: `Gym ${wc.gym}/${S.settings.fitness.gym} · cardio ${wc.cardio}/${S.settings.fitness.cardio}`, target: dayTarget(tk) };
}
function exportData() {
  const tk = fitDay(), days = [...Array(30)].map((_, i) => keyAdd(tk, -i));
  return {
    targets: { ...S.settings.calories, cardioEatBack: S.settings.fitness.addBack }, plan: S.settings.fitness.plan, weights: S.fit.weights,
    food: days.map(k => { const l = foodsOn(k); if (!l.length) return null; const s = sums(l); return { date: k, kcal: r0(s.kcal), protein: r0(s.p), carbs: r0(s.c), fat: r0(s.f), items: l.map(f => `${f.name}${f.qty ? ' (' + f.qty + ')' : ''} ${r0(f.kcal)}`) }; }).filter(Boolean),
    workouts: S.fit.workouts.filter(w => w.t > Date.now() - 60 * DAY).map(w => w.kind === 'gym' ? { date: fitDay(w.t), name: w.name, exercises: w.ex.map(e => e.name + ': ' + e.sets.map(s => fmtSet(s, exInfo(e.name).t)).join(', ')) } : { date: fitDay(w.t), cardio: w.name, min: w.cardio.min, km: w.cardio.km || undefined, effort: EFFORT[w.cardio.effort], kcal: r0(w.cardio.kcal) }),
    routines: S.fit.routines.map(r => ({ name: r.name, exercises: r.ex.map(e => `${e.name} ${e.sets}×${e.reps}`) }))
  };
}
function summaryText() {
  const x = exportData(), C = x.targets, tk = fitDay(), wk = x.food.filter(d => d.date >= keyAdd(tk, -7));
  let t = `Slice fitness summary, ${tk}\nTargets: ${C.goal} kcal, protein ${C.protein} g, carbs ${C.carbs} g, fat ${C.fat} g\nPlan: ${x.plan.kg} kg on ${x.plan.start}, +${x.plan.perWeek} kg/week until ${x.plan.end}\n\nFood (last 7 days):\n`;
  t += wk.map(d => `- ${d.date}: ${d.kcal} kcal, P ${d.protein} C ${d.carbs} F ${d.fat} — ${d.items.join('; ')}`).join('\n') || '- nothing logged';
  const ws = Object.entries(x.weights).filter(([k]) => k >= keyAdd(tk, -21)); t += `\n\nWeight (last 3 weeks): ${ws.map(([k, v]) => k.slice(5) + ' ' + v).join(', ') || 'no weigh-ins'}`;
  const wo = x.workouts.filter(w => w.date >= keyAdd(tk, -14)); t += `\n\nTraining (last 14 days):\n${wo.map(w => w.cardio ? `- ${w.date} ${w.cardio} ${w.min} min ${w.effort} ${w.kcal} kcal` : `- ${w.date} ${w.name}: ${w.exercises.join(' | ')}`).join('\n') || '- none'}`;
  return t;
}

// ================= from Claude chats (Google Drive "Slice" folder → Apps Script → here) =================
// A chat saves "slice-inbox-<time>.json": {"slice":1,"entries":[{type:"food"|"weight"|"cardio"|"gym", …}]}. Each file is used once.
export async function refreshInbox() {
  const s = S.settings.sync; if (!s.url) return 0;
  let j; try { j = await (await fetch(s.url + (s.url.includes('?') ? '&' : '?') + 'action=inbox&token=' + encodeURIComponent(s.token || ''))).json(); } catch (e) { return 0; }
  if (!Array.isArray(j.files)) return 0;
  S.fit.inboxDone = S.fit.inboxDone || [];
  const added = { food: 0, kcal: 0, weight: 0, workout: 0 };
  const when = (x, f) => { const t = x.time ? Date.parse(x.time) : NaN; return isFinite(t) ? t : x.date ? new Date(x.date + 'T12:00').getTime() : Date.parse(f.created) || Date.now(); };
  for (const f of j.files.sort((a, b) => a.created.localeCompare(b.created))) {
    if (S.fit.inboxDone.includes(f.id)) continue;
    for (const x of (f.data && f.data.entries) || []) {
      const t = when(x, f);
      if (x.type === 'food' && num(x.kcal) >= 0 && x.name) {
        S.food.push({ id: uid(), t, name: String(x.name).slice(0, 80), kcal: num(x.kcal), p: num(x.protein), c: num(x.carbs), f: num(x.fat), qty: String(x.qty || '').slice(0, 40), src: 'claude',
          items: Array.isArray(x.items) && x.items.length ? x.items.slice(0, 20).map(i => ({ name: String(i.name || '').slice(0, 60), kcal: num(i.kcal), p: num(i.protein), c: num(i.carbs), f: num(i.fat), qty: String(i.qty || '') })) : undefined });
        added.food++; added.kcal += num(x.kcal);
      } else if (x.type === 'weight' && num(x.kg) > 25) { S.fit.weights[x.date || dayKey(new Date(t))] = r1(num(x.kg)); added.weight++; }
      else if (x.type === 'cardio' && num(x.minutes) > 0) {
        const c = CARDIO.find(c => c.k === x.activity || c.n.toLowerCase() === String(x.activity || '').toLowerCase()) || CARDIO.find(c => c.k === 'other'), eff = Math.max(0, EFFORT.findIndex(e => e.toLowerCase() === String(x.effort || 'moderate').toLowerCase()));
        S.fit.workouts.push({ id: uid(), kind: 'cardio', t, name: c.n, cardio: { type: c.k, min: num(x.minutes), km: num(x.km), effort: eff, kcal: num(x.kcal) || r0(c.met[eff] * lastWeight() * num(x.minutes) / 60) } }); added.workout++;
      } else if (x.type === 'gym' && Array.isArray(x.exercises)) {
        const ex = x.exercises.map(e => ({ name: String(e.name || '').slice(0, 60), sets: (e.sets || []).map(z => ({ r: num(z.reps ?? z.seconds), w: num(z.kg) })).filter(z => z.r > 0) })).filter(e => e.name && e.sets.length);
        if (ex.length) { S.fit.workouts.push({ id: uid(), kind: 'gym', t, end: x.minutes ? t + num(x.minutes) * 6e4 : 0, name: String(x.name || 'Workout').slice(0, 60), routine: (S.fit.routines.find(r => r.name.toLowerCase() === String(x.name || '').toLowerCase()) || {}).id || '', ex }); added.workout++; }
      }
    }
    S.fit.inboxDone.push(f.id);
  }
  S.fit.inboxDone = S.fit.inboxDone.slice(-300);
  const n = added.food + added.weight + added.workout; if (!n) return 0;
  save(); if (!$('fitSheet')?.innerHTML) rerender();
  note('From Claude: ' + [added.food ? `${plural(added.food, 'food')} (${r0(added.kcal)} kcal)` : '', added.workout ? plural(added.workout, 'workout') : '', added.weight ? 'weight' : ''].filter(Boolean).join(', '));
  return n;
}
