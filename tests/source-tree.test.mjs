import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { analyzeTarget } from "../scripts/lib/analyze.mjs";
import { verifySourceTree } from "../scripts/lib/source-tree.mjs";
import { ROOT, runNode } from "./helpers.mjs";

function fileByPath(report, relativePath) {
  const file = report.files.find((entry) => entry.path === relativePath);
  assert.ok(file, `missing ${relativePath}`);
  return file;
}

function symbolById(file, id) {
  const symbol = file.symbols.find((entry) => entry.id === id || entry.name === id);
  assert.ok(symbol, `missing symbol ${id} in ${file.path}`);
  return symbol;
}

describe("source tree verification", () => {
  it("maps clean Oracle, T-SQL, and PostgreSQL workspaces", async () => {
    const report = await verifySourceTree(path.join(ROOT, "examples", "sql"), { skipGraph: true });
    assert.equal(report.summary.errors, 0);
    assert.ok(report.summary.sql.fileCount >= 20);
    assert.ok(report.tree.sql.some((dialect) => dialect.dialect === "oracle"));
    assert.ok(report.tree.sql.some((dialect) => dialect.dialect === "tsql"));
    assert.ok(report.tree.sql.some((dialect) => dialect.dialect === "postgres"));

    const body = fileByPath(report, "oracle/hr_pkg.pkb");
    const syncEmp = symbolById(body, "hr_pkg.sync_emp");
    assert.equal(syncEmp.startLine, 33);
    assert.equal(syncEmp.endLine, 48);
    assert.ok(body.edges.some((edge) => edge.kind === "calls" && edge.targetId === "write_audit"));
    assert.ok(body.edges.some((edge) => edge.kind === "reads" && edge.targetId === "employees"));
    assert.ok(body.edges.some((edge) => edge.kind === "writes" && edge.targetId === "employees"));

    const master = fileByPath(report, "oracle/master_install.sql");
    assert.ok(master.edges.some((edge) => edge.kind === "includes" && edge.targetId.includes("create_tables.sql")));
    assert.ok(master.edges.some((edge) => edge.kind === "includes" && edge.targetId.includes("seed_locations.sql")));

    const tsql = fileByPath(report, "tsql/usp_sync_orders.sql");
    assert.ok(tsql.symbols.some((symbol) => symbol.id === "dbo.usp_sync_orders"));
    assert.ok(tsql.edges.some((edge) => edge.kind === "calls" && edge.targetId === "dbo.usp_finalize_orders"));

    const pg = fileByPath(report, "postgres/sync_accounts.sql");
    assert.ok(pg.symbols.some((symbol) => symbol.id === "public.sync_accounts"));
    assert.ok(pg.edges.some((edge) => edge.kind === "calls" && edge.targetId === "public.touch_account"));

    for (const file of report.files) {
      const ids = file.symbols.map((symbol) => symbol.id);
      assert.equal(new Set(ids).size, ids.length, `duplicate ids in ${file.path}`);
      for (const symbol of file.symbols) {
        assert.ok(symbol.startLine >= 1);
        assert.ok(symbol.startLine <= symbol.endLine);
        assert.ok(symbol.endLine <= file.lineCount);
      }
    }
  });

  it("maps the clean Magik product, modules, exemplars, and methods", async () => {
    const report = await verifySourceTree(path.join(ROOT, "examples", "magik"), { skipGraph: true });
    assert.equal(report.summary.errors, 0);
    assert.ok(report.tree.magik.products.some((product) => product.name === "gis_network"));
    assert.ok(report.tree.magik.modules.some((module) => module.name === "rede_eletrica"));
    assert.ok(report.tree.magik.modules.some((module) => module.name === "rede_comum"));

    const poste = fileByPath(report, "modules/rede_eletrica/poste_eletrico.magik");
    const method = symbolById(poste, "user:poste_eletrico.atualizar!");
    assert.equal(method.startLine, 57);
    assert.equal(method.endLine, 63);
    assert.ok(poste.symbols.some((symbol) => symbol.kind === "exemplar" && symbol.name === "poste_eletrico"));
    assert.ok(poste.symbols.some((symbol) => symbol.kind === "pseudo_slot"));

    const moduleDef = fileByPath(report, "modules/rede_eletrica/module.def");
    assert.ok(moduleDef.edges.some((edge) => edge.kind === "requires_module" && edge.targetId === "module:rede_comum"));

    const product = fileByPath(report, "products/gis_network/product.def");
    assert.ok(product.edges.some((edge) => edge.kind === "requires_module" && edge.targetId === "module:rede_eletrica"));
  });

  it("does not invent cross-dialect false edges on clean SQL", async () => {
    const analysis = await analyzeTarget(path.join(ROOT, "examples", "sql"));
    for (const file of analysis.sqlFiles) {
      for (const edge of file.dependencies) {
        assert.notEqual(edge.targetId, "DUAL");
        assert.notEqual(edge.targetId, "NEW");
        assert.notEqual(edge.targetId, "OLD");
        if (file.dialect === "tsql") {
          assert.equal(edge.targetId.includes("public."), false);
        }
      }
    }
  });

  it("prints ASCII, Markdown, and JSON trees from the CLI", () => {
    const ascii = runNode("scripts/verify-source-tree.mjs", ["--tree", "--target", "examples/magik"]);
    assert.equal(ascii.status, 0, ascii.stderr);
    assert.match(ascii.stdout, /product gis_network/);
    assert.match(ascii.stdout, /module rede_eletrica/);
    assert.match(ascii.stdout, /poste_eletrico/);

    const markdown = runNode("scripts/verify-source-tree.mjs", ["--markdown", "--target", "examples/sql"]);
    assert.equal(markdown.status, 0, markdown.stderr);
    assert.match(markdown.stdout, /## SQL/);
    assert.match(markdown.stdout, /hr_pkg/);

    const json = runNode("scripts/verify-source-tree.mjs", ["--json", "--target", "examples/sql"]);
    assert.equal(json.status, 0, json.stderr);
    const report = JSON.parse(json.stdout);
    assert.ok(report.summary.symbolCount > 20);
    assert.ok(Array.isArray(report.files));
  });
});
