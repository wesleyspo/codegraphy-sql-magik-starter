CREATE OR REPLACE PACKAGE BODY hr_pkg AS
  PROCEDURE sync_emp IS
  BEGIN
    UPDATE employees SET synced =