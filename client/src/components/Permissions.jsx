import { Check, Lock } from 'lucide-react';

const RULES = {
  guest: {
    label: 'Visitor',
    can: ['Search stations on the map', 'See prices, status and opening hours'],
    cannot: ['Reserve a charger (log in as a driver)', 'Admin tools'],
  },
  driver: {
    label: 'Driver',
    can: ['Search and filter stations', 'Reserve, change or cancel your bookings', 'Check in and charge', 'Pay and view receipts', 'Manage your vehicles and cards'],
    cannot: ['See other drivers’ bookings', 'Manage stations or chargers', 'View reports or users'],
  },
  admin: {
    label: 'Admin',
    can: ['Manage stations and chargers', 'Set charger status, resolve alerts', 'Suspend or reactivate users', 'Run reports and backups'],
    cannot: ['Make reservations (drivers only)', 'See full card numbers (never stored)'],
  },
};

export default function Permissions({ role = 'guest' }) {
  const r = RULES[role];
  return (
    <details className="perms">
      <summary>What you can do <span className="role-chip">{r.label}</span></summary>
      <ul>
        {r.can.map((c) => <li key={c} className="yes"><Check size={14} aria-hidden="true" /> {c}</li>)}
        {r.cannot.map((c) => <li key={c} className="no"><Lock size={13} aria-hidden="true" /> {c}</li>)}
      </ul>
    </details>
  );
}
