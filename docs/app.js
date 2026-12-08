/* ChargeSpot web client (presentation layer).
   One responsive web app with two areas: the driver app (map first) and the admin dashboard.
   It talks to the server only through the REST API under /api. */
'use strict';

// ================================================================ helpers
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const view = $('#view');
const state = { user: null, token: localStorage.getItem('cs_token') || null, timers: [], map: null, active: null };
const CONNECTORS = ['Type 2', 'CCS2', 'CHAdeMO', 'GB/T'];
const MIN = 60000;
const SAR = (n) => `${Number(n || 0).toFixed(2)} SAR`;
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (ts) => new Date(ts).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fmtTime = (ts) => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const fmtDay = (ts) => {
  const d = new Date(ts); const t = new Date();
  const days = Math.round((new Date(d.toDateString()) - new Date(t.toDateString())) / 86400000);
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days === -1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
};
const inMin = (ms) => { const m = Math.max(0, Math.round(ms / MIN)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const pill = (s) => `<span class="pill p-${esc(String(s).split(' ')[0])}">${esc(s === 'CheckedIn' ? 'Checked in' : s)}</span>`;
function cells(free, total) {
  const n = Math.min(total, 8);
  const on = total > 8 ? Math.round((free / total) * 8) : free;
  return `<span class="cells ${free === 0 ? 'full' : ''}" title="${free} of ${total} free">${Array.from({ length: n }, (_, i) => `<i class="${i < on ? '' : 'x'}"></i>`).join('')}</span>`;
}
const toLocalInput = (ts) => new Date(ts - new Date(ts).getTimezoneOffset() * MIN).toISOString().slice(0, 16);
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

// Small inline icon set (stroke icons on a 24px grid)
const ICONS = {
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  pin: '<path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.3 2.2 3.8 5"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  locate: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5M5 12h11"/>',
  route: '<circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5"/>',
  car: '<path d="M5 17h14v-5l-2-5H7l-2 5z"/><circle cx="8" cy="17" r="1.8"/><circle cx="16" cy="17" r="1.8"/>',
};
const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const LOGO = '<svg width="30" height="38" viewBox="0 0 30 38" aria-hidden="true"><rect x="3" y="5" width="24" height="31" rx="6" fill="none" stroke="#0B3D2E" stroke-width="3"/><rect x="10" y="1" width="10" height="5" rx="2" fill="#0B3D2E"/><rect x="8" y="20" width="14" height="12" rx="2" fill="#22C55E"/><rect x="8" y="10" width="14" height="7" rx="2" fill="#22C55E" opacity=".45"/></svg>';

async function api(method, path, body) {
  const res = await fetch('api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (res.status === 401 && state.token) logout();
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}

let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (isError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), 3200);
}
const fail = (err) => toast(err.message || String(err), true);

function openModal(html, onMount) {
  $('#modal-card').innerHTML = html;
  $('#modal').classList.remove('hidden');
  $$('[data-close]', $('#modal-card')).forEach((b) => b.addEventListener('click', closeModal));
  const first = $('#modal-card input, #modal-card select, #modal-card button.btn');
  if (first) first.focus();
  if (onMount) onMount($('#modal-card'));
}
function closeModal() { $('#modal').classList.add('hidden'); $('#modal-card').innerHTML = ''; }
const modalOpen = () => !$('#modal').classList.contains('hidden');
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modalOpen()) closeModal(); });

function confirmBox(title, text, okLabel = 'Confirm', danger = false) {
  return new Promise((resolve) => {
    openModal(`<h2>${esc(title)}</h2><p class="muted">${esc(text)}</p>
      <div class="row-btns" style="margin-top:18px"><button class="btn ${danger ? 'danger' : ''}" id="ok">${esc(okLabel)}</button><button class="btn ghost" id="no">Keep it</button></div>`, (root) => {
      $('#ok', root).onclick = () => { closeModal(); resolve(true); };
      $('#no', root).onclick = () => { closeModal(); resolve(false); };
    });
  });
}

const formData = (form) => Object.fromEntries(new FormData(form).entries());
function every(ms, fn) { state.timers.push(setInterval(fn, ms)); }
function busy(btn, on) { if (!btn) return; btn.disabled = on; if (on) { btn.dataset.label = btn.innerHTML; btn.innerHTML = 'Please wait…'; } else if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }

// ================================================================ auth + navigation
function setSession(token, user) { state.token = token; state.user = user; localStorage.setItem('cs_token', token); }
function logout() {
  state.token = null; state.user = null; state.active = null;
  localStorage.removeItem('cs_token');
  location.hash = '#/login';
}

function renderRail() {
  const rail = $('#rail');
  if (!state.user) { rail.className = 'hidden'; document.body.classList.add('no-rail'); rail.innerHTML = ''; return; }
  rail.className = ''; document.body.classList.remove('no-rail');
  const links = state.user.role === 'admin'
    ? [['#/admin', 'grid', 'Dashboard'], ['#/admin/stations', 'pin', 'Stations'], ['#/admin/users', 'users', 'Users'], ['#/admin/simulator', 'chip', 'Simulator']]
    : [['#/search', 'map', 'Find'], ['#/reservations', 'calendar', 'Bookings'], ['#/session', 'bolt', 'Charging'], ['#/history', 'history', 'History'], ['#/profile', 'user', 'Profile']];
  const here = location.hash.split('?')[0];
  rail.innerHTML = `<div class="logo" title="ChargeSpot">${LOGO}</div>
    ${links.map(([h, ic, t]) => `<a href="${h}" class="${here === h || (h === '#/search' && here.startsWith('#/station')) ? 'on' : ''}"><span class="ic">${icon(ic)}</span>${t}${h === '#/session' && state.active ? '<span class="dot" title="Charging now"></span>' : ''}</a>`).join('')}
    <div class="spacer"></div>
    <div class="me" title="${esc(state.user.name)}">${esc(state.user.name.trim()[0] || '?')}</div>
    <button class="navbtn" id="logout"><span class="ic">${icon('logout')}</span>Log out</button>`;
  $('#logout').onclick = logout;
}

