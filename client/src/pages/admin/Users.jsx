import { useState } from 'react';
import { api, confirmAction } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { Badge, Field, Message, Modal, useLoad } from '../../components/ui.jsx';
import { dateTime } from '../../format.js';

export default function Users() {
  const { user: me } = useAuth();
  const [q, setQ] = useState('');
  const users = useLoad(() => api('/admin/users' + (q ? `?q=${encodeURIComponent(q)}` : '')), [q]);
  const [msg, setMsg] = useState({});
  const [form, setForm] = useState(null);
  const act = async (path, method, ok) => {
    try { await api(path, { method }); setMsg({ success: ok }); users.reload(); } catch (e) { setMsg({ error: e.message }); }
  };
  const create = async (e) => {
    e.preventDefault();
    try { await api('/admin/users', { method: 'POST', body: form }); setForm(null); setMsg({ success: 'User created.' }); users.reload(); }
    catch (err) { setMsg({ error: err.message }); }
  };
  return (
    <section>
      <div className="row between wrap"><h1>User accounts</h1>
        <div className="row gap"><input placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn primary" onClick={() => setForm({ name: '', email: '', phone: '', password: '', role: 'admin' })}>Add user</button></div>
      </div>
      <Message {...msg} error={msg.error || users.error} />
      <div className="card scroll-x">
        <table className="table">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Bookings</th><th>Joined</th><th /></tr></thead>
          <tbody>{users.data?.map((u) => (
            <tr key={u.id}>
              <td>{u.name}</td><td>{u.email}</td><td>{u.role}</td><td><Badge value={u.status} /></td><td>{u.reservations}</td>
              <td className="nowrap">{dateTime(u.created_at)}</td>
              <td className="right nowrap">{u.id !== me.id && (<>
                {u.status === 'active'
                  ? <button className="btn small" onClick={() => act(`/admin/users/${u.id}/suspend`, 'POST', `${u.name} suspended.`)}>Suspend</button>
                  : <button className="btn small" onClick={() => act(`/admin/users/${u.id}/reactivate`, 'POST', `${u.name} reactivated.`)}>Reactivate</button>}{' '}
                <button className="btn small danger" onClick={() => confirmAction(`Delete ${u.name}?`) && act(`/admin/users/${u.id}`, 'DELETE', 'User deleted.')}>Delete</button>
              </>)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {form && (
        <Modal title="Add user" onClose={() => setForm(null)}>
          <form onSubmit={create} className="stack">
            {['name', 'email', 'phone', 'password'].map((k) => (
              <Field key={k} label={k[0].toUpperCase() + k.slice(1)}><input type={k === 'password' ? 'password' : 'text'} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} required /></Field>
            ))}
            <Field label="Role"><select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}><option value="admin">Admin</option><option value="driver">Driver</option></select></Field>
            <button className="btn primary">Create</button>
          </form>
        </Modal>
      )}
    </section>
  );
}
