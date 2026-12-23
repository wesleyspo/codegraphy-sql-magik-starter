# Starter samples

Clean enterprise patterns live under `sql/` and `magik/`. Intentionally broken files live under `syntax-errors/` so the audit can show recovery without crashing.

| Path | What it demonstrates |
| --- | --- |
| `sql/oracle/hr_pkg.*` | Package spec/body, joins, writes |
| `sql/oracle/catalog_pkg.*` | Overloaded routines (`location_desc(number)` / `location_desc(varchar2)`) |
| `sql/oracle/geom_t.tps` / `.tpb` | Oracle `TYPE` / `TYPE BODY` with `CONSTRUCTOR` / `MEMBER` / `STATIC` / `MAP` / `ORDER` |
| `sql/oracle/item_sales_mv.sql` | Materialized view; `/` as division vs standalone `/` terminator |
| `sql/oracle/master_install.sql` | SQL*Plus `@` / `@@` includes |
| `sql/oracle/outer_join_report.sql` | Outer-join `(+)` and `CREATE INDEX ... ON` |
| `sql/oracle/dyn_rebuild.prc` | `EXECUTE IMMEDIATE` |
| `sql/oracle/open_for_dyn.prc` | `OPEN ... FOR` dynamic SQL |
| `sql/tsql/` | `[dbo]`, `GO` batches, CTE chain, `sp_executesql` |
| `sql/postgres/` | `$$ ... $$`, overloads, `EXECUTE format(...)`, `OPEN ... FOR EXECUTE` |
| `magik/` | `product.def`, `module.def`, `load_list.txt`, `define_pseudo_slot`, `_handling`, `_global << _proc`, `perform()` |
| `syntax-errors/` | Intentional SQL and Magik syntax errors used by diagnose, preview, and recovery tests |
