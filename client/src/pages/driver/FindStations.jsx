import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, CircleMarker, Popup } from 'react-leaflet';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { Empty, Field, Message } from '../../components/ui.jsx';
import { hhmm } from '../../format.js';
import { UI2 } from '../../ui.js';

const MARK = UI2 ? { on: '#ff5a36', off: '#a3a3b8', me: '#17172f' } : { on: '#0f766e', off: '#9ca3af', me: '#1d4ed8' };

const DEFAULT_POS = { lat: 24.815, lng: 46.71, label: 'Imam University (default)' };

export default function FindStations() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [pos, setPos] = useState(DEFAULT_POS);
  const [vehicles, setVehicles] = useState([]);
  const [filters, setFilters] = useState({ connector: '', max_price: '', available_only: false, radius_km: '', sort: 'distance' });
  const [view, setView] = useState('both');
  const [stations, setStations] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role !== 'driver') return;
    api('/me/vehicles').then((v) => {
      setVehicles(v);
      // DRV-01: show compatible chargers by default
      if (v[0]) setFilters((f) => ({ ...f, connector: v[0].connector_type }));
    }).catch(() => {});
  }, [user]);

  useEffect(() => {
    const p = new URLSearchParams({ lat: pos.lat, lng: pos.lng, sort: filters.sort });
    if (filters.connector) p.set('connector', filters.connector);
    if (filters.max_price) p.set('max_price', filters.max_price);
    if (filters.available_only) p.set('available_only', 'true');
    if (filters.radius_km) p.set('radius_km', filters.radius_km);
    api('/stations?' + p).then((s) => { setStations(s); setError(''); }).catch((e) => setError(e.message));
  }, [pos, filters]);

  const locate = () => {
    if (!navigator.geolocation) return setError('Location is not available in this browser');
    navigator.geolocation.getCurrentPosition(
      (p) => setPos({ lat: p.coords.latitude, lng: p.coords.longitude, label: 'Your location' }),
      () => setError('Could not get your location; showing distances from Imam University.'));
  };
  const set = (k) => (e) => setFilters({ ...filters, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  return (
    <section>
      <div className="row between wrap">
        <h1>Find a charging station</h1>
        <div className="seg">
          {['both', 'map', 'list'].map((v) => <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{v === 'both' ? 'Map + list' : v[0].toUpperCase() + v.slice(1)}</button>)}
        </div>
      </div>
      <div className="filters card">
        <Field label="Connector">
          <select value={filters.connector} onChange={set('connector')}>
            <option value="">Any</option>
            {['Type2', 'CCS2', 'CHAdeMO', 'GB/T'].map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Max price (SAR/kWh)"><input type="number" step="0.05" min="0" value={filters.max_price} onChange={set('max_price')} placeholder="Any" /></Field>
        <Field label="Within (km)"><input type="number" min="1" value={filters.radius_km} onChange={set('radius_km')} placeholder="Any" /></Field>
        <Field label="Sort by">
          <select value={filters.sort} onChange={set('sort')}><option value="distance">Distance</option><option value="price">Price</option><option value="name">Name</option></select>
        </Field>
        <label className="check"><input type="checkbox" checked={filters.available_only} onChange={set('available_only')} /> Available now</label>
        <button className="btn" onClick={locate}>Use my location</button>
      </div>
      {vehicles.length > 0 && filters.connector && (
        <p className="small muted">Showing chargers compatible with your {vehicles.find((v) => v.connector_type === filters.connector)?.model || 'vehicle'} ({filters.connector}). Distances from: {pos.label}.</p>
      )}
      <Message error={error} />
      <div className={`find-grid ${view}`}>
        {view !== 'list' && (
          <div className="map-wrap card">
            <MapContainer center={[pos.lat, pos.lng]} zoom={11} scrollWheelZoom style={{ height: '100%', minHeight: 420 }}>
              <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <CircleMarker center={[pos.lat, pos.lng]} radius={7} pathOptions={{ color: MARK.me, fillOpacity: 0.9 }}><Popup>{pos.label}</Popup></CircleMarker>
              {stations?.map((s) => (
                <CircleMarker key={s.id} center={[s.lat, s.lng]} radius={11}
                  pathOptions={{ color: '#fff', weight: 2, fillColor: s.available_chargers ? MARK.on : MARK.off, fillOpacity: 1 }}
                  eventHandlers={{ click: () => {} }}>
                  <Popup>
                    <strong>{s.name}</strong><br />{s.available_chargers} of {s.matching_chargers} available · from {s.min_price?.toFixed(2)} SAR/kWh<br />
                    <button className="btn small primary" onClick={() => nav(`/stations/${s.id}`)}>Open station</button>
                  </Popup>
                </CircleMarker>
              ))}
            </MapContainer>
          </div>
        )}
        {view !== 'map' && (
          <div className="station-list">
            {stations && !stations.length && <Empty>No stations match these filters.</Empty>}
            {stations?.map((s) => (
              <Link key={s.id} to={`/stations/${s.id}`} className="card station-card">
                <div className="row between"><strong>{s.name}</strong>{s.distance_km !== null && <span className="dist">{s.distance_km} km</span>}</div>
                <div className="small muted">{s.address}</div>
                <div className="row wrap gap small">
                  <span className={s.available_chargers ? 'pill ok' : 'pill muted'}>{s.available_chargers}/{s.matching_chargers} available</span>
                  {s.min_price !== null && <span className="pill">from {s.min_price.toFixed(2)} SAR/kWh</span>}
                  {s.max_power_kw && <span className="pill">up to {s.max_power_kw} kW</span>}
                  <span className="pill">{s.connectors.join(' · ')}</span>
                  <span className="pill">{hhmm(s.open_time) === '00:00' && hhmm(s.close_time) === '23:59' ? 'Open 24h' : `${hhmm(s.open_time)}–${hhmm(s.close_time)}`}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
