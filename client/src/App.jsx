import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import LayoutV1 from './components/Layout.jsx';
import LayoutV2 from './components/LayoutV2.jsx';
import { UI2 } from './ui.js';

const Layout = UI2 ? LayoutV2 : LayoutV1;
const Login = UI2 ? LoginV2 : LoginV1;
const FindStations = UI2 ? FindStationsV2 : FindStationsV1;
const Dashboard = UI2 ? DashboardV2 : DashboardV1;
import LoginV1 from './pages/Login.jsx';
import LoginV2 from './pages/LoginV2.jsx';
import WelcomeV2 from './pages/WelcomeV2.jsx';
import Register from './pages/Register.jsx';
import ForgotPassword from './pages/ForgotPassword.jsx';
import Notifications from './pages/Notifications.jsx';
import FindStationsV1 from './pages/driver/FindStations.jsx';
import FindStationsV2 from './pages/driver/FindStationsV2.jsx';
import StationPage from './pages/driver/StationPage.jsx';
import Booking from './pages/driver/Booking.jsx';
import MyBookings from './pages/driver/MyBookings.jsx';
import Charging from './pages/driver/Charging.jsx';
import History from './pages/driver/History.jsx';
import Profile from './pages/driver/Profile.jsx';
import DashboardV1 from './pages/admin/Dashboard.jsx';
import DashboardV2 from './pages/admin/DashboardV2.jsx';
import Stations from './pages/admin/Stations.jsx';
import Alerts from './pages/admin/Alerts.jsx';
import Users from './pages/admin/Users.jsx';
import Reports from './pages/admin/Reports.jsx';
import System from './pages/admin/System.jsx';

function Guard({ role, children }) {
  const { user, ready } = useAuth();
  if (!ready) return <div className="empty">Loading…</div>;
  if (!user) return <Navigate to={UI2 ? '/welcome' : '/login'} replace />;
  if (role && user.role !== role) return <Navigate to={user.role === 'admin' ? '/admin' : '/find'} replace />;
  return children;
}

export default function App() {
  const { user } = useAuth();
  const home = user?.role === 'admin' ? '/admin' : '/find';
  return (
    <Routes>
      {UI2 && <Route path="/login" element={<Login />} />}
      {UI2 && <Route path="/welcome" element={<WelcomeV2 />} />}
      <Route element={<Layout />}>
        <Route path="/" element={<Navigate to={user ? home : UI2 ? '/welcome' : '/find'} replace />} />
        {!UI2 && <Route path="/login" element={<Login />} />}
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/find" element={<FindStations />} />
        <Route path="/stations/:id" element={<StationPage />} />
        <Route path="/notifications" element={<Guard><Notifications /></Guard>} />
        <Route path="/bookings" element={<Guard role="driver"><MyBookings /></Guard>} />
        <Route path="/bookings/:id" element={<Guard role="driver"><Booking /></Guard>} />
        <Route path="/charging" element={<Guard role="driver"><Charging /></Guard>} />
        <Route path="/history" element={<Guard role="driver"><History /></Guard>} />
        <Route path="/profile" element={<Guard role="driver"><Profile /></Guard>} />
        <Route path="/admin" element={<Guard role="admin"><Dashboard /></Guard>} />
        <Route path="/admin/stations" element={<Guard role="admin"><Stations /></Guard>} />
        <Route path="/admin/alerts" element={<Guard role="admin"><Alerts /></Guard>} />
        <Route path="/admin/users" element={<Guard role="admin"><Users /></Guard>} />
        <Route path="/admin/reports" element={<Guard role="admin"><Reports /></Guard>} />
        <Route path="/admin/system" element={<Guard role="admin"><System /></Guard>} />
        <Route path="*" element={<div className="empty">Page not found.</div>} />
      </Route>
    </Routes>
  );
}
