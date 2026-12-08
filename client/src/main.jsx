import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import 'leaflet/dist/leaflet.css';
import App from './App.jsx';
import { UI2 } from './ui.js';
import { logoDataUri } from './components/StationLogo.jsx';

import cssV1 from './styles.css?inline';
import cssV2 from './styles-v2.css?inline';

const style = document.createElement('style');
style.textContent = UI2 ? cssV2 : cssV1;
document.head.append(style);
if (UI2) {
  const icon = document.querySelector('link[rel=icon]');
  if (icon) icon.href = logoDataUri();
  document.title = 'ChargeSpot';
}
import { AuthProvider } from './auth.jsx';

// The hosted demo runs in a frame that does not share its URL, so it routes in memory.
const Router = import.meta.env.VITE_DEMO ? (p) => <MemoryRouter initialEntries={[UI2 ? '/welcome' : '/login']} {...p} /> : BrowserRouter;

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Router>
      <AuthProvider>
        <App />
      </AuthProvider>
    </Router>
  </React.StrictMode>
);
