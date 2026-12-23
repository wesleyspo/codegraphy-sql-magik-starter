import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { analyzeTarget } from "../scripts/lib/analyze.mjs";
import { verifySourceTree } from "../scripts/lib/source-tree.mjs";
import { makeTempDir, removeDir } from "./helpers.mjs";

function writeWorkspace(root) {
  const sqlDir = path.join(root, "sql", "oracle");
  const magikRoot = path.join(root, "magik");
  mkdirSync(sqlDir, { recursive: true });
  mkdirSync(path.join(magikRoot, "products", "scale_product"), { recursive: true });

  const moduleNames = [];
  for (let i = 1; i <= 8; i += 1) {
    const moduleName = `mod_${i}`;
    moduleNames.push(moduleName);
    const moduleDir = path.join(magikRoot, "modules", moduleName);
    mkdirSync(moduleDir, { recursive: true });
    writeFileSync(
      path.join(moduleDir, "module.def"),
      `${moduleName} 1\nlanguage\n    magik\nrequires\n    sw_core\nend\n`,
    );
    const loads = [];
    for (let j = 1; j <= 5; j += 1) {
      const file = `asset_${i}_${j}.magik`;
      loads.push(file);
      writeFileSync(
        path.join(moduleDir, file),
        `_package user\n$\n_pragma(classify_level=basic, topic={scale})\ndef_slotted_exemplar(:asset_${i}_${j},\n    {{:id, _unset}},\n    {})\n$\n_method asset_${i}_${j}.ok()\n    _return _self\n_endmethod\n$\n`,
      );
    }
    writeFileSync(path.join(moduleDir, "load_list.txt"), `${loads.join("\n")}\n`);
  }

  writeFileSync(
    path.join(magikRoot, "products", "scale_product", "product.def"),
    `scale_product 1\nmodules\n    ${moduleNames.join("\n    ")}\nend\n`,
  );

  for (let i = 1; i <= 40; i += 1) {
    writeFileSync(
      path.join(sqlDir, `proc_${i}.prc`),
      `CREATE OR REPLACE PROCEDURE proc_${i} IS\nBEGIN\n  UPDATE scale_table SET n = ${i};\nEND proc_${i};\n/\n`,
    );
  }
}

describe("scale benchmark", () => {
  it("analyzes 80+ generated SQL and Magik files with a consistent source tree", async () => {
    const root = makeTempDir("codegraphy-scale-");
    try {
      writeWorkspace(root);
      const started = Date.now();
      const analysis = await analyzeTarget(root);
      const report = await verifySourceTree(root, { skipGraph: true });
      const elapsed = Date.now() - started;

      assert.ok(analysis.files.length >= 80, `generated ${analysis.files.length} files`);
      assert.equal(report.summary.errors, 0);
      assert.equal(report.summary.fileCount, analysis.files.length);
      assert.ok(report.tree.magik.modules.length >= 8);
      assert.ok(report.tree.sql.some((dialect) => dialect.dialect === "oracle"));
      assert.ok(report.summary.sql.score >= 80);
      assert.ok(report.summary.magik.score >= 80);
      assert.ok(elapsed < 20000, `analysis took ${elapsed}ms`);

      const scores = analysis.files.map((file) => file.confidence.score);
      assert.ok(scores.every((score) => score >= 80));
    } finally {
      removeDir(root);
    }
  });
});
