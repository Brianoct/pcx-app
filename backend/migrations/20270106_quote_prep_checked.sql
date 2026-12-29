-- Lista de empaque de Pedidos: qué líneas ya se marcaron. Se guarda al tocar
-- cada una para no perder el avance al cerrar la ventana.
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS prep_checked JSONB;
