#!/usr/bin/env node
/**
 * Diagnose SQL / Magik syntax problems and optionally preview or apply safe fixes.
 *
 * Usage:
 *   node scripts/diagnose-and-fix.mjs [dir]
 *   node scripts/diagnose-and-fix.mjs --json [dir]
 *   node scripts/diagnose-and-fix.mjs --fix-preview [dir]
 *   node scripts/diagnose-and-fix.mjs --apply-fixes --out <dir> [dir]
 *   node scripts/diagnose-and-fix.mjs --apply-fixes --in-place [dir]
 */
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { analyzeTarget, anomalyCount } from "./lib/analyze.mjs";
import { applySafeFixes, unifiedDiff } from "./lib/autofix.mjs";
import { diagnoseFile } from "./lib/diagnostics.mjs";
import { ROOT } from "./lib/paths.mjs";
import { verifySourceTree } from "./lib/source-tree.mjs";

function parseArgs(argv) {
  const options = {
    json: false,
    preview: false,
    apply: false,
    inPlace: false,
    out: null,
    target: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") options.json = true;
    else if (arg === "--fix-preview") options.preview = true;
    else if (arg === "--apply-fixes") options.apply = true;
    else if (arg === "--in-place") options.inPlace = true;
    else if (arg === "--out") {
      options.out = path.resolve(argv[i + 1] ?? "");
      i += 1;
    } else if (arg === "--help" || arg === "-h") options.help = true;
    else if (!arg.startsWith("-")) options.target = path.resolve(arg);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!options.target) options.target = path.join(ROOT, "examples", "syntax-errors");
  if (options.apply && !options.inPlace && !options.out) {
    throw new Error("--apply-fixes requires --out <dir> or --in-place");
  }
  if (options.inPlace && !options.apply) {
    throw new Error("--in-place is only valid with --apply-fixes");
  }
  return options;
}

function printHelp() {
  process.stdout.write(`Usage: node scripts/diagnose-and-fix.mjs [--json] [--fix-preview] [--apply-fixes --out <dir>|--in-place] [dir]

Diagnose SQL and Magik files. --fix-preview is the safe default repair mode and never writes source files.
`);
}

async function diagnoseDirectory(target) {
  const analysis = await analyzeTarget(target);
  const files = [];
  for (const file of analysis.files) {
    const { findings } = await diagnoseFile(file.filePath, file.content, file.relativePath);
    files.push({ file, findings });
  }
  return { analysis, files };
}

function summarizeFile(entry) {
  return {
    path: entry.file.relativePath,
    plugin: entry.file.plugin,
    score: entry.file.confidence.score,
    level: entry.file.confidence.level,
    anomalies: anomalyCount(entry.file),
    symbols: entry.file.symbols.map((symbol) => symbol.id),
    findings: entry.findings,
  };
}

