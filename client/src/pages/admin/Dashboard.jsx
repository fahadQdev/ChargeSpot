import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { Message, useLoad } from '../../components/ui.jsx';
import { kwh, sar } from '../../format.js';
import BarChart from './BarChart.jsx';

const STATUS = [['Available', 'ok'], ['Reserved', 'info'], ['Occupied', 'warn'], ['Out of Service', 'bad']];

export default function Dashboard() {
  const d = useLoad(() => api('/admin/dashboard'));
  const t = useLoad(() => api('/admin/trends?days=14'));
  useEffect(() => { const x = setInterval(() => d.reload(), 10000); return () => clearInterval(x); }, [d.reload]);
  const k = d.data;
  return (
    <section>
      <h1>Dashboard</h1>
      <Message error={d.error || t.error} />
      {k && (
        <>
          <div className="tiles">
            <div className="tile"><span>Active stations</span><strong>{k.active_stations}</strong><small>{k.total_chargers} chargers</small></div>
            <div className="tile"><span>Sessions today</span><strong>{k.sessions_today}</strong><small>{k.active_sessions} charging now</small></div>
            <div className="tile"><span>Revenue today</span><strong>{sar(k.revenue_today)}</strong><small>{sar(k.revenue_30d)} last 30 days</small></div>
            <div className="tile"><span>Energy today</span><strong>{kwh(k.energy_today)}</strong><small>{k.upcoming_reservations} upcoming bookings</small></div>
            <Link to="/admin/alerts" className={`tile ${k.open_alerts ? 'alert' : ''}`}><span>Open alerts</span><strong>{k.open_alerts}</strong><small>{k.active_drivers} active drivers</small></Link>
          </div>
          <div className="card">
            <div className="row between"><h2>Charger status</h2><span className="muted small">Occupancy {k.occupancy_pct}%</span></div>
            <div className="stackbar" role="img" aria-label="Charger status breakdown">
              {STATUS.map(([s, c]) => k.chargers_by_status[s] > 0 && (
                <div key={s} className={`seg-${c}`} style={{ flex: k.chargers_by_status[s] }} title={`${s}: ${k.chargers_by_status[s]}`} />
              ))}
            </div>
            <div className="legend">
              {STATUS.map(([s, c]) => <span key={s}><i className={`dot seg-${c}`} />{s} <strong>{k.chargers_by_status[s]}</strong></span>)}
            </div>
          </div>
        </>
      )}
      {t.data && (
        <>
          <div className="grid-2">
            <div className="card"><BarChart title="Charging sessions per day (last 14 days)" data={t.data.days} valueKey="sessions" /></div>
            <div className="card"><BarChart title="Revenue per day, SAR (last 14 days)" data={t.data.days} valueKey="revenue" format={(v) => Math.round(v)} /></div>
          </div>
          <div className="grid-2">
            <div className="card">
              <h2>Reservations, cancellations and no-shows</h2>
              <table className="table compact">
                <thead><tr><th>Day</th><th>Bookings made</th><th>Cancelled</th><th>No-shows</th></tr></thead>
                <tbody>{t.data.days.slice(-7).reverse().map((x) => <tr key={x.day}><td>{x.day}</td><td>{x.reservations}</td><td>{x.cancellations}</td><td>{x.no_shows}</td></tr>)}</tbody>
              </table>
            </div>
            <div className="card">
              <h2>Busiest chargers (14 days)</h2>
              <table className="table compact">
                <thead><tr><th>Charger</th><th>Station</th><th>Sessions</th><th>Energy</th></tr></thead>
                <tbody>{t.data.top_chargers.map((c) => <tr key={c.id}><td>{c.label}</td><td>{c.station_name}</td><td>{c.sessions}</td><td>{kwh(c.energy_kwh)}</td></tr>)}</tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
