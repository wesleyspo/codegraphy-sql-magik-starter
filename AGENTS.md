# CodeGraphy SQL + Magik agent instructions

Use this workspace as a graph-first CodeGraphy environment for Oracle PL/SQL, SQL Server T-SQL, PostgreSQL / Amazon Aurora PL/pgSQL, and GE Smallworld Magik.

The goal is to save tokens on huge enterprise files. Query the graph first. Open original source only when mapping confidence says the graph is incomplete.

## Runtime

- CLI package: `@codegraphy-dev/core` (`codegraphy`)
- Plugin registration: each plugin package declares `package.json#codegraphy.plugins`
- Workspace activation and options: `.codegraphy/settings.json`
- There is no `codegraphy.config.ts`

Useful commands:

```bash
npm run setup
npm run graph:index
npx codegraphy search hr_pkg
npx codegraphy query examples/sql/oracle/hr_pkg.pkb
npx codegraphy dependencies sql:hr_pkg.sync_emp
npm run audit:sql
npm run audit:magik
```

Plugin IDs: `codegraphy.sql`, `codegraphy.magik`.

Audit CLIs: `codegraphy-plugin-sql-audit`, `codegraphy-plugin-magik-audit`.

## Graph-first protocol

1. Confirm the Graph Cache is fresh (`npx codegraphy status`). If it is missing or stale, run `npm run graph:index`.
2. Search or query CodeGraphy before opening a large `.pkb`, `.sql`, or `.magik` file.
3. Read mapping confidence from file or symbol metadata:
   - `confidenceScore` / `confidenceRatio`
   - `confidenceLevel`: `high` | `medium` | `low`
   - `recommendedStrategy`: `use-graph` | `verify-flagged-in-source` | `read-source-directly`
   - `reasons` / `confidenceReasons`
   - SQL: `dynamicSqlCount`
   - Magik: `dynamicDispatchCount`
4. Follow `recommendedStrategy` exactly.
5. When a symbol is safe to use, open only `range.startLine` .. `range.endLine`.

You can also run the directory audits:

```bash
npx codegraphy-plugin-sql-audit ./path/to/sql
npx codegraphy-plugin-magik-audit ./path/to/smallworld
```

## Confidence fallback

### `high` → `use-graph`

Trust the graph. Open only the targeted line slice. Do not load a 5,000-line package body or Magik module unless a later check fails.

### `medium` → `verify-flagged-in-source`

Use the graph to find candidates, then inspect the flagged source lines and a small surrounding window:

- unresolved SQL references or dblinks
- dialect fallback
- truncated ranges / unclosed Magik blocks
- Magik `perform()` sites

### `low` → `read-source-directly`

Read the original source file. Use leftover graph hits only as hints.

Always read source directly when any of these appear, even if the numeric score looks acceptable:

- Oracle: `EXECUTE IMMEDIATE`, `DBMS_SQL`
- T-SQL: `sp_executesql`, `EXEC(@sql)`, `EXEC(...)`
- PostgreSQL: `EXECUTE` / `format(...)`
- Magik: computed `perform()`, `perform_private()`, `perform_iter()`, `sys!perform`

If Magik reports `dynamicDispatchCount > 0`, inspect those `perform()` sites in source even when the numeric level is still `high`. The Magik plugin records the dispatch, but unlike SQL it does not automatically switch `recommendedStrategy` to `read-source-directly`.

Static edges cannot see SQL or Magik assembled at runtime.

## What the graph already knows

SQL (`sql:` ids):

- Objects: tables, views, materialized views, procedures, functions, packages, package bodies, triggers, sequences, types, synonyms
- Edges: `sql:reads`, `sql:writes`, `call`, `sql:triggers_on`, `implements`, `contains`
- Package members are scoped as `sql:hr_pkg.sync_emp`

Magik (`magik:` ids):

- Symbols: modules, exemplars, mixins, methods, shared constants/variables, properties, slot access, globals, load lists
- Edges: `inherit`, `call`, `magik:defines_method`, `magik:requires_module`, `magik:loads_file`
- Start from `product.def` / `module.def` / `load_list.txt`, then jump to exemplars and methods

## Sample files that demonstrate fallback

- `examples/sql/oracle/dyn_rebuild.prc` — `EXECUTE IMMEDIATE`
- `examples/sql/tsql/usp_dynamic_report.sql` — `sp_executesql`
- `examples/sql/postgres/dyn_refresh.sql` — `EXECUTE format(...)`
- `examples/magik/modules/rede_eletrica/despacho.magik` — computed `perform(mensagem)`

Static counterparts such as `hr_pkg.pkb` and `poste_eletrico.magik` are the high-confidence path: query the graph, then open the reported slice.
