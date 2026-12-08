import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { MapPin, CalendarCheck, BatteryCharging, History, User, Bell, LogOut, LayoutDashboard, Building2,
  TriangleAlert, Users, FileBarChart, ShieldCheck, RotateCcw, Menu, LogIn } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { api, DEMO } from '../api.js';
import Permissions from './Permissions.jsx';
import StationLogo from './StationLogo.jsx';

const DRIVER = [['/find', 'Find & book', MapPin], ['/bookings', 'My bookings', CalendarCheck], ['/charging', 'Charge now', BatteryCharging],
  ['/history', 'History & receipts', History], ['/profile', 'Vehicles & cards', User]];
const ADMIN = [['/admin', 'Overview', LayoutDashboard], ['/admin/stations', 'Stations & chargers', Building2], ['/admin/alerts', 'Alerts', TriangleAlert],
  ['/admin/users', 'People', Users], ['/admin/reports', 'Reports', FileBarChart], ['/admin/system', 'History & backups', ShieldCheck]];

export default function LayoutV2() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!user) return undefined;
    const load = () => api('/me/notifications').then((n) => setUnread(n.filter((x) => !x.is_read).length)).catch(() => {});
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [user]);
  useEffect(() => setOpen(false), [loc.pathname]);

  const links = user?.role === 'admin' ? ADMIN : user ? DRIVER : [['/find', 'Find stations', MapPin]];
  return (
    <div className="shell">
      <aside className={`side ${open ? 'open' : ''}`}>
        <div className="side-brand"><StationLogo size={34} /> ChargeSpot</div>
        {user && (
          <div className="who">
            <span className="avatar">{user.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
            <span><strong>{user.name}</strong><small>{user.email}</small></span>
          </div>
        )}
        <nav className="side-nav">
          {links.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === '/admin'}><Icon size={18} aria-hidden="true" /> {label}</NavLink>
          ))}
          {user && <NavLink to="/notifications"><Bell size={18} aria-hidden="true" /> Notifications{unread > 0 && <span className="count">{unread}</span>}</NavLink>}
        </nav>
        <Permissions role={user?.role || 'guest'} />
        <div className="side-foot">
          {user ? <button className="side-btn" onClick={() => { logout(); nav('/welcome'); }}><LogOut size={16} aria-hidden="true" /> Log out</button>
            : <button className="side-btn" onClick={() => nav('/welcome')}><LogIn size={16} aria-hidden="true" /> Log in</button>}
          {DEMO && (
            <button className="side-btn" onClick={async () => { const m = await import('../mock/server.js'); m.resetDemo(); logout(); window.location.reload(); }}>
              <RotateCcw size={16} aria-hidden="true" /> Reset demo data
            </button>
          )}
        </div>
      </aside>
      <div className="main">
        <header className="mobile-top">
          <button className="icon-btn" onClick={() => setOpen(!open)} aria-label="Menu"><Menu size={22} /></button>
          <span className="side-brand dark"><StationLogo size={30} /> ChargeSpot</span>
        </header>
        {DEMO && <div className="demo-strip">Demo version · sample data kept in this browser only</div>}
        <main className="content"><Outlet /></main>
      </div>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
    </div>
  );
}
