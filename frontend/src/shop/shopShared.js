import { createContext } from 'react';
import { API_BASE } from '../apiClient';

// Descuento de campaña en todos los productos: los precios se muestran ya
// rebajados. 0 = sin campaña, precios de lista.
export const PromoPercent = createContext(0);
export const withOff = (value, percent) => (percent > 0 ? Math.round(Number(value || 0) * (100 - percent)) / 100 : Number(value || 0));

export const productImage = (rawUrl = '') => {
  const value = String(rawUrl || '').trim();
  if (!value || /^https?:\/\//i.test(value)) return value;
  return value.startsWith('/') ? `${String(API_BASE || '').replace(/\/+$/, '')}${value}` : value;
};
