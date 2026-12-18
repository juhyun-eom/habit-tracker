'use strict';

// ---------- Settings (easy to change) ----------
const STORAGE_KEY = 'habit-tracker:v1';
const VIEW_KEY = 'habit-tracker:view';
const THEME_KEY = 'habit-tracker:theme'; // 'crayon' (default) or 'default' (the classic look)
const HOLD_MS = 350; // how long to hold a card before it can be dragged
const WEEK_START = 0; // first column of calendars: 0 = Sunday, 1 = Monday
const HEAT_WEEKS = 26; // weeks of history shown on each habit card
const HEAT_WEEKS_TYPED = 14; // fewer, larger squares for habits with types, so each square can show its type
const TOAST_MS = 4000; // how long the Undo bar stays visible
// Card colors: all dark enough for white text on top.
const COLORS = ['#2e8b3d', '#1976d2', '#e64a19', '#d32f2f', '#8e24aa', '#00838f', '#c77800', '#546e7a'];
// Colors used by the first version of the app, mapped to today's palette.
const LEGACY_COLORS = { '#34c759': '#2e8b3d', '#0a84ff': '#1976d2', '#ff9f0a': '#c77800', '#ff375f': '#d32f2f',
  '#bf5af2': '#8e24aa', '#30b0c7': '#00838f', '#a2845e': '#e64a19', '#8e8e93': '#546e7a' };
const MAX_AMOUNT = 99999;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEK_ORDER = DAY_NAMES.map((_, i) => (i + WEEK_START) % 7);

// ---------- Small helpers ----------
const $ = sel => document.querySelector(sel);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const firstLetter = s => [...String(s).trim()][0].toUpperCase();

// Text color that stays readable on a card of the given "#rrggbb" color.
function inkFor(color) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#1c1c1e' : '#ffffff';
}
const tint = h => `--c:${h.color};--ink:${inkFor(h.color)}`; // inline style for anything drawn in a habit's color

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

// ---------- Dates: local time, stored as "YYYY-MM-DD" keys ----------
const pad = n => String(n).padStart(2, '0');
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const today = () => addDays(new Date(), 0); // midnight, local time
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---------- Data ----------
// state = { version: 1, habits: [ { id, name, emoji, color, days[7 booleans, Sun..Sat],
//           target, unit, archived, createdAt: "YYYY-MM-DD", done: { "YYYY-MM-DD": amount },
//           kinds: [ { label, icon } ], tags: { "YYYY-MM-DD": label } } ] }
// target is the amount that completes a day: 1 = simple check-off, 8 = e.g. eight glasses.
// kinds are optional types for a check-off habit (Workout: Run, Yoga...); tags records
// which type was done on which day, by label, so renaming a type keeps old history readable.
// done holds the amount logged per day (older backups stored true, read as 1).
let state = load();

function load() {
  try { return normalize(JSON.parse(localStorage.getItem(STORAGE_KEY))) || { version: 1, habits: [] }; }
  catch { return { version: 1, habits: [] }; }
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch { showToast('Could not save — storage is full or blocked'); }
}

// Validates and cleans loaded or imported data. Returns null if it isn't ours.
function normalize(data) {
  if (!data || !Array.isArray(data.habits)) return null;
  const habits = data.habits
    .filter(h => h && typeof h.name === 'string' && h.name.trim())
    .map(h => ({
      id: typeof h.id === 'string' && h.id ? h.id : uid(),
      name: h.name.trim().slice(0, 40),
      emoji: typeof h.emoji === 'string' ? h.emoji.slice(0, 8) : '',
      color: LEGACY_COLORS[h.color] || (/^#[0-9a-f]{6}$/i.test(h.color) ? h.color : COLORS[0]),
      target: clampInt(h.target, 1, 999) || 1,
      unit: typeof h.unit === 'string' ? h.unit.slice(0, 12) : '',
      days: Array.isArray(h.days) && h.days.length === 7 && h.days.some(Boolean) ? h.days.map(Boolean) : Array(7).fill(true),
      archived: !!h.archived,
      kinds: (Array.isArray(h.kinds) ? h.kinds : [])
        .filter(k => k && typeof k.label === 'string' && k.label.trim()).slice(0, 12)
        .map(k => ({ label: k.label.trim().slice(0, 20), icon: typeof k.icon === 'string' && k.icon ? k.icon.slice(0, 8) : firstLetter(k.label) })),
      tags: Object.fromEntries(
        Object.entries(h.tags && typeof h.tags === 'object' ? h.tags : {})
          .filter(([k, label]) => DATE_RE.test(k) && typeof label === 'string' && label)
          .map(([k, label]) => [k, label.slice(0, 20)])),
      createdAt: DATE_RE.test(h.createdAt) ? h.createdAt : keyOf(today()),
      done: Object.fromEntries(
        Object.keys(h.done && typeof h.done === 'object' ? h.done : {})
          .map(k => [k, h.done[k] === true ? 1 : clampInt(h.done[k], 0, MAX_AMOUNT)])
          .filter(([k, amount]) => DATE_RE.test(k) && amount > 0)),
    }));
  return { version: 1, habits };
}

// Whole number within [min, max], or 0 if it isn't a number.
function clampInt(value, min, max) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0;
}

