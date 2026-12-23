# codegraphy-sql-magik-starter

Ready-to-download [CodeGraphy](https://codegraphy.dev) workspace for large enterprise SQL and GE Smallworld Magik repositories.

It is pre-configured with both open-source plugins:

- [`codegraphy-plugin-sql`](https://github.com/wesleyspo/codegraphy-plugin-sql) — Oracle PL/SQL, SQL Server T-SQL, PostgreSQL / Amazon Aurora PL/pgSQL
- [`codegraphy-plugin-magik`](https://github.com/wesleyspo/codegraphy-plugin-magik) — GE Smallworld Magik (`.magik`, `module.def`, `product.def`, `load_list.txt`)

AI agents are instructed to query the graph first, read the mapping-confidence score, and fall back to the original source when confidence is low or dynamic SQL / `perform()` is present.

## Requirements

- Node.js `^22.14.0 || >=23.6.0` (the runtime required by `@codegraphy-dev/core@5.0.4`)
- Git, so npm can install the plugin packages from GitHub

The official CodeGraphy CLI ships in `@codegraphy-dev/core`. There is no separate `@codegraphy-dev/cli` package. The `codegraphy` binary comes from Core.

## Quickstart

```bash
git clone https://github.com/wesleyspo/codegraphy-sql-magik-starter.git
cd codegraphy-sql-magik-starter
npm install
npm run setup
npm run graph:index
npm run audit:all
npm run validate
```

Then explore the sample graph:

```bash
npx codegraphy search hr_pkg
npx codegraphy search location_desc
npx codegraphy query examples/sql/oracle/hr_pkg.pkb
npx codegraphy search poste_eletrico
npx codegraphy doctor
```

## Pinned plugin commits

`package.json` and `package-lock.json` pin the hardened `main` commits:

```json
"codegraphy-plugin-sql": "github:wesleyspo/codegraphy-plugin-sql#aee26ec038bfcb7671ac2bb107889b334e24d660",
"codegraphy-plugin-magik": "github:wesleyspo/codegraphy-plugin-magik#c0fa202d29cd814431e0fb63330e8bad2006c574"
```

Those resolve to SQL plugin `0.2.0` and Magik plugin `1.2.0`.

GitHub installs currently honor each plugin `package.json#files` list (`dist`, `prompts`, `README.md`, `LICENSE`). The plugin repos do not commit `dist/`, so a plain `npm install` does not leave a runnable plugin until `postinstall` / `npm run setup` builds them. Setup fetches the pinned commits, builds the plugins, copies `dist/` into `node_modules`, restores the audit CLI bins, then runs:

```bash
codegraphy plugins link ./node_modules/codegraphy-plugin-sql
codegraphy plugins link ./node_modules/codegraphy-plugin-magik
codegraphy plugins enable codegraphy.sql
codegraphy plugins enable codegraphy.magik
```

## What is configured

### `package.json`

- `@codegraphy-dev/core@5.0.4`
- both plugins pinned to the hardened GitHub commits
- scripts listed below

Plugin identity lives on **each plugin package** under `package.json#codegraphy.plugins`:

| Package | Plugin ID | Audit CLI |
| --- | --- | --- |
| `codegraphy-plugin-sql` | `codegraphy.sql` | `codegraphy-plugin-sql-audit` |
| `codegraphy-plugin-magik` | `codegraphy.magik` | `codegraphy-plugin-magik-audit` |

CodeGraphy does **not** load `codegraphy.config.ts`.

### `.codegraphy/settings.json`

Workspace activation and options for large trees:

- `maxFiles`: `100000`
- SQL defaults: dialect `generic` (per-file detection still wins), no single `defaultSchema` so Oracle / T-SQL / PostgreSQL keep their own naming, confidence thresholds `80` / `50`, Oracle type extensions `.tps` / `.tpb`
- Magik defaults: package `user`, `module.def` / `product.def` / `load_list.txt` enabled, confidence thresholds `80` / `55`
- ignore patterns for generated output, SQL backups, Smallworld `images/`, `*.msf`, `*.mf`

Core `5.0.4` requires `plugins` **and** `interfaces` in this file. If either key is missing, Core silently falls back to default settings.

Commit `.codegraphy/settings.json`. Do not commit `.codegraphy/graph.sqlite`.

## Point it at your own repository

1. Copy this starter, or copy `.codegraphy/settings.json`, `AGENTS.md`, `CLAUDE.md`, and `.cursor/rules/codegraphy-sql-magik.mdc` into the customer repo.
2. Put Oracle sources under a tree such as `sql/oracle/` (`.pks`, `.pkb`, `.tps`, `.tpb`, `.trg`, `.prc`, `.sql`), T-SQL under `sql/tsql/`, PostgreSQL / Aurora under `sql/postgres/`, and Smallworld modules under `modules/` + `products/`.
3. Adjust plugin options in `.codegraphy/settings.json`:
   - Oracle-only estate: `"defaultDialect": "oracle"`, `"defaultSchema": "HR"`
   - SQL Server: `"defaultDialect": "tsql"`, `"defaultSchema": "dbo"`
   - PostgreSQL / Aurora: `"defaultDialect": "postgres"`, `"defaultSchema": "public"`
   - Smallworld: `"defaultPackage": "user"` unless the image uses another default package
4. Raise `maxFiles` if discovery reports a cap.
5. Run:

```bash
npm install
npm run setup
npm run graph:index
npm run audit:all
npx codegraphy-plugin-sql-audit /path/to/sql
npx codegraphy-plugin-magik-audit /path/to/smallworld
node scripts/audit-workspace.mjs --sql /path/to/sql --magik /path/to/smallworld
```

`audit:sql` and `audit:magik` default to `examples/`. For a customer tree, call the plugin CLIs or `scripts/audit-workspace.mjs` with those directories.

## Sample codebase

| Path | What it demonstrates |
| --- | --- |
| `examples/sql/oracle/hr_pkg.pks` / `.pkb` | Package spec/body, internal routines, joins, writes |
| `examples/sql/oracle/catalog_pkg.pks` / `.pkb` | Overloaded routines with signature IDs |
| `examples/sql/oracle/geom_t.tps` / `.tpb` | Oracle `TYPE` / `TYPE BODY` (`CONSTRUCTOR` / `MEMBER` / `STATIC` / `MAP` / `ORDER`) |
| `examples/sql/oracle/item_sales_mv.sql` | Materialized view; `/` division vs standalone `/` terminator |
| `examples/sql/oracle/master_install.sql` | SQL*Plus `@` / `@@` includes |
| `examples/sql/oracle/outer_join_report.sql` | Outer-join `(+)` and `CREATE INDEX ... ON` |
| `examples/sql/oracle/emp_audit.trg` | Trigger on `employees` |
| `examples/sql/oracle/dyn_rebuild.prc` | `EXECUTE IMMEDIATE` → source fallback |
| `examples/sql/oracle/open_for_dyn.prc` | `OPEN ... FOR` dynamic SQL |
| `examples/sql/tsql/` | `[dbo]`, `GO` batches, CTE chain, `EXEC`, `sp_executesql` |
| `examples/sql/postgres/` | `$$ ... $$`, overloads, `PERFORM`, materialized view, `EXECUTE format(...)`, `OPEN ... FOR EXECUTE` |
| `examples/magik/` | `product.def`, `module.def` `requires`, `load_list.txt`, exemplar, mixin, `define_pseudo_slot`, `_handling`, `_global << _proc`, `_package`, `_pragma`, `##` docs, `?` / `!`, `_private`, `_iter`, `_super`, `_self`, `define_slot_access`, dynamic `perform()` |
| `examples/syntax-errors/` | Intentional SQL and Magik syntax errors, including repairable and manual-review cases |

See [`examples/README.md`](examples/README.md) for the full sample map.

## Mapping confidence

Both plugins attach a deterministic score to every parse:

| Field | Meaning |
| --- | --- |
| `score` | Integer `0`–`100` |
| `ratio` | Same score as `0.0`–`1.0` |
| `level` | `high`, `medium`, or `low` |
| `recommendedStrategy` | `use-graph`, `verify-flagged-in-source`, or `read-source-directly` |
| `reasons` | Concrete uncertainty factors |

SQL drops confidence for generic dialect fallback, unresolved / dblink references, syntax anomalies, and dynamic SQL. Any dynamic SQL site recommends `read-source-directly`. The hardened parser also recovers after syntax errors and still maps valid surrounding objects.

Magik drops confidence for unmapped definitions, unclosed blocks, syntax anomalies, unresolved receivers, low `_pragma` coverage, and `perform()` dispatch. Literal `perform(:name)` is mapped. Computed names are not.

Default thresholds:

- SQL: high `>= 80`, medium `>= 50`
- Magik: high `>= 80`, medium `>= 55`

Override them with `options.confidenceThresholds` in `.codegraphy/settings.json`.

### Decision matrix for agents

| Condition | Strategy |
| --- | --- |
| High confidence, no dynamic SQL / computed `perform()`, no syntax anomalies | Trust the graph and open only the reported line slice |
| Medium confidence, unresolved refs, dialect fallback, truncated ranges, Magik `perform()` | Inspect the flagged source window |
| Low confidence, unmatched Magik blocks, or truncated slices after a syntax error | Read the original file |
| Any dynamic SQL | Read the original file |

## AI fallback prompt

`AGENTS.md`, `CLAUDE.md`, and `.cursor/rules/codegraphy-sql-magik.mdc` teach the same protocol:

1. Query CodeGraphy first.
2. Read `confidenceLevel`, `recommendedStrategy`, and `reasons`.
3. `high` → open only the reported line slice.
4. `medium` → verify flagged source.
5. `low`, syntax anomalies with truncated slices, or any dynamic SQL / computed `perform()` → read the original file.

That keeps agents from loading multi-thousand-line package bodies and Magik modules when the graph already knows the symbol range, while still refusing to trust a static map of runtime-built SQL or Magik.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run setup` | Build pinned GitHub-installed plugins, restore audit bins, link them, enable them |
| `npm run graph:index` | `codegraphy index` |
| `npm run graph:rebuild` | Drop the Graph Cache and reindex |
| `npm run graph:status` | `codegraphy status` |
| `npm run graph:doctor` | `codegraphy doctor` |
| `npm run audit:sql` | Confidence audit of `examples/sql` |
| `npm run audit:magik` | Confidence audit of `examples/magik` |
| `npm run audit:all` | Combined SQL + Magik summary table |
| `npm run audit:json` | Combined audit as JSON for CI and AI agents (`npm run --silent audit:json` keeps stdout JSON-only) |
| `npm run audit:strict` | Combined audit; non-zero exit if any file is below the medium threshold or has syntax anomalies |
| `npm run audit:syntax` | Combined audit of `examples/syntax-errors/` |
| `npm run validate` | JSON/config checks, `graph:index`, `graph:doctor`, `audit:strict`, `verify:tree`, and `npm test` |
| `npm run verify:tree` | Build and print the SQL + Magik source tree with confidence scores |
| `npm run verify:tree:json` | Same verification as JSON (`npm run --silent verify:tree:json` keeps stdout JSON-only) |
| `npm run diagnose` | Line-numbered syntax diagnostics for `examples/syntax-errors/` |
| `npm run diagnose:preview` | Safe auto-fix preview with unified diffs and before/after confidence |
| `npm test` | Automated source-tree, error-handling, auto-fix, and scale tests |

## IDE tasks

`.vscode/tasks.json` works in VS Code and Cursor. Run **Tasks: Run Task** and pick:

- CodeGraphy: Index workspace
- CodeGraphy: Doctor
- CodeGraphy: Unified SQL+Magik audit
- CodeGraphy: Validate workspace
- CodeGraphy: Source Tree Verification
- CodeGraphy: Error Diagnostics & Fix Preview
- CodeGraphy: Automated Tests

`.vscode/settings.json` maps Oracle extensions to SQL and Magik / Smallworld definition files to plaintext.

## CI

`.github/workflows/ci.yml` runs on pushes and pull requests:

1. `npm ci`
2. `npm run setup`
3. `npm run validate`
4. `npm test`
5. clean combined audit + JSON audit
6. syntax-error showcase: anomalies detected, confidence lowered, process does not crash
7. `--strict` against the syntax-error fixtures is expected to fail

## Source tree, diagnostics, and auto-fix

```bash
npm run verify:tree
npm run verify:tree:json
node scripts/verify-source-tree.mjs --markdown --target examples
node scripts/verify-source-tree.mjs --strict --target examples/sql
npm run diagnose
npm run diagnose:preview
node scripts/diagnose-and-fix.mjs --apply-fixes --out /tmp/repaired examples/syntax-errors
```

`verify-source-tree.mjs` uses the installed SQL and Magik plugins plus the real CodeGraphy index. It checks line ranges, duplicate symbol IDs, Magik `requires` / cycles, SQL*Plus includes, orphan files, and low-confidence maps. `--strict` fails on broken graph invariants or unexplained low confidence in clean directories.

`diagnose-and-fix.mjs --fix-preview` never writes source files. It repairs deterministic defects in a temp workspace, reprints before/after scores, and re-runs the plugins. `--apply-fixes --out <dir>` writes a repaired copy. `--in-place` is accepted only when requested explicitly. Ambiguous corruption stays `manual-review-required`.

## License

MIT © 2026 Wesley Silva de Oliveira
