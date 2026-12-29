-- Clientes que confundieron el ingreso del equipo con una cuenta de compra:
-- su correo queda oculto (ju•••@gmail.com). No toca los de la gente del equipo,
-- ni los de cuentas que alguna vez entraron.
UPDATE login_history h
SET email = LEFT(h.email, CASE WHEN POSITION('@' IN h.email) > 4 THEN 2 ELSE 1 END) || '•••'
            || CASE WHEN POSITION('@' IN h.email) > 0 THEN SUBSTRING(h.email FROM POSITION('@' IN h.email)) ELSE '' END
WHERE h.user_id IS NULL
  AND h.success = FALSE
  AND h.email NOT LIKE '%•••%'
  AND NOT EXISTS (SELECT 1 FROM users u WHERE LOWER(TRIM(u.email)) = LOWER(TRIM(h.email)))
  AND NOT EXISTS (SELECT 1 FROM login_history ok WHERE ok.success AND LOWER(TRIM(ok.email)) = LOWER(TRIM(h.email)));
