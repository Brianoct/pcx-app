-- Pedidos del sitio: el celular lo escribe el cliente y nadie lo comprueba.
-- phone_status: 'sin_confirmar' al guardarse, 'confirmado' cuando ese número
-- escribe por WhatsApp a la bandeja, 'equivocado' si el vendedor avisa que
-- la persona no hizo el pedido. NULL en cotizaciones que no son del sitio.
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS phone_status TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS phone_checked_at TIMESTAMPTZ;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS phone_flagged_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS quotes_phone_pending_idx ON quotes (created_at) WHERE phone_status = 'sin_confirmar';
