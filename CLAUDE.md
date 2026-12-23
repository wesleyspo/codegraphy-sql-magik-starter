# Claude Code instructions

This repository is a CodeGraphy starter for large SQL and GE Smallworld Magik trees. Follow `AGENTS.md` as the source of truth.

Pinned plugins:

- `codegraphy-plugin-sql` at `aee26ec038bfcb7671ac2bb107889b334e24d660`
- `codegraphy-plugin-magik` at `c0fa202d29cd814431e0fb63330e8bad2006c574`

## First actions in a session

1. If `node_modules` is missing, run `npm install && npm run setup`.
2. Run `npx codegraphy status`. If the cache is missing or stale, run `npm run graph:index`.
3. Prefer CodeGraphy queries over reading whole source files.

```bash
npx codegraphy search <name>
npx codegraphy query <file-or-symbol-id>
npx codegraphy dependencies <symbol-id>
npx codegraphy dependents <symbol-id>
npm run graph:doctor
```

## Token discipline

- Query the graph first.
- Read `confidenceLevel`, `recommendedStrategy`, and `reasons` from file/symbol metadata.
- `high` / `use-graph`: open only `startLine..endLine`.
- `medium` / `verify-flagged-in-source`: inspect flagged lines, unresolved refs, truncated ranges, and `perform()` sites.
- `low` / `read-source-directly`: read the original file.
- Dynamic SQL always means read the original source: `EXECUTE IMMEDIATE`, `DBMS_SQL`, `OPEN ... FOR <variable>`, `sp_executesql`, `EXEC(@sql)`, PostgreSQL `EXECUTE` / `OPEN ... FOR EXECUTE` / `format(...)`.
- Computed Magik `perform()` always means inspect those sites in source. Literal `perform(:name)` is mapped.
- Syntax anomalies lower confidence. Recovered symbols around the defect are hints; verify the original file.

Do not dump entire `.pkb`, `.sql`, or `.magik` files into context when the graph already reports a safe slice.

## Hardened graph facts

- SQL overloads use signature IDs such as `sql:catalog_pkg.location_desc(number)`.
- Oracle `TYPE` / `TYPE BODY` expose `CONSTRUCTOR` / `MEMBER` / `STATIC` / `MAP` / `ORDER`.
- Standalone `/` terminates Oracle statements; `/` in an expression is division.
- SQL*Plus `@` / `@@` includes are graph edges.
- Magik indexes `define_pseudo_slot`, `_global ... << _proc ... _endproc`, and `_handling ... _with _proc`.
- Magik assignments use `variant: "assignment"`. Untyped receivers appear as `var:name` or `var:chain.*`.

## Audits

```bash
npm run audit:sql
npm run audit:magik
npm run audit:all
npm run audit:json
npm run audit:strict
npm run audit:syntax
npm run verify:tree
npm run diagnose
npm run diagnose:preview
npm test
```

Use the audit output to decide which example or customer files need a source fallback before answering. `examples/syntax-errors/` is supposed to lower confidence.

## Do not invent config

CodeGraphy does not load `codegraphy.config.ts`. Plugin packages register through `package.json#codegraphy.plugins`. This workspace enables `codegraphy.sql` and `codegraphy.magik` in `.codegraphy/settings.json`.
