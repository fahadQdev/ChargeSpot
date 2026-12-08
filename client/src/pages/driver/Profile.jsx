import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { Field, Message, useLoad } from '../../components/ui.jsx';

const EMPTY_VEHICLE = { plate_number: '', model: '', connector_type: 'CCS2', battery_kwh: '' };

export default function Profile() {
  const { user, setUser } = useAuth();
  const [params] = useSearchParams();
  const [p, setP] = useState({ name: user.name, phone: user.phone || '' });
  const [msg, setMsg] = useState(params.get('welcome') ? { success: 'Account created. Add your vehicle so we can show compatible chargers.' } : {});
  const vehicles = useLoad(() => api('/me/vehicles'));
  const cards = useLoad(() => api('/me/payment-methods'));
  const [v, setV] = useState(EMPTY_VEHICLE);
  const [editing, setEditing] = useState(null);
  const [card, setCard] = useState({ card_number: '', exp: '', cvc: '' });

  useEffect(() => { setP({ name: user.name, phone: user.phone || '' }); }, [user]);
  const run = async (fn, ok) => { try { await fn(); setMsg({ success: ok }); } catch (e) { setMsg({ error: e.message }); } };

  const saveProfile = (e) => { e.preventDefault(); run(async () => setUser(await api('/me/profile', { method: 'PATCH', body: p })), 'Profile saved.'); };
  const saveVehicle = (e) => {
    e.preventDefault();
    run(async () => {
      if (editing) await api(`/me/vehicles/${editing}`, { method: 'PUT', body: v });
      else await api('/me/vehicles', { method: 'POST', body: v });
      setV(EMPTY_VEHICLE); setEditing(null); vehicles.reload();
    }, editing ? 'Vehicle updated.' : 'Vehicle added.');
  };
  const addCard = (e) => {
    e.preventDefault();
    const [mm, yy] = card.exp.split('/').map((x) => x.trim());
    run(async () => {
      await api('/me/payment-methods', { method: 'POST', body: { card_number: card.card_number, exp_month: Number(mm), exp_year: 2000 + Number(yy), cvc: card.cvc } });
      setCard({ card_number: '', exp: '', cvc: '' }); cards.reload();
    }, 'Card saved. Only the last 4 digits are kept.');
  };

  return (
    <section>
      <h1>My profile</h1>
      <Message {...msg} />
      <div className="grid-2">
        <div className="card">
          <h2>Personal details</h2>
          <form onSubmit={saveProfile} className="stack">
            <Field label="Email"><input value={user.email} disabled /></Field>
            <Field label="Full name"><input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></Field>
            <Field label="Mobile"><input value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} /></Field>
            <button className="btn primary">Save details</button>
          </form>
        </div>
        <div className="card">
          <h2>Payment methods</h2>
          <ul className="plain">
            {cards.data?.map((c) => (
              <li key={c.id} className="row between">
                <span>{c.brand} •••• {c.last4} <small className="muted">exp {String(c.exp_month).padStart(2, '0')}/{String(c.exp_year).slice(2)}</small> {c.is_default && <span className="pill ok">Default</span>}</span>
                <span className="row gap">
                  {!c.is_default && <button className="btn small" onClick={() => run(async () => { await api(`/me/payment-methods/${c.id}/default`, { method: 'POST' }); cards.reload(); }, 'Default card changed.')}>Make default</button>}
                  <button className="btn small danger" onClick={() => run(async () => { await api(`/me/payment-methods/${c.id}`, { method: 'DELETE' }); cards.reload(); }, 'Card removed.')}>Remove</button>
                </span>
              </li>
            ))}
          </ul>
          <form onSubmit={addCard} className="stack">
            <Field label="Card number" hint="Test cards: 4242 4242 4242 4242 (approved), 4000 0000 0000 0002 (declined)"><input value={card.card_number} onChange={(e) => setCard({ ...card, card_number: e.target.value })} inputMode="numeric" required /></Field>
            <div className="row gap">
              <Field label="Expiry (MM/YY)"><input value={card.exp} onChange={(e) => setCard({ ...card, exp: e.target.value })} placeholder="12/29" required /></Field>
              <Field label="CVC"><input value={card.cvc} onChange={(e) => setCard({ ...card, cvc: e.target.value })} inputMode="numeric" maxLength={4} required /></Field>
            </div>
            <button className="btn">Save card</button>
          </form>
        </div>
      </div>
      <div className="card">
        <h2>My vehicles</h2>
        <table className="table">
          <thead><tr><th>Model</th><th>Plate</th><th>Connector</th><th>Battery</th><th /></tr></thead>
          <tbody>
            {vehicles.data?.map((x) => (
              <tr key={x.id}>
                <td>{x.model}</td><td className="mono">{x.plate_number}</td><td>{x.connector_type}</td><td>{x.battery_kwh} kWh</td>
                <td className="right">
                  <button className="btn small" onClick={() => { setEditing(x.id); setV({ plate_number: x.plate_number, model: x.model, connector_type: x.connector_type, battery_kwh: x.battery_kwh }); }}>Edit</button>{' '}
                  <button className="btn small danger" onClick={() => run(async () => { await api(`/me/vehicles/${x.id}`, { method: 'DELETE' }); vehicles.reload(); }, 'Vehicle removed.')}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <form onSubmit={saveVehicle} className="filters">
          <Field label="Model"><input value={v.model} onChange={(e) => setV({ ...v, model: e.target.value })} placeholder="e.g. Lucid Air" required /></Field>
          <Field label="Plate number"><input value={v.plate_number} onChange={(e) => setV({ ...v, plate_number: e.target.value })} placeholder="ABC 1234" required /></Field>
          <Field label="Connector">
            <select value={v.connector_type} onChange={(e) => setV({ ...v, connector_type: e.target.value })}>{['Type2', 'CCS2', 'CHAdeMO', 'GB/T'].map((c) => <option key={c}>{c}</option>)}</select>
          </Field>
          <Field label="Battery (kWh)"><input type="number" step="0.1" value={v.battery_kwh} onChange={(e) => setV({ ...v, battery_kwh: e.target.value })} required /></Field>
          <button className="btn primary">{editing ? 'Save vehicle' : 'Add vehicle'}</button>
          {editing && <button type="button" className="btn" onClick={() => { setEditing(null); setV(EMPTY_VEHICLE); }}>Cancel</button>}
        </form>
      </div>
    </section>
  );
}
