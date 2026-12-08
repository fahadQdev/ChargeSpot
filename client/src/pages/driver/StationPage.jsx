import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { Badge, Field, Message, useLoad } from '../../components/ui.jsx';
import { dateTime, hhmm, timeOnly, toLocalInput } from '../../format.js';
import { UI2 } from '../../ui.js';
import ActionList from '../../components/ActionList.jsx';
import { CalendarCheck, LogIn, Car } from 'lucide-react';

export default function StationPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const { data: st, error } = useLoad(() => api(`/stations/${id}`), [id]);
  const [vehicles, setVehicles] = useState([]);
  const [form, setForm] = useState({ charger_id: '', vehicle_id: '', start: toLocalInput(Date.now() + 5 * 60000), duration: 60 });
  const [schedule, setSchedule] = useState([]);
  const [msg, setMsg] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user?.role === 'driver') api('/me/vehicles').then((v) => { setVehicles(v); if (v[0]) setForm((f) => ({ ...f, vehicle_id: String(v[0].id) })); });
  }, [user]);

  const vehicle = vehicles.find((v) => String(v.id) === form.vehicle_id);
  const compatible = useMemo(() => (st?.chargers || []).filter((c) => !vehicle || c.connector_type === vehicle.connector_type), [st, vehicle]);

  useEffect(() => {
    const first = compatible.find((c) => c.status !== 'Out of Service');
    if (first && !compatible.some((c) => String(c.id) === form.charger_id)) setForm((f) => ({ ...f, charger_id: String(first.id) }));
  }, [compatible, form.charger_id]);

  useEffect(() => {
    if (form.charger_id) api(`/stations/chargers/${form.charger_id}/schedule`).then(setSchedule).catch(() => setSchedule([]));
  }, [form.charger_id]);

  const reserve = async (e) => {
    e.preventDefault(); setBusy(true); setMsg({});
    const start = new Date(form.start);
    const end = new Date(start.getTime() + Number(form.duration) * 60000);
    try {
      const r = await api('/reservations', { method: 'POST', body: {
        charger_id: Number(form.charger_id), vehicle_id: Number(form.vehicle_id), start_time: start.toISOString(), end_time: end.toISOString(),
      } });
      nav(`/bookings/${r.id}?new=1`);
    } catch (err) { setMsg({ error: err.message }); } finally { setBusy(false); }
  };

  if (error) return <Message error={error} />;
  if (!st) return <div className="empty">Loading…</div>;
  const allDay = hhmm(st.open_time) === '00:00' && hhmm(st.close_time) === '23:59';
  return (
    <section>
      <Link to="/find" className="small">← Back to search</Link>
      <h1>{st.name}</h1>
      <p className="muted">{st.address} · {allDay ? 'Open 24 hours' : `Open ${hhmm(st.open_time)}–${hhmm(st.close_time)}`}</p>
      <div className="grid-2">
        <div className="card">
          <h2>Chargers</h2>
          <table className="table">
            <thead><tr><th>Charger</th><th>Connector</th><th>Power</th><th>Price</th><th>Status</th></tr></thead>
            <tbody>
              {st.chargers.map((c) => (
                <tr key={c.id} className={vehicle && c.connector_type !== vehicle.connector_type ? 'dim' : ''}>
                  <td><strong>{c.label}</strong></td><td>{c.connector_type} ({c.current_type})</td><td>{c.power_kw} kW</td>
                  <td>{Number(c.price_per_kwh).toFixed(2)} SAR/kWh</td><td><Badge value={c.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {vehicle && <p className="small muted">Greyed-out chargers do not fit your {vehicle.model} ({vehicle.connector_type}).</p>}
        </div>
        <div className="card">
          <h2>Reserve a charger</h2>
          {UI2 && (!user || user.role === 'admin' || !vehicles.length || !compatible.length) && (
            <ActionList title="Booking here" items={[
              { key: 'login', icon: LogIn, title: 'Log in as a driver', detail: 'Reservations are for driver accounts', allowed: !user, onClick: () => nav('/login?role=driver'), reason: 'You are logged in' },
              { key: 'car', icon: Car, title: 'Add your vehicle', detail: 'We only show chargers that fit your connector', allowed: user?.role === 'driver' && !vehicles.length,
                onClick: () => nav('/profile'), reason: !user ? 'Log in first' : user.role === 'admin' ? 'Drivers only' : 'Done: you have a vehicle' },
              { key: 'book', icon: CalendarCheck, title: 'Reserve a charger', allowed: false,
                reason: !user ? 'Log in as a driver first' : user.role === 'admin' ? 'Administrators cannot make reservations' : !vehicles.length ? 'Add a vehicle first' : 'No charger here fits your vehicle connector' },
            ]} />
          )}
          {!UI2 && !user && <p>Please <Link to="/login">log in</Link> as a driver to reserve.</p>}
          {!UI2 && user?.role === 'driver' && !vehicles.length && <p>Add a vehicle in your <Link to="/profile">profile</Link> first.</p>}
          {user?.role === 'driver' && vehicles.length > 0 && (!UI2 || compatible.length > 0) && (
            <form onSubmit={reserve} className="stack">
              <Message {...msg} />
              <Field label="Vehicle">
                <select value={form.vehicle_id} onChange={(e) => setForm({ ...form, vehicle_id: e.target.value })}>
                  {vehicles.map((v) => <option key={v.id} value={v.id}>{v.model} · {v.plate_number} ({v.connector_type})</option>)}
                </select>
              </Field>
              <Field label="Charger">
                <select value={form.charger_id} onChange={(e) => setForm({ ...form, charger_id: e.target.value })} required>
                  {!compatible.length && <option value="">No compatible charger here</option>}
                  {compatible.map((c) => <option key={c.id} value={c.id} disabled={c.status === 'Out of Service'}>{c.label} · {c.power_kw} kW · {Number(c.price_per_kwh).toFixed(2)} SAR/kWh{c.status === 'Out of Service' ? ' (out of service)' : ''}</option>)}
                </select>
              </Field>
              <div className="row gap">
                <Field label="Start"><input type="datetime-local" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} required /></Field>
                <Field label="Duration">
                  <select value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })}>
                    {[15, 30, 45, 60, 90, 120, 180, 240].map((m) => <option key={m} value={m}>{m >= 60 ? `${m / 60} h` : `${m} min`}</option>)}
                  </select>
                </Field>
              </div>
              {schedule.length > 0 && (
                <div className="small"><strong>Already booked on this charger:</strong>
                  <ul className="booked">{schedule.slice(0, 6).map((s, i) => <li key={i}>{dateTime(s.start_time)} – {timeOnly(s.end_time)}</li>)}</ul>
                </div>
              )}
              <button className="btn primary" disabled={busy || !compatible.length}>{busy ? 'Booking…' : 'Confirm reservation'}</button>
              <p className="small muted">Arrive on time: unclaimed bookings are released 15 minutes after the start time.</p>
            </form>
          )}
          {!UI2 && user?.role === 'admin' && <p className="muted">Admins manage this station from the Stations page.</p>}
        </div>
      </div>
    </section>
  );
}
