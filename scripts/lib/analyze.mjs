import { readFileSync } from "node:fs";
import path from "node:path";
import { loadMagikPlugin, loadSqlPlugin } from "./plugins.mjs";
import {
  collectAnalyzableFiles,
  countLines,
  fileName,
  isMagikFile,
  isSqlFile,
  relativeTo,
} from "./paths.mjs";

const SQL_OPTIONS = {
  defaultDialect: "generic",
  confidenceThresholds: { high: 80, medium: 50 },
};

function dialectFromPath(filePath) {
  const normalized = filePath.replace(/\\/g, "/").toLowerCase();
  if (normalized.includes("/oracle/")) return "oracle";
  if (normalized.includes("/tsql/") || normalized.includes("/sqlserver/")) return "tsql";
  if (normalized.includes("/postgres/") || normalized.includes("/aurora/")) return "postgres";
  return null;
}

const MAGIK_OPTIONS = {
  defaultPackage: "user",
  includeModuleDef: true,
  includeLoadList: true,
  confidenceThresholds: { high: 80, medium: 55 },
};

export async function parseSourceFile(filePath, content) {
  const name = fileName(filePath);
  if (isSqlFile(filePath)) {
    const sql = await loadSqlPlugin();
    const parsed = sql.parseSqlFile(filePath, content, SQL_OPTIONS);
    const hinted = dialectFromPath(filePath);
    return {
      plugin: "sql",
      filePath,
      content,
      lineCount: countLines(content),
      dialect: hinted ?? parsed.dialect,
      symbols: parsed.symbols ?? [],
      dependencies: parsed.dependencies ?? [],
      syntaxAnomalies: parsed.syntaxAnomalies ?? [],
      unresolvedReferences: parsed.unresolvedReferences ?? [],
      dynamicSql: parsed.dynamicSql ?? [],
      confidence: parsed.confidence,
      raw: parsed,
    };
  }

  if (isMagikFile(filePath)) {
    const magik = await loadMagikPlugin();
    let parsed;
    if (name === "module.def" || name === "product.def") {
      parsed = magik.parseModuleDef(filePath, content, MAGIK_OPTIONS);
    } else if (name === "load_list.txt") {
      parsed = magik.parseLoadList(filePath, content, MAGIK_OPTIONS);
    } else {
      parsed = magik.parseMagikFile(filePath, content, MAGIK_OPTIONS);
    }
    return {
      plugin: "magik",
      filePath,
      content,
      lineCount: countLines(content),
      dialect: "magik",
      packageName: parsed.packageName,
      symbols: parsed.symbols ?? [],
      dependencies: parsed.dependencies ?? [],
      syntaxAnomalies: [],
      unresolvedReferences: [],
      dynamicSql: [],
      confidence: parsed.confidence,
      raw: parsed,
    };
  }

  return null;
}

export async function analyzeTarget(targetPath, options = {}) {
  const root = path.resolve(targetPath);
  const files = collectAnalyzableFiles(root).filter((filePath) => {
    if (path.resolve(root).includes(`${path.sep}tests`)) return true;
    return !filePath.includes(`${path.sep}tests${path.sep}`);
  });
  const parsedFiles = [];

  for (const filePath of files) {
    const content = options.contents?.get(filePath) ?? readFileSync(filePath, "utf8");
    const parsed = await parseSourceFile(filePath, content);
    if (!parsed) continue;
    parsed.relativePath = relativeTo(root, filePath);
    parsedFiles.push(parsed);
  }

  return {
    root,
    files: parsedFiles,
    sqlFiles: parsedFiles.filter((file) => file.plugin === "sql"),
    magikFiles: parsedFiles.filter((file) => file.plugin === "magik"),
  };
}

export function anomalyCount(file) {
  const metrics = file.confidence?.metrics ?? {};
  return (
    (file.syntaxAnomalies?.length ?? 0) +
    (metrics.syntaxAnomalies ?? 0) +
    (metrics.unclosedBlocks ?? 0)
  );
}

export function isDynamicFallback(file) {
  const metrics = file.confidence?.metrics ?? {};
  return (metrics.dynamicSqlCount ?? 0) > 0 || (metrics.dynamicDispatchCount ?? 0) > 0;
}

export function directoryScore(files) {
  if (files.length === 0) return { score: 100, level: "high", fileCount: 0 };
  const score = Math.round(files.reduce((sum, file) => sum + (file.confidence?.score ?? 0), 0) / files.length);
  const level = score >= 80 ? "high" : score >= 50 ? "medium" : "low";
  return { score, level, fileCount: files.length };
}