const byId = id => state.habits.find(h => h.id === id);

// Sets the amount logged for one day (0 clears it). tag: a type label to record,
// '' to remove the day's type, or leave out to keep whatever is there.
function setAmount(id, key, amount, tag) {
  const h = byId(id);
  if (!h) return;
  if (amount > 0) h.done[key] = Math.min(amount, MAX_AMOUNT); else delete h.done[key];
  if (tag && amount > 0) h.tags[key] = tag;
  else if (tag === '' || amount <= 0) delete h.tags[key];
  save();
  render();
}

// ---------- Schedule and streaks ----------
const isScheduled = (h, d) => h.days[d.getDay()];
const amountOn = (h, d) => h.done[keyOf(d)] || 0;
const isDone = (h, d) => amountOn(h, d) >= h.target;

// How one day looks in every grid: on = goal met, part = some progress,
// due = scheduled but nothing logged, off = not scheduled.
function dayState(h, d, start) {
  const amount = amountOn(h, d);
  return amount >= h.target ? 'on' : amount > 0 ? 'part' : isScheduled(h, d) && d >= start ? 'due' : 'off';
}

// Earliest day that matters: creation day, or an earlier day the user back-filled.
function firstDay(h) {
  let k = h.createdAt;
  for (const x in h.done) if (x < k) k = x;
  return parseKey(k);
}

// Streak rule: a done day adds 1; a scheduled day that was missed ends the streak;
// unscheduled days are skipped; today doesn't count as missed until it's over.
function currentStreak(h) {
  const t = today(), start = firstDay(h);
  let n = 0;
  for (let d = t; d >= start; d = addDays(d, -1)) {
    if (isDone(h, d)) n++;
    else if (isScheduled(h, d) && +d !== +t) break;
  }
  return n;
}

function longestStreak(h) {
  const t = today();
  let best = 0, run = 0;
  for (let d = firstDay(h); d <= t; d = addDays(d, 1)) {
    if (isDone(h, d)) best = Math.max(best, ++run);
    else if (isScheduled(h, d) && +d !== +t) run = 0;
  }
  return best;
}

// Share of scheduled days completed over the last 30 days (null if none were scheduled).
function rate30(h) {
  const t = today(), start = firstDay(h);
  let due = 0, done = 0;
  for (let i = 0; i < 30; i++) {
    const d = addDays(t, -i);
    if (d < start) break;
    if (!isScheduled(h, d) || (i === 0 && !isDone(h, d))) continue;
    due++;
    if (isDone(h, d)) done++;
  }
  return due ? Math.round((done / due) * 100) : null;
}

// Scheduled days before today that were not completed.
function missedDays(h) {
  const t = today();
  let n = 0;
  for (let d = firstDay(h); d < t; d = addDays(d, 1)) if (isScheduled(h, d) && !isDone(h, d)) n++;
  return n;
}

// Types ("sub-tracker") apply to check-off habits only.
const hasKinds = h => h.target === 1 && h.kinds.length > 0;
const iconFor = (h, label) => (h.kinds.find(k => k.label === label) || {}).icon || firstLetter(label);

// Short text drawn inside a day's square: the type's icon, or the amount for counted habits.
function cellMark(h, d) {
  const key = keyOf(d);
  if (!h.done[key]) return '';
  return h.tags[key] ? iconFor(h, h.tags[key]) : h.target > 1 ? h.done[key] : '';
}

const goalLabel = h => (h.target > 1 ? `${h.target}${h.unit ? ' ' + h.unit : ''} · ` : '') + freqLabel(h);

