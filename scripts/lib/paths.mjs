import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export const SQL_EXTENSIONS = new Set([
  ".sql",
  ".pks",
  ".pkb",
  ".pls",
  ".plb",
  ".prc",
  ".fnc",
  ".trg",
  ".tps",
  ".tpb",
]);

export const SKIP_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  "dist",
  "coverage",
  ".codegraphy",
  ".cache",
  "images",
  "tests",
]);

export const VENDOR_MAGIK_MODULES = new Set([
  "sw_core",
  "sw_geometry",
  "sw_alchemy",
  "sw_raster",
  "sw_style",
  "sw_magik_win32",
  "swaf",
  "sw_kernel",
  "sw_sys",
]);

export function toPosix(filePath) {
  return filePath.split(path.sep).join("/");
}

export function relativeTo(root, filePath) {
  const resolved = path.resolve(filePath);
  const base = path.resolve(root);
  return resolved.startsWith(base) ? toPosix(path.relative(base, resolved) || ".") : toPosix(resolved);
}

export function fileName(filePath) {
  return path.basename(filePath).toLowerCase();
}

export function isSqlFile(filePath) {
  return SQL_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

export function isMagikFile(filePath) {
  const name = fileName(filePath);
  return name.endsWith(".magik") || name === "module.def" || name === "product.def" || name === "load_list.txt";
}

export function isOracleLike(filePath, dialect) {
  if (dialect === "oracle") return true;
  const ext = path.extname(filePath).toLowerCase();
  return [".pks", ".pkb", ".prc", ".fnc", ".trg", ".tps", ".tpb", ".pls", ".plb"].includes(ext);
}

export function walkFiles(targetPath) {
  const resolved = path.resolve(targetPath);
  if (!existsSync(resolved)) {
    throw new Error(`Path does not exist: ${targetPath}`);
  }
  const stat = statSync(resolved);
  if (stat.isFile()) return [resolved];

  const files = [];
  const stack = [resolved];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRECTORIES.has(entry.name)) stack.push(fullPath);
        continue;
      }
      if (entry.isFile()) files.push(fullPath);
    }
  }
  files.sort();
  return files;
}

export function collectAnalyzableFiles(targetPath) {
  return walkFiles(targetPath).filter((filePath) => isSqlFile(filePath) || isMagikFile(filePath));
}

export function countLines(content) {
  if (content.length === 0) return 1;
  const lines = content.split(/\r?\n/);
  return content.endsWith("\n") || content.endsWith("\r\n") ? Math.max(1, lines.length - 1) : lines.length;
}

export function splitLines(content) {
  return content.split(/\r?\n/);
}
