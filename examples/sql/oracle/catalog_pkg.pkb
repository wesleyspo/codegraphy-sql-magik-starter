CREATE OR REPLACE PACKAGE BODY catalog_pkg AS

  FUNCTION location_desc(p_id NUMBER) RETURN VARCHAR2 IS
    l_desc VARCHAR2(200);
  BEGIN
    SELECT loc_name
      INTO l_desc
      FROM warehouse_location
     WHERE loc_id = p_id;
    RETURN l_desc;
  END location_desc;

  FUNCTION location_desc(p_code VARCHAR2) RETURN VARCHAR2 IS
    l_desc VARCHAR2(200);
  BEGIN
    SELECT loc_name
      INTO l_desc
      FROM warehouse_location
     WHERE loc_code = p_code;
    RETURN l_desc;
  END location_desc;

  PROCEDURE sync_item(p_id NUMBER) IS
  BEGIN
    INSERT INTO item_audit (item_id, loc_name)
    SELECT i.item_id, l.loc_name
      FROM catalog_item i
      JOIN warehouse_location l ON l.loc_id = i.loc_id
     WHERE i.item_id = p_id;

    catalog_pkg.archive_item(p_id);
  END sync_item;

  PROCEDURE archive_item(p_id NUMBER) IS
  BEGIN
    INSERT INTO item_archive (item_id)
    SELECT item_id FROM catalog_item WHERE item_id = p_id;
  END archive_item;
END catalog_pkg;
/