async function previewFixes(target, diagnosis) {
  const tempRoot = mkdtempSync(path.join(tmpdir(), "codegraphy-fix-preview-"));
  const repairs = [];
  try {
    for (const entry of diagnosis.files) {
      const repair = applySafeFixes(entry.file.filePath, entry.file.content, entry.findings, entry.file);
      const dest = path.join(tempRoot, entry.file.relativePath);
      mkdirSync(path.dirname(dest), { recursive: true });
      writeFileSync(dest, repair.content);
      repairs.push({
        path: entry.file.relativePath,
        before: {
          score: entry.file.confidence.score,
          level: entry.file.confidence.level,
          anomalies: anomalyCount(entry.file),
          symbols: entry.file.symbols.map((symbol) => symbol.id),
        },
        applied: repair.applied,
        changed: repair.changed,
        diff: unifiedDiff(entry.file.relativePath, entry.file.content, repair.content),
        manualReview: entry.findings.filter((item) => item.manualReviewRequired),
        repairedContent: repair.content,
        dest,
      });
    }

    const afterAnalysis = await analyzeTarget(tempRoot);
    const afterByPath = new Map(afterAnalysis.files.map((file) => [file.relativePath, file]));
    for (const repair of repairs) {
      const after = afterByPath.get(repair.path);
      repair.after = after
        ? {
            score: after.confidence.score,
            level: after.confidence.level,
            anomalies: anomalyCount(after),
            symbols: after.symbols.map((symbol) => symbol.id),
          }
        : null;
    }

    const tree = await verifySourceTree(tempRoot, { skipGraph: true });
    return { tempRoot, repairs, tree };
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

function copyTarget(source, destination) {
  mkdirSync(destination, { recursive: true });
  cpSync(source, destination, { recursive: true });
}

async function applyFixes(options, diagnosis) {
  const destination = options.inPlace ? options.target : options.out;
  if (!options.inPlace) {
    rmSync(destination, { recursive: true, force: true });
    copyTarget(options.target, destination);
  }

  const written = [];
  for (const entry of diagnosis.files) {
    const repair = applySafeFixes(entry.file.filePath, entry.file.content, entry.findings, entry.file);
    if (!repair.changed) continue;
    const destPath = options.inPlace
      ? entry.file.filePath
      : path.join(destination, entry.file.relativePath);
    mkdirSync(path.dirname(destPath), { recursive: true });
    writeFileSync(destPath, repair.content);
    written.push({ path: entry.file.relativePath, applied: repair.applied });
  }

  const tree = await verifySourceTree(destination, { skipGraph: true });
  const after = await analyzeTarget(destination);
  return { destination, written, tree, after };
}

function printHuman(diagnosis, preview, applied) {
  process.stdout.write(`Diagnose ${diagnosis.analysis.root}\n`);
  for (const entry of diagnosis.files) {
    process.stdout.write(
      `\n${entry.file.relativePath}  ${entry.file.confidence.score}/100 ${entry.file.confidence.level}\n`,
    );
    if (entry.findings.length === 0) {
      process.stdout.write("  no diagnostics\n");
      continue;
    }
    for (const finding of entry.findings) {
      process.stdout.write(
        `  ${finding.severity} ${finding.code} line ${finding.line}: ${finding.message}\n` +
          `    ${finding.advice}` +
          `${finding.manualReviewRequired ? " [manual-review-required]" : " [auto-fixable]"}\n`,
      );
    }
  }

  if (preview) {
    process.stdout.write("\nFix preview (source files unchanged)\n");
    for (const repair of preview.repairs) {
      process.stdout.write(
        `\n${repair.path}: ${repair.before.score}/${repair.before.level}/${repair.before.anomalies} -> ` +
          `${repair.after?.score ?? "?"}/${repair.after?.level ?? "?"}/${repair.after?.anomalies ?? "?"}\n`,
      );
      if (repair.diff) process.stdout.write(repair.diff);
      if (repair.manualReview.length) {
        process.stdout.write("  manual-review-required findings remain\n");
      }
    }
  }

  if (applied) {
    process.stdout.write(`\nWrote repaired files to ${applied.destination}\n`);
    for (const item of applied.written) {
      process.stdout.write(`- ${item.path}: ${item.applied.join(", ")}\n`);
    }
    process.stdout.write(
      `Repaired tree: files ${applied.tree.summary.fileCount}, errors ${applied.tree.summary.errors}\n`,
    );
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return 0;
  }

  const diagnosis = await diagnoseDirectory(options.target);
  let preview = null;
  let applied = null;
  if (options.preview) preview = await previewFixes(options.target, diagnosis);
  if (options.apply) applied = await applyFixes(options, diagnosis);

  if (options.json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          target: diagnosis.analysis.root,
          files: diagnosis.files.map(summarizeFile),
          preview: preview
            ? preview.repairs.map((repair) => ({
                path: repair.path,
                before: repair.before,
                after: repair.after,
                applied: repair.applied,
                changed: repair.changed,
                diff: repair.diff,
                manualReview: repair.manualReview,
              }))
            : undefined,
          applied: applied
            ? {
                destination: applied.destination,
                written: applied.written,
                tree: applied.tree.summary,
              }
            : undefined,
        },
        null,
        2,
      )}\n`,
    );
  } else {
    printHuman(diagnosis, preview, applied);
  }
  return 0;
}

try {
  process.exit(await main());
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
