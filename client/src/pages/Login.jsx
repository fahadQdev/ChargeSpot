import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { Field, Message } from '../components/ui.jsx';

export default function Login() {
  const { login, user } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const u = await login(form.email, form.password);
      nav(u.role === 'admin' ? '/admin' : '/find');
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  if (user) return <Navigate to={user.role === 'admin' ? '/admin' : '/find'} replace />;
  return (
    <div className="auth-card card">
      <h1>Log in</h1>
      <p className="muted">Drivers and administrators use the same login. Your role decides what you can see.</p>
      <Message error={error} />
      <form onSubmit={submit} className="stack">
        <Field label="Email"><input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" /></Field>
        <Field label="Password"><input type="password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="current-password" /></Field>
        <button className="btn primary" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>
      <div className="row between small">
        <Link to="/forgot-password">Forgot password?</Link>
        <Link to="/register">Create a driver account</Link>
      </div>
      <div className="demo-box small">
        <strong>Demo accounts</strong><br />
        Driver: driver@chargespot.sa / Driver@123<br />
        Admin: admin@chargespot.sa / Admin@123
      </div>
    </div>
  );
}
