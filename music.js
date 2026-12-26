// Spotify, in two steps:
// 1. No setup: saved links open in the Spotify app.
// 2. Connected: this app is a remote control for the Spotify app on the same phone.
// The sign-in uses PKCE, so there is no secret, and the keys stay on this phone.

const API = 'https://api.spotify.com/v1';
const ACCOUNTS = 'https://accounts.spotify.com';
const SCOPES = 'user-read-playback-state user-modify-playback-state playlist-read-private';
const PLAY = 'M8 5v14l11-7z', PAUSE = 'M7 5h4v14H7zM13 5h4v14h-4z';

export function setupMusic({ $, el, load, store }) {
  const redirect = location.origin + location.pathname.replace(/index\.html$/, '');
  let auth = load('spotify', null);             // { client, access, refresh, expires }
  let links = load('links', []);                // [{ uri, title, kind }]
  let playing = null, timer = 0, waitUntil = 0, news = '';   // news: something to tell when the sheet opens

  class SpotifyError extends Error { constructor(status, message) { super(message); this.status = status; } }

  const OFF = 'not connected', EXPIRED = 'Your Spotify sign-in has expired. Connect again below.';

  /* ---------- sign in ---------- */

  const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const random = () => b64(crypto.getRandomValues(new Uint8Array(48)));

  async function connect(client) {
    const verifier = random(), state = random();
    store('signin', { client, verifier, state });
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    location.href = `${ACCOUNTS}/authorize?` + new URLSearchParams({
      client_id: client, response_type: 'code', redirect_uri: redirect, state, scope: SCOPES,
      code_challenge_method: 'S256', code_challenge: b64(hash),
    });
  }

  async function token(fields, was) {
    const r = await fetch(`${ACCOUNTS}/api/token`, { method: 'POST', body: new URLSearchParams(fields) });
    const j = await r.json().catch(() => ({}));
    if (was && auth !== was) throw new SpotifyError(401, OFF);          // disconnected while waiting
    if (!r.ok) throw new SpotifyError(r.status, j.error || 'token');
    auth = { client: fields.client_id, access: j.access_token, refresh: j.refresh_token || auth?.refresh, expires: Date.now() + (j.expires_in - 60) * 1000 };
    store('spotify', auth);
  }

  async function finishSignIn() {
    const q = new URLSearchParams(location.search);
    if (!q.has('code') && !q.has('error')) return;
    history.replaceState(null, '', redirect);
    const saved = load('signin', null);
    localStorage.removeItem('signin');
    $('musicsheet').showModal();
    if (q.has('error')) return notice(q.get('error') === 'access_denied' ? 'Spotify was not connected. You can try again below.' : `Spotify could not connect: ${q.get('error')}`);
    if (!saved || saved.state !== q.get('state')) return notice('Sign-in came back to a different window. Open Bachata from your Home Screen and connect again there.');
    try {
      await token({ client_id: saved.client, grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirect, code_verifier: saved.verifier });
      notice('Spotify is connected. Pick something to play.');
    } catch (e) { notice(`Spotify did not accept the sign-in (${e.message}). Check the Client ID and the Redirect URI.`); }
  }

  let refreshing;
  function refresh() {
    return refreshing ??= token({ client_id: auth.client, grant_type: 'refresh_token', refresh_token: auth.refresh }, auth)
      .catch(e => { if (e.message === 'invalid_grant') { disconnect(); news = EXPIRED; if ($('musicsheet').open) notice(news); } throw e; })
      .finally(() => { refreshing = null; });
  }
  function disconnect() { auth = null; playing = null; localStorage.removeItem('spotify'); draw(); }

  async function api(path, method = 'GET', body, again = true) {
    if (!auth) throw new SpotifyError(401, OFF);
    if (Date.now() > auth.expires) await refresh();
    const r = await fetch(API + path, { method, headers: { Authorization: `Bearer ${auth.access}`, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
    if (r.status === 401 && again) { await refresh(); return api(path, method, body, false); }
    if (r.status === 429) waitUntil = Date.now() + (Number(r.headers.get('Retry-After')) || 10) * 1000;
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch { /* player calls answer with nothing */ }
    if (!r.ok) throw new SpotifyError(r.status, json?.error?.message || r.statusText);
    return json;
  }

  /* ---------- playing ---------- */

  const NOTES = {
    403: "Spotify said no. This needs Premium, and the account must be the one that made the Client ID, or be added under User Management in Spotify's dashboard.",
    429: 'Spotify asked us to slow down. Try again in a moment.',
  };
  function explain(e, uri) {
    if (e.message === OFF) return;
    if (e.message === 'invalid_grant') return notice(EXPIRED);
    if (e.status === 404) return notice('Spotify is asleep on this phone. Open it, press play there once, then come back. After that you can control it from here.', uri);
    notice(NOTES[e.status] || (e.status ? `Spotify could not do that: ${e.message}` : 'No connection to Spotify. Check your internet.'));
  }

  async function device() {
    const { devices = [] } = await api('/me/player/devices') || {};
    const usable = devices.filter(d => d.id && !d.is_restricted);
    return usable.find(d => d.is_active) || usable.find(d => d.type === 'Smartphone') || usable[0];
  }
  async function play(body, uri) {
    notice();
    try {
      const d = await device();
      if (!d) throw new SpotifyError(404, 'no device');
      await api(`/me/player/play?device_id=${encodeURIComponent(d.id)}`, 'PUT', body);
      $('musicsheet').close();
      later(600);
    } catch (e) { explain(e, uri); }
  }
  async function press(method, path, uri) {
    try { await api(path, method); later(400); }
    catch (e) {
      if (playing && path.endsWith('pause') && e.status !== 404) { playing.on = true; drawBar(); }   // it is still playing
      openSheet(); explain(e, uri);
    }
  }

  async function look() {
    if (!auth || document.hidden) return;
    if (Date.now() < waitUntil) return later(waitUntil - Date.now());
    try {
      const s = await api('/me/player');
      if (!auth) return;
      playing = s?.item ? { on: s.is_playing, title: s.item.name, by: s.item.artists?.map(a => a.name).join(', ') || s.item.show?.name || '', uri: s.item.uri } : null;
    } catch { /* keep the last known song */ }
    if (!auth) return;
    drawBar();
    later(playing?.on ? 5000 : 20000);
  }
  function later(ms) { clearTimeout(timer); timer = setTimeout(look, ms); }

  /* ---------- links ---------- */

  const KINDS = { playlist: 'Playlist', album: 'Album', artist: 'Artist', track: 'Song' };
  function parse(text) {
    const m = text.match(/(?:open\.spotify\.com\/(?:intl-[\w-]+\/)?|spotify:)(playlist|album|artist|track)[/:]([A-Za-z0-9]{22})/);
    return m && { kind: m[1], id: m[2], uri: `spotify:${m[1]}:${m[2]}` };
  }
  $('linkform').onsubmit = async e => {
    e.preventDefault();
    const hit = parse($('link').value);
    if (!hit) return notice("That isn't a Spotify playlist, album, artist or song link. In Spotify use Share, then Copy link.");
    notice();
    $('link').value = '';
    if (links.some(l => l.uri === hit.uri)) return;
    const item = { uri: hit.uri, kind: hit.kind, title: KINDS[hit.kind] };
    links.push(item); store('links', links); draw();
    try {
      const r = await fetch('https://open.spotify.com/oembed?url=' + encodeURIComponent(`https://open.spotify.com/${hit.kind}/${hit.id}`));
      if (r.ok) { item.title = (await r.json()).title || item.title; store('links', links); draw(); }
    } catch { /* the generic name stays */ }
  };

  /* ---------- drawing ---------- */

  function notice(text, uri) {
    $('notice').hidden = !text;
    $('notice').querySelector('p').textContent = text || '';
    const a = $('notice').querySelector('a');
    a.hidden = !uri;
    if (uri) a.href = uri;
    if (text) $('musicsheet').scrollTop = 0;
  }

  // One line in the sheet: plays here when connected, otherwise opens the Spotify app.
  function line(title, sub, uri, body, remove) {
    const kids = [el('b', '', title)];
    if (sub) kids.push(el('small', '', sub));
    let go;
    if (auth && body) { go = el('button', 'play', ...kids); go.onclick = () => play(body, uri); }
    else { go = el('a', 'play', ...kids); go.href = uri; }
    const li = el('li', '', go);
    if (remove) { const x = el('button', 'quiet', 'Remove'); x.setAttribute('aria-label', `Remove ${title}`); x.onclick = remove; li.append(x); }
    return li;
  }
  const bodyFor = uri => uri.startsWith('spotify:track:') ? { uris: [uri] } : { context_uri: uri };

  function drawBar() {
    $('transport').hidden = !auth;
    $('song').textContent = playing?.title || (auth ? 'Choose music' : 'Music');
    $('artist').textContent = playing?.by || (auth ? '' : 'Play bachata in Spotify');
    $('toggleicon').setAttribute('d', playing?.on ? PAUSE : PLAY);
    $('toggle').setAttribute('aria-label', playing?.on ? 'Pause' : 'Play');
  }
  function draw() {
    drawBar();
    $('searchform').hidden = !auth;
    $('connect').hidden = !!auth;
    $('disconnect').hidden = !auth;
    if (!auth) { $('results').replaceChildren(); $('playlists').replaceChildren(); $('listsHead').hidden = true; }
    $('links').replaceChildren(
      ...links.map(l => line(l.title, KINDS[l.kind], l.uri, bodyFor(l.uri), () => { links = links.filter(x => x !== l); store('links', links); draw(); })),
      ...(auth ? [] : [line('Search for bachata', 'Opens Spotify', 'spotify:search:bachata')]),
    );
  }

  async function loadPlaylists() {
    try {
      const { items = [] } = await api('/me/playlists?limit=50') || {};
      if (!auth) return;
      $('listsHead').hidden = !items.length;
      $('playlists').replaceChildren(...items.filter(Boolean).map(p => {
        const n = (p.items ?? p.tracks)?.total;
        return line(p.name, n == null ? '' : `${n} ${n === 1 ? 'song' : 'songs'}`, p.uri, { context_uri: p.uri });
      }));
    } catch (e) { if (auth) explain(e); }
  }
  $('searchform').onsubmit = async e => {
    e.preventDefault();
    const q = $('q').value.trim();
    $('q').blur();
    if (!q) return $('results').replaceChildren();
    notice();
    try {
      const r = await api('/search?' + new URLSearchParams({ q, type: 'track', limit: 10 }));
      if (!auth) return;
      const songs = (r?.tracks?.items || []).filter(Boolean);
      // Playing one queues the rest of the results after it, so the music keeps going.
      $('results').replaceChildren(...songs.map((t, i) => line(t.name, t.artists.map(a => a.name).join(', '), t.uri, { uris: songs.slice(i).map(x => x.uri) })));
      if (!songs.length) notice(`Nothing found for "${q}".`);
    } catch (err) { explain(err); }
  };

  function openSheet() {
    notice(news); news = '';
    draw();
    if (!$('musicsheet').open) $('musicsheet').showModal();
    if (auth) loadPlaylists();
  }

  $('openmusic').onclick = openSheet;
  $('toggle').onclick = () => {
    if (playing?.on) { playing.on = false; drawBar(); press('PUT', '/me/player/pause', playing.uri); }
    else if (playing) resume();
    else openSheet();
  };
  async function resume() {
    try {
      const d = await device();
      if (!d) throw new SpotifyError(404, 'no device');
      await api(`/me/player/play?device_id=${encodeURIComponent(d.id)}`, 'PUT');
      playing.on = true; drawBar(); later(600);
    } catch (e) { openSheet(); explain(e, playing?.uri || 'spotify:'); }
  }
  $('next').onclick = () => playing ? press('POST', '/me/player/next', playing.uri) : openSheet();
  $('disconnect').onclick = disconnect;
  $('redirect').textContent = redirect;
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(redirect); $('copy').textContent = 'Copied'; }
    catch { getSelection().selectAllChildren($('redirect')); }
  };
  $('connectform').onsubmit = e => {
    e.preventDefault();
    const id = $('clientid').value.trim();
    if (!/^[0-9a-f]{32}$/i.test(id)) return notice('A Client ID is 32 letters and numbers. Copy it from your app page in the Spotify dashboard.');
    connect(id);
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); });

  draw();
  finishSignIn().then(() => { draw(); if (auth) { look(); if ($('musicsheet').open) loadPlaylists(); } });
}
