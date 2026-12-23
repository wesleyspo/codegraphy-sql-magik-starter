import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./paths.mjs";

let sqlPlugin;
let magikPlugin;

export async function loadSqlPlugin() {
  if (sqlPlugin) return sqlPlugin;
  const entry = path.join(ROOT, "node_modules", "codegraphy-plugin-sql", "dist", "index.js");
  if (!existsSync(entry)) {
    throw new Error("codegraphy-plugin-sql runtime is missing. Run npm install && npm run setup.");
  }
  sqlPlugin = await import(pathToFileURL(entry).href);
  return sqlPlugin;
}

export async function loadMagikPlugin() {
  if (magikPlugin) return magikPlugin;
  const entry = path.join(ROOT, "node_modules", "codegraphy-plugin-magik", "dist", "index.js");
  if (!existsSync(entry)) {
    throw new Error("codegraphy-plugin-magik runtime is missing. Run npm install && npm run setup.");
  }
  magikPlugin = await import(pathToFileURL(entry).href);
  return magikPlugin;
}

export function codegraphyBin() {
  const local = path.join(ROOT, "node_modules", ".bin", "codegraphy");
  return existsSync(local) ? local : "codegraphy";
}
