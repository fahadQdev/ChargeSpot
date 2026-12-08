import { useState } from 'react';
import { api } from '../../api.js';
import { Badge, Empty, Message, useLoad } from '../../components/ui.jsx';
import { dateTime, kwh, sar } from '../../format.js';
import Receipt from './Receipt.jsx';

export default function History() {
  const { data, error, reload } = useLoad(() => api('/me/sessions'));
  const [open, setOpen] = useState(null);
  const done = data?.filter((s) => s.status === 'Completed') || [];
  const total = done.reduce((t, s) => ({ e: t.e + Number(s.energy_kwh), c: t.c + Number(s.cost || 0) }), { e: 0, c: 0 });
  return (
    <section>
      <h1>Charging history</h1>
      <Message error={error} />
      {done.length > 0 && (
        <div className="tiles">
          <div className="tile"><span>Sessions</span><strong>{done.length}</strong></div>
          <div className="tile"><span>Energy</span><strong>{kwh(total.e)}</strong></div>
          <div className="tile"><span>Spent</span><strong>{sar(total.c)}</strong></div>
        </div>
      )}
      {data && !done.length && <Empty>No charging sessions yet.</Empty>}
      {done.length > 0 && (
        <div className="card scroll-x">
          <table className="table">
            <thead><tr><th>Date</th><th>Station</th><th>Energy</th><th>Cost</th><th>Payment</th><th /></tr></thead>
            <tbody>
              {done.map((s) => (
                <tr key={s.id}>
                  <td>{dateTime(s.started_at)}</td><td>{s.station_name} · {s.charger_label}</td><td>{kwh(s.energy_kwh)}</td>
                  <td>{sar(s.cost)}</td><td><Badge value={s.payment_status || 'Pending'} /></td>
                  <td><button className="btn small" onClick={() => setOpen(s)}>{s.payment_status === 'Paid' ? 'Receipt' : 'Pay now'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <Receipt session={open} onClose={() => setOpen(null)} onPaid={reload} />}
    </section>
  );
}