function freqLabel(h) {
  const on = h.days.filter(Boolean).length;
  if (on === 7) return 'Every day';
  if (on === 5 && !h.days[0] && !h.days[6]) return 'Weekdays';
  if (on === 2 && h.days[0] && h.days[6]) return 'Weekends';
  return WEEK_ORDER.filter(i => h.days[i]).map(i => DAY_NAMES[i]).join(' ');
}

// ---------- Main screen: "Today" cards or "Month" table ----------
const monthOf = d => new Date(d.getFullYear(), d.getMonth(), 1);
let view = localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'cards';
let tableMonth = monthOf(today());
let scrollTableToToday = true;

function render() {
  const t = today();
  $('#date').textContent = t.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  const active = state.habits.filter(h => !h.archived);
  const due = active.filter(h => isScheduled(h, t));
  const other = active.filter(h => !isScheduled(h, t));

  $('#today').innerHTML = due.map(rowHTML).join('');
  $('#other').innerHTML = other.map(rowHTML).join('');
  $('#otherTitle').hidden = !other.length;
  $('#empty').hidden = active.length > 0;
  $('#restDay').hidden = !(active.length && !due.length);
  $('#dragHint').hidden = active.length < 2;

  for (const radio of document.getElementsByName('view')) radio.checked = radio.value === view;
  $('#cardsView').hidden = view !== 'cards';
  $('#tableView').hidden = view !== 'table' || !active.length;
  if (view === 'table') renderTable(active);
  $('#progress').innerHTML = due.length ? ringHTML(due.filter(h => isDone(h, t)).length, due.length) : '';

  if (detailId) renderDetail();
}

function rowHTML(h) {
  const amount = amountOn(h, today()), done = amount >= h.target, counted = h.target > 1;
  const tag = h.tags[keyOf(today())];
  const status = counted ? `<span class="count"><b>${amount}</b>/${h.target}</span>`
    : done && tag ? `<span class="tick kind" aria-label="${esc(tag)}">${esc(iconFor(h, tag))}</span>`
    : '<span class="tick" aria-hidden="true"></span>';
  return `<li class="habit${done ? ' done' : ''}" style="${tint(h)}" data-id="${esc(h.id)}">
    <button class="check" data-action="log"${counted ? '' : ` aria-pressed="${done}"`}>
      <span class="row">
        <span class="emoji" aria-hidden="true">${esc(h.emoji || [...h.name][0].toUpperCase())}</span>
        <span class="text">
          <span class="name">${esc(h.name)}</span>
          <span class="meta">${streakLabel(currentStreak(h))} · ${esc(goalLabel(h))}</span>
        </span>
        ${status}
      </span>
      <span class="heat${hasKinds(h) ? ' typed' : ''}" aria-hidden="true">${heatHTML(h)}</span>
    </button>
    <span class="side">
      ${counted ? `<button data-action="amount" aria-label="Set today's amount for ${esc(h.name)}">✎</button>` : ''}
      <button data-action="detail" aria-label="Details for ${esc(h.name)}">›</button>
    </span>
  </li>`;
}

const streakLabel = n => (n ? `🔥 ${n} day${n > 1 ? 's' : ''}` : 'No streak yet');

// Heat map of recent weeks: one column per week, one row per weekday, newest week on the right.
// Habits with types get larger squares, each showing the type's icon or first letter.
function heatHTML(h) {
  const t = today(), start = firstDay(h);
  const thisWeek = addDays(t, -((t.getDay() - WEEK_START + 7) % 7));
  const typed = hasKinds(h), weeks = typed ? HEAT_WEEKS_TYPED : HEAT_WEEKS;
  let d = addDays(thisWeek, -7 * (weeks - 1));
  let html = '';
  for (let i = 0; i < weeks * 7; i++, d = addDays(d, 1)) {
    const cls = d > t ? 'future' : dayState(h, d, start);
    html += `<i class="${cls}${+d === +t ? ' now' : ''}">${typed ? esc(cellMark(h, d)) : ''}</i>`;
  }
  return html;
}

