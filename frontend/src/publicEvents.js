// Eventos para los píxeles de anuncios (TikTok y Meta) del sitio público.
export const META_EVENT = { PageView: 'PageView', Contact: 'Contact', ViewContent: 'ViewContent', SubmitForm: 'Lead' };
export const trackEvent = (event, props) => {
  try { window.ttq?.track(event, props || {}); } catch { /* el píxel nunca rompe la página */ }
  try { window.fbq?.('track', META_EVENT[event] || event, props || {}); } catch { /* idem */ }
};
