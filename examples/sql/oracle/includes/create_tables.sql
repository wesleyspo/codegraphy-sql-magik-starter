CREATE TABLE warehouse_location (
  loc_id NUMBER PRIMARY KEY,
  loc_code VARCHAR2(30),
  loc_name VARCHAR2(200)
);
/

CREATE TABLE catalog_item (
  item_id NUMBER PRIMARY KEY,
  loc_id NUMBER,
  loc_name VARCHAR2(200),
  CONSTRAINT fk_item_loc FOREIGN KEY (loc_id) REFERENCES warehouse_location(loc_id)
);
/

CREATE TABLE item_audit (
  item_id NUMBER NOT NULL,
  loc_name VARCHAR2(200)
);
/

CREATE TABLE item_archive (
  item_id NUMBER NOT NULL
);
/

CREATE TABLE sales_order (
  order_id NUMBER PRIMARY KEY,
  item_id NUMBER,
  customer_id NUMBER,
  qty NUMBER,
  amount NUMBER,
  status VARCHAR2(20)
);
/

CREATE TABLE customer (
  customer_id NUMBER PRIMARY KEY,
  customer_name VARCHAR2(120)
);
/

CREATE INDEX idx_catalog_item_loc ON catalog_item (loc_id);
/

CREATE INDEX idx_item_sales_mv ON item_sales_mv (order_id);
/
