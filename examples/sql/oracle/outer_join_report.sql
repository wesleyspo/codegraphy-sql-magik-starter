-- Oracle (+) outer-join markers are predicates, not function calls.
-- CREATE INDEX ... ON records a read of the target object.

CREATE VIEW emp_dept_outer AS
SELECT e.emp_id, e.emp_name, d.dept_name
  FROM employees e, departments d
 WHERE e.dept_id = d.dept_id(+)
   AND d.dept_name(+) IS NOT NULL;
/

CREATE INDEX idx_employees_dept ON employees (dept_id);
/
