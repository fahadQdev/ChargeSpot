/* ChargeSpot web client (presentation layer).
   One responsive web app with two areas: the driver app and the admin dashboard.
   It talks to the server only through the REST API under /api. */
'use strict';

// ---------------------------------------------------------------- helpers
const $ = (sel, root = document) => root.querySelector(sel);
const view = $('#view');
const state = { user: null, token: localStorage.getItem('cs_token') || null, timers: [], map: null };
const CONNECTORS = ['Type 2', 'CCS2', 'CHAdeMO', 'GB/T'];
const SAR = (n) => `${Number(n || 0).toFixed(2)} SAR`;

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const fmt = (ts) => new Date(ts).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const fmtTime = (ts) => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const badge = (s) => `<span class="badge b-${esc(String(s).split(' ')[0])}">${esc(s === 'CheckedIn' ? 'Checked In' : s)}</span>`;
function toLocalInput(ts) {
  const d = new Date(ts - new Date(ts).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}
const fromLocalInput = (v) => new Date(v).getTime();

async function api(method, path, body) {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (res.status === 401 && state.token) { logout(); }
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}

let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (isError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), 3500);
}
const fail = (err) => toast(err.message || String(err), true);

function openModal(html, onMount) {
  $('#modal-card').innerHTML = html;
  $('#modal').classList.remove('hidden');
  $('#modal-card').querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModal));
  if (onMount) onMount($('#modal-card'));
}
function closeModal() { $('#modal').classList.add('hidden'); $('#modal-card').innerHTML = ''; }
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

const formData = (form) => Object.fromEntries(new FormData(form).entries());
function every(ms, fn) { state.timers.push(setInterval(fn, ms)); }

// ---------------------------------------------------------------- auth + layout
function setSession(token, user) {
  state.token = token; state.user = user;
  localStorage.setItem('cs_token', token);
}
function logout() {
  state.token = null; state.user = null;
  localStorage.removeItem('cs_token');
  location.hash = '#/login';
}

function renderChrome() {
  const nav = $('#nav');
  const box = $('#userbox');
  if (!state.user) { nav.innerHTML = ''; box.innerHTML = ''; return; }
  const links = state.user.role === 'admin'
    ? [['#/admin', 'Dashboard'], ['#/admin/stations', 'Stations'], ['#/admin/users', 'Users'], ['#/admin/simulator', 'IoT Simulator']]
    : [['#/search', 'Find a charger'], ['#/reservations', 'My bookings'], ['#/session', 'Charging'], ['#/history', 'History'], ['#/profile', 'Profile']];
  const here = location.hash.split('?')[0];
  nav.innerHTML = links.map(([h, t]) => `<a href="${h}" class="${here === h ? 'active' : ''}">${t}</a>`).join('');
  box.innerHTML = `<span>${esc(state.user.name)} · ${state.user.role === 'admin' ? 'Admin' : 'Driver'}</span><button class="link" id="logout">Log out</button>`;
  $('#logout').onclick = logout;
}

