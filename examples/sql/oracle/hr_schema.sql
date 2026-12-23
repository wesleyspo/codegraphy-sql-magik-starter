-- Sample HR schema used by the Oracle examples.
-- Object names stay unqualified so defaultSchema / HR conventions remain visible.

CREATE TABLE employees (
  emp_id      NUMBER(10)    NOT NULL,
  dept_id     NUMBER(10)    NOT NULL,
  emp_name    VARCHAR2(120) NOT NULL,
  salary      NUMBER(12,2)  NOT NULL,
  synced      NUMBER(1)     DEFAULT 0 NOT NULL,
  updated_at  DATE          DEFAULT SYSDATE NOT NULL,
  CONSTRAINT pk_employees PRIMARY KEY (emp_id)
)
/

CREATE TABLE departments (
  dept_id    NUMBER(10)    NOT NULL,
  dept_name  VARCHAR2(80)  NOT NULL,
  CONSTRAINT pk_departments PRIMARY KEY (dept_id)
)
/

CREATE TABLE emp_audit (
  emp_id      NUMBER(10)    NOT NULL,
  dept_name   VARCHAR2(80),
  changed_at  DATE          DEFAULT SYSDATE NOT NULL,
  action_name VARCHAR2(20)  NOT NULL
)
/

CREATE SEQUENCE emp_audit_seq START WITH 1 INCREMENT BY 1
/
