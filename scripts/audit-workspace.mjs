#!/usr/bin/env node
/**
 * Combined SQL + Magik mapping-confidence audit for this workspace.
 *
 * Usage:
 *   node scripts/audit-workspace.mjs
 *   node scripts/audit-workspace.mjs --json
 *   node scripts/audit-workspace.mjs --strict
 *   node scripts/audit-workspace.mjs --sql examples/syntax-errors --magik examples/syntax-errors
 *
 * Default targets are the clean sample trees:
 *   SQL   examples/sql
 *   Magik examples/magik
 *
 * --json    machine-readable report for CI and AI agents
 * --strict  exit 1 when any file is below its plugin medium threshold
 *           or reports syntax anomalies / unmatched Magik blocks
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SQL_MEDIUM = 50;
const MAGIK_MEDIUM = 55;

function parseArgs(argv) {
  const options = {
    json: false,
    strict: false,
    sqlDir: "examples/sql",
    magikDir: "examples/magik",
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") options.json = true;
    else if (arg === "--strict") options.strict = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--sql") {
      options.sqlDir = argv[i + 1];
      i += 1;
    } else if (arg === "--magik") {
      options.magikDir = argv[i + 1];
      i += 1;
    } else if (!arg.startsWith("-") && options.sqlDir === "examples/sql" && options.magikDir === "examples/magik") {
      options.sqlDir = arg;
      options.magikDir = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!options.sqlDir || !options.magikDir) {
    throw new Error("Both --sql and --magik need a directory.");
  }
  return options;
}

function printHelp() {
  process.stdout.write(`Usage: node scripts/audit-workspace.mjs [--json] [--strict] [--sql <dir>] [--magik <dir>]

Run the SQL and Magik confidence audits and print a combined summary.
`);
}

async function loadPlugin(packageName) {
  const entry = path.join(ROOT, "node_modules", packageName, "dist", "index.js");
  if (!existsSync(entry)) {
    throw new Error(`${packageName} runtime is missing. Run npm install && npm run setup.`);
  }
  return import(pathToFileURL(entry).href);
}

function relativePath(filePath) {
  const resolved = path.resolve(filePath);
  return resolved.startsWith(ROOT) ? path.relative(ROOT, resolved) : filePath;
}

function pad(value, width) {
  const text = String(value);
  return text.length >= width ? text : `${text}${" ".repeat(width - text.length)}`;
}

function sqlRow(file) {
  const metrics = file.confidence.metrics ?? {};
  return {
    plugin: "sql",
    filePath: relativePath(file.filePath),
    dialect: file.dialect,
    score: file.confidence.score,
    level: file.confidence.level,
    strategy: file.confidence.recommendedStrategy,
    syntaxAnomalies: metrics.syntaxAnomalies ?? 0,
    dynamicSqlCount: metrics.dynamicSqlCount ?? 0,
    dynamicDispatchCount: 0,
    unclosedBlocks: 0,
    reasons: file.confidence.reasons ?? [],
    belowThreshold: file.confidence.score < SQL_MEDIUM,
  };
}

function magikRow(file) {
  const metrics = file.confidence.metrics ?? {};
  return {
    plugin: "magik",
    filePath: relativePath(file.filePath),
    dialect: "magik",
    score: file.confidence.score,
    level: file.confidence.level,
    strategy: file.confidence.recommendedStrategy,
    syntaxAnomalies: metrics.syntaxAnomalies ?? 0,
    dynamicSqlCount: 0,
    dynamicDispatchCount: metrics.dynamicDispatchCount ?? 0,
    unclosedBlocks: metrics.unclosedBlocks ?? 0,
    reasons: file.confidence.reasons ?? [],
    belowThreshold: file.confidence.score < MAGIK_MEDIUM,
  };
}

function isFlagged(row) {
  return (
    row.level !== "high" ||
    row.syntaxAnomalies > 0 ||
    row.unclosedBlocks > 0 ||
    row.dynamicSqlCount > 0 ||
    row.dynamicDispatchCount > 0
  );
}

function summarize(plugin, reportScore, reportLevel, reportStrategy, rows, extra) {
  return {
    plugin,
    score: reportScore,
    level: reportLevel,
    strategy: reportStrategy,
    fileCount: rows.length,
    flaggedFiles: rows.filter(isFlagged).map((row) => row.filePath),
    syntaxAnomalies: rows.reduce((sum, row) => sum + row.syntaxAnomalies + row.unclosedBlocks, 0),
    dynamicSqlCount: rows.reduce((sum, row) => sum + row.dynamicSqlCount, 0),
    dynamicDispatchCount: rows.reduce((sum, row) => sum + row.dynamicDispatchCount, 0),
    unclosedBlocks: rows.reduce((sum, row) => sum + row.unclosedBlocks, 0),
    ...extra,
  };
}

function printTable(rows) {
  const headers = ["plugin", "score", "level", "strategy", "anom", "dynSQL", "dynMagik", "file"];
  const widths = [6, 5, 6, 26, 4, 6, 8, 20];
  process.stdout.write(`${headers.map((header, index) => pad(header, widths[index])).join("  ")}\n`);
  process.stdout.write(`${widths.map((width) => "-".repeat(width)).join("  ")}\n`);
  for (const row of rows) {
    const values = [
      row.plugin,
      row.score,
      row.level,
      row.strategy,
      row.syntaxAnomalies + row.unclosedBlocks,
      row.dynamicSqlCount,
      row.dynamicDispatchCount,
      row.filePath,
    ];
    process.stdout.write(`${values.map((value, index) => pad(value, widths[index])).join("  ")}\n`);
  }
}

function printHuman(report) {
  process.stdout.write("CodeGraphy SQL + Magik workspace audit\n");
  process.stdout.write(`sql:   ${report.targets.sql}\n`);
  process.stdout.write(`magik: ${report.targets.magik}\n\n`);

  process.stdout.write("Summary\n");
  for (const section of [report.sql, report.magik]) {
    process.stdout.write(
      `- ${section.plugin}: ${section.score}/100 ${section.level} (${section.strategy}); ` +
        `${section.fileCount} files; flagged ${section.flaggedFiles.length}; ` +
        `anomalies ${section.syntaxAnomalies}; ` +
        `dynamic SQL ${section.dynamicSqlCount}; ` +
        `dynamic dispatch ${section.dynamicDispatchCount}\n`,
    );
  }

  process.stdout.write("\nFiles\n");
  printTable(report.files);

  const flagged = report.files.filter(isFlagged);
  if (flagged.length > 0) {
    process.stdout.write("\nFlagged files\n");
    for (const row of flagged) {
      process.stdout.write(
        `- ${row.filePath}: ${row.score}/100 ${row.level} (${row.strategy})` +
          `${row.syntaxAnomalies ? `; anomalies ${row.syntaxAnomalies}` : ""}` +
          `${row.unclosedBlocks ? `; unclosed ${row.unclosedBlocks}` : ""}` +
          `${row.dynamicSqlCount ? `; dynamic SQL ${row.dynamicSqlCount}` : ""}` +
          `${row.dynamicDispatchCount ? `; dynamic dispatch ${row.dynamicDispatchCount}` : ""}\n`,
      );
      for (const reason of row.reasons.slice(0, 4)) {
        process.stdout.write(`    ${reason}\n`);
      }
    }
  }
}

function strictFailures(rows) {
  return rows.filter((row) => {
    if (row.syntaxAnomalies > 0 || row.unclosedBlocks > 0) return true;
    if (!row.belowThreshold) return false;
    const dynamicFallback = row.dynamicSqlCount > 0 || row.dynamicDispatchCount > 0;
    return !dynamicFallback;
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return 0;
  }

  const sqlRoot = path.resolve(ROOT, options.sqlDir);
  const magikRoot = path.resolve(ROOT, options.magikDir);
  if (!existsSync(sqlRoot)) throw new Error(`SQL audit path does not exist: ${options.sqlDir}`);
  if (!existsSync(magikRoot)) throw new Error(`Magik audit path does not exist: ${options.magikDir}`);

  const sqlPlugin = await loadPlugin("codegraphy-plugin-sql");
  const magikPlugin = await loadPlugin("codegraphy-plugin-magik");

  const sqlReport = await sqlPlugin.analyzeDirectoryConfidence(sqlRoot, {
    confidenceThresholds: { high: 80, medium: SQL_MEDIUM },
  });
  const magikReport = await magikPlugin.analyzeDirectoryConfidence(magikRoot, {
    defaultPackage: "user",
    includeModuleDef: true,
    includeLoadList: true,
    confidenceThresholds: { high: 80, medium: MAGIK_MEDIUM },
  });

  const sqlFiles = sqlReport.files.map(sqlRow);
  const magikFiles = magikReport.results.map(magikRow);
  const files = [...sqlFiles, ...magikFiles];

  const report = {
    generatedAt: new Date().toISOString(),
    targets: {
      sql: relativePath(sqlRoot) || ".",
      magik: relativePath(magikRoot) || ".",
    },
    thresholds: {
      sql: { high: 80, medium: SQL_MEDIUM },
      magik: { high: 80, medium: MAGIK_MEDIUM },
    },
    sql: summarize(
      "sql",
      sqlReport.confidence.score,
      sqlReport.confidence.level,
      sqlReport.confidence.recommendedStrategy,
      sqlFiles,
      { reasons: sqlReport.confidence.reasons },
    ),
    magik: summarize(
      "magik",
      magikReport.summary.score,
      magikReport.summary.level,
      magikReport.summary.recommendedStrategy,
      magikFiles,
      { reasons: magikReport.summary.reasons },
    ),
    files,
  };

  if (options.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    printHuman(report);
  }

  if (options.strict) {
    const failures = strictFailures(files);
    if (failures.length > 0) {
      if (!options.json) {
        process.stderr.write(
          `\nStrict audit failed for ${failures.length} file${failures.length === 1 ? "" : "s"}:\n`,
        );
        for (const row of failures) {
          process.stderr.write(
            `- ${row.filePath}: score ${row.score}, anomalies ${row.syntaxAnomalies}, unclosed ${row.unclosedBlocks}\n`,
          );
        }
      }
      return 1;
    }
  }

  return 0;
}

try {
  const exitCode = await main();
  process.exit(exitCode);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
}
