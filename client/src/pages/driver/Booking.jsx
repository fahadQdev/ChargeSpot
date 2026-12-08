import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { api, confirmAction } from '../../api.js';
import { UI2 } from '../../ui.js';
import ActionList from '../../components/ActionList.jsx';
import { QrCode, Clock, Ban } from 'lucide-react';
import { Badge, Field, Message, Modal, useLoad } from '../../components/ui.jsx';
import { dateTime, timeOnly, toLocalInput } from '../../format.js';

export default function Booking() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { data: r, error, reload } = useLoad(() => api(`/reservations/${id}`), [id]);
  const [msg, setMsg] = useState(params.get('new') ? { success: 'Your reservation is confirmed.' } : {});
  const [edit, setEdit] = useState(null);

  if (error) return <Message error={error} />;
  if (!r) return <div className="empty">Loading…</div>;
  const minutes = (new Date(r.end_time) - new Date(r.start_time)) / 60000;

  const cancel = async () => {
    if (!confirmAction('Cancel this reservation?')) return;
    try { await api(`/reservations/${r.id}/cancel`, { method: 'POST' }); setMsg({ success: 'Reservation cancelled. The charger is free again.' }); reload(); }
    catch (e) { setMsg({ error: e.message }); }
  };
  const checkIn = async () => {
    try { await api('/sessions/start', { method: 'POST', body: { reference: r.reference } }); nav('/charging'); }
    catch (e) { setMsg({ error: e.message }); }
  };
  const saveEdit = async (e) => {
    e.preventDefault();
    const start = new Date(edit.start);
    try {
      await api(`/reservations/${r.id}`, { method: 'PATCH', body: { start_time: start.toISOString(), end_time: new Date(start.getTime() + edit.duration * 60000).toISOString() } });
      setEdit(null); setMsg({ success: 'Reservation time updated.' }); reload();
    } catch (err) { setMsg({ error: err.message }); }
  };

  return (
    <section>
      <Link to="/bookings" className="small">← My bookings</Link>
      <h1>Booking confirmation</h1>
      <Message {...msg} />
      <div className="card confirm">
        <div className="qr"><QRCodeSVG value={r.reference} size={160} /><div className="ref">{r.reference}</div><small className="muted">Show or type this code at the charger to check in</small></div>
        <dl className="details">
          <dt>Status</dt><dd><Badge value={r.status} /></dd>
          <dt>Station</dt><dd>{r.station_name}<br /><small className="muted">{r.address}</small></dd>
          <dt>Charger</dt><dd>{r.charger_label} · {r.connector_type} · {Number(r.price_per_kwh).toFixed(2)} SAR/kWh</dd>
          <dt>Time</dt><dd>{dateTime(r.start_time)} – {timeOnly(r.end_time)} ({minutes} min)</dd>
          <dt>Vehicle</dt><dd>{r.vehicle_model} · {r.plate_number}</dd>
        </dl>
      </div>
      {UI2 && (() => {
        const start = new Date(r.start_time).getTime();
        const opens = start - 15 * 60000;
        const closes = start + 15 * 60000;
        const t = Date.now();
        const confirmed = r.status === 'Confirmed';
        const notConfirmed = `Not possible: this booking is ${r.status === 'CheckedIn' ? 'checked in' : r.status.toLowerCase()}`;
        return (
          <ActionList items={[
            { key: 'in', icon: QrCode, title: 'Check in and start charging', tone: 'primary',
              detail: `Allowed until ${timeOnly(closes)} (15-minute grace period)`,
              allowed: confirmed && t >= opens && t <= closes, onClick: checkIn,
              reason: !confirmed ? notConfirmed : t < opens ? `Opens at ${timeOnly(opens)}, 15 minutes before your start time` : 'The 15-minute grace period has passed' },
            { key: 'move', icon: Clock, title: 'Change the time', detail: 'Pick a new free slot on the same charger',
              allowed: confirmed, reason: notConfirmed, onClick: () => setEdit({ start: toLocalInput(r.start_time), duration: minutes }) },
            { key: 'cancel', icon: Ban, title: 'Cancel booking', tone: 'danger', detail: 'The charger becomes free for other drivers right away',
              allowed: confirmed, reason: notConfirmed, onClick: cancel },
          ]} />
        );
      })()}
      {!UI2 && r.status === 'Confirmed' && (
        <div className="row gap wrap">
          <button className="btn primary" onClick={checkIn}>Check in and start charging</button>
          <button className="btn" onClick={() => setEdit({ start: toLocalInput(r.start_time), duration: minutes })}>Change time</button>
          <button className="btn danger" onClick={cancel}>Cancel booking</button>
        </div>
      )}
      {edit && (
        <Modal title="Change reservation time" onClose={() => setEdit(null)}>
          <form onSubmit={saveEdit} className="stack">
            <Field label="New start"><input type="datetime-local" value={edit.start} onChange={(e) => setEdit({ ...edit, start: e.target.value })} /></Field>
            <Field label="Duration (minutes)"><input type="number" min="15" max="240" step="15" value={edit.duration} onChange={(e) => setEdit({ ...edit, duration: Number(e.target.value) })} /></Field>
            <button className="btn primary">Save</button>
          </form>
        </Modal>
      )}
    </section>
  );
}
