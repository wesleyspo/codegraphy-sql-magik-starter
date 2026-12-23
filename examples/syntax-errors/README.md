# Syntax-error showcase

These files are intentionally malformed. The hardened SQL and Magik plugins must:

1. finish without throwing
2. report syntax anomalies or unmatched blocks
3. lower mapping confidence
4. still correlate valid surrounding symbols (`recovered_sync`, `survey_crew.ok`)

```bash
npm run audit:syntax
npm run diagnose
npm run diagnose:preview
node scripts/audit-workspace.mjs --json --sql examples/syntax-errors --magik examples/syntax-errors
```

`npm run audit:strict` against this directory is expected to fail. Clean samples live under `examples/sql` and `examples/magik`.

Safe auto-fix can repair `magik_unclosed_method.magik` and `oracle_missing_slash.prc`. Mid-file garbage in `corrupted_mid_file.magik` stays `manual-review-required`.
