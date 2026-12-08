import { useState } from 'react';
import { api } from '../../api.js';
import { Message, useLoad } from '../../components/ui.jsx';
import { dateTime } from '../../format.js';

const summarize = (a) => {
  if (a.action === 'status') return `${a.old_value?.status} → ${a.new_value?.status}`;
  if (a.action === 'update' && a.old_value && a.new_value) {
    return Object.keys(a.new_value).filter((k) => JSON.stringify(a.old_value[k]) !== JSON.stringify(a.new_value[k]))
      .map((k) => `${k}: ${a.old_value[k]} → ${a.new_value[k]}`).join(', ') || 'no field changes';
  }
  return (a.new_value || a.old_value)?.name || (a.new_value || a.old_value)?.label || '';
};

export default function System() {
  const audit = useLoad(() => api('/admin/audit'));
  const backups = useLoad(() => api('/admin/backups'));
  const [msg, setMsg] = useState({});
  const [busy, setBusy] = useState(false);
  const backup = async () => {
    setBusy(true);
    try { const r = await api('/admin/backups', { method: 'POST' }); setMsg({ success: `Backup saved: ${r.file}` }); backups.reload(); }
    catch (e) { setMsg({ error: e.message }); } finally { setBusy(false); }
  };
  return (
    <section>
      <h1>Audit log and backups</h1>
      <Message {...msg} />
      <div className="card">
        <div className="row between"><h2>Database backups</h2><button className="btn primary" onClick={backup} disabled={busy}>{busy ? 'Backing up…' : 'Run backup now'}</button></div>
        <p className="small muted">A backup also runs automatically every 24 hours. To restore: <span className="mono">psql "$DATABASE_URL" -f server/backups/&lt;file&gt;.sql</span></p>
        <table className="table compact"><thead><tr><th>File</th><th>Size</th><th>Created</th></tr></thead>
          <tbody>{backups.data?.slice(0, 10).map((b) => <tr key={b.file}><td className="mono">{b.file}</td><td>{(b.size / 1024).toFixed(1)} KB</td><td>{dateTime(b.created_at)}</td></tr>)}</tbody></table>
      </div>
      <div className="card scroll-x">
        <h2>Station and charger change history</h2>
        <table className="table compact">
          <thead><tr><th>Time</th><th>By</th><th>Item</th><th>Action</th><th>Change</th></tr></thead>
          <tbody>{audit.data?.map((a) => (
            <tr key={a.id}><td className="nowrap">{dateTime(a.created_at)}</td><td>{a.changed_by_name || '-'}</td><td>{a.entity} #{a.entity_id}</td><td>{a.action}</td><td className="small">{summarize(a)}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}
