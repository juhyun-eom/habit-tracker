'use strict';

// ---------- Settings (easy to change) ----------
const STORAGE_KEY = 'habit-tracker:v1';
const VIEW_KEY = 'habit-tracker:view';
const WEEK_START = 0; // first column of calendars: 0 = Sunday, 1 = Monday
const HEAT_WEEKS = 26; // weeks of history shown on each habit card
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
//           target, unit, archived, createdAt: "YYYY-MM-DD", done: { "YYYY-MM-DD": amount } } ] }
// target is the amount that completes a day: 1 = simple check-off, 8 = e.g. eight glasses.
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

// Sets the amount logged for one day (0 clears it).
function setAmount(id, key, amount) {
  const h = byId(id);
  if (!h) return;
  if (amount > 0) h.done[key] = Math.min(amount, MAX_AMOUNT); else delete h.done[key];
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

  for (const radio of document.getElementsByName('view')) radio.checked = radio.value === view;
  $('#cardsView').hidden = view !== 'cards';
  $('#tableView').hidden = view !== 'table' || !active.length;
  if (view === 'table') renderTable(active);
  $('#progress').innerHTML = due.length ? ringHTML(due.filter(h => isDone(h, t)).length, due.length) : '';

  if (detailId) renderDetail();
}

function rowHTML(h) {
  const amount = amountOn(h, today()), done = amount >= h.target, counted = h.target > 1;
  return `<li class="habit${done ? ' done' : ''}" style="--c:${h.color}" data-id="${esc(h.id)}">
    <button class="check" data-action="log"${counted ? '' : ` aria-pressed="${done}"`}>
      <span class="row">
        <span class="emoji" aria-hidden="true">${esc(h.emoji || [...h.name][0].toUpperCase())}</span>
        <span class="text">
          <span class="name">${esc(h.name)}</span>
          <span class="meta">${streakLabel(currentStreak(h))} · ${esc(goalLabel(h))}</span>
        </span>
        ${counted ? `<span class="count"><b>${amount}</b>/${h.target}</span>` : '<span class="tick" aria-hidden="true"></span>'}
      </span>
      <span class="heat" aria-hidden="true">${heatHTML(h)}</span>
    </button>
    <span class="side">
      ${counted ? `<button data-action="amount" aria-label="Set today's amount for ${esc(h.name)}">✎</button>` : ''}
      <button data-action="detail" aria-label="Details for ${esc(h.name)}">›</button>
    </span>
  </li>`;
}

const streakLabel = n => (n ? `🔥 ${n} day${n > 1 ? 's' : ''}` : 'No streak yet');

// Heat map of the last HEAT_WEEKS weeks: one column per week, one row per weekday,
// newest week on the right.
function heatHTML(h) {
  const t = today(), start = firstDay(h);
  const thisWeek = addDays(t, -((t.getDay() - WEEK_START + 7) % 7));
  let d = addDays(thisWeek, -7 * (HEAT_WEEKS - 1));
  let html = '';
  for (let i = 0; i < HEAT_WEEKS * 7; i++, d = addDays(d, 1)) {
    const cls = d > t ? 'future' : dayState(h, d, start);
    html += `<i class="${cls}${+d === +t ? ' now' : ''}"></i>`;
  }
  return html;
}

