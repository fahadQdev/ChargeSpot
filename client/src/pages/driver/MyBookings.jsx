import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { Badge, Empty, Message, useLoad } from '../../components/ui.jsx';
import { dateTime, timeOnly } from '../../format.js';

export default function MyBookings() {
  const { data, error } = useLoad(() => api('/me/reservations'));
  const upcoming = data?.filter((r) => ['Confirmed', 'CheckedIn'].includes(r.status)) || [];
  const past = data?.filter((r) => !['Confirmed', 'CheckedIn'].includes(r.status)) || [];
  const Row = ({ r }) => (
    <Link to={`/bookings/${r.id}`} className="card booking-row">
      <div><strong>{r.station_name}</strong> · {r.charger_label}<br /><small className="muted">{dateTime(r.start_time)} – {timeOnly(r.end_time)} · {r.vehicle_model}</small></div>
      <div className="right"><Badge value={r.status} /><br /><small className="mono">{r.reference}</small></div>
    </Link>
  );
  return (
    <section>
      <div className="row between"><h1>My bookings</h1><Link className="btn primary" to="/find">New booking</Link></div>
      <Message error={error} />
      <h2>Upcoming</h2>
      {data && !upcoming.length && <Empty>No upcoming bookings. <Link to="/find">Find a station</Link>.</Empty>}
      <div className="list">{upcoming.map((r) => <Row key={r.id} r={r} />)}</div>
      <h2>Past and cancelled</h2>
      {data && !past.length && <Empty>Nothing here yet.</Empty>}
      <div className="list">{past.slice(0, 30).map((r) => <Row key={r.id} r={r} />)}</div>
    </section>
  );
}
