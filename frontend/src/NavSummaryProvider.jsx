import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { apiRequest } from './apiClient';
import { useAuth } from './authContext';
import { NavSummaryContext } from './navSummaryContext';

const POLL_MS = 60000;
const MIN_GAP_MS = 5000;

// Cuentas del menú, la campana y el Inicio: una sola consulta para todos.
// Se repite cada minuto con la app a la vista, al cambiar de sección y apenas
// se guarda un cambio en un pedido o un chat. Si falla, se queda con lo último que llegó.
export default function NavSummaryProvider({ children }) {
  const { token } = useAuth();
  const { pathname } = useLocation();
  const [summary, setSummary] = useState(null);
  const [failed, setFailed] = useState(false);
  const lastAt = useRef(0);
  const seq = useRef(0);

  const refresh = useCallback(async ({ force = false } = {}) => {
    const now = Date.now();
    if (!token || (!force && now - lastAt.current < MIN_GAP_MS)) return;
    lastAt.current = now;
    seq.current += 1;
    const mine = seq.current;
    try {
      const data = await apiRequest('/api/nav/summary', { token });
      // Una respuesta que salió antes del último cambio no lo pisa.
      if (mine !== seq.current) return;
      setSummary(data);
      setFailed(false);
    } catch {
      if (mine === seq.current) setFailed(true);
    }
  }, [token]);

  useEffect(() => {
    const timer = setTimeout(refresh, 0);
    return () => clearTimeout(timer);
  }, [refresh, pathname]);
  useEffect(() => {
    const check = () => { if (!document.hidden) refresh(); };
    const timer = setInterval(check, POLL_MS);
    // Varios cambios seguidos (tildar la lista de embalado) piden una sola vez.
    let soon = 0;
    const onStale = () => { clearTimeout(soon); soon = setTimeout(() => refresh({ force: true }), 400); };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pcx:summary-stale', onStale);
    return () => {
      clearInterval(timer);
      clearTimeout(soon);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pcx:summary-stale', onStale);
    };
  }, [refresh]);

  const value = useMemo(() => ({ summary, failed, refresh }), [summary, failed, refresh]);
  return <NavSummaryContext.Provider value={value}>{children}</NavSummaryContext.Provider>;
}
