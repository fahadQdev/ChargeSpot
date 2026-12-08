import { useState } from 'react';
import { api, download, DEMO } from '../../api.js';
import { Field, Message, useLoad } from '../../components/ui.jsx';
import { kwh, sar } from '../../format.js';

export default function Reports() {
  const [f, setF] = useState({ period: 'daily', from: '', to: '' });
  const qs = () => new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const r = useLoad(() => api('/admin/reports?' + qs()), [f]);
  const [msg, setMsg] = useState({});
  const exp = async (format) => {
    try { const r = await download(`/admin/reports?${qs()}&format=${format}`, `chargespot-${f.period}-report.${format}`); if (r === 'copied') setMsg({ success: 'CSV copied to the clipboard. Paste it into Excel.' }); }
    catch (e) { setMsg({ error: e.message }); }
  };
  return (
    <section>
      <h1>Usage and revenue reports</h1>
      <div className="filters card">
        <Field label="Group by"><select value={f.period} onChange={(e) => setF({ ...f, period: e.target.value })}><option value="daily">Day</option><option value="weekly">Week</option><option value="monthly">Month</option></select></Field>
        <Field label="From"><input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To"><input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <button className="btn" onClick={() => exp('csv')}>{DEMO ? 'Copy CSV' : 'Export CSV'}</button>
        <button className="btn" onClick={() => exp('pdf')}>Export PDF</button>
      </div>
      <Message error={msg.error || r.error} success={msg.success} />
      {r.data && (
        <div className="card scroll-x">
          <table className="table">
            <thead><tr><th>Period</th><th>Reservations</th><th>Cancelled</th><th>No-shows</th><th>Sessions</th><th>Energy</th><th>Revenue</th></tr></thead>
            <tbody>{r.data.rows.map((x) => (
              <tr key={x.period_label}><td>{x.period_label}</td><td>{x.reservations}</td><td>{x.cancelled}</td><td>{x.no_shows}</td><td>{x.sessions}</td><td>{kwh(x.energy_kwh)}</td><td>{sar(x.revenue_sar)}</td></tr>
            ))}</tbody>
            <tfoot><tr><th>Total</th><th>{r.data.totals.reservations}</th><th>{r.data.totals.cancelled}</th><th>{r.data.totals.no_shows}</th><th>{r.data.totals.sessions}</th><th>{kwh(r.data.totals.energy_kwh)}</th><th>{sar(r.data.totals.revenue_sar)}</th></tr></tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