// ---------------------------------------------------------------- router
const routes = [
  [/^#\/login$/, pageLogin, null],
  [/^#\/register$/, pageRegister, null],
  [/^#\/search$/, pageSearch, 'driver'],
  [/^#\/station\/(\d+)$/, pageStation, 'driver'],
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
  state.timers.forEach(clearInterval); state.timers = [];
  if (state.map) { state.map.remove(); state.map = null; }
  closeModal();
  if (state.token && !state.user) {
    try { state.user = (await api('GET', '/auth/me')).user; } catch { state.token = null; localStorage.removeItem('cs_token'); }
  }
  let hash = location.hash || '#/';
  if (hash === '#/' || hash === '#') hash = !state.user ? '#/login' : state.user.role === 'admin' ? '#/admin' : '#/search';
  if (hash !== location.hash) { location.replace(hash); return; }
  for (const [re, page, role] of routes) {
    const m = hash.match(re);
    if (!m) continue;
    if (role && !state.user) { location.hash = '#/login'; return; }
    if (role && state.user.role !== role) { location.hash = '#/'; return; }
    if (!role && state.user) { location.hash = '#/'; return; }
    renderChrome();
    view.innerHTML = '<p class="muted center">Loading…</p>';
    try { await page(...m.slice(1)); } catch (err) { view.innerHTML = `<div class="card">${esc(err.message)}</div>`; }
    return;
  }
  view.innerHTML = '<div class="card">Page not found. <a href="#/">Go home</a></div>';
}
window.addEventListener('hashchange', router);

// ---------------------------------------------------------------- pages: auth
function pageLogin() {
  view.innerHTML = `
  <div class="auth-wrap card">
    <h1>Log in</h1>
    <p class="muted">Find, book and pay for EV charging in one place.</p>
    <form id="f">
      <label>Email<input name="email" type="email" required autocomplete="username"></label>
      <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
      <button type="submit">Log in</button>
    </form>
    <p class="small">New driver? <a href="#/register">Create an account</a></p>
    <div class="demo"><b>Demo accounts</b><br>Driver: driver@chargespot.sa / Driver@123<br>Admin: admin@chargespot.sa / Admin@123</div>
  </div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('POST', '/auth/login', formData(e.target));
      setSession(r.token, r.user);
      location.hash = '#/';
    } catch (err) { fail(err); }
  };
}

function pageRegister() {
  view.innerHTML = `
  <div class="auth-wrap card">
    <h1>Create a driver account</h1>
    <form id="f">
      <label>Full name<input name="name" required minlength="2"></label>
      <label>Email<input name="email" type="email" required></label>
      <label>Phone (optional)<input name="phone" placeholder="+9665XXXXXXXX"></label>
      <label>Password (8+ characters, letters and numbers)<input name="password" type="password" required minlength="8"></label>
      <button type="submit">Create account</button>
    </form>
    <p class="small">Already registered? <a href="#/login">Log in</a></p>
  </div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('POST', '/auth/register', formData(e.target));
      setSession(r.token, r.user);
      toast('Welcome! Add your vehicle to start booking.');
      location.hash = '#/profile';
    } catch (err) { fail(err); }
  };
}

// ---------------------------------------------------------------- pages: driver
async function pageSearch() {
  view.innerHTML = `
  <div class="page-head"><div><h1>Find a charger</h1><p class="muted">Stations near you, with live charger status.</p></div></div>
  <form id="filters" class="card">
    <div class="row">
      <label>Search<input name="q" placeholder="Station or area"></label>
      <label>Connector<select name="connector"><option value="">Any</option>${CONNECTORS.map((c) => `<option>${c}</option>`).join('')}</select></label>
      <label>Max price (SAR/kWh)<input name="max_price" type="number" step="0.05" min="0"></label>
      <label>Within (km)<select name="radius_km"><option value="">Any distance</option><option>5</option><option>10</option><option>25</option><option>50</option></select></label>
      <label class="check"><input type="checkbox" name="available" value="1"> Available now</label>
    </div>
    <div class="btn-row"><button type="submit">Search</button><button type="button" class="secondary" id="locate">Use my location</button><span class="muted small" id="locnote">Showing distances from central Riyadh.</span></div>
  </form>
  <div class="search-layout"><div id="map"></div><div class="station-list" id="list"></div></div>`;

  const pos = { lat: 24.7136, lng: 46.6753 };
  if (!window.L) { $('#map').innerHTML = '<p class="muted center" style="padding:2rem">The map needs an internet connection. The station list still works.</p>'; }
  state.map = window.L ? L.map('map') : null;
  if (state.map) state.map.setView([pos.lat, pos.lng], 11);
  if (state.map) L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(state.map);
  const layer = state.map ? L.layerGroup().addTo(state.map) : { clearLayers() {}, addLayer() {} };
  let me = null;

  async function load() {
    const f = formData($('#filters'));
    const params = new URLSearchParams({ lat: pos.lat, lng: pos.lng });
    for (const [k, v] of Object.entries(f)) if (v) params.set(k, v);
    const list = await api('GET', '/stations?' + params);
    layer.clearLayers();
    $('#list').innerHTML = list.length ? list.map((s) => `
      <div class="station-item" data-id="${s.id}">
        <div class="top"><b>${esc(s.name)}</b><span class="muted small">${s.distance_km} km</span></div>
        <div class="muted small">${esc(s.address)} · ${esc(s.open_hours)}</div>
        <div class="chips">
          <span class="chip">${s.available_now} of ${s.matching_chargers} available</span>
          <span class="chip">from ${s.min_price.toFixed(2)} SAR/kWh</span>
          <span class="chip">up to ${s.max_power_kw} kW</span>
          ${s.connectors.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}
        </div>
      </div>`).join('') : '<div class="card muted">No stations match these filters.</div>';
    for (const s of list) {
      const color = s.available_now > 0 ? '#0f9f6e' : '#c0392b';
      if (!state.map) continue;
      L.circleMarker([s.lat, s.lng], { radius: 10, color, fillColor: color, fillOpacity: 0.85 })
        .bindPopup(`<b>${esc(s.name)}</b><br>${s.available_now} available · from ${s.min_price.toFixed(2)} SAR/kWh<br><a href="#/station/${s.id}">Open station</a>`)
        .addTo(layer);
    }
    $('#list').querySelectorAll('.station-item').forEach((el) => (el.onclick = () => (location.hash = '#/station/' + el.dataset.id)));
  }
  $('#filters').onsubmit = (e) => { e.preventDefault(); load().catch(fail); };
  $('#locate').onclick = () => {
    if (!navigator.geolocation) return toast('Location is not available in this browser.', true);
    navigator.geolocation.getCurrentPosition((p) => {
      pos.lat = p.coords.latitude; pos.lng = p.coords.longitude;
      if (me) me.remove();
      if (state.map) me = L.marker([pos.lat, pos.lng]).addTo(state.map).bindPopup('You are here');
      if (state.map) state.map.setView([pos.lat, pos.lng], 12);
      $('#locnote').textContent = 'Showing distances from your location.';
      load().catch(fail);
    }, () => toast('Could not get your location. Showing distances from central Riyadh.', true));
  };
  await load();
  every(15000, () => load().catch(() => {}));
}

async function pageStation(id) {
  const [s, vehicles] = await Promise.all([api('GET', '/stations/' + id), api('GET', '/me/vehicles')]);
  const render = (st) => {
    view.innerHTML = `
    <div class="page-head"><div><a href="#/search" class="small">← Back to search</a><h1>${esc(st.name)}</h1>
      <p class="muted">${esc(st.address)} · Open ${esc(st.open_hours)}</p></div>
      <span class="muted small">Live status, updated ${fmtTime(Date.now())}</span></div>
    <div class="card"><h2>Chargers</h2>${st.chargers.map((c) => `
      <div class="charger">
        <div><b>${esc(c.label)}</b> ${badge(c.status)}<div class="muted small">${esc(c.connector_type)} · ${esc(c.current_type)} · ${c.power_kw} kW · ${c.price_per_kwh.toFixed(2)} SAR/kWh</div>
          <div class="slots">${c.booked.length ? 'Booked: ' + c.booked.map((b) => `${fmt(b.start_ts)}–${fmtTime(b.end_ts)}`).join(', ') : 'No bookings in the next 7 days'}</div></div>
        <button data-reserve="${c.id}" ${c.status === 'Out of Service' ? 'disabled' : ''}>Reserve</button>
      </div>`).join('')}</div>`;
    view.querySelectorAll('[data-reserve]').forEach((b) => (b.onclick = () => reserveModal(st.chargers.find((c) => c.id === Number(b.dataset.reserve)), vehicles)));
  };
  render(s);
  every(10000, async () => { if ($('#modal').classList.contains('hidden')) render(await api('GET', '/stations/' + id)); });
}

function reserveModal(charger, vehicles) {
  const ok = vehicles.filter((v) => v.connector_type === charger.connector_type);
  const start = Math.ceil((Date.now() + 5 * 60000) / (5 * 60000)) * 5 * 60000;
  openModal(`
    <h2>Reserve ${esc(charger.label)}</h2>
    <p class="muted small">${esc(charger.connector_type)} · ${charger.power_kw} kW · ${charger.price_per_kwh.toFixed(2)} SAR/kWh. Check in within 15 minutes of the start time, or the booking is released.</p>
    ${vehicles.length ? '' : '<p>You have no saved vehicles. <a href="#/profile">Add a vehicle</a> first.</p>'}
    ${vehicles.length && !ok.length ? `<p class="small">None of your vehicles uses a ${esc(charger.connector_type)} connector.</p>` : ''}
    <form id="rf">
      <label>Vehicle<select name="vehicle_id" required>${vehicles.map((v) => `<option value="${v.id}" ${v.connector_type !== charger.connector_type ? 'data-mismatch="1"' : ''}>${esc(v.plate)} – ${esc(v.make_model)} (${esc(v.connector_type)})</option>`).join('')}</select></label>
      <div class="row">
        <label>Start<input name="start" type="datetime-local" required value="${toLocalInput(start)}"></label>
        <label>Duration<select name="duration">${[30, 60, 90, 120, 180, 240].map((m) => `<option value="${m}" ${m === 60 ? 'selected' : ''}>${m < 60 ? m + ' min' : m / 60 + (m === 60 ? ' hour' : ' hours')}</option>`).join('')}</select></label>
      </div>
      <div class="btn-row"><button type="submit" ${vehicles.length ? '' : 'disabled'}>Confirm booking</button><button type="button" class="secondary" data-close>Cancel</button></div>
    </form>`, (root) => {
    const sel = $('select[name=vehicle_id]', root);
    if (ok.length) sel.value = ok[0].id;
    $('#rf', root).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      const startTs = fromLocalInput(f.start);
      try {
        const r = await api('POST', '/reservations', { charger_id: charger.id, vehicle_id: Number(f.vehicle_id), start_ts: startTs, end_ts: startTs + Number(f.duration) * 60000 });
        openModal(`<h2>Booking confirmed</h2>
          <p>Your reference number is</p><p style="font-size:1.8rem;font-weight:700;letter-spacing:.05em">${esc(r.ref)}</p>
          <p class="muted">${esc(r.station_name)} · Charger ${esc(r.charger_label)}<br>${fmt(r.start_ts)} – ${fmtTime(r.end_ts)}</p>
          <div class="btn-row"><a class="btn" href="#/reservations">View my bookings</a><button class="secondary" data-close>Close</button></div>`);
      } catch (err) { fail(err); }
    };
  });
}

async function pageReservations() {
  const list = await api('GET', '/reservations');
  const upcoming = list.filter((r) => ['Confirmed', 'CheckedIn'].includes(r.status));
  const past = list.filter((r) => !['Confirmed', 'CheckedIn'].includes(r.status));
  const row = (r, actions) => `<tr>
    <td><b>${esc(r.ref)}</b></td><td>${esc(r.station_name)}<div class="muted small">Charger ${esc(r.charger_label)} · ${esc(r.connector_type)}</div></td>
    <td>${fmt(r.start_ts)} – ${fmtTime(r.end_ts)}</td><td>${esc(r.plate)}</td><td>${badge(r.status)}</td>
    <td>${actions ? `<div class="btn-row">${r.status === 'Confirmed' ? `<button data-in="${esc(r.ref)}">Check in</button><button class="secondary" data-edit="${r.id}">Modify</button><button class="danger" data-cancel="${r.id}">Cancel</button>` : '<a href="#/session">View session</a>'}</div>` : ''}</td></tr>`;
  view.innerHTML = `
  <div class="page-head"><div><h1>My bookings</h1><p class="muted">Check in when you arrive at the charger.</p></div></div>
  <form id="ci" class="card"><h2>Check in at the charger</h2><div class="btn-row"><input name="ref" placeholder="Booking reference, e.g. CS-AB12CD" required style="max-width:280px;margin:0"><button type="submit">Start charging</button></div>
    <p class="muted small">Enter the reference from your confirmation. Check-in opens 15 minutes before the start time and closes 15 minutes after it.</p></form>
  <div class="card"><h2>Upcoming</h2>${upcoming.length ? `<div class="table-wrap"><table><tr><th>Ref</th><th>Station</th><th>Time</th><th>Vehicle</th><th>Status</th><th></th></tr>${upcoming.map((r) => row(r, true)).join('')}</table></div>` : '<p class="muted">No upcoming bookings. <a href="#/search">Find a charger</a></p>'}</div>
  <div class="card"><h2>Past bookings</h2>${past.length ? `<div class="table-wrap"><table><tr><th>Ref</th><th>Station</th><th>Time</th><th>Vehicle</th><th>Status</th><th></th></tr>${past.map((r) => row(r, false)).join('')}</table></div>` : '<p class="muted">Nothing yet.</p>'}</div>`;

  const checkIn = async (ref) => {
    try { await api('POST', '/sessions/check-in', { ref }); toast('Checked in. Charging session started.'); location.hash = '#/session'; } catch (err) { fail(err); }
  };
  $('#ci').onsubmit = (e) => { e.preventDefault(); checkIn(formData(e.target).ref); };
  view.querySelectorAll('[data-in]').forEach((b) => (b.onclick = () => checkIn(b.dataset.in)));
  view.querySelectorAll('[data-cancel]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Cancel this booking?')) return;
    try { await api('POST', `/reservations/${b.dataset.cancel}/cancel`); toast('Booking cancelled.'); pageReservations(); } catch (err) { fail(err); }
  }));
  view.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => {
    const r = list.find((x) => x.id === Number(b.dataset.edit));
    const mins = Math.round((r.end_ts - r.start_ts) / 60000);
    openModal(`<h2>Modify ${esc(r.ref)}</h2><form id="mf"><div class="row">
        <label>Start<input name="start" type="datetime-local" required value="${toLocalInput(r.start_ts)}"></label>
        <label>Duration (minutes)<input name="duration" type="number" min="15" max="240" step="15" value="${mins}" required></label></div>
        <div class="btn-row"><button type="submit">Save changes</button><button type="button" class="secondary" data-close>Close</button></div></form>`, (root) => {
      $('#mf', root).onsubmit = async (e) => {
        e.preventDefault();
        const f = formData(e.target);
        const s = fromLocalInput(f.start);
        try { await api('PUT', '/reservations/' + r.id, { start_ts: s, end_ts: s + Number(f.duration) * 60000 }); closeModal(); toast('Booking updated.'); pageReservations(); } catch (err) { fail(err); }
      };
    });
  }));
}