// Month table: one row per day, one column per habit.
function renderTable(habits) {
  const t = today(), y = tableMonth.getFullYear(), m = tableMonth.getMonth();
  const days = Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => new Date(y, m, i + 1));
  const starts = habits.map(firstDay);

  const head = habits.map(h => `<th data-id="${esc(h.id)}" style="${tint(h)}"><button data-action="detail">
      <span class="chip">${esc(h.emoji || firstLetter(h.name))}</span><span class="name">${esc(h.name)}</span></button></th>`).join('');
  const rows = days.map(d => {
    const cells = habits.map((h, i) => {
      const cls = dayState(h, d, starts[i]);
      return `<td data-id="${esc(h.id)}" style="${tint(h)}"><button class="${cls}" data-action="cell" data-date="${keyOf(d)}"
        ${d > t ? 'disabled' : ''} aria-label="${esc(h.name)}, ${d.getDate()}" aria-pressed="${cls === 'on'}">${esc(cellMark(h, d))}</button></td>`;
    }).join('');
    return `<tr${+d === +t ? ' class="now"' : ''}><th><small>${DAY_NAMES[d.getDay()]}</small>${d.getDate()}</th>${cells}</tr>`;
  }).join('');

  $('#tblLabel').textContent = tableMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  $('#tblNext').disabled = +tableMonth === +monthOf(t);
  $('#tableWrap').innerHTML = `<table style="min-width:${60 + habits.length * 46}px">
    <thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table>`;

  if (scrollTableToToday) { // bring today's row into view once, then leave the scroll position alone
    const wrap = $('#tableWrap'), row = wrap.querySelector('tr.now');
    wrap.scrollTop = row ? row.offsetTop + row.offsetHeight * 2 - wrap.clientHeight : 0;
    scrollTableToToday = false;
  }
}

function showTable(month) {
  tableMonth = month;
  scrollTableToToday = true;
  render();
}
$('#tblPrev').addEventListener('click', () => showTable(new Date(tableMonth.getFullYear(), tableMonth.getMonth() - 1, 1)));
$('#tblNext').addEventListener('click', () => showTable(new Date(tableMonth.getFullYear(), tableMonth.getMonth() + 1, 1)));

for (const radio of document.getElementsByName('view')) {
  radio.addEventListener('change', () => {
    view = radio.value;
    localStorage.setItem(VIEW_KEY, view);
    showTable(monthOf(today()));
  });
}

function ringHTML(done, total) {
  const len = 2 * Math.PI * 20;
  return `<svg viewBox="0 0 48 48" aria-hidden="true">
      <circle class="track" cx="24" cy="24" r="20"/>
      <circle class="bar" cx="24" cy="24" r="20" transform="rotate(-90 24 24)"
        stroke-dasharray="${len}" stroke-dashoffset="${len * (1 - done / total)}"/>
    </svg><span aria-label="${done} of ${total} done">${done}/${total}</span>`;
}

// One tap on a card logs today: a check-off habit toggles, a counted habit gains 1,
// a habit with types asks which type. Undo reverses it.
$('main').addEventListener('click', e => {
  const btn = e.target.closest('[data-action]');
  if (!btn || Date.now() - dragEndedAt < 400) return; // ignore the tap that ends a drag
  const h = byId(btn.closest('[data-id]').dataset.id);
  const key = keyOf(today()), before = h.done[key] || 0, tagBefore = h.tags[key] || '';
  switch (btn.dataset.action) {
    case 'detail': return openDetail(h.id);
    case 'amount': return askAmount(h, key);
    case 'cell': return editDay(h, btn.dataset.date);
  }
  if (hasKinds(h) && !before) return openKinds(h.id, key);
  const after = h.target > 1 ? before + 1 : before ? 0 : 1;
  setAmount(h.id, key, after);
  const message = h.target > 1 ? `${h.name}: ${after}/${h.target}${h.unit ? ' ' + h.unit : ''}`
    : `${after ? 'Done' : 'Unchecked'}: ${h.name}`;
  showToast(message, () => setAmount(h.id, key, before, tagBefore));
});

// Correct any day: check-off habits toggle, counted habits ask for the amount,
// habits with types open the type picker.
function editDay(h, key) {
  if (hasKinds(h)) openKinds(h.id, key);
  else if (h.target > 1) askAmount(h, key);
  else setAmount(h.id, key, h.done[key] ? 0 : 1);
}

// ---------- Type picker (for habits with types) ----------
let picking = null; // { id, key } of the day being logged

function openKinds(id, key) {
  const h = byId(id), current = h.tags[key];
  picking = { id, key };
  $('#kindDlg').style.cssText = tint(h);
  $('#kTitle').textContent = `${h.emoji} ${h.name}`.trim();
  $('#kDate').textContent = parseKey(key).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  $('#kinds').innerHTML = h.kinds.map(k =>
    `<button data-kind="${esc(k.label)}"${k.label === current ? ' class="picked"' : ''}><b>${esc(k.icon)}</b>${esc(k.label)}</button>`).join('');
  $('#kClear').hidden = !h.done[key];
  $('#kindDlg').showModal();
}

