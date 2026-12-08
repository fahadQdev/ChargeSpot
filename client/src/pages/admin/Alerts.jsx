import { useState } from 'react';
import { api, DEMO } from '../../api.js';
import { Badge, Empty, Message, useLoad } from '../../components/ui.jsx';
import { dateTime } from '../../format.js';

export default function Alerts() {
  const [filter, setFilter] = useState('Open');
  const alerts = useLoad(() => api(`/admin/alerts?status=${filter}`), [filter]);
  const log = useLoad(() => api('/admin/sensor-log'));
  const [msg, setMsg] = useState({});
  const resolve = async (id) => {
    try { await api(`/admin/alerts/${id}/resolve`, { method: 'POST' }); setMsg({ success: 'Alert resolved and charger returned to service.' }); alerts.reload(); }
    catch (e) { setMsg({ error: e.message }); }
  };
  return (
    <section>
      <div className="row between wrap"><h1>Charger alerts</h1>
        <div className="seg">{['Open', 'Resolved', 'all'].map((f) => <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : f}</button>)}</div>
      </div>
      <Message {...msg} />
      {DEMO && (
        <div className="card row gap wrap">
          <span>Simulate a sensor message: charger</span>
          <select id="simc" defaultValue="5">{Array.from({ length: 20 }, (_, i) => <option key={i + 1} value={i + 1}>#{i + 1}</option>)}<option value="999">#999 (unknown)</option></select>
          <button className="btn primary" onClick={async () => {
            try { await api('/admin/simulate-fault', { method: 'POST', body: { charger_id: Number(document.getElementById('simc').value), message: 'Overheating' } }); setMsg({ success: 'Fault message received: the charger is now Out of Service.' }); }
            catch (e) { setMsg({ error: e.message + ' (message rejected and written to the sensor log)' }); }
            alerts.reload(); log.reload();
          }}>Send fault</button>
        </div>
      )}
      {alerts.data && !alerts.data.length && <Empty>No {filter === 'all' ? '' : filter.toLowerCase()} alerts.</Empty>}
      <div className="list">
        {alerts.data?.map((a) => (
          <div key={a.id} className="card booking-row">
            <div><strong>{a.type === 'fault' ? 'Fault' : 'Offline'}</strong> · {a.station_name} · {a.charger_label}<br /><small>{a.message}</small><br /><small className="muted">{dateTime(a.created_at)}{a.resolved_at && ` · resolved ${dateTime(a.resolved_at)}`}</small></div>
            <div className="right"><Badge value={a.status} />{a.status === 'Open' && <><br /><button className="btn small primary" onClick={() => resolve(a.id)}>Mark resolved</button></>}</div>
          </div>
        ))}
      </div>
      <div className="card">
        <div className="row between"><h2>Latest sensor messages</h2><button className="btn small" onClick={log.reload}>Refresh</button></div>
        <div className="scroll-x">
          <table className="table compact">
            <thead><tr><th>Time</th><th>Charger</th><th>Message</th><th>Result</th></tr></thead>
            <tbody>{log.data?.slice(0, 25).map((l) => (
              <tr key={l.id}><td className="nowrap">{dateTime(l.created_at)}</td><td>#{l.charger_ref}</td><td className="mono small">{l.payload}</td>
                <td>{l.accepted ? <span className="badge ok">Accepted</span> : <span className="badge bad">Rejected: {l.reason}</span>}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
