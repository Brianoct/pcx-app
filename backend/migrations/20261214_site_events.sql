-- Visitas al sitio público: un renglón por hecho (visita, paso del pedido,
-- producto agregado, pedido enviado). El visitante es anónimo: un ID al azar
-- guardado en su navegador, sin nombre, teléfono ni IP.
CREATE TABLE IF NOT EXISTS site_events (
  id BIGSERIAL PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  event TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'directo',
  campaign TEXT,
  device TEXT,
  line TEXT,
  sku TEXT,
  units INTEGER,
  total NUMERIC(12,2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS site_events_created_idx ON site_events (created_at);
CREATE INDEX IF NOT EXISTS site_events_event_idx ON site_events (event, created_at);