async function pageSession() {
  const render = (s) => {
    if (!s) {
      view.innerHTML = `<div class="page-head"><h1>Charging</h1></div><div class="card center"><p class="muted">You have no active charging session.</p>
        <div class="btn-row" style="justify-content:center"><a class="btn" href="#/reservations">Check in to a booking</a><a class="btn" href="#/history" style="background:#fff;color:var(--brand-dark)">See past sessions</a></div></div>`;
      return;
    }
    const mins = Math.max(0, Math.round((Date.now() - s.started_at) / 60000));
    view.innerHTML = `
    <div class="page-head"><div><h1>Charging now</h1><p class="muted">${esc(s.station_name)} · Charger ${esc(s.charger_label)} · ${esc(s.plate)}</p></div></div>
    <div class="grid two">
      <div class="card live"><div class="muted"><span class="pulse"></span>Energy delivered</div><div class="big">${s.energy_kwh.toFixed(2)} kWh</div>
        <div class="muted">Running cost</div><div class="big" style="font-size:2rem">${SAR(s.live_cost)}</div>
        <p class="muted small">${s.price_per_kwh.toFixed(2)} SAR/kWh · started ${fmtTime(s.started_at)} (${mins} min ago)</p></div>
      <div class="card"><h2>Session details</h2>
        <p>Booking <b>${esc(s.ref)}</b><br>${esc(s.connector_type)} · ${s.power_kw} kW</p>
        <p class="muted small">The charger sends energy readings automatically. The session ends by itself when charging is complete or the cable is unplugged, and your saved card is charged for the exact energy delivered.</p>
        <button class="danger" id="stop">Stop charging now</button></div>
    </div>`;
    $('#stop').onclick = async () => {
      if (!confirm('Stop charging and pay for the energy delivered so far?')) return;
      try { const done = await api('POST', `/sessions/${s.id}/stop`); showReceipt(done); pageSession(); } catch (err) { fail(err); }
    };
  };
  let last = await api('GET', '/sessions/active');
  render(last);
  every(3000, async () => {
    const s = await api('GET', '/sessions/active');
    if (last && !s) { // the sensor ended the session: show the receipt
      const done = await api('GET', '/sessions/' + last.id);
      showReceipt(done);
    }
    last = s;
    if ($('#modal').classList.contains('hidden') || s) render(s);
  });
}

