import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function runNode(script, args = [], options = {}) {
  return spawnSync(process.execPath, [path.join(ROOT, script), ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: process.env,
    ...options,
  });
}

export function makeTempDir(prefix = "codegraphy-test-") {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

export function copyFixture(relativePath, destination) {
  mkdirSync(destination, { recursive: true });
  cpSync(path.join(ROOT, relativePath), destination, { recursive: true });
}

export function removeDir(directory) {
  rmSync(directory, { recursive: true, force: true });
}
