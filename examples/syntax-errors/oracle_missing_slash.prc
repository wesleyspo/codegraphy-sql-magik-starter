CREATE OR REPLACE PROCEDURE touch_item(p_id NUMBER) IS
BEGIN
  UPDATE catalog_item SET synced = 1 WHERE item_id = p_id;
END touch_item;
