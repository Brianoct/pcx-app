-- Cola de eventos del webhook de WhatsApp. El evento se guarda, se responde a
-- Meta de inmediato y se procesa después; si el proceso falla, se reintenta.
-- Sin esto, Meta espera a que termine todo el proceso y, si tarda, reenvía el
-- evento o termina desactivando el webhook.
CREATE TABLE IF NOT EXISTS whatsapp_webhook_events (
  id BIGSERIAL PRIMARY KEY,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 1,
  last_error TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_webhook_events_pending
  ON whatsapp_webhook_events (claimed_at) WHERE status <> 'done';
