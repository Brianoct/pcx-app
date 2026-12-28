-- Cada tramo de cronómetro guarda cuántas piezas de cada SKU llevaba el lote
-- ({"T9495N": 80, "T9495R": 40}). El análisis de costo lo necesita porque las
-- tarjetas se reutilizan en la siguiente vuelta del producto y su cantidad cambia.
ALTER TABLE production_work_segments ADD COLUMN IF NOT EXISTS sku_qty JSONB;
