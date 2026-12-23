CREATE OR REPLACE PROCEDURE sync_emp IS
BEGIN
  UPDATE employees SET synced = 1;
END sync_emp;
/
