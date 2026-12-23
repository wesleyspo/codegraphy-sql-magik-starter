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
