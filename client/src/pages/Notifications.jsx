import { api } from '../api.js';
import { Empty, Message, useLoad } from '../components/ui.jsx';
import { dateTime } from '../format.js';

export default function Notifications() {
  const { data, error, reload } = useLoad(() => api('/me/notifications'));
  const readAll = async () => { await api('/me/notifications/read-all', { method: 'POST' }); reload(); };
  return (
    <section>
      <div className="row between"><h1>Notifications</h1><button className="btn" onClick={readAll}>Mark all as read</button></div>
      <Message error={error} />
      {data && !data.length && <Empty>No notifications yet.</Empty>}
      <ul className="list">
        {data?.map((n) => (
          <li key={n.id} className={`card notif ${n.is_read ? '' : 'unread'}`}>
            <div>{n.message}</div>
            <small className="muted">{dateTime(n.created_at)} · {n.type.replace('_', ' ')}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}
