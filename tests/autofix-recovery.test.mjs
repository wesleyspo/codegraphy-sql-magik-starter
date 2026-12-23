import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { analyzeTarget, anomalyCount } from "../scripts/lib/analyze.mjs";
import { verifySourceTree } from "../scripts/lib/source-tree.mjs";
import { ROOT, copyFixture, makeTempDir, removeDir, runNode } from "./helpers.mjs";

describe("autofix recovery", () => {
  it("repairs broken fixtures, raises confidence, and rebuilds the source tree", async () => {
    const temp = makeTempDir("codegraphy-autofix-");
    const source = path.join(temp, "src");
    const repaired = path.join(temp, "out");
    copyFixture("tests/fixtures/autofix", source);

    try {
      const before = await analyzeTarget(source);
      const beforeByPath = new Map(before.files.map((file) => [file.relativePath, file]));
      assert.equal(beforeByPath.get("magik_unclosed_method.magik").confidence.level, "low");
      assert.equal(beforeByPath.get("magik_unclosed_proc.magik").confidence.level, "low");
      assert.ok(beforeByPath.get("oracle_unclosed.prc").confidence.score < 80);

      const preview = runNode("scripts/diagnose-and-fix.mjs", ["--fix-preview", "--json", source]);
      assert.equal(preview.status, 0, preview.stderr);
      const previewJson = JSON.parse(preview.stdout);
      assert.ok(previewJson.preview.some((file) => file.changed));
      assert.equal(readFileSync(path.join(source, "oracle_unclosed.prc"), "utf8").includes("END sync_emp"), false);

      const apply = runNode("scripts/diagnose-and-fix.mjs", ["--apply-fixes", "--out", repaired, source]);
      assert.equal(apply.status, 0, apply.stderr);

      const after = await analyzeTarget(repaired);
      const afterByPath = new Map(after.files.map((file) => [file.relativePath, file]));

      for (const relativePath of [
        "magik_unclosed_method.magik",
        "magik_unclosed_proc.magik",
        "oracle_unclosed.prc",
        "oracle_missing_slash.prc",
        "module_missing_end/module.def",
      ]) {
        const beforeFile = beforeByPath.get(relativePath);
        const afterFile = afterByPath.get(relativePath);
        assert.ok(afterFile, `missing repaired ${relativePath}`);
        if (beforeFile.confidence.level !== "high") {
          assert.ok(
            afterFile.confidence.score > beforeFile.confidence.score,
            `${relativePath} score did not rise (${beforeFile.confidence.score} -> ${afterFile.confidence.score})`,
          );
        }
        assert.equal(afterFile.confidence.level, "high", `${relativePath} stayed ${afterFile.confidence.level}`);
        assert.equal(anomalyCount(afterFile), 0, `${relativePath} still has anomalies`);
      }

      assert.equal(afterByPath.get("magik_unclosed_method.magik").confidence.level, "high");
      assert.ok(afterByPath.get("magik_unclosed_method.magik").symbols.some((symbol) => symbol.name === "crew.repair"));
      assert.ok(afterByPath.get("oracle_unclosed.prc").symbols.some((symbol) => symbol.name === "sync_emp"));

      const expectedMethod = readFileSync(path.join(ROOT, "tests/fixtures/autofix-expected/magik_unclosed_method.magik"), "utf8");
      const actualMethod = readFileSync(path.join(repaired, "magik_unclosed_method.magik"), "utf8");
      assert.equal(actualMethod, expectedMethod);

      const expectedModule = readFileSync(path.join(ROOT, "tests/fixtures/autofix-expected/module_missing_end/module.def"), "utf8");
      const actualModule = readFileSync(path.join(repaired, "module_missing_end/module.def"), "utf8");
      assert.equal(actualModule, expectedModule);

      const tree = await verifySourceTree(repaired, { skipGraph: true });
      assert.equal(tree.summary.errors, 0);
      assert.ok(tree.files.some((file) => file.symbols.some((symbol) => symbol.name === "crew.repair")));
      assert.ok(tree.files.some((file) => file.symbols.some((symbol) => symbol.name === "sync_emp")));
      assert.ok(tree.tree.magik.modules.some((module) => module.name === "repair_mod"));
    } finally {
      removeDir(temp);
    }
  });

  it("leaves mid-file garbage for manual review", async () => {
    const preview = runNode("scripts/diagnose-and-fix.mjs", [
      "--json",
      path.join(ROOT, "tests/fixtures/errors/magik_mid_garbage.magik"),
    ]);
    assert.equal(preview.status, 0, preview.stderr);
    const report = JSON.parse(preview.stdout);
    const findings = report.files[0].findings;
    assert.ok(findings.some((item) => item.manualReviewRequired));
  });
});
