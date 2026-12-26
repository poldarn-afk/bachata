import { setupMusic } from './music.js';

const $ = id => document.getElementById(id);
const root = document.documentElement;

/* ---------- saved on the phone ---------- */

const STARTER = [
  ['Balance', 'Rasa', 120],
  ['Plie', 'Aaron', 120],
  ['Hip drill', 'Aaron', 120],
  ['Hip stretch', 'Bryan', 120],
  ['Sensual basic', 'Bryan', 120],
  ['Stretch chest', 'Katya', 120],
  ['Very big chest rolls', 'Katya', 120],
  ['Dancing', '2 songs, 4–8 min', 480],
  ['Shoulder exercise', 'Bryan', 120],
  ['Two spins', '', 120],
].map(([name, from, sec], i) => ({ id: 'd' + i, name, from, sec }));

const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const store = (key, value) => localStorage.setItem(key, JSON.stringify(value));

// A practice day turns over at 4 in the morning, so a late session still counts as one day.
const today = () => { const d = new Date(Date.now() - 4 * 36e5); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

let drills = load('drills', STARTER);
let day = load('day', null);
let editing = false;

const isDone = id => day.done.includes(id);
const current = () => drills.find(d => d.id === day.now);
const nextOpen = (after = -1) => [...drills.slice(after + 1), ...drills.slice(0, after + 1)].find(d => !isDone(d.id));

function newDay() {
  if (day?.date === today()) return;
  day = { date: today(), done: [], now: drills[0]?.id ?? null, timer: null };
}
function save() { store('drills', drills); store('day', day); }

/* ---------- timer: remembers the end time, so it stays right if the phone switches apps ---------- */
// day.timer: null (not started) | { left: ms } (paused) | { ends: timestamp } (running)

const full = () => (current()?.sec ?? 0) * 1000;
const left = () => !day.timer ? full() : Math.max(0, day.timer.ends ? day.timer.ends - Date.now() : day.timer.left);
const running = () => !!day.timer?.ends && left() > 0;
const timeUp = () => !!day.timer && left() === 0;
let rang = timeUpOnLoad();
function timeUpOnLoad() { return !!day?.timer?.ends && day.timer.ends <= Date.now(); }

const fmt = sec => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

let shown = '';
function tick() {
  const text = fmt(Math.ceil(left() / 1000));
  if (text !== shown) {
    shown = text;
    $('clock').replaceChildren(...[...text].map(c => { const i = document.createElement('i'); i.textContent = c; if (c === ':') i.className = 'colon'; return i; }));
  }
  root.style.setProperty('--gone', current() && full() ? (1 - left() / full()).toFixed(4) : 0);
  if (timeUp() && !rang) { rang = true; chime(); $('say').textContent = 'Time is up'; render(); }
}
setInterval(() => { if (day.timer?.ends && !document.hidden) tick(); }, 100);

let audio;
function wakeAudio() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'ambient'; // mix with Spotify, don't stop it
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state !== 'running') audio.resume();
  } catch { /* no sound, the picture still shows the time */ }
}
function chime() {
  if (audio?.state !== 'running') return;
  [[0, 659.3], [.22, 880], [.44, 1318.5]].forEach(([at, hz]) => {
    const t = audio.currentTime + at, osc = audio.createOscillator(), gain = audio.createGain();
    osc.type = 'triangle'; osc.frequency.value = hz;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(.5, t + .01);
    gain.gain.exponentialRampToValueAtTime(.001, t + 1.4);
    osc.connect(gain).connect(audio.destination);
    osc.start(t); osc.stop(t + 1.5);
  });
}

let lock;
async function keepAwake() {
  const want = (running() || timeUp()) && !document.hidden;
  try {
    if (want && (!lock || lock.released)) lock = await navigator.wakeLock?.request('screen');
    if (!want && lock) { lock.release(); lock = null; }
  } catch { /* low power mode can refuse this */ }
}

/* ---------- actions ---------- */

function choose(id) { day.now = id; day.timer = null; rang = false; }

function finish(id) {
  if (!isDone(id)) day.done.push(id);
  if (id === day.now) choose(nextOpen(drills.findIndex(d => d.id === id))?.id ?? null);
}

$('go').onclick = () => {
  wakeAudio();
  if (!current()) { day.done = []; choose(drills[0]?.id ?? null); }      // start the list again
  else if (running()) day.timer = { left: left() };                      // pause
  else { day.timer = { ends: Date.now() + (timeUp() ? full() : left()) }; rang = false; }
  render();
};
$('done').onclick = () => {
  finish(day.now);
  $('say').textContent = current() ? `Done. Next: ${current().name}` : 'All done';
  render();
};
$('reset').onclick = () => { day.timer = null; rang = false; render(); };
$('edit').onclick = () => { editing = !editing; render(); };

/* ---------- drawing the screen ---------- */

const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids); return n; };
const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const minutes = sec => sec % 60 ? fmt(sec) + ' min' : sec / 60 + ' min';

