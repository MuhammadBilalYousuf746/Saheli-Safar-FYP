import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { clearDriverSession, getDriverSession, saveDriverSession } from '../services/auth-session';
import { getDriverProfile } from '../services/driver-auth.api';
import { errorKey } from '../../../localization/messages';

const Context = createContext(null);
export function DriverProvider({ children }) {
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);
  const [driver, setDriver] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  // Registration details/tokens remain in memory, never in URLs or persistent storage.
  const [draft, setDraft] = useState({});
  const generation = useRef(0);
  const logout = useCallback(async () => {
    generation.current += 1;
    setSession(null); setDriver(null); setDraft({}); setError('');
    await clearDriverSession().catch(() => {});
  }, []);
  useEffect(() => {
    getDriverSession().then(setSession).catch(() => {}).finally(() => setReady(true));
  }, []);
  const refresh = useCallback(async () => {
    if (!session) return;
    const requestGeneration = generation.current;
    setRefreshing(true); setError('');
    try {
      const current = await getDriverSession();
      if (!current) { await logout(); return; }
      const response = await getDriverProfile(current.accessToken);
      if (requestGeneration !== generation.current) return;
      if (response.user?.role !== 'driver' || response.user?.status !== 'active') { await logout(); return; }
      setDriver(response.user);
    } catch (err) {
      if (requestGeneration !== generation.current) return;
      if (err.status === 401 || err.status === 403) await logout();
      else setError(errorKey(err));
    } finally { setRefreshing(false); }
  }, [session, logout]);
  useEffect(() => { if (session) Promise.resolve().then(refresh); }, [session, refresh]);
  useEffect(() => {
    if (!session) return;
    const expire = () => { if (Date.now() >= session.expiresAt) logout(); else refresh(); };
    const timer = setTimeout(logout, Math.max(0, session.expiresAt - Date.now()));
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') expire(); });
    return () => { clearTimeout(timer); listener.remove(); };
  }, [session, logout, refresh]);
  const authenticate = async (response) => {
    const saved = await saveDriverSession(response);
    generation.current += 1;
    setDriver(null); setDraft({}); setSession(saved);
  };
  return <Context.Provider value={{ ready, session, driver, error, refreshing, refresh, authenticate, logout, draft, setDraft }}>{children}</Context.Provider>;
}
export const useDriver = () => useContext(Context);
