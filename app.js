import { setupMusic } from './music.js';
import { setupHistory } from './history.js';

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
const store = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { console.warn('Could not save', key, e.name); } };

// A practice day turns over at 4 in the morning, so a late session still counts as one day.
const today = () => { const d = new Date(Date.now() - 4 * 36e5); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

let drills = load('drills', STARTER);
let day = load('day', null);
let editing = false;
let practices = load('history', []);           // every finished practice, oldest first: { id, day, at, drills: [{ id, name, from }] }

const isDone = id => day.done.includes(id);
const current = () => drills.find(d => d.id === day.now);
const nextOpen = (after = -1) => [...drills.slice(after + 1), ...drills.slice(0, after + 1)].find(d => !isDone(d.id));

function newDay() {
  if (day?.date === today()) return;
  day = { date: today(), done: [], now: drills[0]?.id ?? null, timer: null, saved: null };
}
function save() { store('drills', drills); store('day', day); }

/* ---------- history: one entry each time the whole list is finished ---------- */
// day.saved is the entry for the round in progress, so finishing the same round twice never counts double.

function record(at = Date.now()) {
  if (!drills.length || !drills.every(d => isDone(d.id))) return;
  const done = drills.map(({ id, name, from }) => ({ id, name, from }));
  const entry = practices.find(h => h.id === day.saved);
  if (entry) for (const d of done) {           // add or rename, but keep drills that have left the list since
    const old = entry.drills.find(x => x.id ? x.id === d.id : x.name === d.name);
    old ? Object.assign(old, d) : entry.drills.push(d);
  }
  else if (!day.saved) {
    day.saved = 'h' + Date.now().toString(36);
    practices.push({ id: day.saved, day: day.date, at, drills: done });
    navigator.storage?.persist?.().catch(() => {});   // ask the phone to keep this safe
  } else return;                                       // removed by hand: leave it removed
  store('history', practices);
}
function forget(id) {
  practices = practices.filter(h => h.id !== id);
  store('history', practices);
  render();
}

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
setInterval(() => {
  if (document.hidden) return;
  if (day.date !== today() && !running()) { newDay(); render(); }   // left open past the turn of the day
  if (lock) keepAwake();
}, 1000);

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

// The screen stays on while the timer runs, and for five minutes after. Only one lock is ever asked for.
let lock = null, asking = false;
async function keepAwake() {
  const want = () => !document.hidden && (running() || (timeUp() && Date.now() - day.timer.ends < 5 * 60e3));
  if (asking) return;                          // the call that is waiting checks again when it gets its answer
  if (lock?.released) lock = null;
  if (want() && !lock) {
    asking = true;
    try { lock = await navigator.wakeLock?.request('screen') ?? null; } catch { /* low power mode can refuse this */ }
    asking = false;
  }
  if (lock && !want()) { lock.release(); lock = null; }
}

/* ---------- actions ---------- */

function choose(id) { day.now = id; day.timer = null; rang = false; }

function finish(id) {
  if (!isDone(id)) day.done.push(id);
  if (id === day.now) choose(nextOpen(drills.findIndex(d => d.id === id))?.id ?? null);
  record();
}

$('go').onclick = () => {
  wakeAudio();
  $('say').textContent = '';
  if (!current()) { day.done = []; day.saved = null; choose(drills[0]?.id ?? null); }      // start the list again
  else if (running()) day.timer = { left: left() };                      // pause
  else { day.timer = { ends: Date.now() + (timeUp() ? full() : left()) }; rang = false; }
  render();
};
let lastDone = 0;
$('done').onclick = () => {
  if (performance.now() - lastDone < 450) return;    // a double tap must not tick off the next drill too
  lastDone = performance.now();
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

// The string of lights: one bulb for each drill, lit when it is done.
function garland() {
  const W = 340, swags = 3, hang = x => { const u = (x / W * swags) % 1; return 2 + 9 * 4 * u * (1 - u); };
  const wire = Array.from({ length: 121 }, (_, i) => `${i ? 'L' : 'M'}${(i / 120 * W).toFixed(1)} ${hang(i / 120 * W).toFixed(1)}`).join('');
  const r = Math.min(4.8, W / drills.length / 3);
  $('garland').innerHTML = `<radialGradient id="halo"><stop offset=".2" stop-color="#ffcd78" stop-opacity=".75"/><stop offset="1" stop-color="#ffcd78" stop-opacity="0"/></radialGradient><path d="${wire}"/>` + drills.map((d, i) => {
    const x = (i + .5) / drills.length * W, y = hang(x) + 3 + r;
    return `<g class="${isDone(d.id) ? 'lit' : d.id === day.now ? 'next' : ''}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><circle class="halo" fill="url(#halo)" r="${r * 3.4}"/><path d="M0 ${-r - 3}V${-r}"/><circle class="bulb" r="${r}"/></g>`;
  }).join('');
}

function render() {
  const now = current(), count = drills.filter(d => isDone(d.id)).length;
  root.classList.toggle('running', running());
  root.classList.toggle('up', !!now && timeUp());
  root.classList.toggle('finished', !now);
  root.classList.toggle('editing', editing);

  $('name').textContent = now ? now.name : drills.length ? 'All done' : 'No drills yet';
  $('from').textContent = now ? now.from : drills.length ? `${drills.length} ${drills.length === 1 ? 'drill' : 'drills'}${practices.some(h => h.id === day.saved) ? ', saved to your history' : ''}.` : 'Add your first one below.';
  $('go').textContent = !now ? 'Start again' : running() ? 'Pause' : timeUp() ? 'Again' : day.timer ? 'Resume' : 'Start';
  $('go').hidden = !drills.length;
  $('seehistory').hidden = !!now || !drills.length;
  $('reset').hidden = !day.timer || running() || timeUp();

  garland();
  $('listhead').textContent = `${count} of ${drills.length} done`;
  $('edit').textContent = editing ? 'Finish editing' : 'Edit';
  $('edit').setAttribute('aria-pressed', editing);

  const had = document.activeElement?.closest('#drills .row'), part = had && document.activeElement.className;
  $('drills').replaceChildren(...drills.map(d => {
    const check = el('button', 'check', el('span'));
    check.firstChild.innerHTML = TICK;
    check.setAttribute('role', 'checkbox');
    check.setAttribute('aria-checked', isDone(d.id));
    check.setAttribute('aria-label', `${d.name} done`);
    check.onclick = () => {
      if (isDone(d.id)) {                      // ticked by mistake, so the practice wasn't finished after all
        if (!current() && day.saved) { forget(day.saved); day.saved = null; }
        day.done = day.done.filter(x => x !== d.id);
        if (!current()) choose(d.id);
      }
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
    row.dataset.id = d.id;
    return row;
  }));
  if (had) $('drills').querySelector(`[data-id="${had.dataset.id}"] .${part}`)?.focus({ preventScroll: true });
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
  if (d) $('drilltitle').focus();               // no keyboard until a field is tapped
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
  record();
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
  sheet.addEventListener('click', e => {
    const r = sheet.getBoundingClientRect();
    const outside = e.target === sheet && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right);
    if (outside || e.target.closest('[data-close]')) sheet.close();
  });
}

/* ---------- background photo ---------- */

function showPhoto() {
  let url = null;
  try { url = localStorage.getItem('photo'); } catch { /* storage is switched off */ }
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

// After a restart or a phone call, sound needs a new tap before it may play.
document.addEventListener('click', () => { if (running()) wakeAudio(); });

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (audio && audio.state !== 'running') audio.resume().catch(() => {});
  newDay(); render();
});
history.scrollRestoration = 'manual'; // always open on the current drill
newDay();
if (!day.saved) record(null);                 // a list finished before history existed: the day is known, the time isn't
showPhoto();
render();
setupHistory({ $, el, today, entries: () => practices, forget });
setupMusic({ $, el, load, store });
if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) navigator.serviceWorker.register('sw.js').catch(() => {});
