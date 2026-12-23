import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { analyzeTarget } from "../scripts/lib/analyze.mjs";
import { diagnoseFile } from "../scripts/lib/diagnostics.mjs";
import { verifySourceTree } from "../scripts/lib/source-tree.mjs";
import { ROOT } from "./helpers.mjs";
import { readFileSync } from "node:fs";

const ERROR_ROOT = path.join(ROOT, "tests", "fixtures", "errors");

async function diagnoseRelative(relativePath) {
  const filePath = path.join(ERROR_ROOT, relativePath);
  const content = readFileSync(filePath, "utf8");
  return diagnoseFile(filePath, content, relativePath);
}

describe("error handling", () => {
  it("analyzes 12+ malformed fixtures without crashing", async () => {
    const analysis = await analyzeTarget(ERROR_ROOT);
    assert.ok(analysis.files.length >= 12, `expected 12+ fixtures, got ${analysis.files.length}`);
    for (const file of analysis.files) {
      assert.ok(file.confidence);
      assert.equal(typeof file.confidence.score, "number");
    }
  });

  it("detects unclosed SQL and Magik blocks", async () => {
    const sql = await diagnoseRelative("sql_unclosed_begin.pkb");
    assert.ok(sql.findings.some((item) => item.code === "SQL_UNCLOSED_BEGIN"));
    assert.ok(sql.parsed.confidence.score < 80);

    const magik = await diagnoseRelative("magik_unclosed_method.magik");
    assert.ok(magik.findings.some((item) => item.code === "MAGIK_UNCLOSED_METHOD"));
    assert.equal(magik.parsed.confidence.level, "low");

    const proc = await diagnoseRelative("magik_unclosed_proc.magik");
    assert.ok(proc.findings.some((item) => item.code === "MAGIK_UNCLOSED_PROC"));
  });

  it("detects missing Magik $ and Oracle / terminators", async () => {
    const magik = await diagnoseRelative("magik_missing_dollar.magik");
    assert.ok(magik.findings.some((item) => item.code === "MAGIK_MISSING_DOLLAR"));

    const sql = await diagnoseRelative("sql_missing_slash.prc");
    assert.ok(sql.findings.some((item) => item.code === "SQL_MISSING_SLASH"));
  });

  it("recovers surrounding symbols after mid-file garbage", async () => {
    const sql = await analyzeTarget(path.join(ERROR_ROOT, "sql_mid_garbage.pkb"));
    const sqlFile = sql.files[0];
    assert.ok(sqlFile.symbols.some((symbol) => symbol.id === "catalog_pkg.recovered_sync" || symbol.name === "recovered_sync"));
    assert.ok((sqlFile.syntaxAnomalies?.length ?? 0) > 0);

    const magik = await analyzeTarget(path.join(ERROR_ROOT, "magik_mid_garbage.magik"));
    const magikFile = magik.files[0];
    assert.ok(magikFile.symbols.some((symbol) => symbol.name === "survey_crew.ok" || symbol.id.endsWith("survey_crew.ok")));
    assert.ok(magikFile.symbols.some((symbol) => symbol.name === "survey_crew.before" || symbol.id.endsWith("survey_crew.before")));
  });

  it("detects broken requires, circular modules, and missing includes", async () => {
    const broken = await verifySourceTree(path.join(ERROR_ROOT, "broken_requires"), { skipGraph: true });
    assert.ok(broken.issues.some((item) => item.code === "BROKEN_REQUIRES"));

    const circular = await verifySourceTree(path.join(ERROR_ROOT, "circular_modules"), { skipGraph: true });
    assert.ok(circular.issues.some((item) => item.code === "CIRCULAR_MODULE_DEP"));

    const include = await diagnoseRelative("sql_missing_include.sql");
    assert.ok(include.findings.some((item) => item.code === "SQL_MISSING_INCLUDE"));
  });

  it("detects unmatched quotes, comments, truncated files, and missing def end", async () => {
    const quote = await diagnoseRelative("sql_unmatched_quote.sql");
    assert.ok(quote.findings.some((item) => item.code === "SQL_UNMATCHED_QUOTE" && item.manualReviewRequired));

    const comment = await diagnoseRelative("sql_unmatched_comment.sql");
    assert.ok(comment.findings.some((item) => item.code === "SQL_UNMATCHED_COMMENT" && item.manualReviewRequired));

    const truncatedSql = await diagnoseRelative("sql_truncated.pkb");
    assert.ok(truncatedSql.findings.some((item) => item.code === "TRUNCATED_FILE" || item.code === "SQL_UNCLOSED_BEGIN"));

    const truncatedMagik = await diagnoseRelative("magik_truncated.magik");
    assert.ok(truncatedMagik.findings.length > 0);

    const missingEnd = await diagnoseRelative("module_missing_end/module.def");
    assert.ok(missingEnd.findings.some((item) => item.code === "MAGIK_MODULE_MISSING_END"));

    const dup = await diagnoseRelative("module_dup_requires/module.def");
    assert.ok(dup.findings.some((item) => item.code === "MAGIK_DUPLICATE_REQUIRES"));

    const product = await diagnoseRelative("product_missing_end/product.def");
    assert.ok(product.findings.some((item) => item.code === "MAGIK_MODULE_MISSING_END"));
  });
});
