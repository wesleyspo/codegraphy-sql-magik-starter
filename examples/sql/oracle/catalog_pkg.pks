CREATE OR REPLACE PACKAGE catalog_pkg AS
  -- Overloaded catalog lookups. Graph IDs keep the signatures distinct:
  --   sql:catalog_pkg.location_desc(number)
  --   sql:catalog_pkg.location_desc(varchar2)

  FUNCTION location_desc(p_id NUMBER) RETURN VARCHAR2;
  FUNCTION location_desc(p_code VARCHAR2) RETURN VARCHAR2;

  PROCEDURE sync_item(p_id NUMBER);
  PROCEDURE archive_item(p_id NUMBER);
END catalog_pkg;
/
