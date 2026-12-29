-- Bultos del pedido: se guardan al empacar para no dejar ninguno al enviar.
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS package_count SMALLINT;