function render() {
  const now = current(), count = drills.filter(d => isDone(d.id)).length;
  root.classList.toggle('running', running());
  root.classList.toggle('up', !!now && timeUp());
  root.classList.toggle('finished', !now);
  root.classList.toggle('editing', editing);

  $('name').textContent = now ? now.name : drills.length ? 'All done' : 'No drills yet';
  $('from').textContent = now ? now.from : drills.length ? `${drills.length} ${drills.length === 1 ? 'drill' : 'drills'}. The list clears for tomorrow.` : 'Add your first one below.';
  $('go').textContent = !now ? 'Start again' : running() ? 'Pause' : timeUp() ? 'Again' : day.timer ? 'Resume' : 'Start';
  $('go').hidden = !drills.length;
  $('reset').hidden = !day.timer || running() || timeUp();

  $('ticks').replaceChildren(...drills.map(d => el('li', isDone(d.id) ? 'is-done' : '')));
  $('listhead').textContent = `${count} of ${drills.length} done`;
  $('edit').textContent = editing ? 'Finish editing' : 'Edit';
  $('edit').setAttribute('aria-pressed', editing);

  $('drills').replaceChildren(...drills.map(d => {
    const check = el('button', 'check', el('span'));
    check.firstChild.innerHTML = TICK;
    check.setAttribute('role', 'checkbox');
    check.setAttribute('aria-checked', isDone(d.id));
    check.setAttribute('aria-label', `${d.name} done`);
    check.onclick = () => {
      if (isDone(d.id)) { day.done = day.done.filter(x => x !== d.id); if (!current()) choose(d.id); }
      else finish(d.id);
      render();
    };
    const label = el('span', '', el('b', '', d.name));
    if (d.from) label.append(el('small', '', d.from));
    const pick = el('button', 'pick', label, el('span', 'min', minutes(d.sec)));
    pick.onclick = () => {
      if (editing) return openDrill(d);
      if (d.id !== day.now) { day.done = day.done.filter(x => x !== d.id); choose(d.id); render(); }
      scrollTo({ top: 0, behavior: 'smooth' });
    };
    const row = el('li', 'row' + (isDone(d.id) ? ' is-done' : '') + (d.id === day.now ? ' is-now' : ''), check, pick);
    if (d.id === day.now) row.setAttribute('aria-current', 'step');
    return row;
  }));
  tick();
  save();
  keepAwake();
}

/* ---------- add and edit drills ---------- */

let form = { id: null, sec: 120 };
function openDrill(d) {
  form = { id: d?.id ?? null, sec: d?.sec ?? 120 };
  $('drilltitle').textContent = d ? 'Edit drill' : 'Add a drill';
  $('save').textContent = d ? 'Save' : 'Add drill';
  $('f-name').value = d?.name ?? '';
  $('f-from').value = d?.from ?? '';
  $('manage').hidden = !d;
  $('del').textContent = 'Delete';
  showSteps();
  $('drillsheet').showModal();
  if (d) $('drilltitle').focus?.();
}
function showSteps() {
  $('f-time').textContent = fmt(form.sec);
  const i = drills.findIndex(d => d.id === form.id);
  $('up').disabled = i <= 0; $('down').disabled = i === drills.length - 1;
  $('up').style.opacity = $('up').disabled ? .4 : 1; $('down').style.opacity = $('down').disabled ? .4 : 1;
}
const step = by => { form.sec = Math.min(3600, Math.max(30, form.sec + by)); showSteps(); };
$('less').onclick = () => step(-30);
$('more').onclick = () => step(30);
const move = by => {
  const i = drills.findIndex(d => d.id === form.id), j = i + by;
  if (j < 0 || j >= drills.length) return;
  [drills[i], drills[j]] = [drills[j], drills[i]];
  showSteps(); render();
};
$('up').onclick = () => move(-1);
$('down').onclick = () => move(1);
$('del').onclick = () => {
  if ($('del').textContent === 'Delete') { $('del').textContent = 'Tap again to delete'; return; }
  const i = drills.findIndex(d => d.id === form.id);
  drills.splice(i, 1);
  day.done = day.done.filter(x => x !== form.id);
  if (day.now === form.id) choose(nextOpen(i - 1)?.id ?? null);
  $('drillsheet').close(); render();
};
$('add').onclick = () => openDrill();
$('drillform').onsubmit = e => {
  const name = $('f-name').value.trim(), from = $('f-from').value.trim();
  if (!name) { e.preventDefault(); $('f-name').value = ''; $('f-name').reportValidity(); return; }
  if (form.id) {
    const d = drills.find(x => x.id === form.id);
    if (d.id === day.now && d.sec !== form.sec) { day.timer = null; rang = false; }
    Object.assign(d, { name, from, sec: form.sec });
  } else {
    const d = { id: 'd' + Date.now().toString(36), name, from, sec: form.sec };
    drills.push(d);
    if (!current()) choose(d.id);
  }
  render();
};

for (const sheet of document.querySelectorAll('dialog')) {
  sheet.addEventListener('click', e => { if (e.target === sheet || e.target.closest('[data-close]')) sheet.close(); });
}

/* ---------- background photo ---------- */

function showPhoto() {
  const url = localStorage.getItem('photo');
  root.classList.toggle('has-photo', !!url);
  document.querySelector('.photo').style.backgroundImage = url ? `url(${url})` : '';
  $('nophoto').hidden = !url;
}
$('photo').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const label = document.querySelector('label[for=photo]');
  try {
    const src = URL.createObjectURL(file), img = new Image();
    img.src = src;
    await img.decode();
    const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth * k, height: img.naturalHeight * k });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(src);
    localStorage.setItem('photo', c.toDataURL('image/jpeg', .82));
    label.textContent = 'Use my own background photo';
    showPhoto();
    scrollTo({ top: 0, behavior: 'smooth' });
  } catch { label.textContent = "That photo couldn't be used. Try another"; }
};
$('nophoto').onclick = () => { localStorage.removeItem('photo'); showPhoto(); };

/* ---------- start ---------- */

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (audio && audio.state !== 'running') audio.resume().catch(() => {});
  newDay(); render();
});
history.scrollRestoration = 'manual'; // always open on the current drill
newDay();
showPhoto();
render();
setupMusic({ $, el, load, store });
if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) navigator.serviceWorker.register('sw.js');
