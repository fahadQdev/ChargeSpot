import { useCallback, useEffect, useState } from 'react';

export function useLoad(fn, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(() => {
    setLoading(true);
    return fn().then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

const STATUS_CLASS = {
  Available: 'ok', Confirmed: 'info', CheckedIn: 'warn', Completed: 'muted', Cancelled: 'muted', Expired: 'bad',
  Reserved: 'info', Occupied: 'warn', 'Out of Service': 'bad', Paid: 'ok', Failed: 'bad', Pending: 'warn',
  Active: 'warn', Open: 'bad', Resolved: 'ok', active: 'ok', suspended: 'bad',
};
const LABEL = { CheckedIn: 'Checked in' };

export function Badge({ value }) {
  return <span className={`badge ${STATUS_CLASS[value] || 'muted'}`}>{LABEL[value] || value}</span>;
}

export function Message({ error, success }) {
  if (error) return <div className="msg error" role="alert">{error}</div>;
  if (success) return <div className="msg success" role="status">{success}</div>;
  return null;
}

export function Modal({ title, onClose, children }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="Close">×</button></div>
        {children}
      </div>
    </div>
  );
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function Field({ label, children, hint }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
