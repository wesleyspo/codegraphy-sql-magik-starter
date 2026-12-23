CREATE OR REPLACE PROCEDURE dyn_rebuild(
  p_table_name IN VARCHAR2,
  p_owner      IN VARCHAR2 DEFAULT 'HR'
) IS
  l_sql VARCHAR2(4000);
BEGIN
  -- Runtime table name: static analysis cannot know the real target.
  l_sql := 'TRUNCATE TABLE ' || p_owner || '.' || p_table_name;
  EXECUTE IMMEDIATE l_sql;

  l_sql := 'INSERT INTO emp_audit (emp_id, dept_name, changed_at, action_name) '
        || 'SELECT emp_id, NULL, SYSDATE, ''REBUILD'' FROM ' || p_table_name;
  EXECUTE IMMEDIATE l_sql;

  DBMS_OUTPUT.PUT_LINE('Rebuilt ' || p_table_name);
END dyn_rebuild;
/
