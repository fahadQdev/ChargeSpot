import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { Field, Message } from '../components/ui.jsx';

export default function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault(); setError('');
    if (f.password !== f.confirm) return setError('Passwords do not match');
    try {
      await register({ name: f.name, email: f.email, phone: f.phone, password: f.password });
      nav('/profile?welcome=1');
    } catch (err) { setError(err.message); }
  };
  return (
    <div className="auth-card card">
      <h1>Create driver account</h1>
      <Message error={error} />
      <form onSubmit={submit} className="stack">
        <Field label="Full name"><input required value={f.name} onChange={set('name')} /></Field>
        <Field label="Email"><input type="email" required value={f.email} onChange={set('email')} /></Field>
        <Field label="Mobile number" hint="Saudi format, e.g. 0551234567"><input required value={f.phone} onChange={set('phone')} inputMode="tel" /></Field>
        <Field label="Password" hint="At least 8 characters with upper-case, lower-case and a digit"><input type="password" required value={f.password} onChange={set('password')} /></Field>
        <Field label="Confirm password"><input type="password" required value={f.confirm} onChange={set('confirm')} /></Field>
        <button className="btn primary">Sign up</button>
      </form>
      <p className="small">Already registered? <Link to="/login">Log in</Link></p>
    </div>
  );
}