// amount 1 with a type label, 1 with '' (done, no type), or 0 to clear the day.
function pickKind(amount, label) {
  const { id, key } = picking, h = byId(id);
  const before = h.done[key] || 0, tagBefore = h.tags[key] || '';
  $('#kindDlg').close();
  setAmount(id, key, amount, label);
  if (key === keyOf(today())) {
    showToast(amount ? `Done: ${h.name}${label ? ' · ' + label : ''}` : `Unchecked: ${h.name}`, () => setAmount(id, key, before, tagBefore));
  }
}

$('#kinds').addEventListener('click', e => {
  const btn = e.target.closest('[data-kind]');
  if (btn) pickKind(1, btn.dataset.kind);
});
$('#kPlain').addEventListener('click', () => pickKind(1, ''));
$('#kClear').addEventListener('click', () => pickKind(0, ''));

// "🏃 Run, Yoga" -> [{ icon: '🏃', label: 'Run' }, { icon: 'Y', label: 'Yoga' }]
function parseKinds(text) {
  return text.split(',').map(s => s.trim()).filter(Boolean).slice(0, 12).map(part => {
    const m = part.match(/^(\p{Extended_Pictographic}\S*)\s+(.+)$/u);
    return m ? { icon: m[1], label: m[2].slice(0, 20) } : { icon: firstLetter(part), label: part.slice(0, 20) };
  });
}
const kindsText = h => h.kinds.map(k => (k.icon === firstLetter(k.label) ? k.label : `${k.icon} ${k.label}`)).join(', ');

function askAmount(h, key) {
  const day = parseKey(key).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const answer = prompt(`${h.name} · ${day}\nHow many${h.unit ? ' ' + h.unit : ''}? (goal ${h.target})`, h.done[key] || '');
  if (answer === null) return;
  const amount = Math.round(Number(answer));
  if (!Number.isFinite(amount) || amount < 0) return alert('Enter a number, 0 or more.');
  setAmount(h.id, key, amount);
}

// ---------- Reorder: hold a card, then drag it up or down ----------
let drag = null; // { li, list, startX, startY, grab, dy, active, timer } while a finger is down on a card
let dragEndedAt = 0;

for (const list of [$('#today'), $('#other')]) {
  list.addEventListener('pointerdown', e => {
    const li = e.target.closest('.habit');
    if (!li || drag || e.button > 0) return;
    drag = { li, list, startX: e.clientX, startY: e.clientY, dy: 0, active: false };
    drag.timer = setTimeout(() => { // held still long enough: pick the card up
      drag.active = true;
      drag.grab = drag.startY - li.getBoundingClientRect().top;
      li.classList.add('dragging');
    }, HOLD_MS);
  });
  list.addEventListener('contextmenu', e => e.preventDefault()); // no long-press menu on cards
}

document.addEventListener('pointermove', e => {
  if (!drag) return;
  if (!drag.active) { // moved before the hold finished: that's a scroll, not a drag
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 8) endDrag();
    return;
  }
  const { li } = drag;
  const centre = el => { const box = el.getBoundingClientRect(); return box.top + box.height / 2; };
  const follow = () => { // keep the card under the finger, wherever it now sits in the list
    drag.dy += e.clientY - drag.grab - li.getBoundingClientRect().top;
    li.style.transform = `translateY(${drag.dy}px)`;
  };
  follow();
  const prev = li.previousElementSibling, next = li.nextElementSibling;
  if (next && centre(li) > centre(next)) { next.after(li); follow(); }
  else if (prev && centre(li) < centre(prev)) { prev.before(li); follow(); }

  if (e.clientY > innerHeight - 110) scrollBy(0, 12); // near an edge: scroll the page along
  else if (e.clientY < 90) scrollBy(0, -12);
});

document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', endDrag);
// Once a card is picked up, stop the page from scrolling under the finger.
document.addEventListener('touchmove', e => { if (drag && drag.active) e.preventDefault(); }, { passive: false });

