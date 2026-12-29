-- «Para revisar»: cualquiera del equipo marca una cotización para que Admin
-- decida qué hacer (borrar, corregir, reasignar). Queda resaltada hasta que
-- Admin, o quien la marcó, quite la marca.
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS review_flag_at TIMESTAMPTZ;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS review_flag_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS review_flag_note TEXT;
CREATE INDEX IF NOT EXISTS quotes_review_flag_idx ON quotes (review_flag_at) WHERE review_flag_at IS NOT NULL;
