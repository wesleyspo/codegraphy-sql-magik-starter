# Claude Code instructions

This repository is a CodeGraphy starter for large SQL and GE Smallworld Magik trees. Follow `AGENTS.md` as the source of truth.

## First actions in a session

1. If `node_modules` is missing, run `npm install && npm run setup`.
2. Run `npx codegraphy status`. If the cache is missing or stale, run `npm run graph:index`.
3. Prefer CodeGraphy queries over reading whole source files.

```bash
npx codegraphy search <name>
npx codegraphy query <file-or-symbol-id>
npx codegraphy dependencies <symbol-id>
npx codegraphy dependents <symbol-id>
```

## Token discipline

- Query the graph first.
- Read `confidenceLevel`, `recommendedStrategy`, and `reasons` from file/symbol metadata.
- `high` / `use-graph`: open only `startLine..endLine`.
- `medium` / `verify-flagged-in-source`: inspect flagged lines, unresolved refs, and `perform()` sites.
- `low` / `read-source-directly`: read the original file.
- Dynamic SQL or computed Magik `perform()` always means read the original source.

Do not dump entire `.pkb`, `.sql`, or `.magik` files into context when the graph already reports a safe slice.

## Audits

```bash
npm run audit:sql
npm run audit:magik
npm run audit:all
```

Use the audit output to decide which example or customer files need a source fallback before answering.

## Do not invent config

CodeGraphy does not load `codegraphy.config.ts`. Plugin packages register through `package.json#codegraphy.plugins`. This workspace enables `codegraphy.sql` and `codegraphy.magik` in `.codegraphy/settings.json`.
