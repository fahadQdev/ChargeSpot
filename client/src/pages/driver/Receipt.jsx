import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Badge, Message, Modal } from '../../components/ui.jsx';
import { dateTime, kwh, sar } from '../../format.js';

export default function Receipt({ session, onClose, title = 'Receipt', onPaid }) {
  const [s, setS] = useState(session);
  const [methods, setMethods] = useState([]);
  const [pm, setPm] = useState('');
  const [msg, setMsg] = useState({});
  useEffect(() => { api('/me/payment-methods').then((m) => { setMethods(m); if (m[0]) setPm(String((m.find((x) => x.is_default) || m[0]).id)); }); }, []);

  const pay = async () => {
    try {
      const p = await api(`/sessions/${s.id}/pay`, { method: 'POST', body: { payment_method_id: Number(pm) } });
      setS({ ...s, payment_status: p.status, receipt_no: p.receipt_no });
      setMsg(p.status === 'Paid' ? { success: 'Payment successful.' } : { error: 'Payment was declined. Try another card.' });
      if (onPaid) onPaid();
    } catch (e) { setMsg({ error: e.message }); }
  };
  return (
    <Modal title={title} onClose={onClose}>
      <Message {...msg} />
      <div className="receipt">
        <div className="row between"><strong>ChargeSpot</strong><Badge value={s.payment_status || 'Pending'} /></div>
        {s.receipt_no && <div className="small">Receipt <span className="mono">{s.receipt_no}</span></div>}
        <hr />
        <div className="row between"><span>Station</span><span>{s.station_name} · {s.charger_label}</span></div>
        <div className="row between"><span>Booking</span><span className="mono">{s.reference || '-'}</span></div>
        <div className="row between"><span>Started</span><span>{dateTime(s.started_at)}</span></div>
        <div className="row between"><span>Ended</span><span>{dateTime(s.ended_at)}</span></div>
        <div className="row between"><span>Energy</span><span>{kwh(s.energy_kwh)}</span></div>
        <div className="row between"><span>Price</span><span>{Number(s.price_per_kwh).toFixed(2)} SAR/kWh</span></div>
        <hr />
        <div className="row between total"><span>Total</span><span>{sar(s.cost)}</span></div>
        {s.card_last4 && <div className="small muted">Paid with {s.card_brand} •••• {s.card_last4}</div>}
      </div>
      {s.payment_status !== 'Paid' && (
        <div className="stack">
          {methods.length ? (
            <div className="row gap end">
              <select value={pm} onChange={(e) => setPm(e.target.value)}>{methods.map((m) => <option key={m.id} value={m.id}>{m.brand} •••• {m.last4}</option>)}</select>
              <button className="btn primary" onClick={pay}>Pay {sar(s.cost)}</button>
            </div>
          ) : <p>Add a card in your profile to pay.</p>}
        </div>
      )}
    </Modal>
  );
}
