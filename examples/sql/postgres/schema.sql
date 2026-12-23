CREATE TABLE public.accounts (
  account_id BIGSERIAL PRIMARY KEY,
  owner_name TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  synced_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE public.account_events (
  event_id BIGSERIAL PRIMARY KEY,
  account_id BIGINT NOT NULL REFERENCES public.accounts(account_id),
  event_type TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.warehouse_location (
  loc_id INTEGER PRIMARY KEY,
  loc_code TEXT,
  loc_name TEXT
);

CREATE TABLE public.catalog_item (
  item_id INTEGER PRIMARY KEY,
  loc_id INTEGER REFERENCES public.warehouse_location(loc_id),
  synced BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX idx_accounts_active ON public.accounts (active);
