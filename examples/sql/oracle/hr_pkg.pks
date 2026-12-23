CREATE OR REPLACE PACKAGE hr_pkg AS
  -- Public HR synchronization API.

  PROCEDURE sync_emp(p_emp_id IN NUMBER);

  PROCEDURE sync_department(p_dept_id IN NUMBER);

  FUNCTION emp_count(p_dept_id IN NUMBER) RETURN NUMBER;

  FUNCTION department_name(p_dept_id IN NUMBER) RETURN VARCHAR2;
END hr_pkg;
/
