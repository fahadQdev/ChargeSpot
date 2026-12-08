import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { Field, Message } from '../../components/ui.jsx';
import { dateTime, kwh, sar } from '../../format.js';
import Receipt from './Receipt.jsx';
import { UI2 } from '../../ui.js';
import ActionList from '../../components/ActionList.jsx';
import { PlugZap } from 'lucide-react';

export default function Charging() {
  const [session, setSession] = useState(undefined);
  const [ref, setRef] = useState('');
  const [msg, setMsg] = useState({});
  const [finished, setFinished] = useState(null);

  useEffect(() => {
    let lastId = null;
    const load = () => api('/sessions/active').then((s) => {
      if (!s && lastId) {
        // Session ended by the charger sensor: fetch the result for the receipt.
        const endedId = lastId;
        api('/me/sessions').then((all) => { const f = all.find((x) => x.id === endedId); if (f) setFinished(f); });
      }
      lastId = s?.id || null;
      setSession(s);
    }).catch((e) => setMsg({ error: e.message }));
    load();
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, []);

  const start = async (e) => {
    e.preventDefault(); setMsg({}); setFinished(null);
    try { setSession(await api('/sessions/start', { method: 'POST', body: { reference: ref } })); }
    catch (err) { setMsg({ error: err.message }); }
  };
  const stop = async () => {
    try {
      const r = await api(`/sessions/${session.id}/stop`, { method: 'POST' });
      setSession(null);
      const all = await api('/me/sessions');
      setFinished(all.find((x) => x.id === r.session.id));
    } catch (err) { setMsg({ error: err.message }); }
  };

  return (
    <section>
      <h1>Charging</h1>
      <Message {...msg} />
      {session && (
        <div className="card live">
          <div className="pulse" aria-hidden="true" />
          <h2>Charging at {session.station_name} · {session.charger_label}</h2>
          <div className="big">{kwh(session.energy_kwh)}</div>
          <div className="row gap wrap">
            <span className="pill">Cost so far: {sar(Number(session.energy_kwh) * Number(session.price_per_kwh))}</span>
            <span className="pill">{Number(session.price_per_kwh).toFixed(2)} SAR/kWh</span>
            <span className="pill">Started {dateTime(session.started_at)}</span>
            <span className="pill mono">{session.reference}</span>
          </div>
          <p className="small muted">Live readings arrive from the charger sensor every few seconds. Charging stops automatically when your battery is full.</p>
          {UI2 ? (
            <ActionList title="Available now" items={[{ key: 'stop', icon: PlugZap, title: 'Stop charging', tone: 'danger',
              detail: 'Ends the session, calculates the cost and charges your default card', allowed: true, onClick: stop }]} />
          ) : <button className="btn danger" onClick={stop}>Stop charging</button>}
        </div>
      )}
      {session === null && (
        <div className="card">
          <h2>Check in</h2>
          <p className="muted">Scan the QR code at the charger, or type your booking reference.</p>
          <form onSubmit={start} className="row gap wrap end">
            <Field label="Booking reference"><input value={ref} onChange={(e) => setRef(e.target.value.toUpperCase())} placeholder="CS-XXXXXXXX" required /></Field>
            <button className="btn primary">Start charging</button>
          </form>
          <p className="small"><Link to="/bookings">See my bookings</Link></p>
        </div>
      )}
      {finished && <Receipt session={finished} onClose={() => setFinished(null)} title="Charging complete" />}
    </section>
  );
}
