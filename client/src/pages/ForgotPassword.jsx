import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Field, Message } from '../components/ui.jsx';

export default function ForgotPassword() {
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [pw, setPw] = useState('');
  const [demo, setDemo] = useState('');
  const [msg, setMsg] = useState({});

  const request = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/auth/forgot-password', { method: 'POST', body: { email } });
      setDemo(r.demo_otp || ''); setStep(2); setMsg({ success: r.message });
    } catch (err) { setMsg({ error: err.message }); }
  };
  const reset = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/auth/reset-password', { method: 'POST', body: { email, otp, new_password: pw } });
      setStep(3); setMsg({ success: r.message });
    } catch (err) { setMsg({ error: err.message }); }
  };
  return (
    <div className="auth-card card">
      <h1>Reset password</h1>
      <Message {...msg} />
      {step === 1 && (
        <form onSubmit={request} className="stack">
          <Field label="Account email"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <button className="btn primary">Send reset code</button>
        </form>
      )}
      {step === 2 && (
        <form onSubmit={reset} className="stack">
          {demo && <div className="demo-box small">Email sending is simulated in this release. Your code is <strong>{demo}</strong>.</div>}
          <Field label="6-digit code"><input required value={otp} onChange={(e) => setOtp(e.target.value)} inputMode="numeric" maxLength={6} /></Field>
          <Field label="New password" hint="At least 8 characters with upper-case, lower-case and a digit"><input type="password" required value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          <button className="btn primary">Set new password</button>
        </form>
      )}
      {step === 3 && <Link className="btn primary" to="/login">Go to login</Link>}
    </div>
  );
}