// ================================================================ router
const routes = [
  [/^#\/login$/, pageLogin, null],
  [/^#\/register$/, pageRegister, null],
  [/^#\/search$/, pageMap, 'driver'],
  [/^#\/station\/(\d+)$/, pageMap, 'driver'],
  [/^#\/reservations$/, pageReservations, 'driver'],
  [/^#\/session$/, pageSession, 'driver'],
  [/^#\/history$/, pageHistory, 'driver'],
  [/^#\/profile$/, pageProfile, 'driver'],
  [/^#\/admin$/, pageDashboard, 'admin'],
  [/^#\/admin\/stations$/, pageAdminStations, 'admin'],
  [/^#\/admin\/users$/, pageAdminUsers, 'admin'],
  [/^#\/admin\/simulator$/, pageSimulator, 'admin'],
];

async function router() {
  const hash0 = location.hash || '#/';
  // Moving between the station list and a station keeps the same map (no reload).
  if (state.mapNav && /^#\/(search|station\/\d+)$/.test(hash0)) { closeModal(); state.mapNav(hash0); renderRail(); return; }
  state.timers.forEach(clearInterval); state.timers = [];
  if (state.map) { state.map.remove(); state.map = null; }
  state.mapNav = null;
  closeModal();
  if (state.token && !state.user) {
    try { state.user = (await api('GET', '/auth/me')).user; } catch { state.token = null; localStorage.removeItem('cs_token'); }
  }
  let hash = hash0;
  if (hash === '#/' || hash === '#') hash = !state.user ? '#/login' : state.user.role === 'admin' ? '#/admin' : '#/search';
  if (hash !== location.hash) { location.replace(hash); return; }
  for (const [re, page, role] of routes) {
    const m = hash.match(re);
    if (!m) continue;
    if (role && !state.user) { location.hash = '#/login'; return; }
    if (role && state.user.role !== role) { location.hash = '#/'; return; }
    if (!role && state.user) { location.hash = '#/'; return; }
    if (state.user && state.user.role === 'driver') { try { state.active = await api('GET', '/sessions/active'); } catch { state.active = null; } }
    renderRail();
    try { await page(...m.slice(1)); } catch (err) { view.innerHTML = `<div class="page"><div class="card">${esc(err.message)}</div></div>`; }
    if (state.user && state.user.role === 'driver') every(10000, refreshActive);
    return;
  }
  view.innerHTML = '<div class="page"><div class="card">Page not found. <a href="#/">Go home</a></div></div>';
}
async function refreshActive() {
  try {
    const was = !!state.active;
    state.active = await api('GET', '/sessions/active');
    if (was !== !!state.active) renderRail();
  } catch { /* ignore */ }
}
window.addEventListener('hashchange', router);

// ================================================================ pages: auth
function authShell(inner) {
  return `<div class="auth">
    <div class="art"><div class="brand">${LOGO.replace(/#0B3D2E/g, '#EEF4F0')} ChargeSpot</div>
      <div><div class="meter"><i></i><i></i><i></i><i></i></div><h2>Find a free charger before you leave.</h2>
      <p>See live charger status across Riyadh, book a time slot, and pay only for the energy you use.</p></div>
      <p class="small">CS 1350 Software Engineering 1 · IMSIU</p></div>
    <div class="form"><div class="box">${inner}</div></div></div>`;
}
function pageLogin() {
  view.innerHTML = authShell(`
    <h1>Log in</h1><p class="sub" style="margin-bottom:22px">Welcome back.</p>
    <form id="f"><label class="f">Email<input name="email" type="email" required autocomplete="username"></label>
      <label class="f">Password<input name="password" type="password" required autocomplete="current-password"></label>
      <button class="btn" style="width:100%;margin-top:4px" type="submit">Log in</button></form>
    <p class="small" style="margin-top:16px">New driver? <a href="#/register">Create an account</a></p>
    <div class="demo"><b>Try a demo account</b><br><button data-demo="driver@chargespot.sa|Driver@123">Driver</button><button data-demo="driver2@chargespot.sa|Driver@123">Second driver</button><button data-demo="admin@chargespot.sa|Admin@123">Admin</button></div>`);
  const submit = async (body, btn) => {
    busy(btn, true);
    try { const r = await api('POST', '/auth/login', body); setSession(r.token, r.user); location.hash = '#/'; } catch (err) { fail(err); busy(btn, false); }
  };
  $('#f').onsubmit = (e) => { e.preventDefault(); submit(formData(e.target), $('#f button')); };
  $$('[data-demo]').forEach((b) => (b.onclick = () => { const [email, password] = b.dataset.demo.split('|'); $('[name=email]').value = email; $('[name=password]').value = password; submit({ email, password }, b); }));
}
function pageRegister() {
  view.innerHTML = authShell(`
    <h1>Create a driver account</h1><p class="sub" style="margin-bottom:22px">It takes less than a minute.</p>
    <form id="f"><label class="f">Full name<input name="name" required minlength="2" autocomplete="name"></label>
      <label class="f">Email<input name="email" type="email" required autocomplete="email"></label>
      <label class="f">Phone (optional)<input name="phone" placeholder="+9665XXXXXXXX" autocomplete="tel"></label>
      <label class="f">Password<input name="password" type="password" required minlength="8" autocomplete="new-password"><span class="small">At least 8 characters, with letters and numbers.</span></label>
      <button class="btn" style="width:100%" type="submit">Create account</button></form>
    <p class="small" style="margin-top:16px">Already registered? <a href="#/login">Log in</a></p>`);
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#f button'); busy(btn, true);
    try { const r = await api('POST', '/auth/register', formData(e.target)); setSession(r.token, r.user); toast('Account created. Add your car to start booking.'); location.hash = '#/profile'; } catch (err) { fail(err); busy(btn, false); }
  };
}

// ================================================================ driver: map (search + station)
async function pageMap() {
  const f = { q: '', connector: '', available: false, max_price: '', radius_km: '' };
  const pos = { lat: 24.7136, lng: 46.6753 };
  const wide = () => window.innerWidth > 860;
  let stations = [];
  let markers = new Map();
  let selected = null; // station id
  let collapsed = false;
  let vehicles = null;

  view.innerHTML = `<div class="mappage">
    <div id="map"></div>
    <div class="fpanel">
      <div class="searchbox">${icon('search')}<input id="q" placeholder="Search a station or area" autocomplete="off" aria-label="Search stations"><button class="x hidden" id="clear" aria-label="Clear search">${icon('x')}</button></div>
      <div class="sheet" id="sheet"></div>
    </div>
    <div class="chips">
      <label class="chip" id="c-conn">${icon('bolt')}<span>Any connector</span><select id="conn" aria-label="Connector"><option value="">Any connector</option>${CONNECTORS.map((c) => `<option>${c}</option>`).join('')}</select></label>
      <button class="chip" id="c-av">Available now</button>
      <label class="chip" id="c-price"><span>Any price</span><select id="price" aria-label="Price"><option value="">Any price</option><option value="1">Up to 1.00 SAR/kWh</option><option value="1.25">Up to 1.25 SAR/kWh</option><option value="1.5">Up to 1.50 SAR/kWh</option></select></label>
      <label class="chip" id="c-dist"><span>Any distance</span><select id="dist" aria-label="Distance"><option value="">Any distance</option><option value="5">Within 5 km</option><option value="10">Within 10 km</option><option value="25">Within 25 km</option></select></label>
    </div>
    <div class="mapctl"><button id="locate" title="Show my location" aria-label="Show my location">${icon('locate')}</button>
      <div class="zoom"><button id="zin" aria-label="Zoom in">${icon('plus')}</button><button id="zout" aria-label="Zoom out">${icon('minus')}</button></div></div>
    <div id="live"></div>
  </div>`;

  // Map: drag to move; scroll, pinch, double-click or the +/- buttons to zoom.
  const map = L.map('map', { zoomControl: false, minZoom: 5, maxZoom: 19, zoomSnap: 0.5, wheelPxPerZoomLevel: 90 }).setView([pos.lat, pos.lng], 12);
  state.map = map;
  // OpenStreetMap tiles: free, no API key needed (attribution required).
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
  }).addTo(map);
  let meMarker = null;
  $('#zin').onclick = () => map.zoomIn();
  $('#zout').onclick = () => map.zoomOut();
  $('#locate').onclick = () => {
    if (!navigator.geolocation) return toast('Location is not available in this browser.', true);
    navigator.geolocation.getCurrentPosition((p) => {
      pos.lat = p.coords.latitude; pos.lng = p.coords.longitude;
      if (meMarker) meMarker.remove();
      meMarker = L.marker([pos.lat, pos.lng], { icon: L.divIcon({ className: '', html: '<div class="mepin"></div>', iconSize: [20, 20] }), keyboard: false }).addTo(map);
      map.flyTo([pos.lat, pos.lng], 13, { duration: .8 });
      load();
    }, () => toast('Could not get your location. Distances are from central Riyadh.', true), { timeout: 8000 });
  };

  const pinIcon = (s) => L.divIcon({
    className: '', iconSize: [40, 48], iconAnchor: [20, 46],
    html: `<div class="pin ${s.available_now ? '' : 'full'} ${selected === s.id ? 'sel' : ''}" data-pin="${s.id}"><div class="body"></div><div class="n">${s.available_now}</div></div>`,
  });
  function drawPins() {
    markers.forEach((m) => m.remove());
    markers = new Map();
    for (const s of stations) {
      const m = L.marker([s.lat, s.lng], { icon: pinIcon(s), title: s.name, riseOnHover: true, zIndexOffset: selected === s.id ? 1000 : 0 }).addTo(map);
      m.on('click', () => { location.hash = '#/station/' + s.id; });
      markers.set(s.id, m);
    }
  }
  const highlight = (id, on) => { const el = document.querySelector(`[data-pin="${id}"]`); if (el) el.classList.toggle('hl', on); };
  const fitAll = () => {
    if (!stations.length) return;
    map.fitBounds(L.latLngBounds(stations.map((s) => [s.lat, s.lng])), { paddingTopLeft: [wide() ? 430 : 30, wide() ? 80 : 300], paddingBottomRight: [70, 70], maxZoom: 14 });
  };

  // Filters
  const syncChips = () => {
    $('#c-conn').classList.toggle('on', !!f.connector); $('#c-conn span').textContent = f.connector || 'Any connector';
    $('#c-av').classList.toggle('on', f.available);
    $('#c-price').classList.toggle('on', !!f.max_price); $('#c-price span').textContent = f.max_price ? `Up to ${Number(f.max_price).toFixed(2)} SAR` : 'Any price';
    $('#c-dist').classList.toggle('on', !!f.radius_km); $('#c-dist span').textContent = f.radius_km ? `Within ${f.radius_km} km` : 'Any distance';
  };
  const refilter = () => { syncChips(); if (selected) location.hash = '#/search'; load(true); };
  $('#conn').onchange = (e) => { f.connector = e.target.value; refilter(); };
  $('#price').onchange = (e) => { f.max_price = e.target.value; refilter(); };
  $('#dist').onchange = (e) => { f.radius_km = e.target.value; refilter(); };
  $('#c-av').onclick = () => { f.available = !f.available; refilter(); };
  let qTimer;
  $('#q').oninput = (e) => {
    f.q = e.target.value; $('#clear').classList.toggle('hidden', !f.q);
    clearTimeout(qTimer); qTimer = setTimeout(refilter, 250);
  };
  $('#clear').onclick = () => { $('#q').value = ''; f.q = ''; $('#clear').classList.add('hidden'); refilter(); $('#q').focus(); };

  async function load(refit = false) {
    const params = new URLSearchParams({ lat: pos.lat, lng: pos.lng });
    if (f.q) params.set('q', f.q);
    if (f.connector) params.set('connector', f.connector);
    if (f.available) params.set('available', '1');
    if (f.max_price) params.set('max_price', f.max_price);
    if (f.radius_km) params.set('radius_km', f.radius_km);
    try { stations = await api('GET', '/stations?' + params); } catch (err) { return fail(err); }
    drawPins();
    if (!selected) renderList();
    if (refit && !selected) fitAll();
  }

  function renderList() {
    const sheet = $('#sheet');
    const filtered = f.q || f.connector || f.available || f.max_price || f.radius_km;
    if (!stations.length) {
      sheet.innerHTML = `<div class="empty">${cells(0, 3)}<h3>No stations match</h3><p class="muted small">Try another connector, a higher price or a longer distance.</p>${filtered ? '<button class="btn ghost sm" id="reset">Clear filters</button>' : ''}</div>`;
      const r = $('#reset'); if (r) r.onclick = resetFilters;
      return;
    }
    sheet.innerHTML = `<div class="shead"><div><h3>${filtered ? 'Matching stations' : 'Chargers near you'}</h3><p>${stations.length} station${stations.length > 1 ? 's' : ''} · nearest first</p></div><button class="toggle" id="tg">${collapsed ? 'Show list' : 'Hide list'}</button></div>
      <div class="scroll ${collapsed ? 'hidden' : ''}">${stations.map((s) => `
        <div class="res" data-id="${s.id}" tabindex="0" role="button" aria-label="${esc(s.name)}">
          <h3>${esc(s.name)}</h3><span class="km num">${s.distance_km} km</span>
          <span class="av ${s.available_now ? 'ok' : 'no'}">${cells(s.available_now, s.matching_chargers)}${s.available_now ? `${s.available_now} of ${s.matching_chargers} free` : 'All busy right now'}</span>
          <div class="meta">${esc(s.connectors.join(', '))} · up to ${s.max_power_kw} kW · from ${s.min_price.toFixed(2)} SAR/kWh</div>
        </div>`).join('')}</div>`;
    $('#tg').onclick = () => { collapsed = !collapsed; renderList(); };
    $$('.res', sheet).forEach((el) => {
      const id = Number(el.dataset.id);
      el.onclick = () => (location.hash = '#/station/' + id);
      el.onkeydown = (e) => { if (e.key === 'Enter') location.hash = '#/station/' + id; };
      el.onmouseenter = () => highlight(id, true);
      el.onmouseleave = () => highlight(id, false);
    });
  }
  function resetFilters() {
    Object.assign(f, { q: '', connector: '', available: false, max_price: '', radius_km: '' });
    $('#q').value = ''; $('#conn').value = ''; $('#price').value = ''; $('#dist').value = ''; $('#clear').classList.add('hidden');
    refilter();
  }

  async function renderStation(id, moveMap) {
    let s;
    try { s = await api('GET', '/stations/' + id); } catch (err) { fail(err); location.hash = '#/search'; return; }
    if (selected !== id) return; // the user moved on
    const free = s.chargers.filter((c) => c.status === 'Available').length;
    $('#sheet').innerHTML = `<div class="detail">
      <div class="top"><button class="back" id="back">${icon('back')} All stations</button>
        <h2>${esc(s.name)}</h2>
        <div style="font-weight:600;display:flex;align-items:center;color:${free ? 'var(--green-d)' : 'var(--red)'}">${cells(free, s.chargers.length)}${free ? `${free} of ${s.chargers.length} free now` : 'All chargers busy'}</div>
        <p class="muted small" style="margin:6px 0 0">${esc(s.address)} · Open ${esc(s.open_hours)}</p></div>
      <div class="acts"><a class="btn ghost sm" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}">${icon('route')} Directions</a></div>
      <div class="scroll">${s.chargers.map((c) => `
        <div class="charger"><div class="t"><b>${esc(c.label)}</b>${pill(c.status)}
          <div class="spec">${esc(c.connector_type)} · ${esc(c.current_type)} ${c.power_kw} kW · ${c.price_per_kwh.toFixed(2)} SAR/kWh</div>
          <div class="slots">${c.booked.length ? 'Booked ' + c.booked.slice(0, 3).map((b) => `${fmtDay(b.start_ts)} ${fmtTime(b.start_ts)}–${fmtTime(b.end_ts)}`).join(', ') : 'No bookings in the next 7 days'}</div></div>
          <button class="btn sm ${c.status === 'Out of Service' ? 'ghost' : 'go'}" data-reserve="${c.id}" ${c.status === 'Out of Service' ? 'disabled' : ''}>Reserve</button></div>`).join('')}</div></div>`;
    $('#back').onclick = () => (location.hash = '#/search');
    $$('[data-reserve]').forEach((b) => (b.onclick = async () => {
      if (!vehicles) vehicles = await api('GET', '/me/vehicles').catch(() => []);
      reserveModal(s, s.chargers.find((c) => c.id === Number(b.dataset.reserve)), vehicles);
    }));
    if (moveMap) {
      const target = L.latLng(s.lat, s.lng);
      const z = Math.max(map.getZoom(), 14);
      // keep the station visible to the right of the panel
      const px = map.project(target, z).subtract([wide() ? 200 : 0, wide() ? 0 : -120]);
      map.flyTo(map.unproject(px, z), z, { duration: .6 });
    }
  }

  function renderLive() {
    const a = state.active;
    $('#live').innerHTML = a ? `<a class="livebar" href="#/session"><div><div class="l">Charging now</div><div>${esc(a.station_name)} · ${esc(a.charger_label)}</div></div><b>${a.energy_kwh.toFixed(1)} kWh</b><b>${SAR(a.live_cost)}</b><span class="go">Open</span></a>` : '';
  }

  // Switch between the list and one station without reloading the map
  state.mapNav = (hash) => {
    const m = hash.match(/^#\/station\/(\d+)$/);
    const prev = selected;
    selected = m ? Number(m[1]) : null;
    for (const id of [prev, selected]) {
      const mk = markers.get(id); const st = stations.find((x) => x.id === id);
      if (mk && st) { mk.setIcon(pinIcon(st)); mk.setZIndexOffset(id === selected ? 1000 : 0); }
    }
    if (selected) renderStation(selected, true); else renderList();
  };

  syncChips();
  renderLive();
  await load();
  if (!/^#\/station\//.test(location.hash)) fitAll();
  state.mapNav(location.hash);
  every(10000, async () => {
    if (modalOpen()) return;
    await load();
    if (selected) renderStation(selected, false);
    renderLive();
  });
}

function reserveModal(station, charger, vehicles) {
  const ok = vehicles.filter((v) => v.connector_type === charger.connector_type);
  const now = Date.now();
  const round5 = (t) => Math.ceil(t / (5 * MIN)) * 5 * MIN;
  const quick = [['Now', now], ['In 15 min', round5(now + 15 * MIN)], ['In 30 min', round5(now + 30 * MIN)], ['In 1 hour', round5(now + 60 * MIN)], ['Pick a time', null]];
  let start = quick[0][1];
  let duration = 60;
  if (!vehicles.length) {
    openModal(`<h2>Add your car first</h2><p class="muted">We need your car's connector type to show the chargers that fit it.</p><div class="row-btns" style="margin-top:16px"><a class="btn" href="#/profile">Add a car</a><button class="btn ghost" data-close>Close</button></div>`);
    return;
  }
  openModal(`
    <h2>Reserve ${esc(charger.label)}</h2>
    <p class="muted small" style="margin-top:-6px">${esc(station.name)} · ${esc(charger.connector_type)} · ${charger.power_kw} kW · ${charger.price_per_kwh.toFixed(2)} SAR/kWh</p>
    ${ok.length ? '' : `<p style="color:var(--red)">None of your cars uses a ${esc(charger.connector_type)} connector. Choose another charger.</p>`}
    <form id="rf">
      <label class="f">Car<select name="vehicle_id" required>${vehicles.map((v) => `<option value="${v.id}" ${v.connector_type !== charger.connector_type ? 'disabled' : ''}>${esc(v.plate)} · ${esc(v.make_model)} (${esc(v.connector_type)})${v.connector_type !== charger.connector_type ? ' – does not fit' : ''}</option>`).join('')}</select></label>
      <div class="f">Start<div class="seg" id="startSeg" style="margin-top:6px">${quick.map(([l], i) => `<button type="button" data-i="${i}" class="${i === 0 ? 'on' : ''}">${l}</button>`).join('')}</div>
        <input type="datetime-local" id="custom" class="hidden" value="${toLocalInput(quick[0][1])}"></div>
      <div class="f">Duration<div class="seg" id="durSeg" style="margin-top:6px">${[30, 60, 90, 120, 180].map((m) => `<button type="button" data-m="${m}" class="${m === 60 ? 'on' : ''}">${m < 60 ? m + ' min' : m / 60 + ' h'}</button>`).join('')}</div></div>
      <div class="estimate" id="est"></div>
      <p class="muted small" style="margin-top:-6px">Check in within 15 minutes of the start time, or the booking is released for other drivers.</p>
      <div class="row-btns"><button type="submit" class="btn go" ${ok.length ? '' : 'disabled'}>Confirm booking</button><button type="button" class="btn ghost" data-close>Cancel</button></div>
    </form>`, (root) => {
    const sel = $('select[name=vehicle_id]', root);
    if (ok.length) sel.value = ok[0].id;
    const est = () => {
      const v = vehicles.find((x) => x.id === Number(sel.value));
      const kwh = Math.min(charger.power_kw * duration / 60, v ? v.battery_kwh : Infinity);
      $('#est', root).innerHTML = `<div><span class="muted">When</span><br><b>${start ? `${fmtDay(start)} ${fmtTime(start)}–${fmtTime(start + duration * MIN)}` : '—'}</b></div><div style="text-align:right"><span class="muted">Costs up to</span><br><b>${SAR(kwh * charger.price_per_kwh)}</b></div>`;
    };
    $$('#startSeg button', root).forEach((b) => (b.onclick = () => {
      $$('#startSeg button', root).forEach((x) => x.classList.remove('on')); b.classList.add('on');
      const t = quick[Number(b.dataset.i)][1];
      $('#custom', root).classList.toggle('hidden', t !== null);
      start = t ?? new Date($('#custom', root).value).getTime();
      est();
    }));
    $('#custom', root).oninput = (e) => { start = new Date(e.target.value).getTime(); est(); };
    $$('#durSeg button', root).forEach((b) => (b.onclick = () => { $$('#durSeg button', root).forEach((x) => x.classList.remove('on')); b.classList.add('on'); duration = Number(b.dataset.m); est(); }));
    sel.onchange = est;
    est();
    $('#rf', root).onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('button[type=submit]', root); busy(btn, true);
      try {
        const r = await api('POST', '/reservations', { charger_id: charger.id, vehicle_id: Number(sel.value), start_ts: start, end_ts: start + duration * MIN });
        openModal(`<div style="text-align:center"><span class="cells big"><i></i><i></i><i></i></span><h2 style="margin-top:14px">Booking confirmed</h2>
          <p class="muted">Use this reference to check in</p><p style="font-size:34px;font-weight:700;letter-spacing:1px;margin:4px 0 6px">${esc(r.ref)}</p>
          <p>${esc(r.station_name)} · Charger ${esc(r.charger_label)}<br><b>${fmtDay(r.start_ts)} ${fmtTime(r.start_ts)}–${fmtTime(r.end_ts)}</b></p>
          <div class="row-btns" style="justify-content:center;margin-top:16px"><a class="btn" href="#/reservations">My bookings</a><button class="btn ghost" data-close>Done</button></div></div>`);
      } catch (err) { fail(err); busy(btn, false); }
    };
  });
}

// ================================================================ driver: bookings
async function pageReservations() {
  let list = [];
  const draw = () => {
    const now = Date.now();
    const upcoming = list.filter((r) => ['Confirmed', 'CheckedIn'].includes(r.status)).sort((a, b) => a.start_ts - b.start_ts);
    const past = list.filter((r) => !['Confirmed', 'CheckedIn'].includes(r.status));
    const stateLine = (r) => {
      if (r.status === 'CheckedIn') return '<div class="state ready">Charging now</div>';
      const open = r.start_ts - 15 * MIN; const close = r.start_ts + 15 * MIN;
      if (now < open) return `<div class="state wait">Check-in opens in ${inMin(open - now)}</div>`;
      if (now <= close) return `<div class="state ready">Check in now · closes in ${inMin(close - now)}</div>`;
      return '<div class="state late">Check-in time has passed</div>';
    };
    view.innerHTML = `<div class="page">
      <div class="page-head"><div><h1>My bookings</h1><p class="sub">Check in when you reach the charger.</p></div><a class="btn ghost" href="#/search">${icon('map')} Find a charger</a></div>
      ${upcoming.length ? upcoming.map((r) => {
        const canIn = r.status === 'Confirmed' && now >= r.start_ts - 15 * MIN && now <= r.start_ts + 15 * MIN;
        return `<div class="card bk">
          <div><div class="small muted">Reference</div><div class="ref">${esc(r.ref)}<button class="copy" data-copy="${esc(r.ref)}">Copy</button></div></div>
          <div><div class="when">${fmtDay(r.start_ts)}, ${fmtTime(r.start_ts)}–${fmtTime(r.end_ts)}</div>
            <div class="muted small">${esc(r.station_name)} · Charger ${esc(r.charger_label)} · ${esc(r.connector_type)} · ${esc(r.plate)}</div>${stateLine(r)}</div>
          <div class="row-btns">${r.status === 'CheckedIn' ? '<a class="btn go" href="#/session">Open session</a>' : `
            <button class="btn ${canIn ? 'go' : 'ghost'}" data-in="${esc(r.ref)}" ${canIn ? '' : 'disabled'}>Check in</button>
            <button class="btn ghost sm" data-edit="${r.id}">Change</button><button class="btn danger sm" data-cancel="${r.id}">Cancel</button>`}</div></div>`;
      }).join('') : `<div class="card empty">${cells(0, 3)}<h3>No upcoming bookings</h3><p class="muted">Find a free charger on the map and reserve a time.</p><a class="btn" href="#/search">Find a charger</a></div>`}
      <form id="ci" class="card"><h2>Check in with a reference</h2><div class="row-btns"><input name="ref" placeholder="e.g. CS-AB12CD" required style="max-width:240px;margin:0;text-transform:uppercase"><button class="btn" type="submit">Start charging</button></div></form>
      ${past.length ? `<div class="card"><h2>Past bookings</h2><div class="tw"><table><tr><th>Reference</th><th>Station</th><th>Time</th><th>Status</th></tr>
        ${past.map((r) => `<tr><td class="num"><b>${esc(r.ref)}</b></td><td>${esc(r.station_name)}<div class="small muted">Charger ${esc(r.charger_label)}</div></td><td class="small">${fmt(r.start_ts)}</td><td>${pill(r.status)}</td></tr>`).join('')}</table></div></div>` : ''}
    </div>`;
    const checkIn = async (ref, btn) => {
      busy(btn, true);
      try { await api('POST', '/sessions/check-in', { ref }); toast('Checked in. Charging has started.'); location.hash = '#/session'; } catch (err) { fail(err); busy(btn, false); }
    };
    $('#ci').onsubmit = (e) => { e.preventDefault(); checkIn(formData(e.target).ref, $('#ci .btn')); };
    $$('[data-in]').forEach((b) => (b.onclick = () => checkIn(b.dataset.in, b)));
    $$('[data-copy]').forEach((b) => (b.onclick = () => { navigator.clipboard?.writeText(b.dataset.copy); toast('Reference copied.'); }));
    $$('[data-cancel]').forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox('Cancel this booking?', 'The charger will be free for other drivers.', 'Cancel booking', true))) return;
      try { await api('POST', `/reservations/${b.dataset.cancel}/cancel`); toast('Booking cancelled.'); load(); } catch (err) { fail(err); }
    }));
    $$('[data-edit]').forEach((b) => (b.onclick = () => {
      const r = list.find((x) => x.id === Number(b.dataset.edit));
      const mins = Math.round((r.end_ts - r.start_ts) / MIN);
      openModal(`<h2>Change ${esc(r.ref)}</h2><form id="mf">
        <label class="f">Start<input name="start" type="datetime-local" required value="${toLocalInput(r.start_ts)}"></label>
        <label class="f">Duration<select name="duration">${[30, 60, 90, 120, 180, 240].map((m) => `<option value="${m}" ${m === mins ? 'selected' : ''}>${m < 60 ? m + ' min' : m / 60 + ' h'}</option>`).join('')}</select></label>
        <div class="row-btns"><button class="btn" type="submit">Save changes</button><button type="button" class="btn ghost" data-close>Close</button></div></form>`, (root) => {
        $('#mf', root).onsubmit = async (e) => {
          e.preventDefault();
          const fd = formData(e.target); const s = new Date(fd.start).getTime();
          try { await api('PUT', '/reservations/' + r.id, { start_ts: s, end_ts: s + Number(fd.duration) * MIN }); closeModal(); toast('Booking updated.'); load(); } catch (err) { fail(err); }
        };
      });
    }));
  };
  const load = async () => { list = await api('GET', '/reservations'); draw(); };
  await load();
  every(30000, () => { if (!modalOpen() && !document.activeElement.matches('input')) load().catch(() => {}); });
}

// ================================================================ driver: charging
async function pageSession() {
  let last = state.active;
  const draw = (s) => {
    if (!s) {
      view.innerHTML = `<div class="page"><div class="page-head"><h1>Charging</h1></div>
        <div class="card empty">${cells(0, 4)}<h3>You are not charging right now</h3><p class="muted">Check in to a booking when you reach the charger.</p>
        <div class="row-btns" style="justify-content:center"><a class="btn" href="#/reservations">My bookings</a><a class="btn ghost" href="#/history">Past sessions</a></div></div></div>`;
      return;
    }
    const pct = Math.min(100, Math.round((s.energy_kwh / (s.battery_kwh || 75)) * 100));
    view.innerHTML = `<div class="page">
      <div class="page-head"><div><h1>Charging now</h1><p class="sub">${esc(s.station_name)} · Charger ${esc(s.charger_label)} · ${esc(s.plate)}</p></div></div>
      <div class="charge">
        <div class="card batt"><div class="shell"><div class="fill flow" style="width:${Math.max(pct, 2)}%"></div></div>
          <div class="big">+${s.energy_kwh.toFixed(2)} kWh</div><div class="muted">added to your ${esc(s.make_model)}, about ${pct}% of its ${s.battery_kwh} kWh battery</div></div>
        <div class="card"><h2>Session</h2>
          <div class="kv"><span>Cost so far</span><span style="font-size:22px">${SAR(s.live_cost)}</span></div>
          <div class="kv"><span>Price</span><span>${s.price_per_kwh.toFixed(2)} SAR/kWh</span></div>
          <div class="kv"><span>Time charging</span><span id="elapsed">${clock(Date.now() - s.started_at)}</span></div>
          <div class="kv"><span>Charger</span><span>${esc(s.connector_type)} · ${s.power_kw} kW</span></div>
          <div class="kv"><span>Booking</span><span>${esc(s.ref)}</span></div>
          <p class="muted small">The charger reports the energy as it flows. The session ends by itself when charging completes or you unplug, and your saved card is charged for the exact energy.</p>
          <button class="btn danger" id="stop">Stop charging</button></div>
      </div></div>`;
    $('#stop').onclick = async () => {
      if (!(await confirmBox('Stop charging now?', `You will pay ${SAR(s.live_cost)} for the energy delivered so far.`, 'Stop and pay', true))) return;
      try { const done = await api('POST', `/sessions/${s.id}/stop`); state.active = null; last = null; renderRail(); draw(null); showReceipt(done); } catch (err) { fail(err); }
    };
  };
  draw(last);
  every(1000, () => { const e = $('#elapsed'); if (e && last) e.textContent = clock(Date.now() - last.started_at); });
  every(3000, async () => {
    const s = await api('GET', '/sessions/active').catch(() => last);
    if (last && !s) { const done = await api('GET', '/sessions/' + last.id); state.active = null; renderRail(); draw(null); showReceipt(done); }
    else if (s && !modalOpen()) draw(s);
    last = s;
  });
}

function showReceipt(s) {
  const p = s.payment || {};
  const minutes = s.ended_at ? Math.max(1, Math.round((s.ended_at - s.started_at) / MIN)) : 0;
  const paid = p.status === 'Approved';
  openModal(`
    <h2>${paid ? 'Charging complete' : 'Payment needed'}</h2>
    <p class="muted" style="margin-top:-6px">${paid ? `Paid with ${esc(p.method_label || 'your card')}.` : 'Your card was not charged. Update it, then pay.'}</p>
    <div class="receipt">
      <div class="kv"><span>Receipt</span><span>${esc(p.receipt_no || '—')}</span></div>
      <div class="kv"><span>Station</span><span>${esc(s.station_name)} · ${esc(s.charger_label)}</span></div>
      <div class="kv"><span>Car</span><span>${esc(s.plate)}</span></div>
      <div class="kv"><span>When</span><span>${fmt(s.started_at)} · ${minutes} min</span></div>
      <div class="kv"><span>Energy</span><span>${s.energy_kwh.toFixed(3)} kWh × ${s.price_per_kwh.toFixed(2)} SAR</span></div>
      <div class="kv total"><span>Total</span><span>${SAR(s.cost)}</span></div>
      <div class="kv"><span>Payment</span><span>${pill(p.status || 'Pending')}</span></div>
    </div>
    <div class="row-btns" style="margin-top:16px">${!paid && p.status ? '<button class="btn go" id="paynow">Pay now</button><a class="btn ghost" href="#/profile">Update card</a>' : ''}<button class="btn ghost" data-close>Close</button></div>`, (root) => {
    const b = $('#paynow', root);
    if (b) b.onclick = async () => { busy(b, true); try { const r = await api('POST', `/sessions/${s.id}/pay`); toast('Payment approved.'); showReceipt(r); } catch (err) { fail(err); busy(b, false); } };
  });
}

// ================================================================ driver: history
async function pageHistory() {
  const list = await api('GET', '/sessions');
  const done = list.filter((s) => s.status === 'Completed');
  const paid = done.filter((s) => s.payment && s.payment.status === 'Approved').reduce((a, s) => a + s.cost, 0);
  const kwh = done.reduce((a, s) => a + s.energy_kwh, 0);
  view.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>History</h1><p class="sub">Your charging sessions and receipts.</p></div></div>
    <div class="stats"><div class="stat"><div class="v">${done.length}</div><div class="l">Sessions</div></div><div class="stat"><div class="v">${kwh.toFixed(1)} kWh</div><div class="l">Energy charged</div></div><div class="stat"><div class="v">${SAR(paid)}</div><div class="l">Paid</div></div></div>
    <div class="card">${list.length ? `<div class="tw"><table><tr><th>Date</th><th>Station</th><th>Energy</th><th>Cost</th><th>Payment</th><th></th></tr>
      ${list.map((s) => `<tr><td class="small">${fmt(s.started_at)}</td><td>${esc(s.station_name)}<div class="small muted">Charger ${esc(s.charger_label)} · ${esc(s.plate)}</div></td>
        <td class="num">${s.energy_kwh.toFixed(2)} kWh</td><td class="num">${s.status === 'Active' ? '<span class="muted">in progress</span>' : SAR(s.cost)}</td>
        <td>${s.payment ? pill(s.payment.status) : pill('Active')}</td>
        <td>${s.status === 'Completed' ? `<button class="btn ${s.payment && s.payment.status !== 'Approved' ? 'go' : 'ghost'} sm" data-r="${s.id}">${s.payment && s.payment.status !== 'Approved' ? 'Pay now' : 'Receipt'}</button>` : '<a class="btn go sm" href="#/session">Open</a>'}</td></tr>`).join('')}
    </table></div>` : `<div class="empty">${cells(0, 3)}<h3>No sessions yet</h3><p class="muted">Your receipts appear here after your first charge.</p></div>`}</div></div>`;
  $$('[data-r]').forEach((b) => (b.onclick = () => showReceipt(list.find((s) => s.id === Number(b.dataset.r)))));
}

// ================================================================ driver: profile
async function pageProfile() {
  const [vehicles, card] = await Promise.all([api('GET', '/me/vehicles'), api('GET', '/me/payment-method')]);
  const u = state.user;
  view.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>Profile</h1><p class="sub">${esc(u.email)}</p></div></div>
    <div class="card"><div class="page-head" style="margin-bottom:8px"><h2 style="margin:0">My cars</h2><button class="btn sm" id="addv">${icon('plus')} Add a car</button></div>
      ${vehicles.length ? `<div class="tw"><table><tr><th>Plate</th><th>Car</th><th>Connector</th><th>Battery</th><th></th></tr>
      ${vehicles.map((v) => `<tr><td class="num"><b>${esc(v.plate)}</b></td><td>${esc(v.make_model)}</td><td>${esc(v.connector_type)}</td><td class="num">${v.battery_kwh} kWh</td>
        <td><div class="row-btns" style="justify-content:flex-end"><button class="btn ghost sm" data-ev="${v.id}">Edit</button><button class="btn danger sm" data-dv="${v.id}">Delete</button></div></td></tr>`).join('')}</table></div>`
      : `<div class="empty">${icon('car')}<h3>No cars yet</h3><p class="muted">Add your car so we can show the chargers that fit its connector.</p></div>`}</div>
    <div class="cols">
      <div class="card"><h2>Payment card</h2>
        ${card ? `<div class="kv"><span>Saved card</span><span>${esc(card.brand)} •••• ${esc(card.last4)} · ${String(card.exp_month).padStart(2, '0')}/${String(card.exp_year).slice(-2)}</span></div>` : '<p class="muted">No saved card. Sessions are paid automatically once you add one.</p>'}
        <form id="cf" style="margin-top:12px"><label class="f">Card number<input name="card_number" inputmode="numeric" autocomplete="cc-number" placeholder="4242 4242 4242 4242" required></label>
          <div class="grid3"><label class="f">Month<input name="exp_month" type="number" min="1" max="12" placeholder="MM" required></label><label class="f">Year<input name="exp_year" type="number" min="2024" max="2100" placeholder="YYYY" required></label><label class="f">CVV<input name="cvv" inputmode="numeric" maxlength="4" autocomplete="cc-csc" required></label></div>
          <div class="row-btns"><button class="btn" type="submit">${card ? 'Replace card' : 'Save card'}</button>${card ? '<button type="button" class="btn danger" id="rmcard">Remove</button>' : ''}</div>
          <p class="muted small">Test gateway: we keep only a token and the last 4 digits. 4242 4242 4242 4242 is approved; 4000 0000 0000 0002 is declined.</p></form></div>
      <div><form id="pf" class="card"><h2>Personal details</h2>
          <label class="f">Full name<input name="name" value="${esc(u.name)}" required></label><label class="f">Phone<input name="phone" value="${esc(u.phone || '')}"></label>
          <button class="btn" type="submit">Save details</button></form>
        <form id="pw" class="card"><h2>Password</h2><label class="f">Current password<input name="current_password" type="password" required autocomplete="current-password"></label>
          <label class="f">New password<input name="new_password" type="password" minlength="8" required autocomplete="new-password"></label><button class="btn" type="submit">Change password</button></form></div>
    </div></div>`;
  $('#pf').onsubmit = async (e) => { e.preventDefault(); try { state.user = { ...state.user, ...(await api('PUT', '/me', formData(e.target))).user }; renderRail(); toast('Details saved.'); } catch (err) { fail(err); } };
  $('#pw').onsubmit = async (e) => { e.preventDefault(); try { await api('PUT', '/me/password', formData(e.target)); e.target.reset(); toast('Password changed.'); } catch (err) { fail(err); } };
  $('#cf').onsubmit = async (e) => {
    e.preventDefault(); const fd = formData(e.target);
    try { await api('PUT', '/me/payment-method', { ...fd, exp_month: Number(fd.exp_month), exp_year: Number(fd.exp_year) }); toast('Card saved.'); pageProfile(); } catch (err) { fail(err); }
  };
  if ($('#rmcard')) $('#rmcard').onclick = async () => { if (await confirmBox('Remove this card?', 'Future sessions will wait for payment until you add a card.', 'Remove card', true)) { try { await api('DELETE', '/me/payment-method'); pageProfile(); } catch (err) { fail(err); } } };
  const carForm = (v) => openModal(`<h2>${v ? 'Edit car' : 'Add a car'}</h2><form id="vf">
      <div class="grid2"><label class="f">Plate number<input name="plate" value="${esc(v?.plate || '')}" required placeholder="ABC 1234"></label><label class="f">Make and model<input name="make_model" value="${esc(v?.make_model || '')}" required placeholder="Lucid Air"></label></div>
      <div class="grid2"><label class="f">Connector<select name="connector_type">${CONNECTORS.map((c) => `<option ${v?.connector_type === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <label class="f">Battery (kWh)<input name="battery_kwh" type="number" step="0.1" min="5" max="250" value="${v?.battery_kwh ?? ''}" required></label></div>
      <div class="row-btns"><button class="btn" type="submit">Save car</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>`, (root) => {
    $('#vf', root).onsubmit = async (e) => {
      e.preventDefault(); const fd = formData(e.target); fd.battery_kwh = Number(fd.battery_kwh);
      try { await api(v ? 'PUT' : 'POST', '/me/vehicles' + (v ? '/' + v.id : ''), fd); closeModal(); toast('Car saved.'); pageProfile(); } catch (err) { fail(err); }
    };
  });
  $('#addv').onclick = () => carForm(null);
  $$('[data-ev]').forEach((b) => (b.onclick = () => carForm(vehicles.find((v) => v.id === Number(b.dataset.ev)))));
  $$('[data-dv]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox('Delete this car?', 'You can add it again later.', 'Delete car', true))) return;
    try { await api('DELETE', '/me/vehicles/' + b.dataset.dv); toast('Car deleted.'); pageProfile(); } catch (err) { fail(err); }
  }));
}

// ================================================================ admin
const STATUS_COLORS = { Available: 'var(--green)', Reserved: '#6B8CF0', Occupied: '#E7A13B', 'Out of Service': '#E2774A' };

async function pageDashboard() {
  const draw = (d) => {
    const st = d.chargers_by_status; const total = d.total_chargers || 1;
    view.innerHTML = `<div class="page">
      <div class="page-head"><div><h1>Dashboard</h1><p class="sub">Network overview · updated ${fmtTime(Date.now())}</p></div></div>
      <div class="stats">
        <div class="stat"><div class="v">${d.active_stations}/${d.total_stations}</div><div class="l">Active stations</div></div>
        <div class="stat"><div class="v">${d.sessions_today}</div><div class="l">Sessions today · ${d.active_sessions} charging now</div></div>
        <div class="stat"><div class="v">${SAR(d.revenue_today)}</div><div class="l">Revenue today</div></div>
        <div class="stat"><div class="v">${SAR(d.revenue_total)}</div><div class="l">Total revenue</div></div>
        <div class="stat"><div class="v">${d.energy_today_kwh} kWh</div><div class="l">Energy today</div></div>
        <div class="stat"><div class="v">${d.upcoming_reservations}</div><div class="l">Upcoming bookings</div></div>
      </div>
      <div class="cols">
        <div class="card"><h2>Chargers by status</h2><div class="stack">${Object.entries(st).map(([k, v]) => `<span style="width:${(v / total) * 100}%;background:${STATUS_COLORS[k]}" title="${k}: ${v}"></span>`).join('')}</div>
          <div class="legend">${Object.entries(st).map(([k, v]) => `<span>${pill(k)} <b>${v}</b></span>`).join('')}</div>
          <p class="muted small" style="margin:14px 0 0">${d.pending_payments} unpaid or declined payments · ${d.drivers} drivers</p></div>
        <div class="card"><h2>Needs attention</h2>${d.out_of_service.length ? `<table>${d.out_of_service.map((c) => `<tr><td>${esc(c.station_name)}</td><td><b>${esc(c.label)}</b></td><td class="small muted">since ${fmt(c.updated_at)}</td></tr>`).join('')}</table><a class="btn ghost sm" style="margin-top:10px" href="#/admin/stations">Manage chargers</a>` : '<p class="muted">All chargers are working.</p>'}</div>
      </div>
      <div class="card"><h2>Recent sessions</h2><div class="tw"><table><tr><th>Started</th><th>Driver</th><th>Station</th><th>Energy</th><th>Cost</th><th>Status</th></tr>
        ${d.recent_sessions.map((s) => `<tr><td class="small">${fmt(s.started_at)}</td><td>${esc(s.driver_name)}</td><td>${esc(s.station_name)} · ${esc(s.charger_label)}</td><td class="num">${s.energy_kwh.toFixed(2)} kWh</td>
          <td class="num">${s.status === 'Active' ? SAR(s.live_cost) + ' <span class="small muted">so far</span>' : SAR(s.cost)}</td><td>${s.status === 'Active' ? pill('Active') : pill(s.payment ? s.payment.status : 'Pending')}</td></tr>`).join('')}</table></div></div></div>`;
  };
  draw(await api('GET', '/admin/dashboard'));
  every(10000, async () => draw(await api('GET', '/admin/dashboard')));
}

async function pageAdminStations() {
  const stations = await api('GET', '/admin/stations');
  view.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>Stations</h1><p class="sub">${stations.length} stations · ${stations.reduce((a, s) => a + s.chargers.length, 0)} chargers</p></div><button class="btn" id="adds">${icon('plus')} Add station</button></div>
    ${stations.map((s) => `<div class="card">
      <div class="page-head" style="margin-bottom:10px"><div><h2 style="margin:0">${esc(s.name)}</h2><p class="muted small" style="margin:2px 0 0">${esc(s.address)} · ${esc(s.open_hours)}</p></div>
        <div class="row-btns"><button class="btn ghost sm" data-es="${s.id}">Edit</button><button class="btn ghost sm" data-ac="${s.id}">${icon('plus')} Charger</button><button class="btn danger sm" data-ds="${s.id}">Delete</button></div></div>
      ${s.chargers.length ? `<div class="tw"><table><tr><th>Charger</th><th>Connector</th><th>Power</th><th>Price</th><th>Status</th><th>Set status</th><th></th></tr>
      ${s.chargers.map((c) => `<tr><td><b>${esc(c.label)}</b></td><td>${esc(c.connector_type)} · ${esc(c.current_type)}</td><td class="num">${c.power_kw} kW</td><td class="num">${c.price_per_kwh.toFixed(2)} SAR</td><td>${pill(c.status)}</td>
        <td><select data-st="${c.id}" style="margin:0;max-width:170px" aria-label="Set status of ${esc(c.label)}"><option value="">Change…</option><option>Available</option><option>Out of Service</option></select></td>
        <td><div class="row-btns" style="justify-content:flex-end"><button class="btn ghost sm" data-ec="${c.id}">Edit</button><button class="btn danger sm" data-dc="${c.id}">Delete</button></div></td></tr>`).join('')}</table></div>` : '<p class="muted">No chargers yet.</p>'}
    </div>`).join('')}</div>`;
  const findC = (id) => stations.flatMap((s) => s.chargers).find((c) => c.id === id);
  const stationForm = (s) => openModal(`<h2>${s ? 'Edit station' : 'Add station'}</h2><form id="sf">
      <label class="f">Name<input name="name" value="${esc(s?.name || '')}" required></label><label class="f">Address<input name="address" value="${esc(s?.address || '')}" required></label>
      <div class="grid3"><label class="f">Latitude<input name="lat" type="number" step="any" value="${s?.lat ?? 24.7136}" required></label><label class="f">Longitude<input name="lng" type="number" step="any" value="${s?.lng ?? 46.6753}" required></label><label class="f">Opening hours<input name="open_hours" value="${esc(s?.open_hours || '24/7')}"></label></div>
      <div class="row-btns"><button class="btn" type="submit">Save station</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>`, (root) => {
    $('#sf', root).onsubmit = async (e) => {
      e.preventDefault(); const fd = formData(e.target); fd.lat = Number(fd.lat); fd.lng = Number(fd.lng);
      try { await api(s ? 'PUT' : 'POST', '/admin/stations' + (s ? '/' + s.id : ''), fd); closeModal(); toast('Station saved.'); pageAdminStations(); } catch (err) { fail(err); }
    };
  });
  const chargerForm = (stationId, c) => openModal(`<h2>${c ? 'Edit charger' : 'Add charger'}</h2><form id="chf">
      <div class="grid3"><label class="f">Label<input name="label" value="${esc(c?.label || '')}" required></label><label class="f">Connector<select name="connector_type">${CONNECTORS.map((x) => `<option ${c?.connector_type === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <label class="f">Current<select name="current_type"><option ${c?.current_type === 'AC' ? 'selected' : ''}>AC</option><option ${c?.current_type === 'DC' ? 'selected' : ''}>DC</option></select></label></div>
      <div class="grid2"><label class="f">Power (kW)<input name="power_kw" type="number" step="0.1" value="${c?.power_kw ?? ''}" required></label><label class="f">Price (SAR/kWh)<input name="price_per_kwh" type="number" step="0.01" value="${c?.price_per_kwh ?? ''}" required></label></div>
      <div class="row-btns"><button class="btn" type="submit">Save charger</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>`, (root) => {
    $('#chf', root).onsubmit = async (e) => {
      e.preventDefault(); const fd = formData(e.target); fd.power_kw = Number(fd.power_kw); fd.price_per_kwh = Number(fd.price_per_kwh);
      try { await api(c ? 'PUT' : 'POST', c ? '/admin/chargers/' + c.id : `/admin/stations/${stationId}/chargers`, fd); closeModal(); toast('Charger saved.'); pageAdminStations(); } catch (err) { fail(err); }
    };
  });
  $('#adds').onclick = () => stationForm(null);
  $$('[data-es]').forEach((b) => (b.onclick = () => stationForm(stations.find((s) => s.id === Number(b.dataset.es)))));
  $$('[data-ac]').forEach((b) => (b.onclick = () => chargerForm(Number(b.dataset.ac), null)));
  $$('[data-ec]').forEach((b) => (b.onclick = () => chargerForm(null, findC(Number(b.dataset.ec)))));
  $$('[data-ds]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox('Delete this station?', 'All its chargers are deleted too.', 'Delete station', true))) return;
    try { await api('DELETE', '/admin/stations/' + b.dataset.ds); toast('Station deleted.'); pageAdminStations(); } catch (err) { fail(err); }
  }));
  $$('[data-dc]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox('Delete this charger?', 'Drivers will no longer see it.', 'Delete charger', true))) return;
    try { await api('DELETE', '/admin/chargers/' + b.dataset.dc); toast('Charger deleted.'); pageAdminStations(); } catch (err) { fail(err); }
  }));
  $$('[data-st]').forEach((sel) => (sel.onchange = async () => {
    if (!sel.value) return;
    try { await api('PUT', `/admin/chargers/${sel.dataset.st}/status`, { status: sel.value }); toast('Status updated.'); pageAdminStations(); } catch (err) { fail(err); sel.value = ''; }
  }));
}

async function pageAdminUsers() {
  const users = await api('GET', '/admin/users');
  view.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>Users</h1><p class="sub">${users.length} accounts. Suspending a driver blocks login at once and cancels his upcoming bookings.</p></div></div>
    <div class="card"><div class="tw"><table><tr><th>Name</th><th>Email</th><th>Role</th><th>Cars</th><th>Bookings</th><th>Status</th><th></th></tr>
    ${users.map((u) => `<tr><td><b>${esc(u.name)}</b><div class="small muted">joined ${fmtDay(u.created_at)}</div></td><td>${esc(u.email)}</td><td>${u.role === 'admin' ? 'Admin' : 'Driver'}</td>
      <td class="num">${u.vehicles}</td><td class="num">${u.reservations}</td><td>${pill(u.status)}</td>
      <td>${u.id === state.user.id ? '<span class="small muted">you</span>' : `<div class="row-btns" style="justify-content:flex-end">
        ${u.status === 'active' ? `<button class="btn ghost sm" data-s="${u.id}" data-v="suspended">Suspend</button>` : `<button class="btn ghost sm" data-s="${u.id}" data-v="active">Reactivate</button>`}
        <button class="btn danger sm" data-d="${u.id}">Delete</button></div>`}</td></tr>`).join('')}</table></div></div></div>`;
  $$('[data-s]').forEach((b) => (b.onclick = async () => {
    try { await api('PUT', `/admin/users/${b.dataset.s}/status`, { status: b.dataset.v }); toast(b.dataset.v === 'active' ? 'Account reactivated.' : 'Account suspended.'); pageAdminUsers(); } catch (err) { fail(err); }
  }));
  $$('[data-d]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox('Delete this account?', 'Its cars, bookings and history are deleted too.', 'Delete account', true))) return;
    try { await api('DELETE', '/admin/users/' + b.dataset.d); toast('Account deleted.'); pageAdminUsers(); } catch (err) { fail(err); }
  }));
}

// The simulator plays the role of the charger sensors (IOT-01), which are simulated in this project.
async function pageSimulator() {
  let devices = await api('GET', '/admin/iot/devices');
  let auto = null;
  view.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>Charger simulator</h1><p class="sub">Sends the same messages a real charger sensor would send to the server.</p></div></div>
    <div class="cols">
      <div class="card"><h2>Charger</h2>
        <label class="f">Choose a charger<select id="dev">${devices.map((d) => `<option value="${d.id}">${esc(d.station_name)} · ${esc(d.label)}${d.active_session_id ? ' (charging)' : ''}</option>`).join('')}</select></label>
        <div id="devinfo"></div>
        <label class="f" style="margin-top:12px">Energy reading (total kWh for this session)<input id="kwh" type="number" step="0.1" min="0" value="5"></label>
        <div class="row-btns"><button class="btn ghost sm" data-ev="plugged_in">Plugged in</button><button class="btn sm" data-ev="charging">Send reading</button><button class="btn go sm" id="auto">Auto-charge</button><button class="btn sm" data-ev="charging_complete">Charging complete</button></div>
        <div class="row-btns" style="margin-top:8px"><button class="btn ghost sm" data-ev="unplugged">Unplugged</button><button class="btn danger sm" data-ev="fault">Report fault</button><button class="btn ghost sm" data-ev="online">Back online</button></div>
        <p class="muted small">Auto-charge sends a rising reading every 2 seconds. Readings count only when the charger has an active session.</p></div>
      <div class="card"><h2>Message log</h2><div class="tw" id="log"></div></div>
    </div></div>`;
  const current = () => devices.find((d) => d.id === Number($('#dev').value));
  const showInfo = () => {
    const d = current(); if (!d) return;
    $('#devinfo').innerHTML = `<div class="kv"><span>Status</span><span>${pill(d.status)}</span></div><div class="kv"><span>Session</span><span>${d.active_session_id ? `#${d.active_session_id} · ${Number(d.energy_kwh).toFixed(2)} kWh` : 'None'}</span></div><div class="kv"><span>Device key</span><span class="small">${esc(d.device_key)}</span></div>`;
  };
  const refresh = async () => {
    devices = await api('GET', '/admin/iot/devices');
    showInfo();
    const log = await api('GET', '/admin/iot/log');
    $('#log').innerHTML = log.length ? `<table><tr><th>Time</th><th>Charger</th><th>Event</th><th>Result</th></tr>${log.map((l) => `<tr><td class="small num">${fmtTime(l.created_at)}</td>
      <td class="small">${l.charger_label ? esc(l.station_name + ' · ' + l.charger_label) : '<span class="muted">unknown</span>'}</td><td class="small">${esc(l.event || '')}</td>
      <td class="small">${l.accepted ? '' : pill('Declined') + ' '}${esc(l.reason || '')}</td></tr>`).join('')}</table>` : '<p class="muted">No messages yet.</p>';
  };
  const send = async (event, extra = {}) => {
    const d = current();
    const res = await fetch('api/iot/messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ charger_id: d.id, device_key: d.device_key, event, ...extra }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    return data;
  };
  const stopAuto = () => { if (auto) { clearInterval(auto); auto = null; const b = $('#auto'); if (b) b.textContent = 'Auto-charge'; } };
  $$('[data-ev]').forEach((b) => (b.onclick = async () => {
    try {
      const ev = b.dataset.ev;
      if (ev !== 'charging') stopAuto();
      const r = await send(ev, ev === 'charging' || ev === 'charging_complete' ? { energy_kwh: Number($('#kwh').value) } : {});
      toast(r.effect); await refresh();
    } catch (err) { fail(err); }
  }));
  $('#auto').onclick = () => {
    if (auto) return stopAuto();
    $('#auto').textContent = 'Stop auto';
    auto = setInterval(async () => {
      const k = $('#kwh'); if (!k) return stopAuto();
      k.value = (Number(k.value) + 1.5).toFixed(1);
      try { await send('charging', { energy_kwh: Number(k.value) }); refresh(); } catch (err) { fail(err); stopAuto(); }
    }, 2000);
    state.timers.push(auto);
  };
  $('#dev').onchange = showInfo;
  const busyDev = devices.find((d) => d.active_session_id);
  if (busyDev) $('#dev').value = busyDev.id;
  await refresh();
  every(5000, () => refresh().catch(() => {}));
}

router();
