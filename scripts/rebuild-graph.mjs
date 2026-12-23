#!/usr/bin/env node
/**
 * Drop the generated Graph Cache and rebuild it from the current workspace.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE_DIR = path.join(ROOT, ".codegraphy");

if (existsSync(CACHE_DIR)) {
  for (const entry of readdirSync(CACHE_DIR)) {
    if (entry === "settings.json") continue;
    rmSync(path.join(CACHE_DIR, entry), { recursive: true, force: true });
  }
}

const bin = existsSync(path.join(ROOT, "node_modules", ".bin", "codegraphy"))
  ? path.join(ROOT, "node_modules", ".bin", "codegraphy")
  : "codegraphy";

const result = spawnSync(bin, ["index"], {
  cwd: ROOT,
  stdio: "inherit",
  env: process.env,
});

process.exit(result.status ?? 1);
