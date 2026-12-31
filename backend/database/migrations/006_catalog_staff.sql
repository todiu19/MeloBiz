CREATE TABLE IF NOT EXISTS catalog_staff (
  email TEXT PRIMARY KEY CHECK (email = lower(btrim(email))),
  role TEXT NOT NULL CHECK (role IN ('admin','editor','viewer')),
  granted_by UUID REFERENCES app_users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
