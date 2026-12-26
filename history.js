// The history sheet: a month calendar with a lit lantern on every finished day, and what was practiced.

export function setupHistory({ $, el, today, entries, forget }) {
  const key = (y, m, d) => `${y}-${m + 1}-${d}`;                 // same shape as the saved day
  const parts = day => day.split('-').map(Number);
  const say = (date, opts) => date.toLocaleDateString('en-GB', opts);
  let year, month;                                               // the month on screen, month from 0

  // 1 January 2024 was a Monday
  $('weekdays').replaceChildren(...[...Array(7).keys()].map(i => el('span', '', say(new Date(2024, 0, 1 + i), { weekday: 'narrow' }))));

  function draw() {
    const all = entries(), [ty, tm] = parts(today());
    const first = all.reduce((min, h) => { const [y, m] = parts(h.day); return Math.min(min, y * 12 + m - 1); }, ty * 12 + tm - 1);
    const at = year * 12 + month;
    $('earlier').disabled = at <= first;
    $('later').disabled = at >= ty * 12 + tm - 1;
    const name = say(new Date(year, month, 1), { month: 'long' });
    $('monthname').textContent = `${name} ${year}`;

    const mine = all.filter(h => h.day.startsWith(`${year}-${month + 1}-`));
    const finished = new Set(mine.map(h => h.day));
    const length = new Date(year, month + 1, 0).getDate();
    $('days').replaceChildren(...[...Array(length).keys()].map(i => {
      const k = key(year, month, i + 1), done = finished.has(k);
      const li = el('li', (done ? 'practiced' : '') + (k === today() ? ' is-today' : ''), String(i + 1));
      if (done) li.setAttribute('aria-label', `${i + 1}, finished`);
      if (!i) li.style.gridColumnStart = (new Date(year, month, 1).getDay() + 6) % 7 + 1;
      return li;
    }));

    $('monthcount').textContent = !all.length ? 'Nothing here yet. Finish every drill on your list and the practice is saved here.'
      : !mine.length ? `No finished practices in ${name}.`
      : `${mine.length} finished ${mine.length === 1 ? 'practice' : 'practices'}`;
    $('practices').replaceChildren(...mine.toReversed().map(row));
  }

  function row(h) {
    const [y, m, d] = parts(h.day), n = h.drills.length;
    const time = h.at ? `, finished ${new Date(h.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
    const summary = el('summary', '', el('span', '',
      el('b', '', say(new Date(y, m - 1, d), { weekday: 'long', day: 'numeric', month: 'long' })),
      el('small', '', `${n} ${n === 1 ? 'drill' : 'drills'}${time}`)));
    const list = el('ol', '', ...h.drills.map(x => el('li', '', x.name, el('span', '', x.from))));
    const remove = el('button', 'quiet', 'Remove');
    remove.onclick = () => {
      if (remove.textContent === 'Remove') { remove.textContent = 'Tap again to remove'; return; }
      forget(h.id); draw();
    };
    return el('li', '', el('details', '', summary, list, remove));
  }

  const turn = by => { const at = year * 12 + month + by; year = Math.floor(at / 12); month = at % 12; draw(); };
  $('earlier').onclick = () => turn(-1);
  $('later').onclick = () => turn(1);
  for (const b of document.querySelectorAll('[data-history]')) b.onclick = () => {
    const [y, m] = parts(today());
    year = y; month = m - 1;
    draw();
    $('historysheet').showModal();
  };
}