function showReceipt(s) {
  const p = s.payment || {};
  const minutes = s.ended_at ? Math.round((s.ended_at - s.started_at) / 60000) : 0;
  openModal(`
    <h2>${p.status === 'Approved' ? 'Receipt' : 'Payment needed'}</h2>
    <div class="receipt">
      <div class="line"><span>Receipt no.</span><span>${esc(p.receipt_no || '—')}</span></div>
      <div class="line"><span>Booking</span><span>${esc(s.ref)}</span></div>
      <div class="line"><span>Station</span><span>${esc(s.station_name)} / ${esc(s.charger_label)}</span></div>
      <div class="line"><span>Vehicle</span><span>${esc(s.plate)}</span></div>
      <div class="line"><span>Time</span><span>${fmt(s.started_at)} · ${minutes} min</span></div>
      <div class="line"><span>Energy</span><span>${s.energy_kwh.toFixed(3)} kWh</span></div>
      <div class="line"><span>Price</span><span>${s.price_per_kwh.toFixed(2)} SAR/kWh</span></div>
      <div class="line"><b>Total</b><b>${SAR(s.cost)}</b></div>
      <div class="line"><span>Payment</span><span>${badge(p.status || 'Pending')} ${esc(p.method_label || '')}</span></div>
    </div>
    ${p.status && p.status !== 'Approved' ? `<p class="small">The payment was not completed. Update your card in <a href="#/profile">Profile</a>, then press Pay now.</p>` : ''}
    <div class="btn-row" style="margin-top:1rem">${p.status && p.status !== 'Approved' ? `<button id="paynow">Pay now</button>` : ''}<button class="secondary" data-close>Close</button></div>`, (root) => {
    const b = $('#paynow', root);
    if (b) b.onclick = async () => { try { const r = await api('POST', `/sessions/${s.id}/pay`); toast('Payment approved.'); showReceipt(r); } catch (err) { fail(err); } };
  });
}