// Month table: one row per habit, one column per day.
function renderTable(habits) {
  const t = today(), y = tableMonth.getFullYear(), m = tableMonth.getMonth();
  const days = Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => new Date(y, m, i + 1));
  const now = d => (+d === +t ? ' class="now"' : '');

  const head = days.map(d => `<th${now(d)}><small>${DAY_NAMES[d.getDay()][0]}</small>${d.getDate()}</th>`).join('');
  const rows = habits.map(h => {
    const start = firstDay(h);
    const cells = days.map(d => {
      const cls = dayState(h, d, start);
      return `<td${now(d)}><button class="${cls}" data-action="cell" data-date="${keyOf(d)}"${d > t ? ' disabled' : ''}
        aria-label="${esc(h.name)}, ${d.getDate()}" aria-pressed="${cls === 'on'}"></button></td>`;
    }).join('');
    return `<tr style="--c:${h.color}" data-id="${esc(h.id)}">
      <th><button data-action="detail"><span class="name">${esc(`${h.emoji} ${h.name}`.trim())}</span>
        <span class="meta">${streakLabel(currentStreak(h))}</span></button></th>${cells}</tr>`;
  }).join('');

  $('#tblLabel').textContent = tableMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  $('#tblNext').disabled = +tableMonth === +monthOf(t);
  $('#tableWrap').innerHTML = `<table><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table>`;

  if (scrollTableToToday) { // bring today's column into view once, then leave the scroll position alone
    const wrap = $('#tableWrap'), cell = wrap.querySelector('thead .now');
    wrap.scrollLeft = cell ? cell.offsetLeft + cell.offsetWidth * 2 - wrap.clientWidth : 0;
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

// One tap on a card logs today: a check-off habit toggles, a counted habit gains 1. Undo reverses it.
$('main').addEventListener('click', e => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const h = byId(btn.closest('[data-id]').dataset.id);
  const key = keyOf(today()), before = h.done[key] || 0;
  switch (btn.dataset.action) {
    case 'detail': return openDetail(h.id);
    case 'amount': return askAmount(h, key);
    case 'cell': return editDay(h, btn.dataset.date);
  }
  const after = h.target > 1 ? before + 1 : before ? 0 : 1;
  setAmount(h.id, key, after);
  const message = h.target > 1 ? `${h.name}: ${after}/${h.target}${h.unit ? ' ' + h.unit : ''}`
    : `${after ? 'Done' : 'Unchecked'}: ${h.name}`;
  showToast(message, () => setAmount(h.id, key, before));
});

// Correct any day: check-off habits toggle, counted habits ask for the amount.
function editDay(h, key) {
  if (h.target > 1) askAmount(h, key);
  else setAmount(h.id, key, h.done[key] ? 0 : 1);
}

function askAmount(h, key) {
  const day = parseKey(key).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const answer = prompt(`${h.name} · ${day}\nHow many${h.unit ? ' ' + h.unit : ''}? (goal ${h.target})`, h.done[key] || '');
  if (answer === null) return;
  const amount = Math.round(Number(answer));
  if (!Number.isFinite(amount) || amount < 0) return alert('Enter a number, 0 or more.');
  setAmount(h.id, key, amount);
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
  `<label class="swatch" style="--c:${c}"><input type="radio" name="color" value="${c}"><span></span></label>`).join('');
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
  f.color.value = h && COLORS.includes(h.color) ? h.color : COLORS[state.habits.length % COLORS.length];
  const daily = !h || h.days.every(Boolean);
  f.freq.value = daily ? 'daily' : 'days';
  for (const box of f.day) box.checked = h ? h.days[+box.value] : true;
  $('#days').hidden = daily;
  $('#formDlg').showModal();
}

$('#habitForm').addEventListener('change', e => {
  if (e.target.name === 'freq') $('#days').hidden = e.target.value !== 'days';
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
    color: f.color.value || COLORS[0],
    target: clampInt(f.target.value, 1, 999) || 1,
    unit: f.unit.value.trim(),
  };
  if (editingId) Object.assign(byId(editingId), fields);
  else state.habits.push({ id: uid(), ...fields, archived: false, createdAt: keyOf(today()), done: {} });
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
  $('#detailDlg').style.setProperty('--c', h.color);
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
    html += `<button class="${cls}" data-date="${keyOf(d)}"${d > t ? ' disabled' : ''}>${day}</button>`;
  }
  return html;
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
$('#settingsBtn').addEventListener('click', () => {
  const archived = state.habits.filter(h => h.archived);
  $('#noArchived').hidden = archived.length > 0;
  $('#archived').innerHTML = archived.map(h =>
    `<li class="habit" style="--c:${h.color}" data-id="${esc(h.id)}"><button class="check"><span class="row">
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
