CREATE OR REPLACE PACKAGE BODY hr_pkg AS

  FUNCTION department_name(p_dept_id IN NUMBER) RETURN VARCHAR2 IS
    l_name departments.dept_name%TYPE;
  BEGIN
    SELECT d.dept_name
      INTO l_name
      FROM departments d
     WHERE d.dept_id = p_dept_id;
    RETURN l_name;
  END department_name;

  FUNCTION emp_count(p_dept_id IN NUMBER) RETURN NUMBER IS
    l_count NUMBER;
  BEGIN
    SELECT COUNT(*)
      INTO l_count
      FROM employees e
     WHERE e.dept_id = p_dept_id;
    RETURN l_count;
  END emp_count;

  PROCEDURE write_audit(
    p_emp_id    IN NUMBER,
    p_dept_name IN VARCHAR2,
    p_action    IN VARCHAR2
  ) IS
  BEGIN
    INSERT INTO emp_audit (emp_id, dept_name, changed_at, action_name)
    VALUES (p_emp_id, p_dept_name, SYSDATE, p_action);
  END write_audit;

  PROCEDURE sync_emp(p_emp_id IN NUMBER) IS
    l_dept_name departments.dept_name%TYPE;
  BEGIN
    SELECT d.dept_name
      INTO l_dept_name
      FROM employees e
      JOIN departments d ON d.dept_id = e.dept_id
     WHERE e.emp_id = p_emp_id;

    UPDATE employees
       SET synced = 1,
           updated_at = SYSDATE
     WHERE emp_id = p_emp_id;

    write_audit(p_emp_id, l_dept_name, 'SYNC_EMP');
  END sync_emp;

  PROCEDURE sync_department(p_dept_id IN NUMBER) IS
  BEGIN
    FOR rec IN (
      SELECT e.emp_id, d.dept_name
        FROM employees e
        JOIN departments d ON d.dept_id = e.dept_id
       WHERE e.dept_id = p_dept_id
    ) LOOP
      sync_emp(rec.emp_id);
    END LOOP;

    write_audit(NULL, department_name(p_dept_id), 'SYNC_DEPT');
  END sync_department;

END hr_pkg;
/