async function pageHistory() {
  const list = await api('GET', '/sessions');
  const total = list.filter((s) => s.payment && s.payment.status === 'Approved').reduce((a, s) => a + s.cost, 0);
  view.innerHTML = `
  <div class="page-head"><div><h1>Charging history</h1><p class="muted">${list.length} sessions · ${SAR(total)} paid</p></div></div>
  <div class="card">${list.length ? `<div class="table-wrap"><table><tr><th>Date</th><th>Station</th><th>Energy</th><th>Cost</th><th>Payment</th><th></th></tr>
    ${list.map((s) => `<tr><td>${fmt(s.started_at)}</td><td>${esc(s.station_name)}<div class="muted small">Charger ${esc(s.charger_label)} · ${esc(s.plate)}</div></td>
      <td>${s.energy_kwh.toFixed(2)} kWh</td><td>${s.status === 'Active' ? '<span class="muted">in progress</span>' : SAR(s.cost)}</td>
      <td>${s.payment ? badge(s.payment.status) : badge('Active')}</td>
      <td>${s.status === 'Completed' ? `<button class="secondary" data-r="${s.id}">${s.payment && s.payment.status !== 'Approved' ? 'Pay now' : 'Receipt'}</button>` : '<a href="#/session">Open</a>'}</td></tr>`).join('')}
  </table></div>` : '<p class="muted">No charging sessions yet.</p>'}</div>`;
  view.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => showReceipt(list.find((s) => s.id === Number(b.dataset.r)))));
}

