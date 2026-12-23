CREATE MATERIALIZED VIEW public.mv_active_accounts AS
SELECT
  a.account_id,
  a.owner_name,
  a.synced_at,
  COUNT(e.event_id) AS event_count
FROM public.accounts a
LEFT JOIN public.account_events e ON e.account_id = a.account_id
WHERE a.active
GROUP BY a.account_id, a.owner_name, a.synced_at;

CREATE UNIQUE INDEX mv_active_accounts_pk
  ON public.mv_active_accounts (account_id);
