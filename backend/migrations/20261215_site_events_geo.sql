-- Visitas del sitio: desde dónde llegan. Se guarda solo el país, el
-- departamento y la ciudad estimados a partir de la conexión. La dirección IP
-- no se guarda.
ALTER TABLE site_events ADD COLUMN IF NOT EXISTS country TEXT;
ALTER TABLE site_events ADD COLUMN IF NOT EXISTS region TEXT;
ALTER TABLE site_events ADD COLUMN IF NOT EXISTS city TEXT;