async function pageProfile() {
  const [vehicles, card] = await Promise.all([api('GET', '/me/vehicles'), api('GET', '/me/payment-method')]);
  const u = state.user;
  view.innerHTML = `
  <div class="page-head"><div><h1>Profile</h1><p class="muted">${esc(u.email)}</p></div></div>
  <div class="grid two">
    <div>
      <form id="pf" class="card"><h2>Personal details</h2>
        <label>Full name<input name="name" value="${esc(u.name)}" required></label>
        <label>Phone<input name="phone" value="${esc(u.phone || '')}"></label>
        <button type="submit">Save</button></form>
      <form id="pw" class="card"><h2>Change password</h2>
        <label>Current password<input name="current_password" type="password" required></label>
        <label>New password<input name="new_password" type="password" minlength="8" required></label>
        <button type="submit">Update password</button></form>
    </div>
    <div>
      <div class="card"><h2>Payment method</h2>
        ${card ? `<p><b>${esc(card.brand)} •••• ${esc(card.last4)}</b> <span class="muted small">expires ${String(card.exp_month).padStart(2, '0')}/${card.exp_year}</span></p>` : '<p class="muted">No saved card. Sessions cannot be paid automatically until you add one.</p>'}
        <form id="cf"><div class="row">
          <label>Card number<input name="card_number" inputmode="numeric" placeholder="4242 4242 4242 4242" required></label></div>
          <div class="row"><label>Month<input name="exp_month" type="number" min="1" max="12" required></label>
          <label>Year<input name="exp_year" type="number" min="2024" max="2100" required></label>
          <label>CVV<input name="cvv" inputmode="numeric" maxlength="4" required></label></div>
          <div class="btn-row"><button type="submit">${card ? 'Replace card' : 'Save card'}</button>${card ? '<button type="button" class="danger" id="rmcard">Remove</button>' : ''}</div>
          <p class="muted small">Simulated gateway: only a token and the last 4 digits are stored. Test cards: 4242 4242 4242 4242 (approved), 4000 0000 0000 0002 (declined).</p>
        </form></div>
    </div>
  </div>
  <div class="card"><div class="page-head" style="margin:0 0 .5rem"><h2 style="margin:0">My vehicles</h2><button id="addv">Add vehicle</button></div>
    ${vehicles.length ? `<div class="table-wrap"><table><tr><th>Plate</th><th>Vehicle</th><th>Connector</th><th>Battery</th><th></th></tr>
    ${vehicles.map((v) => `<tr><td><b>${esc(v.plate)}</b></td><td>${esc(v.make_model)}</td><td>${esc(v.connector_type)}</td><td>${v.battery_kwh} kWh</td>
      <td><div class="btn-row"><button class="secondary" data-ev="${v.id}">Edit</button><button class="danger" data-dv="${v.id}">Delete</button></div></td></tr>`).join('')}</table></div>`
    : '<p class="muted">No vehicles yet. Add one so you can book compatible chargers.</p>'}</div>`;

  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    try { state.user = { ...state.user, ...(await api('PUT', '/me', formData(e.target))).user }; renderChrome(); toast('Details saved.'); } catch (err) { fail(err); }
  };
  $('#pw').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('PUT', '/me/password', formData(e.target)); e.target.reset(); toast('Password updated.'); } catch (err) { fail(err); }
  };
  $('#cf').onsubmit = async (e) => {
    e.preventDefault();
    const f = formData(e.target);
    try { await api('PUT', '/me/payment-method', { ...f, exp_month: Number(f.exp_month), exp_year: Number(f.exp_year) }); toast('Card saved.'); pageProfile(); } catch (err) { fail(err); }
  };
  if ($('#rmcard')) $('#rmcard').onclick = async () => { if (confirm('Remove this card?')) { try { await api('DELETE', '/me/payment-method'); pageProfile(); } catch (err) { fail(err); } } };

  const vehicleForm = (v) => openModal(`<h2>${v ? 'Edit vehicle' : 'Add vehicle'}</h2><form id="vf">
      <div class="row"><label>Plate number<input name="plate" value="${esc(v?.plate || '')}" required></label>
      <label>Make and model<input name="make_model" value="${esc(v?.make_model || '')}" required></label></div>
      <div class="row"><label>Connector<select name="connector_type">${CONNECTORS.map((c) => `<option ${v?.connector_type === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <label>Battery (kWh)<input name="battery_kwh" type="number" step="0.1" min="5" max="250" value="${v?.battery_kwh ?? ''}" required></label></div>
      <div class="btn-row"><button type="submit">Save</button><button type="button" class="secondary" data-close>Cancel</button></div></form>`, (root) => {
    $('#vf', root).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      f.battery_kwh = Number(f.battery_kwh);
      try { await api(v ? 'PUT' : 'POST', '/me/vehicles' + (v ? '/' + v.id : ''), f); closeModal(); toast('Vehicle saved.'); pageProfile(); } catch (err) { fail(err); }
    };
  });
  $('#addv').onclick = () => vehicleForm(null);
  view.querySelectorAll('[data-ev]').forEach((b) => (b.onclick = () => vehicleForm(vehicles.find((v) => v.id === Number(b.dataset.ev)))));
  view.querySelectorAll('[data-dv]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Delete this vehicle?')) return;
    try { await api('DELETE', '/me/vehicles/' + b.dataset.dv); toast('Vehicle deleted.'); pageProfile(); } catch (err) { fail(err); }
  }));
}

// ---------------------------------------------------------------- pages: admin
async function pageDashboard() {
  const render = (d) => {
    const st = d.chargers_by_status;
    view.innerHTML = `
    <div class="page-head"><div><h1>Admin dashboard</h1><p class="muted">Network overview · updated ${fmtTime(Date.now())}</p></div></div>
    <div class="grid stats">
      <div class="stat"><div class="v">${d.active_stations} / ${d.total_stations}</div><div class="l">Active stations</div></div>
      <div class="stat"><div class="v">${d.sessions_today}</div><div class="l">Sessions today (${d.active_sessions} active)</div></div>
      <div class="stat"><div class="v">${SAR(d.revenue_today)}</div><div class="l">Revenue today</div></div>
      <div class="stat"><div class="v">${SAR(d.revenue_total)}</div><div class="l">Total revenue</div></div>
      <div class="stat"><div class="v">${d.energy_today_kwh} kWh</div><div class="l">Energy delivered today</div></div>
      <div class="stat"><div class="v">${d.upcoming_reservations}</div><div class="l">Upcoming bookings</div></div>
    </div>
    <div class="grid two" style="margin-top:1rem">
      <div class="card"><h2>Chargers by status (${d.total_chargers})</h2>
        ${Object.entries(st).map(([k, v]) => `<div class="btn-row" style="justify-content:space-between;padding:.3rem 0;border-bottom:1px solid var(--line)">${badge(k)}<b>${v}</b></div>`).join('')}
        <p class="muted small" style="margin-top:.6rem">${d.pending_payments} unpaid or declined payments · ${d.drivers} registered drivers</p></div>
      <div class="card"><h2>Out of service</h2>${d.out_of_service.length ? `<table>${d.out_of_service.map((c) => `<tr><td>${esc(c.station_name)}</td><td>${esc(c.label)}</td><td class="muted small">since ${fmt(c.updated_at)}</td></tr>`).join('')}</table>
        <p class="small"><a href="#/admin/stations">Manage chargers</a></p>` : '<p class="muted">All chargers are working.</p>'}</div>
    </div>
    <div class="card"><h2>Recent sessions</h2><div class="table-wrap"><table><tr><th>Started</th><th>Driver</th><th>Station</th><th>Energy</th><th>Cost</th><th>Status</th></tr>
      ${d.recent_sessions.map((s) => `<tr><td>${fmt(s.started_at)}</td><td>${esc(s.driver_name)}</td><td>${esc(s.station_name)} / ${esc(s.charger_label)}</td><td>${s.energy_kwh.toFixed(2)} kWh</td>
        <td>${s.status === 'Active' ? SAR(s.live_cost) + ' <span class="muted small">so far</span>' : SAR(s.cost)}</td><td>${s.status === 'Active' ? badge('Active') : badge(s.payment ? s.payment.status : 'Pending')}</td></tr>`).join('')}
    </table></div></div>`;
  };
  render(await api('GET', '/admin/dashboard'));
  every(10000, async () => render(await api('GET', '/admin/dashboard')));
}

async function pageAdminStations() {
  const stations = await api('GET', '/admin/stations');
  view.innerHTML = `
  <div class="page-head"><div><h1>Stations and chargers</h1><p class="muted">${stations.length} stations</p></div><button id="adds">Add station</button></div>
  ${stations.map((s) => `
    <div class="card">
      <div class="page-head" style="margin-bottom:.5rem"><div><h2 style="margin:0">${esc(s.name)}</h2><p class="muted small" style="margin:0">${esc(s.address)} · ${s.lat}, ${s.lng} · ${esc(s.open_hours)}</p></div>
        <div class="btn-row"><button class="secondary" data-es="${s.id}">Edit</button><button class="secondary" data-ac="${s.id}">Add charger</button><button class="danger" data-ds="${s.id}">Delete</button></div></div>
      ${s.chargers.length ? `<div class="table-wrap"><table><tr><th>Charger</th><th>Connector</th><th>Power</th><th>Price</th><th>Status</th><th>Set status</th><th></th></tr>
      ${s.chargers.map((c) => `<tr><td><b>${esc(c.label)}</b></td><td>${esc(c.connector_type)} · ${esc(c.current_type)}</td><td>${c.power_kw} kW</td><td>${c.price_per_kwh.toFixed(2)} SAR/kWh</td><td>${badge(c.status)}</td>
        <td><select data-st="${c.id}" style="margin:0;max-width:160px"><option value="">Change…</option><option>Available</option><option>Out of Service</option></select></td>
        <td><div class="btn-row"><button class="secondary" data-ec="${c.id}">Edit</button><button class="danger" data-dc="${c.id}">Delete</button></div></td></tr>`).join('')}</table></div>` : '<p class="muted">No chargers yet.</p>'}
    </div>`).join('')}`;

  const findC = (id) => stations.flatMap((s) => s.chargers).find((c) => c.id === id);
  const stationForm = (s) => openModal(`<h2>${s ? 'Edit station' : 'Add station'}</h2><form id="sf">
      <label>Name<input name="name" value="${esc(s?.name || '')}" required></label>
      <label>Address<input name="address" value="${esc(s?.address || '')}" required></label>
      <div class="row"><label>Latitude<input name="lat" type="number" step="any" value="${s?.lat ?? 24.7136}" required></label>
      <label>Longitude<input name="lng" type="number" step="any" value="${s?.lng ?? 46.6753}" required></label>
      <label>Opening hours<input name="open_hours" value="${esc(s?.open_hours || '24/7')}"></label></div>
      <div class="btn-row"><button type="submit">Save</button><button type="button" class="secondary" data-close>Cancel</button></div></form>`, (root) => {
    $('#sf', root).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target); f.lat = Number(f.lat); f.lng = Number(f.lng);
      try { await api(s ? 'PUT' : 'POST', '/admin/stations' + (s ? '/' + s.id : ''), f); closeModal(); toast('Station saved.'); pageAdminStations(); } catch (err) { fail(err); }
    };
  });
  const chargerForm = (stationId, c) => openModal(`<h2>${c ? 'Edit charger' : 'Add charger'}</h2><form id="chf">
      <div class="row"><label>Label<input name="label" value="${esc(c?.label || '')}" required></label>
      <label>Connector<select name="connector_type">${CONNECTORS.map((x) => `<option ${c?.connector_type === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <label>Current<select name="current_type"><option ${c?.current_type === 'AC' ? 'selected' : ''}>AC</option><option ${c?.current_type === 'DC' ? 'selected' : ''}>DC</option></select></label></div>
      <div class="row"><label>Power (kW)<input name="power_kw" type="number" step="0.1" value="${c?.power_kw ?? ''}" required></label>
      <label>Price (SAR/kWh)<input name="price_per_kwh" type="number" step="0.01" value="${c?.price_per_kwh ?? ''}" required></label></div>
      <div class="btn-row"><button type="submit">Save</button><button type="button" class="secondary" data-close>Cancel</button></div></form>`, (root) => {
    $('#chf', root).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target); f.power_kw = Number(f.power_kw); f.price_per_kwh = Number(f.price_per_kwh);
      try { await api(c ? 'PUT' : 'POST', c ? '/admin/chargers/' + c.id : `/admin/stations/${stationId}/chargers`, f); closeModal(); toast('Charger saved.'); pageAdminStations(); } catch (err) { fail(err); }
    };
  });

  $('#adds').onclick = () => stationForm(null);
  view.querySelectorAll('[data-es]').forEach((b) => (b.onclick = () => stationForm(stations.find((s) => s.id === Number(b.dataset.es)))));
  view.querySelectorAll('[data-ac]').forEach((b) => (b.onclick = () => chargerForm(Number(b.dataset.ac), null)));
  view.querySelectorAll('[data-ec]').forEach((b) => (b.onclick = () => chargerForm(null, findC(Number(b.dataset.ec)))));
  view.querySelectorAll('[data-ds]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Delete this station and all its chargers?')) return;
    try { await api('DELETE', '/admin/stations/' + b.dataset.ds); toast('Station deleted.'); pageAdminStations(); } catch (err) { fail(err); }
  }));
  view.querySelectorAll('[data-dc]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Delete this charger?')) return;
    try { await api('DELETE', '/admin/chargers/' + b.dataset.dc); toast('Charger deleted.'); pageAdminStations(); } catch (err) { fail(err); }
  }));
  view.querySelectorAll('[data-st]').forEach((sel) => (sel.onchange = async () => {
    if (!sel.value) return;
    try { await api('PUT', `/admin/chargers/${sel.dataset.st}/status`, { status: sel.value }); toast('Status updated.'); pageAdminStations(); } catch (err) { fail(err); sel.value = ''; }
  }));
}

