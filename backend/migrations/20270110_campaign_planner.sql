-- Una campaña reúne todo lo que se ofrece en sus fechas: descuento en todos
-- los productos, promos, combos, lives, tareas con fecha límite y el guion del
-- vendedor. Se prepara semanas antes y empieza y termina sola.
ALTER TABLE marketing_campaigns
  ADD COLUMN IF NOT EXISTS discount_percent INTEGER
    CHECK (discount_percent IS NULL OR discount_percent BETWEEN 1 AND 50),
  -- todos: sitio y cotizaciones del equipo · sitio: solo pedidos armados en
  -- línea · equipo: solo cotizaciones del equipo.
  ADD COLUMN IF NOT EXISTS discount_scope TEXT NOT NULL DEFAULT 'todos'
    CHECK (discount_scope IN ('todos', 'sitio', 'equipo')),
  ADD COLUMN IF NOT EXISTS seller_note TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS customer_message TEXT NOT NULL DEFAULT '',
  -- Un live puede ser parte de una campaña.
  ADD COLUMN IF NOT EXISTS parent_id BIGINT REFERENCES marketing_campaigns(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS review_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS review_requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS announced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS announced_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE marketing_campaign_tasks ADD COLUMN IF NOT EXISTS due_date DATE;

-- TRUE: la promo toma las fechas de su campaña y se enciende al programarla.
-- Las promos que ya existían siguen con sus propias fechas.
ALTER TABLE promo_tools ADD COLUMN IF NOT EXISTS follows_campaign BOOLEAN NOT NULL DEFAULT FALSE;

-- Combo de campaña: solo se vende mientras dura. Vacío: se vende siempre.
ALTER TABLE combos ADD COLUMN IF NOT EXISTS campaign_id BIGINT REFERENCES marketing_campaigns(id);
CREATE INDEX IF NOT EXISTS idx_combos_campaign ON combos (campaign_id) WHERE campaign_id IS NOT NULL;
