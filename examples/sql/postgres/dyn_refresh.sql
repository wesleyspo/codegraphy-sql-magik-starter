CREATE OR REPLACE FUNCTION public.refresh_account_slice(p_table TEXT, p_active_only BOOLEAN)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_sql TEXT;
BEGIN
  -- Identifier is interpolated at runtime; the graph cannot see the true target.
  v_sql := format(
    'UPDATE %I SET synced_at = NOW() WHERE ($1 = FALSE OR active)',
    p_table
  );
  EXECUTE v_sql USING p_active_only;

  EXECUTE format('REFRESH MATERIALIZED VIEW %I', 'mv_active_accounts');
END;
$$;
