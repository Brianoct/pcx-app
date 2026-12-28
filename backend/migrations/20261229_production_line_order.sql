-- Línea de producción: orden de los lotes y horario de planta.
--  - queue_position: el orden que Producción arma a mano, en la cola
--    (Planificación) y dentro de cada estación. NULL = sin ordenar: va al final,
--    por fecha y cantidad como antes.
--  - Horario de planta: con él los minutos de trabajo se vuelven hora de
--    término. Días ISO: 1 = lunes ... 7 = domingo.
ALTER TABLE production_kanban_cards ADD COLUMN IF NOT EXISTS queue_position INTEGER;

ALTER TABLE production_settings ADD COLUMN IF NOT EXISTS work_start_minute INTEGER NOT NULL DEFAULT 480;
ALTER TABLE production_settings ADD COLUMN IF NOT EXISTS work_minutes_per_day INTEGER NOT NULL DEFAULT 480;
ALTER TABLE production_settings ADD COLUMN IF NOT EXISTS work_days TEXT NOT NULL DEFAULT '1,2,3,4,5';
