#!/usr/bin/env node
/**
 * Validate starter config, run clean and syntax-error audits, and exercise
 * CodeGraphy index/search against examples/.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];

const SQL_PIN = "aee26ec038bfcb7671ac2bb107889b334e24d660";
const MAGIK_PIN = "c0fa202d29cd814431e0fb63330e8bad2006c574";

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

function runNode(script, args = []) {
  return run(process.execPath, [script, ...args]);
}

const requiredFiles = [
  "package.json",
  "package-lock.json",
  ".codegraphy/settings.json",
  ".github/workflows/ci.yml",
  ".vscode/tasks.json",
  "README.md",
  "LICENSE",
  "AGENTS.md",
  "CLAUDE.md",
  ".cursor/rules/codegraphy-sql-magik.mdc",
  "scripts/audit-workspace.mjs",
  "scripts/rebuild-graph.mjs",
  "scripts/verify-source-tree.mjs",
  "scripts/diagnose-and-fix.mjs",
  "tests/source-tree.test.mjs",
  "tests/error-handling.test.mjs",
  "tests/autofix-recovery.test.mjs",
  "tests/scale-benchmark.test.mjs",
  "examples/sql/oracle/hr_pkg.pks",
  "examples/sql/oracle/hr_pkg.pkb",
  "examples/sql/oracle/emp_audit.trg",
  "examples/sql/oracle/dyn_rebuild.prc",
  "examples/sql/oracle/open_for_dyn.prc",
  "examples/sql/oracle/catalog_pkg.pks",
  "examples/sql/oracle/catalog_pkg.pkb",
  "examples/sql/oracle/geom_t.tps",
  "examples/sql/oracle/geom_t.tpb",
  "examples/sql/oracle/item_sales_mv.sql",
  "examples/sql/oracle/master_install.sql",
  "examples/sql/oracle/outer_join_report.sql",
  "examples/sql/tsql/usp_sync_orders.sql",
  "examples/sql/tsql/usp_dynamic_report.sql",
  "examples/sql/postgres/sync_accounts.sql",
  "examples/sql/postgres/mv_active_accounts.sql",
  "examples/sql/postgres/dyn_refresh.sql",
  "examples/sql/postgres/location_desc.sql",
  "examples/magik/products/gis_network/product.def",
  "examples/magik/modules/rede_eletrica/module.def",
  "examples/magik/modules/rede_eletrica/load_list.txt",
  "examples/magik/modules/rede_eletrica/poste_eletrico.magik",
  "examples/magik/modules/rede_eletrica/despacho.magik",
  "examples/magik/modules/rede_eletrica/rede_procedures.magik",
  "examples/syntax-errors/oracle_unclosed_begin.pkb",
  "examples/syntax-errors/corrupted_mid_file.magik",
];

for (const file of requiredFiles) {
  check(existsSync(path.join(ROOT, file)), `missing ${file}`);
}

const pkg = readJson("package.json");
const lock = readJson("package-lock.json");
const settings = readJson(".codegraphy/settings.json");

if (pkg) {
  check(pkg.dependencies?.["@codegraphy-dev/core"], "package.json must depend on @codegraphy-dev/core");
  check(
    String(pkg.dependencies?.["codegraphy-plugin-sql"] ?? "").includes(SQL_PIN),
    `package.json must pin codegraphy-plugin-sql to ${SQL_PIN}`,
  );
  check(
    String(pkg.dependencies?.["codegraphy-plugin-magik"] ?? "").includes(MAGIK_PIN),
    `package.json must pin codegraphy-plugin-magik to ${MAGIK_PIN}`,
  );
  for (const script of [
    "setup",
    "graph:index",
    "graph:rebuild",
    "graph:doctor",
    "audit:sql",
    "audit:magik",
    "audit:all",
    "audit:json",
    "audit:strict",
    "test",
    "verify:tree",
    "verify:tree:json",
    "diagnose",
    "diagnose:preview",
    "validate",
  ]) {
    check(typeof pkg.scripts?.[script] === "string", `package.json missing script ${script}`);
  }
}

if (lock) {
  const sqlResolved = lock.packages?.["node_modules/codegraphy-plugin-sql"]?.resolved ?? "";
  const magikResolved = lock.packages?.["node_modules/codegraphy-plugin-magik"]?.resolved ?? "";
  check(sqlResolved.includes(SQL_PIN), `lockfile must resolve SQL plugin to ${SQL_PIN}`);
  check(magikResolved.includes(MAGIK_PIN), `lockfile must resolve Magik plugin to ${MAGIK_PIN}`);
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
  check(sql?.options?.extensions?.includes(".tps"), "SQL extensions should include Oracle .tps type specs");
  check(sql?.options?.extensions?.includes(".tpb"), "SQL extensions should include Oracle .tpb type bodies");
  check(magik?.options?.defaultPackage === "user", "Magik defaultPackage should be user");
  check(typeof settings.maxFiles === "number" && settings.maxFiles >= 10000, "maxFiles should be raised for enterprise trees");
}

const sqlPlugin = readJson("node_modules/codegraphy-plugin-sql/package.json");
const magikPlugin = readJson("node_modules/codegraphy-plugin-magik/package.json");
check(sqlPlugin?.version === "0.2.0", "installed SQL plugin should be the hardened 0.2.0 release");
check(magikPlugin?.version === "1.2.0", "installed Magik plugin should be the hardened 1.2.0 release");
check(existsSync(path.join(ROOT, "node_modules/codegraphy-plugin-sql/dist/index.js")), "SQL plugin dist/index.js is missing");
check(existsSync(path.join(ROOT, "node_modules/codegraphy-plugin-magik/dist/index.js")), "Magik plugin dist/index.js is missing");

const sqlAudit = runNode("scripts/run-audit.mjs", ["sql", "examples/sql"]);
process.stdout.write(sqlAudit.stdout ?? "");
process.stderr.write(sqlAudit.stderr ?? "");
check(sqlAudit.status === 0, `SQL audit exited ${sqlAudit.status}`);
check((sqlAudit.stdout ?? "").includes("SQL mapping confidence"), "SQL audit did not print a confidence report");
check((sqlAudit.stdout ?? "").includes("dyn_rebuild.prc"), "SQL audit did not score the Oracle dynamic SQL example");
check((sqlAudit.stdout ?? "").includes("usp_dynamic_report.sql"), "SQL audit did not score the T-SQL sp_executesql example");
check((sqlAudit.stdout ?? "").includes("dyn_refresh.sql"), "SQL audit did not score the PostgreSQL EXECUTE format example");
check(
  /dyn_rebuild\.prc: .*read-source-directly/.test(sqlAudit.stdout ?? ""),
  "Oracle EXECUTE IMMEDIATE example should recommend read-source-directly",
);

const magikAudit = runNode("scripts/run-audit.mjs", ["magik", "examples/magik"]);
process.stdout.write(magikAudit.stdout ?? "");
process.stderr.write(magikAudit.stderr ?? "");
check(magikAudit.status === 0, `Magik audit wrapper exited ${magikAudit.status}`);
check((magikAudit.stdout ?? "").includes("Magik mapping confidence"), "Magik audit did not print a confidence report");
check(
  (magikAudit.stdout ?? "").includes("despacho.magik") || (magikAudit.stdout ?? "").includes("perform()"),
  "Magik audit did not flag the dynamic perform() example",
);

const combined = runNode("scripts/audit-workspace.mjs");
process.stdout.write(combined.stdout ?? "");
process.stderr.write(combined.stderr ?? "");
check(combined.status === 0, `combined audit exited ${combined.status}`);
check((combined.stdout ?? "").includes("CodeGraphy SQL + Magik workspace audit"), "combined audit did not print a summary");

const jsonAudit = runNode("scripts/audit-workspace.mjs", ["--json"]);
check(jsonAudit.status === 0, `JSON audit exited ${jsonAudit.status}`);
try {
  const parsed = JSON.parse(jsonAudit.stdout ?? "");
  check(Array.isArray(parsed.files) && parsed.files.length > 0, "JSON audit did not include file rows");
  check(parsed.sql?.plugin === "sql" && parsed.magik?.plugin === "magik", "JSON audit missing plugin summaries");
} catch (error) {
  failures.push(`JSON audit output is not valid JSON: ${error.message}`);
}

const syntaxAudit = runNode("scripts/audit-workspace.mjs", [
  "--json",
  "--sql",
  "examples/syntax-errors",
  "--magik",
  "examples/syntax-errors",
]);
process.stderr.write(syntaxAudit.stderr ?? "");
check(syntaxAudit.status === 0, `syntax-error audit crashed or exited ${syntaxAudit.status}`);
try {
  const parsed = JSON.parse(syntaxAudit.stdout ?? "");
  const sqlFile = parsed.files?.find((file) => file.filePath.endsWith("oracle_unclosed_begin.pkb"));
  const magikFile = parsed.files?.find((file) => file.filePath.endsWith("corrupted_mid_file.magik"));
  check(Boolean(sqlFile), "syntax-error audit did not score the SQL fixture");
  check(Boolean(magikFile), "syntax-error audit did not score the Magik fixture");
  check((sqlFile?.syntaxAnomalies ?? 0) > 0, "SQL syntax-error fixture should report anomalies");
  check((magikFile?.syntaxAnomalies ?? 0) > 0, "Magik syntax-error fixture should report anomalies");
  check((sqlFile?.score ?? 100) < 80, "SQL syntax-error fixture should lower confidence");
  check((magikFile?.score ?? 100) < 80, "Magik syntax-error fixture should lower confidence");
} catch (error) {
  failures.push(`syntax-error JSON audit is not valid JSON: ${error.message}`);
}

const syntaxStrict = runNode("scripts/audit-workspace.mjs", [
  "--strict",
  "--sql",
  "examples/syntax-errors",
  "--magik",
  "examples/syntax-errors",
]);
check(syntaxStrict.status !== 0, "strict audit of syntax-error fixtures should fail");

const codegraphyBin = path.join(ROOT, "node_modules", ".bin", "codegraphy");
if (existsSync(codegraphyBin)) {
  const plugins = run(codegraphyBin, ["plugins", "list"]);
  const pluginsText = `${plugins.stdout ?? ""}${plugins.stderr ?? ""}`;
  check(plugins.status === 0, `codegraphy plugins list exited ${plugins.status}`);
  check(pluginsText.includes("codegraphy.sql"), "plugins list did not load codegraphy.sql");
  check(pluginsText.includes("codegraphy.magik"), "plugins list did not load codegraphy.magik");

  const doctor = run(codegraphyBin, ["doctor"]);
  process.stdout.write(doctor.stdout ?? "");
  process.stderr.write(doctor.stderr ?? "");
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

    const overloadSearch = run(codegraphyBin, ["search", "location_desc"]);
    check(overloadSearch.status === 0, `codegraphy search location_desc exited ${overloadSearch.status}`);
    check(
      (overloadSearch.stdout ?? "").includes("location_desc"),
      "CodeGraphy search did not find overloaded location_desc after indexing",
    );

    const magikSearch = run(codegraphyBin, ["search", "poste_eletrico"]);
    check(magikSearch.status === 0, `codegraphy search poste_eletrico exited ${magikSearch.status}`);
    check(
      (magikSearch.stdout ?? "").includes("poste_eletrico"),
      "CodeGraphy search did not find poste_eletrico after indexing",
    );

    const handlingSearch = run(codegraphyBin, ["search", "load_related"]);
    check(handlingSearch.status === 0, `codegraphy search load_related exited ${handlingSearch.status}`);
    check(
      (handlingSearch.stdout ?? "").includes("load_related"),
      "CodeGraphy search did not find Magik _handling method load_related after indexing",
    );

    const globalProcSearch = run(codegraphyBin, ["search", "normalise_pole_id"]);
    check(
      globalProcSearch.status === 0,
      `codegraphy search normalise_pole_id exited ${globalProcSearch.status}`,
    );
    check(
      (globalProcSearch.stdout ?? "").includes("normalise_pole_id"),
      "CodeGraphy search did not find Magik global procedure normalise_pole_id after indexing",
    );
  } else {
    process.stdout.write(
      "Skipping CodeGraphy index: plugins are not enabled yet. Run `npm run setup` after `npm install`.\n",
    );
  }
}

const index = run("npx", ["codegraphy", "index"]);
process.stdout.write(index.stdout ?? "");
process.stderr.write(index.stderr ?? "");
check(index.status === 0, `codegraphy index exited ${index.status}`);

const doctor = run("npx", ["codegraphy", "doctor"]);
process.stdout.write(doctor.stdout ?? "");
process.stderr.write(doctor.stderr ?? "");
check(doctor.status === 0, `codegraphy doctor exited ${doctor.status}`);

const strict = runNode("scripts/audit-workspace.mjs", ["--strict"]);
process.stdout.write(strict.stdout ?? "");
process.stderr.write(strict.stderr ?? "");
check(strict.status === 0, `audit:strict exited ${strict.status}`);

const tree = runNode("scripts/verify-source-tree.mjs", ["--tree", "--target", "examples"]);
process.stdout.write(tree.stdout ?? "");
process.stderr.write(tree.stderr ?? "");
check(tree.status === 0, `verify:tree exited ${tree.status}`);

const tests = run("npm", ["test"]);
process.stdout.write(tests.stdout ?? "");
process.stderr.write(tests.stderr ?? "");
check(tests.status === 0, `npm test exited ${tests.status}`);

if (failures.length > 0) {
  process.stderr.write(`Validation failed:\n${failures.map((item) => `- ${item}`).join("\n")}\n`);
  process.exit(1);
}

process.stdout.write("Validation passed: config, examples, confidence audits");
process.stdout.write(existsSync(codegraphyBin) ? ", and CodeGraphy workspace checks completed.\n" : " completed.\n");
