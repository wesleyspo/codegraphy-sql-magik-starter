# CodeGraphy SQL + Magik agent instructions

Use this workspace as a graph-first CodeGraphy environment for Oracle PL/SQL, SQL Server T-SQL, PostgreSQL / Amazon Aurora PL/pgSQL, and GE Smallworld Magik.

The goal is to save tokens on huge enterprise files. Query the graph first. Open original source only when mapping confidence says the graph is incomplete.

## Runtime

- CLI package: `@codegraphy-dev/core` (`codegraphy`)
- Plugin registration: each plugin package declares `package.json#codegraphy.plugins`
- Workspace activation and options: `.codegraphy/settings.json`
- There is no `codegraphy.config.ts`
- Pinned plugins:
  - `codegraphy-plugin-sql` `0.2.0` at `aee26ec038bfcb7671ac2bb107889b334e24d660`
  - `codegraphy-plugin-magik` `1.2.0` at `c0fa202d29cd814431e0fb63330e8bad2006c574`

Useful commands:

```bash
npm run setup
npm run graph:index
npm run graph:rebuild
npm run graph:doctor
npx codegraphy search hr_pkg
npx codegraphy query examples/sql/oracle/hr_pkg.pkb
npx codegraphy dependencies sql:hr_pkg.sync_emp
npm run audit:all
npm run audit:json
npm run audit:strict
npm run verify:tree
npm run diagnose:preview
npm test
npm run validate
```

Plugin IDs: `codegraphy.sql`, `codegraphy.magik`.

Audit CLIs: `codegraphy-plugin-sql-audit`, `codegraphy-plugin-magik-audit`. Combined report: `scripts/audit-workspace.mjs`.

## Graph-first protocol

1. Confirm the Graph Cache is fresh (`npx codegraphy status`). If it is missing or stale, run `npm run graph:index`.
2. Search or query CodeGraphy before opening a large `.pkb`, `.sql`, or `.magik` file.
3. Read mapping confidence from file or symbol metadata:
   - `confidenceScore` / `confidenceRatio`
   - `confidenceLevel`: `high` | `medium` | `low`
   - `recommendedStrategy`: `use-graph` | `verify-flagged-in-source` | `read-source-directly`
   - `reasons` / `confidenceReasons`
   - SQL: `dynamicSqlCount`, `syntaxAnomalies`
   - Magik: `dynamicDispatchCount`, `unclosedBlocks`, `syntaxAnomalies`
4. Follow `recommendedStrategy` exactly, then apply the hard fallbacks below.
5. When a symbol is safe to use, open only `range.startLine` .. `range.endLine`.

You can also run the directory audits:

```bash
npx codegraphy-plugin-sql-audit ./path/to/sql
npx codegraphy-plugin-magik-audit ./path/to/smallworld
npm run audit:json
```

## Decision matrix

| Condition | Strategy | What to open |
| --- | --- | --- |
| `high` and `use-graph`, no dynamic SQL / computed `perform()`, no syntax anomalies | `use-graph` | Only `startLine..endLine` |
| `medium`, unresolved refs, dialect fallback, truncated ranges, Magik `perform()` sites | `verify-flagged-in-source` | Flagged lines plus a small surrounding window |
| `low`, `syntaxAnomalies > 0` with truncated slices, `unclosedBlocks > 0` | `read-source-directly` | The original file; leftover graph hits are hints |
| Any dynamic SQL (`dynamicSqlCount > 0`) | `read-source-directly` | The original file, even if the numeric score still looks acceptable |
| Magik `dynamicDispatchCount > 0` | Inspect `perform()` sites | Source for those sites; remaining high-confidence methods may still use graph slices |

Always read source directly when any of these appear:

- Oracle: `EXECUTE IMMEDIATE`, `DBMS_SQL`, `OPEN cursor FOR <variable>`
- T-SQL: `sp_executesql`, `EXEC(@sql)`, `EXEC(...)`
- PostgreSQL / Aurora: `EXECUTE` / `OPEN ... FOR EXECUTE` / `format(...)`
- Magik: computed `perform()`, `perform_private()`, `perform_iter()`, `sys!perform`

Static edges cannot see SQL or Magik assembled at runtime.

## Confidence fallback

### `high` → `use-graph`

