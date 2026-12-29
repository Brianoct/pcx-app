-- Llamadas de WhatsApp desde la bandeja (Calling API de Meta).
-- Una fila por llamada. offer_sdp/answer_sdp guardan los datos de conexión
-- solo mientras la llamada está en curso; al terminar se borran.
CREATE TABLE IF NOT EXISTS whatsapp_calls (
  id BIGSERIAL PRIMARY KEY,
  wa_call_id TEXT NOT NULL UNIQUE,
  conversation_id BIGINT REFERENCES whatsapp_conversations(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  -- ringing: sonando · answering: alguien la tomó · active: en curso ·
  -- ended: terminó tras hablar · missed: nadie contestó · rejected · failed
  status TEXT NOT NULL DEFAULT 'ringing',
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  offer_sdp TEXT,
  answer_sdp TEXT,
  duration_seconds INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  answered_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_calls_conversation ON whatsapp_calls (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_calls_open ON whatsapp_calls (status) WHERE status IN ('ringing', 'answering', 'active');

-- Apagado por defecto: mientras esté apagado, el botón de llamada sigue
-- abriendo el WhatsApp del teléfono como hasta ahora.
INSERT INTO feature_flags (key, enabled)
VALUES ('whatsapp_calls', FALSE)
ON CONFLICT (key) DO NOTHING;
