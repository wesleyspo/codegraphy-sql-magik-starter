CREATE OR REPLACE FUNCTION public.touch_account(p_account_id BIGINT)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE public.accounts
     SET synced_at = NOW()
   WHERE account_id = p_account_id;

  INSERT INTO public.account_events (account_id, event_type)
  VALUES (p_account_id, 'touch');
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_accounts()
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT account_id
      FROM public.accounts
     WHERE active
  LOOP
    PERFORM public.touch_account(rec.account_id);
  END LOOP;

  UPDATE public.accounts
     SET synced_at = NOW()
   WHERE active;
END;
$$;
