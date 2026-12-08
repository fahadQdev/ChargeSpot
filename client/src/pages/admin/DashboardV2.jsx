import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { TriangleAlert, BatteryCharging, Coins, Gauge, CalendarClock } from 'lucide-react';
import { api } from '../../api.js';
import { Message, useLoad } from '../../components/ui.jsx';
import { kwh, sar } from '../../format.js';
import BarChart from './BarChart.jsx';

const DOT = { Available: 'ok', Reserved: 'info', Occupied: 'warn', 'Out of Service': 'bad' };

export default function DashboardV2() {
  const d = useLoad(() => api('/admin/dashboard'));
  const t = useLoad(() => api('/admin/trends?days=14'));
  const st = useLoad(() => api('/admin/stations').then((list) => Promise.all(list.map((s) => api(`/admin/stations/${s.id}/chargers`).then((c) => ({ ...s, chargers: c }))))));
  useEffect(() => { const x = setInterval(() => { d.reload(); st.reload(); }, 10000); return () => clearInterval(x); }, [d.reload, st.reload]);
  const k = d.data;
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Riyadh' });

  return (
    <section>
      <div className="row between wrap"><h1>Network overview</h1><span className="muted">{today}</span></div>
      <Message error={d.error || t.error || st.error} />
      {k && (
        <div className="kpi-band">
          <div className="kpi"><Coins size={20} aria-hidden="true" /><span>Revenue today</span><strong>{sar(k.revenue_today)}</strong><small>{sar(k.revenue_30d)} in 30 days</small></div>
          <div className="kpi"><BatteryCharging size={20} aria-hidden="true" /><span>Sessions today</span><strong>{k.sessions_today}</strong><small>{k.active_sessions} charging right now</small></div>
          <div className="kpi"><Gauge size={20} aria-hidden="true" /><span>Energy today</span><strong>{kwh(k.energy_today)}</strong><small>occupancy {k.occupancy_pct}%</small></div>
          <div className="kpi"><CalendarClock size={20} aria-hidden="true" /><span>Upcoming bookings</span><strong>{k.upcoming_reservations}</strong><small>{k.active_drivers} active drivers</small></div>
          <Link to="/admin/alerts" className={`kpi alert ${k.open_alerts ? 'hot' : ''}`}><TriangleAlert size={20} aria-hidden="true" /><span>Open alerts</span><strong>{k.open_alerts}</strong><small>{k.open_alerts ? 'Needs attention' : 'All clear'}</small></Link>
        </div>
      )}

      <div className="card">
        <div className="row between wrap"><h2>Live charger board</h2>
          <div className="legend small"><span><i className="dot slot-ok" />Free</span><span><i className="dot slot-info" />Reserved</span><span><i className="dot slot-warn" />Charging</span><span><i className="dot slot-bad" />Out of service</span></div>
        </div>
        <div className="board">
          {st.data?.map((s) => (
            <div key={s.id} className="board-row">
              <div className="board-name"><strong>{s.name}</strong><small>{s.chargers.filter((c) => c.status === 'Available').length} of {s.chargers.length} free</small></div>
              <div className="board-cells">
                {s.chargers.map((c) => (
                  <span key={c.id} className={`cell ${DOT[c.status]}`} title={`${c.label} · ${c.connector_type} ${c.power_kw} kW · ${c.status}`}>
                    <b>{c.label}</b><small>{c.power_kw} kW</small>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {t.data && (
        <>
          <div className="grid-2">
            <div className="card"><BarChart title="Charging sessions per day" data={t.data.days} valueKey="sessions" /></div>
            <div className="card"><BarChart title="Revenue per day (SAR)" data={t.data.days} valueKey="revenue" format={(v) => Math.round(v)} /></div>
          </div>
          <div className="grid-2">
            <div className="card">
              <h2>Busiest chargers · 14 days</h2>
              <ol className="rank">
                {t.data.top_chargers.map((c) => (
                  <li key={c.id}><span><strong>{c.label}</strong> <small className="muted">{c.station_name}</small></span><span className="nowrap">{c.sessions} sessions · {kwh(c.energy_kwh)}</span></li>
                ))}
              </ol>
            </div>
            <div className="card">
              <h2>Bookings this week</h2>
              <table className="table compact">
                <thead><tr><th>Day</th><th className="right">Made</th><th className="right">Cancelled</th><th className="right">No-shows</th></tr></thead>
                <tbody>{t.data.days.slice(-7).reverse().map((x) => <tr key={x.day}><td>{x.day.slice(5)}</td><td className="right">{x.reservations}</td><td className="right">{x.cancellations}</td><td className="right">{x.no_shows}</td></tr>)}</tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
