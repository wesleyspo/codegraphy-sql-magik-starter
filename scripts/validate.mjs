#!/usr/bin/env node
/**
 * Validate starter config and run the SQL / Magik confidence audits against examples/.
 * When CodeGraphy plugins are linked, also index the workspace and query a sample symbol.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];

function check(condition, message) {
  if (!condition) failures.push(message);
}

function readJson(relativePath) {
  const fullPath = path.join(ROOT, relativePath);
  check(existsSync(fullPath), `missing ${relativePath}`);
  if (!existsSync(fullPath)) return null;
  try {
    return JSON.parse(readFileSync(fullPath, "utf8"));
  } catch (error) {
    failures.push(`${relativePath} is not valid JSON: ${error.message}`);
    return null;
  }
}

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
    env: process.env,
    ...options,
  });
}

const requiredFiles = [
  "package.json",
  ".codegraphy/settings.json",
  "README.md",
  "LICENSE",
  "AGENTS.md",
  "CLAUDE.md",
  ".cursor/rules/codegraphy-sql-magik.mdc",
  "examples/sql/oracle/hr_pkg.pks",
  "examples/sql/oracle/hr_pkg.pkb",
  "examples/sql/oracle/emp_audit.trg",
  "examples/sql/oracle/dyn_rebuild.prc",
  "examples/sql/tsql/usp_sync_orders.sql",
  "examples/sql/tsql/usp_dynamic_report.sql",
  "examples/sql/postgres/sync_accounts.sql",
  "examples/sql/postgres/mv_active_accounts.sql",
  "examples/sql/postgres/dyn_refresh.sql",
  "examples/magik/products/gis_network/product.def",
  "examples/magik/modules/rede_eletrica/module.def",
  "examples/magik/modules/rede_eletrica/load_list.txt",
  "examples/magik/modules/rede_eletrica/poste_eletrico.magik",
  "examples/magik/modules/rede_eletrica/despacho.magik",
];

for (const file of requiredFiles) {
  check(existsSync(path.join(ROOT, file)), `missing ${file}`);
}

const pkg = readJson("package.json");
const settings = readJson(".codegraphy/settings.json");

if (pkg) {
  check(pkg.dependencies?.["@codegraphy-dev/core"], "package.json must depend on @codegraphy-dev/core");
  check(pkg.dependencies?.["codegraphy-plugin-sql"], "package.json must depend on codegraphy-plugin-sql");
  check(pkg.dependencies?.["codegraphy-plugin-magik"], "package.json must depend on codegraphy-plugin-magik");
  for (const script of ["graph:index", "audit:sql", "audit:magik", "audit:all", "validate"]) {
    check(typeof pkg.scripts?.[script] === "string", `package.json missing script ${script}`);
  }
}

if (settings) {
  check([1, 2, 3, 4].includes(settings.version), "settings.json version must be 1-4");
  check(Array.isArray(settings.plugins), "settings.json must include plugins");
  check(Array.isArray(settings.interfaces), "settings.json must include interfaces (Core 5.0.4 ignores the file otherwise)");
  const sql = settings.plugins?.find((entry) => entry.id === "codegraphy.sql");
  const magik = settings.plugins?.find((entry) => entry.id === "codegraphy.magik");
  check(sql?.activation === "enabled", "codegraphy.sql must be enabled");
  check(magik?.activation === "enabled", "codegraphy.magik must be enabled");
  check(sql?.options?.confidenceThresholds?.high === 80, "SQL high confidence threshold should be 80");
  check(sql?.options?.defaultDialect === "generic", "SQL defaultDialect should stay generic so each file can be detected");
  check(magik?.options?.defaultPackage === "user", "Magik defaultPackage should be user");
  check(typeof settings.maxFiles === "number" && settings.maxFiles >= 10000, "maxFiles should be raised for enterprise trees");
}

const sqlAuditBin = path.join(ROOT, "node_modules", ".bin", "codegraphy-plugin-sql-audit");
const magikAuditBin = path.join(ROOT, "node_modules", ".bin", "codegraphy-plugin-magik-audit");
check(existsSync(sqlAuditBin), "codegraphy-plugin-sql-audit is not installed");
check(existsSync(magikAuditBin), "codegraphy-plugin-magik-audit is not installed");

if (existsSync(sqlAuditBin)) {
  const sql = run(sqlAuditBin, ["examples/sql"]);
  process.stdout.write(sql.stdout ?? "");
  process.stderr.write(sql.stderr ?? "");
  check(sql.status === 0, `SQL audit exited ${sql.status}`);
  check((sql.stdout ?? "").includes("SQL mapping confidence"), "SQL audit did not print a confidence report");
  check((sql.stdout ?? "").includes("dyn_rebuild.prc"), "SQL audit did not score the Oracle dynamic SQL example");
  check((sql.stdout ?? "").includes("usp_dynamic_report.sql"), "SQL audit did not score the T-SQL sp_executesql example");
  check((sql.stdout ?? "").includes("dyn_refresh.sql"), "SQL audit did not score the PostgreSQL EXECUTE format example");
  check(
    /dyn_rebuild\.prc: .*read-source-directly/.test(sql.stdout ?? ""),
    "Oracle EXECUTE IMMEDIATE example should recommend read-source-directly",
  );
}

if (existsSync(magikAuditBin)) {
  const magik = run(process.execPath, ["scripts/run-audit.mjs", "magik", "examples/magik"]);
  process.stdout.write(magik.stdout ?? "");
  process.stderr.write(magik.stderr ?? "");
  check(magik.status === 0, `Magik audit wrapper exited ${magik.status}`);
  check((magik.stdout ?? "").includes("Magik mapping confidence"), "Magik audit did not print a confidence report");
  check(
    (magik.stdout ?? "").includes("despacho.magik") || (magik.stdout ?? "").includes("perform()"),
    "Magik audit did not flag the dynamic perform() example",
  );
}

const codegraphyBin = path.join(ROOT, "node_modules", ".bin", "codegraphy");
if (existsSync(codegraphyBin)) {
  const doctor = run(codegraphyBin, ["doctor"]);
  const doctorText = `${doctor.stdout ?? ""}${doctor.stderr ?? ""}`;
  if (doctor.status === 0 || doctorText.includes("codegraphy.sql")) {
    const index = run(codegraphyBin, ["index"]);
    process.stdout.write(index.stdout ?? "");
    process.stderr.write(index.stderr ?? "");
    check(index.status === 0, `codegraphy index exited ${index.status}`);

    const search = run(codegraphyBin, ["search", "hr_pkg"]);
    process.stdout.write(search.stdout ?? "");
    check(search.status === 0, `codegraphy search exited ${search.status}`);
    check((search.stdout ?? "").includes("hr_pkg"), "CodeGraphy search did not find hr_pkg after indexing");

    const magikSearch = run(codegraphyBin, ["search", "poste_eletrico"]);
    check(magikSearch.status === 0, `codegraphy search poste_eletrico exited ${magikSearch.status}`);
    check(
      (magikSearch.stdout ?? "").includes("poste_eletrico"),
      "CodeGraphy search did not find poste_eletrico after indexing",
    );
  } else {
    process.stdout.write(
      "Skipping CodeGraphy index: plugins are not enabled yet. Run `npm run setup` after `npm install`.\n",
    );
  }
}

if (failures.length > 0) {
  process.stderr.write(`Validation failed:\n${failures.map((item) => `- ${item}`).join("\n")}\n`);
  process.exit(1);
}

process.stdout.write("Validation passed: config, examples, confidence audits");
process.stdout.write(existsSync(codegraphyBin) ? ", and CodeGraphy workspace checks completed.\n" : " completed.\n");
