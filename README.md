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
npx codegraphy query examples/sql/oracle/hr_pkg.pkb
npx codegraphy search poste_eletrico
npx codegraphy doctor
```

### Plugin install until the plugin PRs land on `main`

`package.json` depends on:

```json
"codegraphy-plugin-sql": "github:wesleyspo/codegraphy-plugin-sql",
"codegraphy-plugin-magik": "github:wesleyspo/codegraphy-plugin-magik"
```

Those GitHub URLs resolve to each plugin's `main` branch. After [SQL PR #1](https://github.com/wesleyspo/codegraphy-plugin-sql/pull/1) and [Magik PR #1](https://github.com/wesleyspo/codegraphy-plugin-magik/pull/1) merge, `npm install` is enough.

Until then, `main` does not contain the plugin packages. Install the open PR heads:

```bash
npm install @codegraphy-dev/core@5.0.4
npm install github:wesleyspo/codegraphy-plugin-sql#cursor/codegraphy-plugin-sql-3eaf
npm install github:wesleyspo/codegraphy-plugin-magik#cursor/codegraphy-plugin-magik-3d95
npm run setup
```

GitHub installs currently honor each plugin `package.json#files` list (`dist`, `prompts`, `README.md`, `LICENSE`). The plugin repos do not commit `dist/`, so a plain `npm install` does not leave a runnable plugin. `npm run setup` clones the plugin repositories (using `main` after the PRs merge, otherwise the open PR branches), builds them, copies `dist/` into `node_modules`, then runs the real Core commands:

```bash
codegraphy plugins link ./node_modules/codegraphy-plugin-sql
codegraphy plugins link ./node_modules/codegraphy-plugin-magik
codegraphy plugins enable codegraphy.sql
codegraphy plugins enable codegraphy.magik
```

## What is configured

### `package.json`

- `@codegraphy-dev/core@5.0.4`
- both plugins as GitHub dependencies
- scripts: `setup`, `graph:index`, `audit:sql`, `audit:magik`, `audit:all`, `validate`

Plugin identity lives on **each plugin package** under `package.json#codegraphy.plugins`:

| Package | Plugin ID | Audit CLI |
| --- | --- | --- |
| `codegraphy-plugin-sql` | `codegraphy.sql` | `codegraphy-plugin-sql-audit` |
| `codegraphy-plugin-magik` | `codegraphy.magik` | `codegraphy-plugin-magik-audit` |

CodeGraphy does **not** load `codegraphy.config.ts`.

### `.codegraphy/settings.json`

Workspace activation and options for large trees:

- `maxFiles`: `100000`
- SQL defaults: dialect `generic` (per-file detection still wins), no single `defaultSchema` so Oracle / T-SQL / PostgreSQL keep their own naming, confidence thresholds `80` / `50`
- Magik defaults: package `user`, `module.def` / `product.def` / `load_list.txt` enabled, confidence thresholds `80` / `55`
- ignore patterns for generated output, SQL backups, Smallworld `images/`, `*.msf`, `*.mf`

Core `5.0.4` requires `plugins` **and** `interfaces` in this file. If either key is missing, Core silently falls back to default settings.

Commit `.codegraphy/settings.json`. Do not commit `.codegraphy/graph.sqlite`.

## Point it at your own repository

1. Copy this starter, or copy `.codegraphy/settings.json`, `AGENTS.md`, `CLAUDE.md`, and `.cursor/rules/codegraphy-sql-magik.mdc` into the customer repo.
2. Put Oracle sources under a tree such as `sql/oracle/` (`.pks`, `.pkb`, `.trg`, `.prc`, `.sql`), T-SQL under `sql/tsql/`, PostgreSQL / Aurora under `sql/postgres/`, and Smallworld modules under `modules/` + `products/`.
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
npm run audit:sql --   # or: npx codegraphy-plugin-sql-audit /path/to/sql
npx codegraphy-plugin-magik-audit /path/to/smallworld
```

`audit:sql` and `audit:magik` default to `examples/`. For a customer tree, call the plugin CLIs with that directory.

## Sample codebase

| Path | What it demonstrates |
| --- | --- |
| `examples/sql/oracle/hr_pkg.pks` / `.pkb` | Package spec/body, internal routines, joins, writes |
| `examples/sql/oracle/emp_audit.trg` | Trigger on `employees` |
| `examples/sql/oracle/dyn_rebuild.prc` | `EXECUTE IMMEDIATE` → source fallback |
| `examples/sql/tsql/` | `[dbo]`, `GO` batches, CTE chain, `EXEC`, `sp_executesql` |
| `examples/sql/postgres/` | `$$ ... $$`, `PERFORM`, materialized view, `EXECUTE format(...)` |
| `examples/magik/` | `product.def`, `module.def` `requires`, `load_list.txt`, exemplar, mixin, `_package`, `_pragma`, `##` docs, `?` / `!`, `_private`, `_iter`, `_super`, `_self`, `define_slot_access`, dynamic `perform()` |

## Mapping confidence

Both plugins attach a deterministic score to every parse:

| Field | Meaning |
| --- | --- |
| `score` | Integer `0`–`100` |
| `ratio` | Same score as `0.0`–`1.0` |
| `level` | `high`, `medium`, or `low` |
| `recommendedStrategy` | `use-graph`, `verify-flagged-in-source`, or `read-source-directly` |
| `reasons` | Concrete uncertainty factors |

SQL drops confidence for generic dialect fallback, unresolved / dblink references, syntax anomalies, and dynamic SQL. Any dynamic SQL site recommends `read-source-directly`.

Magik drops confidence for unmapped definitions, unclosed `_method` blocks, unresolved receivers, low `_pragma` coverage, and `perform()` dispatch.

Default thresholds:

- SQL: high `>= 80`, medium `>= 50`
- Magik: high `>= 80`, medium `>= 55`

Override them with `options.confidenceThresholds` in `.codegraphy/settings.json`.

## AI fallback prompt

`AGENTS.md`, `CLAUDE.md`, and `.cursor/rules/codegraphy-sql-magik.mdc` teach the same protocol:

1. Query CodeGraphy first.
2. Read `confidenceLevel`, `recommendedStrategy`, and `reasons`.
3. `high` → open only the reported line slice.
4. `medium` → verify flagged source.
5. `low`, or any dynamic SQL / computed `perform()` → read the original file.

That keeps agents from loading multi-thousand-line package bodies and Magik modules when the graph already knows the symbol range, while still refusing to trust a static map of runtime-built SQL or Magik.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run setup` | Build GitHub-installed plugins, link them, enable them in this workspace |
| `npm run graph:index` | `codegraphy index` |
| `npm run audit:sql` | Confidence audit of `examples/sql` |
| `npm run audit:magik` | Confidence audit of `examples/magik` |
| `npm run audit:all` | Both audits |
| `npm run validate` | JSON/config checks, audits, and CodeGraphy index/search against `examples/` |

## License

MIT © 2026 Wesley Silva de Oliveira
