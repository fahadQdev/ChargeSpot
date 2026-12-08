import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Car, ShieldCheck, ChevronRight, MapPin } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import StationLogo from '../components/StationLogo.jsx';

/** First page: the visitor says whether they are a driver or an administrator. */
export default function WelcomeV2() {
  const { user } = useAuth();
  const nav = useNavigate();
  if (user) return <Navigate to={user.role === 'admin' ? '/admin' : '/find'} replace />;
  return (
    <div className="welcome">
      <header className="welcome-top"><StationLogo size={40} /> <span>ChargeSpot</span></header>
      <main className="welcome-main">
        <h1>Welcome to ChargeSpot</h1>
        <p className="muted">EV charging station booking system. Who are you?</p>
        <div className="welcome-roles">
          <button type="button" className="role-card" onClick={() => nav('/login?role=driver')}>
            <span className="role-icon"><Car size={34} aria-hidden="true" /></span>
            <strong>I am a driver</strong>
            <small>Find a charging station, book a time, charge your car and pay.</small>
            <span className="role-go">Continue as driver <ChevronRight size={16} aria-hidden="true" /></span>
          </button>
          <button type="button" className="role-card" onClick={() => nav('/login?role=admin')}>
            <span className="role-icon"><ShieldCheck size={34} aria-hidden="true" /></span>
            <strong>I am an administrator</strong>
            <small>Manage stations and chargers, alerts, users and reports.</small>
            <span className="role-go">Continue as admin <ChevronRight size={16} aria-hidden="true" /></span>
          </button>
        </div>
        <Link to="/find" className="welcome-browse"><MapPin size={16} aria-hidden="true" /> Just browse stations without logging in</Link>
      </main>
      <footer className="welcome-foot">CS 1350 Software Engineering 1 · Group 2</footer>
    </div>
  );
}
