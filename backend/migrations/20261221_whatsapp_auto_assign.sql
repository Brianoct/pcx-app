-- Reparto automático de conversaciones de WhatsApp (cartera + round robin)
-- como interruptor en Admin -> Paneles. Nace APAGADO: los mensajes entrantes
-- se guardan igual, pero la conversación queda sin asignar hasta que Admin lo
-- encienda (etapa de solo monitoreo). No toca conversaciones ya asignadas.
INSERT INTO feature_flags (key, enabled)
VALUES ('whatsapp_auto_assign', FALSE)
ON CONFLICT (key) DO NOTHING;