function endDrag() {
  if (!drag) return;
  clearTimeout(drag.timer);
  const { li, list, active } = drag;
  drag = null;
  if (!active) return;
  li.classList.remove('dragging');
  li.style.transform = '';
  dragEndedAt = Date.now();

  // The dragged list is a subset of all habits: refill just its slots in the new order.
  const ids = [...list.children].map(el => el.dataset.id), moved = ids.map(byId);
  const slots = state.habits.map((h, i) => (ids.includes(h.id) ? i : -1)).filter(i => i >= 0);
  slots.forEach((slot, n) => { state.habits[slot] = moved[n]; });
  save();
  render();
}

// ---------- Undo toast ----------
let undoFn = null, toastTimer = 0;

function showToast(msg, undo) {
  $('#toastMsg').textContent = msg;
  $('#toastUndo').hidden = !undo;
  $('#toast').hidden = false;
  undoFn = undo || null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, TOAST_MS);
}

function hideToast() { $('#toast').hidden = true; undoFn = null; }

$('#toastUndo').addEventListener('click', () => { const fn = undoFn; hideToast(); if (fn) fn(); });

// ---------- Create / edit form ----------
let editingId = null;

$('#colors').innerHTML = COLORS.map(c =>
  `<label class="swatch" style="--c:${c}"><input type="radio" name="color" value="${c}"><span></span></label>`).join('')
  + `<label class="swatch custom" id="customSwatch"><input type="color" name="customColor" value="${COLORS[0]}"
       aria-label="Custom color"><span></span></label>`;
$('#days').innerHTML = WEEK_ORDER.map(i =>
  `<label class="day"><input type="checkbox" name="day" value="${i}"><span>${DAY_NAMES[i]}</span></label>`).join('');

function openForm(id) {
  const h = id ? byId(id) : null;
  const f = $('#habitForm').elements;
  editingId = h ? h.id : null;
  $('#formTitle').textContent = h ? 'Edit habit' : 'New habit';
  f.habitName.value = h ? h.name : '';
  f.emoji.value = h ? h.emoji : '';
  f.target.value = h ? h.target : 1;
  f.unit.value = h ? h.unit : '';
  f.kinds.value = h ? kindsText(h) : '';
  const color = h ? h.color : COLORS[state.habits.length % COLORS.length];
  f.color.value = COLORS.includes(color) ? color : ''; // '' leaves every preset unchecked
  setCustomColor(COLORS.includes(color) ? null : color);
  const daily = !h || h.days.every(Boolean);
  f.freq.value = daily ? 'daily' : 'days';
  for (const box of f.day) box.checked = h ? h.days[+box.value] : true;
  $('#days').hidden = daily;
  $('#formDlg').showModal();
}

// The last swatch is a free color picker. Passing null returns it to its unpicked look.
function setCustomColor(color) {
  const swatch = $('#customSwatch');
  swatch.classList.toggle('picked', !!color);
  if (color) {
    swatch.style.setProperty('--c', color);
    swatch.querySelector('input').value = color;
  }
}

$('#habitForm').addEventListener('change', e => {
  if (e.target.name === 'freq') $('#days').hidden = e.target.value !== 'days';
  if (e.target.name === 'color') setCustomColor(null);
});

$('#customSwatch').addEventListener('input', e => {
  for (const radio of $('#habitForm').elements.color) radio.checked = false;
  setCustomColor(e.target.value);
});

$('#habitForm').addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target.elements;
  const name = f.habitName.value.trim();
  if (!name) return;
  let days = Array(7).fill(true);
  if (f.freq.value === 'days') {
    days = Array(7).fill(false);
    for (const box of f.day) if (box.checked) days[+box.value] = true;
    if (!days.some(Boolean)) return alert('Pick at least one day.');
  }
  const fields = {
    name, days,
    emoji: f.emoji.value.trim(),
    color: f.color.value || f.customColor.value || COLORS[0],
    kinds: parseKinds(f.kinds.value),
    target: clampInt(f.target.value, 1, 999) || 1,
    unit: f.unit.value.trim(),
  };
  if (editingId) Object.assign(byId(editingId), fields);
  else state.habits.push({ id: uid(), ...fields, archived: false, createdAt: keyOf(today()), done: {}, tags: {} });
  save();
  render();
  $('#formDlg').close();
});

$('#addBtn').addEventListener('click', () => openForm(null));

// ---------- Habit detail: stats + month calendar ----------
let detailId = null, calMonth = null;

function openDetail(id) {
  const t = today();
  detailId = id;
  calMonth = new Date(t.getFullYear(), t.getMonth(), 1);
  renderDetail();
  $('#detailDlg').showModal();
}

