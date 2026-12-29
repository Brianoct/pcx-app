import { createContext, useContext, useEffect } from 'react';

export const NavSummaryContext = createContext({ summary: null, failed: false, refresh: () => {} });

// `fresh`: la pantalla quiere el dato al día apenas se abre (el Inicio).
export const useNavSummary = ({ fresh = false } = {}) => {
  const value = useContext(NavSummaryContext);
  const { refresh } = value;
  useEffect(() => {
    if (!fresh) return undefined;
    const timer = setTimeout(refresh, 0);
    return () => clearTimeout(timer);
  }, [fresh, refresh]);
  return value;
};
