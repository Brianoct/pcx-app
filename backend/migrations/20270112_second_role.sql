-- Segundo puesto: una persona de otra área (por ejemplo Almacén) que además
-- vende. Conserva la comisión de su puesto y suma un % de sus propias ventas,
-- contadas desde second_role_since.
ALTER TABLE users ADD COLUMN IF NOT EXISTS second_role VARCHAR(50);
ALTER TABLE users ADD COLUMN IF NOT EXISTS second_role_percent NUMERIC(5,2);
ALTER TABLE users ADD COLUMN IF NOT EXISTS second_role_since DATE;