function renderDetail() {
  const h = byId(detailId);
  if (!h) return;
  const t = today(), rate = rate30(h);
  $('#detailDlg').style.cssText = tint(h);
  $('#dTitle').textContent = `${h.emoji} ${h.name}`.trim();
  const total = Object.values(h.done).reduce((sum, amount) => sum + amount, 0);
  $('#dFreq').textContent = goalLabel(h) + (h.target > 1 ? ` · ${total} in total` : '') + (h.archived ? ' · Archived' : '');
  $('#dArchive').textContent = h.archived ? 'Unarchive' : 'Archive';
  $('#dStats').innerHTML = [
    [currentStreak(h), 'Current streak'],
    [longestStreak(h), 'Longest streak'],
    [Object.values(h.done).filter(amount => amount >= h.target).length, 'Days completed'],
    [missedDays(h), 'Days missed'],
    [Math.round((t - firstDay(h)) / 864e5) + 1, 'Days since start'],
    [rate === null ? '–' : rate + '%', 'Last 30 days'],
  ].map(([value, label]) => `<div class="stat"><b>${value}</b><span>${label}</span></div>`).join('');

  $('#calLabel').textContent = calMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  $('#calNext').disabled = calMonth.getFullYear() === t.getFullYear() && calMonth.getMonth() === t.getMonth();
  $('#cal').innerHTML = calendarHTML(h, calMonth);
  $('#dKinds').innerHTML = breakdownHTML(h, calMonth);
}

function calendarHTML(h, month) {
  const t = today(), start = firstDay(h);
  const y = month.getFullYear(), m = month.getMonth();
  const blanks = (month.getDay() - WEEK_START + 7) % 7;
  const count = new Date(y, m + 1, 0).getDate();
  let html = WEEK_ORDER.map(i => `<span class="wd">${DAY_NAMES[i][0]}</span>`).join('') + '<span></span>'.repeat(blanks);
  for (let day = 1; day <= count; day++) {
    const d = new Date(y, m, day);
    const cls = dayState(h, d, start) + (+d === +t ? ' today' : '');
    const mark = h.tags[keyOf(d)] ? `<small>${esc(cellMark(h, d))}</small>` : '';
    html += `<button class="${cls}" data-date="${keyOf(d)}"${d > t ? ' disabled' : ''}>${day}${mark}</button>`;
  }
  return html;
}

// Insights for habits with types: how often each type was done, in total and in the month shown.
function breakdownHTML(h, month) {
  const total = {}, inMonth = {}, prefix = keyOf(month).slice(0, 7);
  let lastKey = '';
  for (const [key, label] of Object.entries(h.tags)) {
    if (!h.done[key]) continue;
    total[label] = (total[label] || 0) + 1;
    if (key.startsWith(prefix)) inMonth[label] = (inMonth[label] || 0) + 1;
    if (key > lastKey) lastKey = key;
  }
  const labels = [...new Set([...(hasKinds(h) ? h.kinds.map(k => k.label) : []), ...Object.keys(total)])]
    .sort((a, b) => (total[b] || 0) - (total[a] || 0));
  if (!labels.length) return '';

  const all = Object.values(total).reduce((sum, n) => sum + n, 0), max = Math.max(1, ...Object.values(total));
  const monthName = month.toLocaleDateString(undefined, { month: 'short' });
  const rows = labels.map(label => `<div class="kind-row">
      <b class="chip">${esc(iconFor(h, label))}</b>
      <span class="kind-name">${esc(label)}<span class="bar"><i style="width:${((total[label] || 0) / max) * 100}%"></i></span></span>
      <span class="kind-num"><b>${total[label] || 0}</b><small>${inMonth[label] || 0} in ${monthName}</small></span>
    </div>`).join('');
  const insight = all ? `Most often: ${esc(labels[0])} (${Math.round((total[labels[0]] / all) * 100)}%). Last: ${esc(h.tags[lastKey])}, ${
    parseKey(lastKey).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}.` : 'Nothing logged with a type yet.';
  return `<h3 class="section">By type</h3>${rows}<p class="muted small">${insight}</p>`;
}

$('#cal').addEventListener('click', e => {
  const cell = e.target.closest('[data-date]');
  if (cell) editDay(byId(detailId), cell.dataset.date);
});

