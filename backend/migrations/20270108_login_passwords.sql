-- Contraseñas: pedir ayuda desde el ingreso, elegir la propia después de una
-- temporal y cerrar las sesiones abiertas cuando cambia.
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_help_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
