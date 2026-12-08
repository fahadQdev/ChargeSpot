import { useState } from 'react';
import { api, confirmAction } from '../../api.js';
import { Badge, Field, Message, Modal, useLoad } from '../../components/ui.jsx';
import { hhmm } from '../../format.js';

const NEW_STATION = { name: '', address: '', lat: '', lng: '', open_time: '00:00', close_time: '23:59' };
const NEW_CHARGER = { label: '', connector_type: 'CCS2', current_type: 'DC', power_kw: '', price_per_kwh: '' };

export default function Stations() {
  const stations = useLoad(() => api('/admin/stations'));
  const [selected, setSelected] = useState(null);
  const chargers = useLoad(() => (selected ? api(`/admin/stations/${selected}/chargers`) : Promise.resolve([])), [selected]);
  const [sForm, setSForm] = useState(null);
  const [cForm, setCForm] = useState(null);
  const [msg, setMsg] = useState({});

  const run = async (fn, ok) => { try { await fn(); setMsg({ success: ok }); return true; } catch (e) { setMsg({ error: e.message }); return false; } };
  const saveStation = async (e) => {
    e.preventDefault();
    const { id, ...body } = sForm;
    if (await run(() => api(id ? `/admin/stations/${id}` : '/admin/stations', { method: id ? 'PUT' : 'POST', body }), id ? 'Station updated.' : 'Station created.')) {
      setSForm(null); stations.reload();
    }
  };
  const saveCharger = async (e) => {
    e.preventDefault();
    const { id, status, ...body } = cForm;
    if (await run(() => api(id ? `/admin/chargers/${id}` : `/admin/stations/${selected}/chargers`, { method: id ? 'PUT' : 'POST', body }), id ? 'Charger updated.' : 'Charger added.')) {
      setCForm(null); chargers.reload(); stations.reload();
    }
  };
  const sel = stations.data?.find((s) => s.id === selected);

  return (
    <section>
      <div className="row between"><h1>Stations and chargers</h1><button className="btn primary" onClick={() => setSForm(NEW_STATION)}>Add station</button></div>
      <Message {...msg} error={msg.error || stations.error} />
      <div className="card scroll-x">
        <table className="table">
          <thead><tr><th>Name</th><th>Address</th><th>Hours</th><th>Chargers</th><th /></tr></thead>
          <tbody>
            {stations.data?.map((s) => (
              <tr key={s.id} className={selected === s.id ? 'selected' : ''}>
                <td><strong>{s.name}</strong><br /><small className="muted">{s.lat.toFixed(4)}, {s.lng.toFixed(4)}</small></td>
                <td>{s.address}</td><td className="nowrap">{hhmm(s.open_time)}–{hhmm(s.close_time)}</td><td>{s.charger_count}</td>
                <td className="right nowrap">
                  <button className="btn small" onClick={() => setSelected(s.id)}>Chargers</button>{' '}
                  <button className="btn small" onClick={() => setSForm({ id: s.id, name: s.name, address: s.address, lat: s.lat, lng: s.lng, open_time: hhmm(s.open_time), close_time: hhmm(s.close_time) })}>Edit</button>{' '}
                  <button className="btn small danger" onClick={async () => { if (confirmAction(`Delete ${s.name}?`) && await run(() => api(`/admin/stations/${s.id}`, { method: 'DELETE' }), 'Station deleted.')) { if (selected === s.id) setSelected(null); stations.reload(); } }}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sel && (
        <div className="card">
          <div className="row between"><h2>Chargers at {sel.name}</h2><button className="btn primary" onClick={() => setCForm(NEW_CHARGER)}>Add charger</button></div>
          <table className="table">
            <thead><tr><th>Label</th><th>Connector</th><th>Power</th><th>Price</th><th>Status</th><th /></tr></thead>
            <tbody>
              {chargers.data?.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.label}</strong> <small className="muted">#{c.id}</small></td><td>{c.connector_type} ({c.current_type})</td>
                  <td>{c.power_kw} kW</td><td>{Number(c.price_per_kwh).toFixed(2)} SAR/kWh</td>
                  <td>
                    <Badge value={c.status} />{' '}
                    <select aria-label="Set status" value={c.status} onChange={async (e) => { await run(() => api(`/admin/chargers/${c.id}/status`, { method: 'PATCH', body: { status: e.target.value } }), 'Status changed.'); chargers.reload(); }}>
                      {['Available', 'Reserved', 'Occupied', 'Out of Service'].map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </td>
                  <td className="right nowrap">
                    <button className="btn small" onClick={() => setCForm({ ...c })}>Edit</button>{' '}
                    <button className="btn small danger" onClick={async () => { if (confirmAction(`Delete charger ${c.label}?`) && await run(() => api(`/admin/chargers/${c.id}`, { method: 'DELETE' }), 'Charger deleted.')) { chargers.reload(); stations.reload(); } }}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sForm && (
        <Modal title={sForm.id ? 'Edit station' : 'New station'} onClose={() => setSForm(null)}>
          <form onSubmit={saveStation} className="stack">
            <Field label="Name"><input value={sForm.name} onChange={(e) => setSForm({ ...sForm, name: e.target.value })} required /></Field>
            <Field label="Address"><input value={sForm.address} onChange={(e) => setSForm({ ...sForm, address: e.target.value })} required /></Field>
            <div className="row gap">
              <Field label="Latitude"><input type="number" step="any" value={sForm.lat} onChange={(e) => setSForm({ ...sForm, lat: e.target.value })} required /></Field>
              <Field label="Longitude"><input type="number" step="any" value={sForm.lng} onChange={(e) => setSForm({ ...sForm, lng: e.target.value })} required /></Field>
            </div>
            <div className="row gap">
              <Field label="Opens"><input type="time" value={sForm.open_time} onChange={(e) => setSForm({ ...sForm, open_time: e.target.value })} /></Field>
              <Field label="Closes"><input type="time" value={sForm.close_time} onChange={(e) => setSForm({ ...sForm, close_time: e.target.value })} /></Field>
            </div>
            <button className="btn primary">Save station</button>
          </form>
        </Modal>
      )}
      {cForm && (
        <Modal title={cForm.id ? 'Edit charger' : 'New charger'} onClose={() => setCForm(null)}>
          <form onSubmit={saveCharger} className="stack">
            <Field label="Label"><input value={cForm.label} onChange={(e) => setCForm({ ...cForm, label: e.target.value })} required /></Field>
            <div className="row gap">
              <Field label="Connector"><select value={cForm.connector_type} onChange={(e) => setCForm({ ...cForm, connector_type: e.target.value })}>{['Type2', 'CCS2', 'CHAdeMO', 'GB/T'].map((c) => <option key={c}>{c}</option>)}</select></Field>
              <Field label="Current"><select value={cForm.current_type} onChange={(e) => setCForm({ ...cForm, current_type: e.target.value })}><option>AC</option><option>DC</option></select></Field>
            </div>
            <div className="row gap">
              <Field label="Power (kW)"><input type="number" step="0.1" value={cForm.power_kw} onChange={(e) => setCForm({ ...cForm, power_kw: e.target.value })} required /></Field>
              <Field label="Price (SAR/kWh)"><input type="number" step="0.01" value={cForm.price_per_kwh} onChange={(e) => setCForm({ ...cForm, price_per_kwh: e.target.value })} required /></Field>
            </div>
            <button className="btn primary">Save charger</button>
          </form>
        </Modal>
      )}
    </section>
  );
}