async function pageAdminUsers() {
  const users = await api('GET', '/admin/users');
  view.innerHTML = `
  <div class="page-head"><div><h1>User accounts</h1><p class="muted">${users.length} users</p></div></div>
  <div class="card"><div class="table-wrap"><table><tr><th>Name</th><th>Email</th><th>Role</th><th>Vehicles</th><th>Bookings</th><th>Status</th><th></th></tr>
  ${users.map((u) => `<tr><td><b>${esc(u.name)}</b><div class="muted small">since ${fmt(u.created_at)}</div></td><td>${esc(u.email)}</td><td>${u.role === 'admin' ? 'Admin' : 'Driver'}</td>
    <td>${u.vehicles}</td><td>${u.reservations}</td><td>${badge(u.status)}</td>
    <td>${u.id === state.user.id ? '<span class="muted small">you</span>' : `<div class="btn-row">
      ${u.status === 'active' ? `<button class="secondary" data-s="${u.id}" data-v="suspended">Suspend</button>` : `<button class="secondary" data-s="${u.id}" data-v="active">Reactivate</button>`}
      <button class="danger" data-d="${u.id}">Delete</button></div>`}</td></tr>`).join('')}
  </table></div><p class="muted small">Suspending a driver blocks login at once and cancels his upcoming bookings.</p></div>`;
  view.querySelectorAll('[data-s]').forEach((b) => (b.onclick = async () => {
    try { await api('PUT', `/admin/users/${b.dataset.s}/status`, { status: b.dataset.v }); toast('Account updated.'); pageAdminUsers(); } catch (err) { fail(err); }
  }));
  view.querySelectorAll('[data-d]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Delete this account and all its data?')) return;
    try { await api('DELETE', '/admin/users/' + b.dataset.d); toast('Account deleted.'); pageAdminUsers(); } catch (err) { fail(err); }
  }));
}

