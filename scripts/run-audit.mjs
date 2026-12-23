#!/usr/bin/env node
/**
 * Run a plugin confidence audit and treat a completed report as success.
 * The Magik audit CLI exits 1/2 for medium/low confidence; that is a finding,
 * not a broken starter script.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const kind = process.argv[2];
const target = process.argv[3] ?? (kind === "sql" ? "examples/sql" : "examples/magik");

const bins = {
  sql: path.join(ROOT, "node_modules", ".bin", "codegraphy-plugin-sql-audit"),
  magik: path.join(ROOT, "node_modules", ".bin", "codegraphy-plugin-magik-audit"),
};

if (kind !== "sql" && kind !== "magik") {
  process.stderr.write("Usage: node scripts/run-audit.mjs <sql|magik> [dir]\n");
  process.exit(2);
}

const bin = bins[kind];
if (!existsSync(bin)) {
  process.stderr.write(`${path.basename(bin)} is missing. Run npm install && npm run setup.\n`);
  process.exit(1);
}

const result = spawnSync(bin, [path.resolve(ROOT, target)], {
  cwd: ROOT,
  encoding: "utf8",
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);

const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
const producedReport =
  output.includes("mapping confidence") || output.includes("score:");

if (!producedReport) {
  process.exit(result.status === 0 ? 1 : result.status ?? 1);
}

process.exit(0);
