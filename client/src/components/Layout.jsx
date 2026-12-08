import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '../auth.jsx';
import { api, DEMO } from '../api.js';

const DRIVER_LINKS = [
  ['/find', 'Find stations'], ['/bookings', 'My bookings'], ['/charging', 'Charging'],
  ['/history', 'History'], ['/profile', 'Profile'],
];
const ADMIN_LINKS = [
  ['/admin', 'Dashboard'], ['/admin/stations', 'Stations'], ['/admin/alerts', 'Alerts'],
  ['/admin/users', 'Users'], ['/admin/reports', 'Reports'], ['/admin/system', 'Audit & backups'],
];

export default function Layout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!user) return undefined;
    const load = () => api('/me/notifications').then((n) => setUnread(n.filter((x) => !x.is_read).length)).catch(() => {});
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [user]);

  const links = user?.role === 'admin' ? ADMIN_LINKS : user ? DRIVER_LINKS : [['/find', 'Find stations']];
  return (
    <div className="app">
      <header className="topbar">
        <NavLink to={user?.role === 'admin' ? '/admin' : '/find'} className="brand">
          <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#0f766e" /><path d="M18 4 8 18h7l-2 10 11-15h-7z" fill="#fff" /></svg> ChargeSpot{user?.role === 'admin' && <span className="tag">Admin</span>}
        </NavLink>
        <button className="menu-btn" onClick={() => setOpen(!open)} aria-label="Menu">☰</button>
        <nav className={open ? 'open' : ''} onClick={() => setOpen(false)}>
          {links.map(([to, label]) => <NavLink key={to} to={to} end={to === '/admin'}>{label}</NavLink>)}
          {user ? (
            <>
              <NavLink to="/notifications" className="bell">Notifications{unread > 0 && <span className="count">{unread}</span>}</NavLink>
              <button className="link-btn" onClick={() => { logout(); nav('/login'); }}>Log out</button>
            </>
          ) : <NavLink to="/login">Log in</NavLink>}
        </nav>
      </header>
      {DEMO && (
        <div className="demo-banner">
          Demo version: data is saved in this browser only.
          <button className="link-btn" onClick={async () => { const m = await import('../mock/server.js'); m.resetDemo(); logout(); window.location.reload(); }}>Reset demo data</button>
        </div>
      )}
      <main className="content"><Outlet /></main>
      <footer className="footer">ChargeSpot v1.0 · CS 1350 Software Engineering 1 · Group 2</footer>
    </div>
  );
}
