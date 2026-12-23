CREATE OR REPLACE PROCEDURE open_for_dyn(
  p_sql IN VARCHAR2
) IS
  l_cursor SYS_REFCURSOR;
BEGIN
  -- OPEN ... FOR <variable> is dynamic SQL. Static edges cannot see the query.
  OPEN l_cursor FOR p_sql;
  CLOSE l_cursor;
END open_for_dyn;
/
