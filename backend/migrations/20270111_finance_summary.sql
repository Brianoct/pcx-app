-- Finanzas: ingresos que no son ventas y notas para la reunión de cada mes.
CREATE TABLE IF NOT EXISTS other_income (
  id BIGSERIAL PRIMARY KEY,
  income_date DATE NOT NULL,
  concept TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Otros',
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  notes TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_other_income_date ON other_income (income_date);

CREATE TABLE IF NOT EXISTS finance_month_notes (
  month TEXT PRIMARY KEY CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  notes TEXT NOT NULL DEFAULT '',
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
