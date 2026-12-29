import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from './apiClient';
import { LOCAL_QUOTE_CAMPAIGNS, activeQuoteCampaign, readCachedCampaigns, readServerCampaigns, saveCachedCampaigns } from './quoteCampaign';

// Campaña de descuento vigente para cotizar, con la hora del servidor. Se
// vuelve a evaluar cada pocos segundos: la pantalla puede quedar abierta
// mientras empieza o termina la oferta.
//   campaign      campaña vigente ahora, o null
//   campaignNow() la misma respuesta, calculada en el instante (para guardar)
//   resync()      vuelve a pedirle la hora al servidor; resuelve su lectura, o null si no respondió
export default function useQuoteCampaign(token) {
  const [clock, setClock] = useState(() => ({ campaigns: readCachedCampaigns() || LOCAL_QUOTE_CAMPAIGNS, offset: 0 }));
  const [tick, setTick] = useState(() => Date.now());

  const fetchClock = useCallback(() => (
    apiRequest('/api/promos/active', { token })
      .then((data) => { saveCachedCampaigns(data); return readServerCampaigns(data); })
      // Sin conexión: queda lo último que mandó el servidor o las fechas locales.
      .catch(() => null)
  ), [token]);

  const resync = useCallback(async () => {
    const server = await fetchClock();
    if (server) setClock(server);
    setTick(Date.now());
    // La lectura del servidor, o null si no respondió (fecha sin verificar).
    return server;
  }, [fetchClock]);

  useEffect(() => {
    let active = true;
    fetchClock().then((server) => {
      if (!active) return;
      if (server) setClock(server);
      setTick(Date.now());
    });
    return () => { active = false; };
  }, [fetchClock]);
  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, []);

  const campaignNow = useCallback(
    () => activeQuoteCampaign(Date.now() + clock.offset, clock.campaigns),
    [clock]
  );
  return { campaign: activeQuoteCampaign(tick + clock.offset, clock.campaigns), campaignNow, resync };
}
