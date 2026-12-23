-- PostgreSQL / Aurora overloads stay distinct by argument type.
CREATE OR REPLACE FUNCTION public.location_desc(p_id integer)
RETURNS text
LANGUAGE sql
AS $$
  SELECT loc_name FROM public.warehouse_location WHERE loc_id = p_id;
$$;

CREATE OR REPLACE FUNCTION public.location_desc(p_code text)
RETURNS text
LANGUAGE sql
AS $$
  SELECT loc_name FROM public.warehouse_location WHERE loc_code = p_code;
$$;

CREATE OR REPLACE FUNCTION public.sync_item(p_id integer)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  c refcursor;
BEGIN
  -- OPEN ... FOR EXECUTE is dynamic SQL on PostgreSQL / Aurora.
  OPEN c FOR EXECUTE 'SELECT item_id FROM public.catalog_item WHERE item_id = $1' USING p_id;
  UPDATE public.catalog_item
     SET synced = true
   WHERE item_id = p_id;
END;
$$;