// The simulator plays the role of the charger sensors (IOT-01), which are simulated in this project.
async function pageSimulator() {
  let devices = await api('GET', '/admin/iot/devices');
  let auto = null;
  view.innerHTML = `
  <div class="page-head"><div><h1>IoT charger simulator</h1><p class="muted">Sends the same messages a real charger sensor would send to <code>POST /api/iot/messages</code>.</p></div></div>
  <div class="grid two">
    <div class="card"><h2>Charger</h2>
      <label>Choose a charger<select id="dev">${devices.map((d) => `<option value="${d.id}">${esc(d.station_name)} – ${esc(d.label)}</option>`).join('')}</select></label>
      <div id="devinfo" class="small"></div>
      <label>Energy reading (cumulative kWh)<input id="kwh" type="number" step="0.1" min="0" value="5"></label>
      <div class="btn-row">
        <button data-ev="plugged_in" class="secondary">Plugged in</button>
        <button data-ev="charging">Send reading</button>
        <button id="auto" class="secondary">Auto-charge ▶</button>
        <button data-ev="charging_complete">Charging complete</button>
      </div>
      <div class="btn-row" style="margin-top:.5rem"><button data-ev="unplugged" class="secondary">Unplugged</button><button data-ev="fault" class="danger">Fault</button><button data-ev="online" class="secondary">Back online</button></div>
      <p class="muted small">Auto-charge sends a rising reading every 2 seconds, like a charger delivering energy. Readings only count when the charger has an active session.</p>
    </div>
    <div class="card"><h2>Message log</h2><div class="table-wrap" id="log"></div></div>
  </div>`;

  const current = () => devices.find((d) => d.id === Number($('#dev').value));
  const showInfo = () => {
    const d = current();
    $('#devinfo').innerHTML = d ? `<p>Status: ${badge(d.status)} · ${d.active_session_id ? `Active session #${d.active_session_id}, ${Number(d.energy_kwh).toFixed(2)} kWh` : 'no active session'}<br><span class="muted">Device key: <code>${esc(d.device_key)}</code></span></p>` : '';
  };
  const refresh = async () => {
    devices = await api('GET', '/admin/iot/devices');
    showInfo();
    const log = await api('GET', '/admin/iot/log');
    $('#log').innerHTML = `<table><tr><th>Time</th><th>Charger</th><th>Event</th><th>Result</th></tr>${log.map((l) => `<tr><td class="small">${fmtTime(l.created_at)}</td>
      <td class="small">${l.charger_label ? esc(l.station_name + ' – ' + l.charger_label) : '<span class="muted">unknown</span>'}</td><td class="small">${esc(l.event || '')}</td>
      <td class="small">${l.accepted ? '' : '<span class="badge b-Declined">Rejected</span> '}${esc(l.reason || '')}</td></tr>`).join('')}</table>`;
  };
  const send = async (event, extra = {}) => {
    const d = current();
    const body = { charger_id: d.id, device_key: d.device_key, event, ...extra };
    const res = await fetch('/api/iot/messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    return data;
  };
  view.querySelectorAll('[data-ev]').forEach((b) => (b.onclick = async () => {
    try {
      const ev = b.dataset.ev;
      const extra = ev === 'charging' || ev === 'charging_complete' ? { energy_kwh: Number($('#kwh').value) } : {};
      const r = await send(ev, extra);
      toast(r.effect);
      await refresh();
    } catch (err) { fail(err); }
  }));
  $('#auto').onclick = () => {
    if (auto) { clearInterval(auto); auto = null; $('#auto').textContent = 'Auto-charge ▶'; return; }
    $('#auto').textContent = 'Stop auto ■';
    auto = setInterval(async () => {
      const k = $('#kwh');
      k.value = (Number(k.value) + 1.5).toFixed(1);
      try { await send('charging', { energy_kwh: Number(k.value) }); refresh(); } catch (err) { fail(err); clearInterval(auto); auto = null; $('#auto').textContent = 'Auto-charge ▶'; }
    }, 2000);
    state.timers.push(auto);
  };
  $('#dev').onchange = showInfo;
  const busy = devices.find((d) => d.active_session_id); // start on a charger that is charging, if any
  if (busy) $('#dev').value = busy.id;
  await refresh();
  every(5000, () => refresh().catch(() => {}));
}

router();
