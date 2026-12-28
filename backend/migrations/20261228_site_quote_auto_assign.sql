-- Reparto automático de las cotizaciones del sitio (cartera + round robin,
-- el mismo turno de WhatsApp). Nace ENCENDIDO: cada cotización nueva del sitio
-- se guarda ya con vendedor. Apagado, quedan sin asignar y se toman a mano
-- como antes. No toca las cotizaciones ya guardadas.
INSERT INTO feature_flags (key, enabled)
VALUES ('site_quote_auto_assign', TRUE)
ON CONFLICT (key) DO NOTHING;

-- Quién entra al reparto (round robin) de clientes nuevos, del sitio y de
-- WhatsApp: lo decide Admin por usuario en Admin -> Usuarios. Por defecto
-- entran todos los de Ventas y Ventas Líder, como hasta ahora, salvo la cuenta
-- compartida pcx, que queda fuera.
ALTER TABLE users ADD COLUMN IF NOT EXISTS in_round_robin BOOLEAN NOT NULL DEFAULT TRUE;
UPDATE users SET in_round_robin = FALSE
WHERE LOWER(SPLIT_PART(email, '@', 1)) = 'pcx' OR LOWER(TRIM(COALESCE(display_name, ''))) = 'pcx';
