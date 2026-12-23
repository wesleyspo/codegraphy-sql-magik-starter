CREATE OR REPLACE PACKAGE BODY catalog_pkg AS
  PROCEDURE broken_sync IS
  BEGIN
    UPDATE catalog_item SET synced = 1;
  @@@ garbage !!!
  PROCEDURE recovered_sync IS
  BEGIN
    INSERT INTO item_audit (item_id)
    SELECT item_id FROM catalog_item;
  END recovered_sync;
END catalog_pkg;
/
