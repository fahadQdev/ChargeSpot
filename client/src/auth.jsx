import { createContext, useContext, useEffect, useState } from 'react';
import { api, tokenStore } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!tokenStore.get()) { setReady(true); return; }
    api('/auth/me').then(setUser).catch(() => tokenStore.set(null)).finally(() => setReady(true));
    const onLogout = () => setUser(null);
    window.addEventListener('chargespot-logout', onLogout);
    return () => window.removeEventListener('chargespot-logout', onLogout);
  }, []);

  const login = async (email, password) => {
    const r = await api('/auth/login', { method: 'POST', body: { email, password } });
    tokenStore.set(r.token); setUser(r.user); return r.user;
  };
  const register = async (data) => {
    const r = await api('/auth/register', { method: 'POST', body: data });
    tokenStore.set(r.token); setUser(r.user); return r.user;
  };
  const logout = () => { tokenStore.set(null); setUser(null); };

  return <AuthContext.Provider value={{ user, setUser, ready, login, register, logout }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
