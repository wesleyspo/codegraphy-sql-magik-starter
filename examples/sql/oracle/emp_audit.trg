CREATE OR REPLACE TRIGGER emp_audit_trg
AFTER INSERT OR UPDATE OF salary, dept_id ON employees
FOR EACH ROW
BEGIN
  INSERT INTO emp_audit (emp_id, dept_name, changed_at, action_name)
  SELECT :NEW.emp_id, d.dept_name, SYSDATE, 'ROW_CHANGE'
    FROM departments d
   WHERE d.dept_id = :NEW.dept_id;
END;
/
