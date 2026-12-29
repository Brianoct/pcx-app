import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthContext } from './authContext';
import { buildAccessForUser } from './roleAccess';
import { apiRequest } from './apiClient';
import { canUseSandbox, clearSandboxFlag } from './sandbox';

const readJson = (key) => {
  const saved = localStorage.getItem(key);
  if (!saved) return null;
  try {
    return JSON.parse(saved);
  } catch {
    return null;
  }
};

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('token'));
  const [user, setUser] = useState(() => readJson('user'));
  const [role, setRole] = useState(() => localStorage.getItem('role'));
  const [access, setAccess] = useState(() => readJson('panel_access'));

  const applyUser = useCallback((userData) => {
    if (!userData) return;
    localStorage.setItem('user', JSON.stringify(userData));
    localStorage.setItem('role', userData.role);
    localStorage.setItem('panel_access', JSON.stringify(userData.panel_access || null));
    setUser(userData);
    setRole(userData.role);
    setAccess(userData.panel_access || null);
  }, []);

  const login = useCallback((newToken, userData) => {
    // La marca de sandbox vive en el navegador: si la dejó activa un Admin en
    // una computadora compartida, un rol sin sandbox vería todo en 403.
    if (!canUseSandbox(userData?.role)) clearSandboxFlag();
    localStorage.setItem('token', newToken);
    setToken(newToken);
    applyUser(userData);
  }, [applyUser]);

  // Al cambiar la contraseña el servidor cierra las demás sesiones y da un
  // token nuevo a esta.
  const renewSession = useCallback((newToken, userData) => {
    localStorage.setItem('token', newToken);
    setToken(newToken);
    applyUser(userData);
  }, [applyUser]);

  const logout = useCallback(() => {
    clearSandboxFlag();
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('role');
    localStorage.removeItem('panel_access');
    setToken(null);
    setUser(null);
    setRole(null);
    setAccess(null);
  }, []);

  // Refresh the cached session (role/permissions may change server-side).
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    apiRequest('/api/me', { token, timeoutMs: 10000 })
      .then((me) => {
        if (!cancelled) applyUser(me);
      })
      .catch((err) => {
        // A clearly rejected session (expired/invalid token) should clear the
        // stale login so the user is sent back to the login screen instead of
        // hitting "Token inválido" on every request. Network/offline errors
        // (no HTTP status) keep the cached session so offline use still works.
        if (!cancelled && (err?.status === 401 || err?.status === 403)) {
          logout();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, applyUser, logout]);

  // Cualquier petición que el servidor rechace por sesión vencida cierra la
  // sesión y deja un aviso para la pantalla de ingreso.
  useEffect(() => {
    const onExpired = () => {
      try { sessionStorage.setItem('pcx.sessionExpired', '1'); } catch { /* sin storage */ }
      // En Inicio, sin sesión, se vería la página pública y no el aviso.
      if (/^#?\/?$/.test(window.location.hash)) window.location.hash = '#/login';
      logout();
    };
    window.addEventListener('pcx:session-expired', onExpired);
    return () => window.removeEventListener('pcx:session-expired', onExpired);
  }, [logout]);

  const effectiveAccess = useMemo(() => buildAccessForUser(role, access), [role, access]);

  const displayName = useMemo(() => {
    if (!user) return 'Usuario';
    return String(user.display_name || '').trim() || String(user.email || '').split('@')[0] || 'Usuario';
  }, [user]);

  const value = useMemo(() => ({
    token,
    user,
    role,
    access,
    effectiveAccess,
    displayName,
    login,
    logout,
    renewSession,
    updateUser: applyUser
  }), [token, user, role, access, effectiveAccess, displayName, login, logout, renewSession, applyUser]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}