Trust the graph. Open only the targeted line slice. Do not load a 5,000-line package body or Magik module unless a later check fails.

### `medium` → `verify-flagged-in-source`

Use the graph to find candidates, then inspect the flagged source lines and a small surrounding window:

- unresolved SQL references or dblinks
- dialect fallback
- partial parses / truncated ranges
- Magik `perform()` sites
- Magik unresolved receivers (`var:name` / `var:chain.*`)

### `low` → `read-source-directly`

Read the original source file. Use leftover graph hits only as hints.

If Magik reports `dynamicDispatchCount > 0`, inspect those `perform()` sites in source even when the numeric level is still `high`. The Magik plugin records the dispatch, but unlike SQL it does not automatically switch `recommendedStrategy` to `read-source-directly`. Literal `perform(:name)` is mapped; computed names become `dynamic-unresolved` edges.

If either plugin reports syntax anomalies, keep using recovered symbols as hints and verify the surrounding source. The parsers recover valid objects after a defect; they do not pretend the file is clean.

## What the graph already knows

SQL (`sql:` ids):

- Objects: tables, views, materialized views, procedures, functions, packages, package bodies, triggers, sequences, types, type bodies, synonyms, SQL*Plus scripts
- Edges: `sql:reads`, `sql:writes`, `call`, `sql:triggers_on`, `implements`, `include`, `contains`
- Package members are scoped as `sql:hr_pkg.sync_emp`
- Overloaded routines keep signature IDs such as `sql:catalog_pkg.location_desc(number)`
- Oracle `TYPE` / `TYPE BODY` members include `CONSTRUCTOR`, `MEMBER`, `STATIC`, `MAP`, and `ORDER`
- A standalone `/` line is an Oracle terminator; `/` inside an expression is division
- SQL*Plus `@file` / `@@file` become `include` edges
- Oracle outer-join `(+)` is a predicate, not a call
- `CREATE INDEX ... ON <object>` records a read of the target, not a call
- Ignore CTEs, `@variables`, `#temp` tables, `DUAL`, `INSERTED`/`DELETED`, and `NEW`/`OLD` as external objects

Magik (`magik:` ids):

- Symbols: modules, exemplars, mixins, methods, shared constants/variables, properties, slot access, `define_pseudo_slot` pseudo slots, `_global` values, `_global name << _proc ... _endproc` procedures, load lists
- Edges: `inherit`, `call`, `magik:defines_method`, `magik:requires_module`, `magik:loads_file`
- `_handling condition _with _proc ... _endproc` and `_with _default` are valid; they do not expect `_endhandling`
- Slot writes such as `.status << val` use `variant: "assignment"` rather than a plain call
- Calls on locals, parameters, `_for` binders, and implicitly assigned variables use `var:name.message`
- Chained receivers that cannot be typed use `var:chain.*`
- `_local x << exemplar.new()` can infer the receiver type for later calls
- Start from `product.def` / `module.def` / `load_list.txt`, then jump to exemplars and methods

## Sample files that demonstrate fallback

- `examples/sql/oracle/dyn_rebuild.prc` — `EXECUTE IMMEDIATE`
- `examples/sql/oracle/open_for_dyn.prc` — `OPEN ... FOR` dynamic SQL
- `examples/sql/tsql/usp_dynamic_report.sql` — `sp_executesql`
- `examples/sql/postgres/dyn_refresh.sql` — `EXECUTE format(...)`
- `examples/sql/postgres/location_desc.sql` — `OPEN ... FOR EXECUTE`
- `examples/magik/modules/rede_eletrica/despacho.magik` — computed `perform(mensagem)`
- `examples/syntax-errors/` — intentional SQL and Magik syntax errors with partial recovery

Static counterparts such as `hr_pkg.pkb`, `catalog_pkg.pkb`, `geom_t.tpb`, and `poste_eletrico.magik` are the high-confidence path: query the graph, then open the reported slice.

## Source tree and repair

```bash
npm run verify:tree
npm run verify:tree:json
npm run diagnose
npm run diagnose:preview
npm test
```

Use `scripts/verify-source-tree.mjs` to confirm the Magik `product.def -> module.def -> exemplar -> method` tree and the SQL dialect/package/routine tree. Use `scripts/diagnose-and-fix.mjs --fix-preview` before trusting a repaired file. Do not apply `--in-place` unless the user asked for it.
