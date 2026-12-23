CREATE OR REPLACE PROCEDURE broken_sync IS
BEGIN
  UPDATE catalog_item SET synced = 1;
