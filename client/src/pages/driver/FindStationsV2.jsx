import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, CircleMarker, Popup } from 'react-leaflet';
import { Search, LocateFixed, LayoutGrid, Map as MapIcon, Clock, Zap } from 'lucide-react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { Empty, Message } from '../../components/ui.jsx';
import FilterMenu from '../../components/FilterMenu.jsx';
import { hhmm } from '../../format.js';

const HOME = { lat: 24.815, lng: 46.71, label: 'Imam University' };
const CONNECTORS = ['Any', 'Type2', 'CCS2', 'CHAdeMO', 'GB/T'];
const PRICES = [{ value: '', label: 'Any price' }, { value: '0.7', label: 'Up to 0.70 SAR/kWh' }, { value: '1', label: 'Up to 1.00 SAR/kWh' }, { value: '1.2', label: 'Up to 1.20 SAR/kWh' }];
const DISTANCES = [{ value: '', label: 'Any distance' }, { value: '5', label: 'Within 5 km' }, { value: '10', label: 'Within 10 km' }, { value: '25', label: 'Within 25 km' }];
const AVAILABILITY = [{ value: 'all', label: 'All stations' }, { value: 'free', label: 'Free now only', note: 'at least one charger free' }];
const SORTS = [{ value: 'distance', label: 'Nearest first' }, { value: 'price', label: 'Cheapest first' }, { value: 'name', label: 'Name A–Z' }];
const DOT = { Available: 'ok', Reserved: 'info', Occupied: 'warn', 'Out of Service': 'bad' };

