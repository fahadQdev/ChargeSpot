import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Car, ShieldCheck, Eye, EyeOff, ArrowLeft } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { Message } from '../components/ui.jsx';
import StationLogo from '../components/StationLogo.jsx';

export const DEMO_ACCOUNTS = {
  driver: { email: 'ahmed.driver@chargespot.sa', password: 'Charge@2026' },
  admin: { email: 'network.admin@chargespot.sa', password: 'Network@2026' },
};

const ROLES = [
  { key: 'driver', label: 'Driver', icon: Car, text: 'Find a charger, book a slot, charge and pay.' },
  { key: 'admin', label: 'Administrator', icon: ShieldCheck, text: 'Run the network: stations, alerts, people, reports.' },
];

export default function LoginV2() {
  const { login, user } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const role = params.get('role') === 'admin' ? 'admin' : 'driver';
  const R = ROLES.find((r) => r.key === role);
  const [form, setForm] = useState({ email: '', password: '' });
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={user.role === 'admin' ? '/admin' : '/find'} replace />;

  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const u = await login(form.email, form.password);
      nav(u.role === 'admin' ? '/admin' : '/find');
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <div className="login2">
      <section className="login2-art" aria-hidden="true">
        <div className="login2-brand"><StationLogo size={40} bg="#fff" fg="#d7192a" /> ChargeSpot</div>
        <svg className="login2-scene" viewBox="0 0 320 260">
          <ellipse cx="160" cy="236" rx="150" ry="14" fill="#00000026" />
          <rect x="60" y="40" width="86" height="190" rx="14" fill="#fff" />
          <rect x="74" y="58" width="58" height="44" rx="6" fill="#d7192a" />
          <path d="M106 64 94 82h10l-5 14 14-19h-10z" fill="#fff" />
          <circle cx="103" cy="138" r="13" fill="none" stroke="#d7192a" strokeWidth="5" />
          <rect x="74" y="168" width="58" height="8" rx="4" fill="#f3c5ca" />
          <rect x="74" y="182" width="40" height="8" rx="4" fill="#f3c5ca" />
          <rect x="48" y="222" width="110" height="12" rx="6" fill="#fff" />
          <path d="M146 90h18a12 12 0 0 1 12 12v74a18 18 0 0 0 18 18h18" fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="round" />
          <rect x="208" y="180" width="28" height="30" rx="7" fill="#fff" />
          <path d="M216 210v10M228 210v10" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
          <circle cx="268" cy="60" r="22" fill="#ffffff26" />
          <circle cx="268" cy="60" r="10" fill="#ffffff55" />
        </svg>
        <p className="login2-line">Find a charger.<br />Book it. Charge. Pay.</p>
      </section>

      <section className="login2-form">
        <Link to="/welcome" className="back-link"><ArrowLeft size={16} aria-hidden="true" /> Change account type</Link>
        <div className="role-head">
          <span className="role-icon small"><R.icon size={24} aria-hidden="true" /></span>
          <div><h1>{role === 'admin' ? 'Administrator login' : 'Driver login'}</h1><p className="muted">{R.text}</p></div>
        </div>
        <Message error={error} />
        <form onSubmit={submit} className="stack">
          <label className="field"><span>Email</span>
            <input type="email" required value={form.email} autoComplete="email" onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder={role === 'admin' ? 'name@chargespot.sa' : 'you@example.com'} /></label>
          <label className="field"><span>Password</span>
            <span className="pw">
              <input type={show ? 'text' : 'password'} required value={form.password} autoComplete="current-password"
                onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <button type="button" className="pw-eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </span>
          </label>
          <button className="btn primary wide" disabled={busy}>{busy ? 'Signing in…' : `Sign in as ${role === 'admin' ? 'administrator' : 'driver'}`}</button>
        </form>
        <div className="demo-login">
          <strong>Demo {role === 'admin' ? 'administrator' : 'driver'} account</strong>
          <span>Email: <span className="mono">{DEMO_ACCOUNTS[role].email}</span></span>
          <span>Password: <span className="mono">{DEMO_ACCOUNTS[role].password}</span></span>
        </div>
        <div className="row between small login2-links">
          <Link to="/forgot-password">Forgot password?</Link>
          {role === 'driver' ? <Link to="/register">New driver? Create an account</Link> : <span className="muted">Admin accounts are created by an administrator</span>}
        </div>
      </section>
    </div>
  );
}
