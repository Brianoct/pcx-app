-- Cronómetro por estación: cada fila es un tramo de trabajo continuo de un
-- lote en una estación (de «Empezar» a «Pausa», «Terminar» o un movimiento).
-- El tiempo real de un lote en una estación es la suma de sus tramos, contado
-- solo dentro del horario de planta. Base del análisis de costo por lote.
CREATE TABLE IF NOT EXISTS production_work_segments (
  id BIGSERIAL PRIMARY KEY,
  group_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  card_ids BIGINT[] NOT NULL,
  qty INTEGER NOT NULL DEFAULT 0,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  started_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMP WITHOUT TIME ZONE,
  end_reason TEXT
);
CREATE INDEX IF NOT EXISTS production_work_segments_open_idx ON production_work_segments (stage) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS production_work_segments_started_idx ON production_work_segments (started_at);