function shiftMonth(n) {
  calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + n, 1);
  renderDetail();
}
$('#calPrev').addEventListener('click', () => shiftMonth(-1));
$('#calNext').addEventListener('click', () => shiftMonth(1));

$('#dEdit').addEventListener('click', () => {
  const id = detailId;
  $('#detailDlg').close();
  openForm(id);
});

$('#dArchive').addEventListener('click', () => {
  const id = detailId;
  const setArchived = value => { const h = byId(id); if (h) { h.archived = value; save(); render(); } };
  const h = byId(id), now = !h.archived;
  $('#detailDlg').close();
  setArchived(now);
  showToast(`${now ? 'Archived' : 'Restored'}: ${h.name}`, () => setArchived(!now));
});

$('#dDelete').addEventListener('click', () => {
  const h = byId(detailId);
  if (!confirm(`Delete “${h.name}” and all its history? This can't be undone.`)) return;
  state.habits = state.habits.filter(x => x !== h);
  $('#detailDlg').close();
  save();
  render();
});

$('#detailDlg').addEventListener('close', () => { detailId = null; });

// ---------- Settings: export, import, archived habits ----------
// ---------- Theme ----------
function applyTheme(theme) {
  const crayon = theme !== 'default';
  document.documentElement.dataset.theme = crayon ? 'crayon' : 'default';
  // Color of the iPhone status bar area: paper for crayon, the system light/dark colors otherwise.
  const [light, dark] = document.querySelectorAll('meta[name="theme-color"]');
  light.content = crayon ? '#f6f1e7' : '#f2f2f7';
  dark.content = crayon ? '#f6f1e7' : '#000000';
  for (const radio of document.getElementsByName('theme')) radio.checked = radio.value === (crayon ? 'crayon' : 'default');
}

for (const radio of document.getElementsByName('theme')) {
  radio.addEventListener('change', () => {
    localStorage.setItem(THEME_KEY, radio.value);
    applyTheme(radio.value);
  });
}
applyTheme(localStorage.getItem(THEME_KEY));

$('#settingsBtn').addEventListener('click', () => {
  const archived = state.habits.filter(h => h.archived);
  $('#noArchived').hidden = archived.length > 0;
  $('#archived').innerHTML = archived.map(h =>
    `<li class="habit" style="${tint(h)}" data-id="${esc(h.id)}"><button class="check"><span class="row">
       <span class="emoji" aria-hidden="true">${esc(h.emoji || [...h.name][0].toUpperCase())}</span>
       <span class="text"><span class="name">${esc(h.name)}</span><span class="meta">${esc(goalLabel(h))}</span></span>
     </span></button></li>`).join('');
  $('#settingsDlg').showModal();
});

$('#archived').addEventListener('click', e => {
  const row = e.target.closest('[data-id]');
  if (!row) return;
  $('#settingsDlg').close();
  openDetail(row.dataset.id);
});

// On iPhone this opens the share sheet ("Save to Files"); elsewhere it downloads the file.
$('#exportBtn').addEventListener('click', async () => {
  const name = `habits-${keyOf(today())}.json`;
  const file = new File([JSON.stringify(state, null, 2)], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (err) { if (err.name === 'AbortError') return; } // cancelled; otherwise fall back to download
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('#importBtn').addEventListener('click', () => $('#importFile').click());

$('#importFile').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = ''; // so the same file can be picked again
  if (!file) return;
  let data = null;
  try { data = normalize(JSON.parse(await file.text())); } catch { /* handled below */ }
  if (!data) return alert('That file is not a habit backup.');
  if (!confirm(`Replace your ${state.habits.length} habit(s) with the ${data.habits.length} in this backup?`)) return;
  state = data;
  save();
  render();
  $('#settingsDlg').close();
  showToast('Backup imported');
});

// ---------- Dialog plumbing ----------
document.addEventListener('click', e => {
  const closer = e.target.closest('[data-close]');
  if (closer) closer.closest('dialog').close();
  else if (e.target.matches('dialog')) e.target.close(); // tap on the dimmed backdrop
});

// ---------- Start-up ----------
render();

// Roll over to the new day when the app is reopened or left open past midnight.
let shownDay = keyOf(today());
function refreshIfNewDay() {
  if (keyOf(today()) !== shownDay) { shownDay = keyOf(today()); render(); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshIfNewDay(); });
setInterval(refreshIfNewDay, 60000);

if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); // ask the browser not to evict our data
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js'); // offline support (needs HTTPS or localhost)