export default function FindStationsV2() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [pos, setPos] = useState(HOME);
  const [vehicle, setVehicle] = useState(null);
  const [q, setQ] = useState('');
  const [f, setF] = useState({ connector: 'Any', max_price: '', radius_km: '', available_only: false, sort: 'distance' });
  const [view, setView] = useState('cards');
  const [stations, setStations] = useState(null);
  const [detail, setDetail] = useState({});
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role !== 'driver') return;
    api('/me/vehicles').then((v) => { if (v[0]) { setVehicle(v[0]); setF((x) => ({ ...x, connector: v[0].connector_type })); } }).catch(() => {});
  }, [user]);

  useEffect(() => {
    const t = setTimeout(() => {
      const p = new URLSearchParams({ lat: pos.lat, lng: pos.lng, sort: f.sort });
      if (q.trim()) p.set('q', q.trim());
      if (f.connector !== 'Any') p.set('connector', f.connector);
      if (f.max_price) p.set('max_price', f.max_price);
      if (f.available_only) p.set('available_only', 'true');
      if (f.radius_km) p.set('radius_km', f.radius_km);
      api('/stations?' + p).then(async (list) => {
        setStations(list); setError('');
        const d = await Promise.all(list.map((s) => api(`/stations/${s.id}`).catch(() => null)));
        setDetail(Object.fromEntries(d.filter(Boolean).map((x) => [x.id, x.chargers])));
      }).catch((e) => setError(e.message));
    }, 200);
    return () => clearTimeout(t);
  }, [pos, f, q]);

  const locate = () => navigator.geolocation?.getCurrentPosition(
    (p) => setPos({ lat: p.coords.latitude, lng: p.coords.longitude, label: 'your location' }),
    () => setError('Location is not available here, so distances are from Imam University.'));
  const set = (k, v) => setF({ ...f, [k]: v });

  return (
    <section className="find2">
      <div className="find2-head">
        <h1>Where do you want to charge?</h1>
        <div className="searchbar">
          <Search size={20} aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Station name or area, e.g. Olaya, Airport" aria-label="Search stations" />
          <button type="button" className="btn small" onClick={locate}><LocateFixed size={16} aria-hidden="true" /> Near me</button>
        </div>
        <div className="filters2" role="group" aria-label="Filters">
          <FilterMenu title="Connector" value={f.connector} onChange={(v) => set('connector', v)}
            options={CONNECTORS.map((c) => ({ value: c, label: c === 'Any' ? 'Any connector' : c, note: vehicle && c === vehicle.connector_type ? 'your car' : undefined }))} />
          <FilterMenu title="Price" value={f.max_price} onChange={(v) => set('max_price', v)} options={PRICES}
            custom={{ label: 'Or type your maximum price', unit: 'SAR/kWh', min: 0, max: 10, step: 0.05, placeholder: 'e.g. 0.85', format: (v) => `Up to ${Number(v).toFixed(2)} SAR/kWh` }} />
          <FilterMenu title="Distance" value={f.radius_km} onChange={(v) => set('radius_km', v)} options={DISTANCES}
            custom={{ label: 'Or type your own distance', unit: 'km', min: 1, max: 500, step: 1, placeholder: 'e.g. 15', format: (v) => `Within ${v} km` }} />
          <FilterMenu title="Availability" value={f.available_only ? 'free' : 'all'} onChange={(v) => set('available_only', v === 'free')} options={AVAILABILITY} />
          <FilterMenu title="Sort by" value={f.sort} onChange={(v) => set('sort', v)} options={SORTS} />
          {(f.connector !== 'Any' || f.max_price || f.radius_km || f.available_only) && (
            <button type="button" className="link-reset" onClick={() => setF({ ...f, connector: 'Any', max_price: '', radius_km: '', available_only: false })}>Clear filters</button>
          )}
        </div>
      </div>

      <div className="row between wrap find2-bar">
        <p className="muted small">{stations ? `${stations.length} station${stations.length === 1 ? '' : 's'}` : 'Searching…'} · distances from {pos.label}</p>
        <div className="row gap">
          <div className="seg">
            <button className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')} aria-label="Cards"><LayoutGrid size={16} /></button>
            <button className={view === 'map' ? 'on' : ''} onClick={() => setView('map')} aria-label="Map"><MapIcon size={16} /></button>
          </div>
        </div>
      </div>
      <Message error={error} />
      {stations && !stations.length && <Empty>No station matches. Try another connector or price.</Empty>}

      {view === 'map' && stations && (
        <div className="card map-wrap find2-map">
          <MapContainer center={[pos.lat, pos.lng]} zoom={11} scrollWheelZoom style={{ height: '100%' }}>
            <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            <CircleMarker center={[pos.lat, pos.lng]} radius={7} pathOptions={{ color: '#1b1b2f', fillOpacity: 1 }}><Popup>{pos.label}</Popup></CircleMarker>
            {stations.map((s) => (
              <CircleMarker key={s.id} center={[s.lat, s.lng]} radius={12}
                pathOptions={{ color: '#fff', weight: 3, fillColor: s.available_chargers ? '#d7192a' : '#9a9ab0', fillOpacity: 1 }}>
                <Popup><strong>{s.name}</strong><br />{s.available_chargers} free · {s.distance_km} km<br />
                  <button className="btn small primary" onClick={() => nav(`/stations/${s.id}`)}>View & book</button></Popup>
              </CircleMarker>
            ))}
          </MapContainer>
        </div>
      )}

      {view === 'cards' && (
        <div className="station-grid">
          {stations?.map((s, i) => {
            const chargers = (detail[s.id] || []).filter((c) => f.connector === 'Any' || c.connector_type === f.connector);
            const allDay = hhmm(s.open_time) === '00:00' && hhmm(s.close_time) === '23:59';
            return (
              <article key={s.id} className={`scard ${i === 0 && f.sort === 'distance' ? 'nearest' : ''}`}>
                <div className="scard-top">
                  <span className="scard-km"><strong>{s.distance_km}</strong> km</span>
                  {i === 0 && f.sort === 'distance' && <span className="scard-flag">Nearest</span>}
                </div>
                <h2>{s.name}</h2>
                <p className="muted small">{s.address}</p>
                <div className="slots" aria-label="Chargers">
                  {chargers.map((c) => (
                    <span key={c.id} className={`slot ${DOT[c.status]}`} title={`${c.label}: ${c.status}`}>
                      <b>{c.label}</b><small>{c.connector_type} · {c.power_kw} kW</small>
                    </span>
                  ))}
                </div>
                <div className="scard-meta">
                  <span><Zap size={14} aria-hidden="true" /> from <strong>{s.min_price?.toFixed(2)}</strong> SAR/kWh</span>
                  <span><Clock size={14} aria-hidden="true" /> {allDay ? 'Open 24 h' : `${hhmm(s.open_time)}–${hhmm(s.close_time)}`}</span>
                </div>
                <div className="scard-foot">
                  <span className={s.available_chargers ? 'free yes' : 'free no'}>{s.available_chargers ? `${s.available_chargers} free now` : 'All busy now'}</span>
                  <Link className="btn primary small" to={`/stations/${s.id}`}>View & book</Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <div className="legend small find2-legend">
        <span><i className="dot slot-ok" />Free</span><span><i className="dot slot-info" />Reserved</span>
        <span><i className="dot slot-warn" />Charging</span><span><i className="dot slot-bad" />Out of service</span>
      </div>
    </section>
  );
}
