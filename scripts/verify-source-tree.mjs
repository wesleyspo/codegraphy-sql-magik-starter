#!/usr/bin/env node
/**
 * Verify the SQL + Magik source tree and dependency graph.
 *
 * Usage:
 *   node scripts/verify-source-tree.mjs
 *   node scripts/verify-source-tree.mjs --tree
 *   node scripts/verify-source-tree.mjs --markdown
 *   node scripts/verify-source-tree.mjs --json
 *   node scripts/verify-source-tree.mjs --strict --target examples
 */
import path from "node:path";
import { ROOT } from "./lib/paths.mjs";
import {
  formatAsciiTree,
  formatMarkdownTree,
  strictFailures,
  verifySourceTree,
} from "./lib/source-tree.mjs";

function parseArgs(argv) {
  const options = {
    tree: false,
    markdown: false,
    json: false,
    strict: false,
    target: ROOT,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--tree") options.tree = true;
    else if (arg === "--markdown") options.markdown = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--strict") options.strict = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--target") {
      options.target = path.resolve(argv[i + 1] ?? "");
      i += 1;
    } else if (!arg.startsWith("-")) {
      options.target = path.resolve(arg);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!options.tree && !options.markdown && !options.json) options.tree = true;
  return options;
}

function printHelp() {
  process.stdout.write(`Usage: node scripts/verify-source-tree.mjs [--tree] [--markdown] [--json] [--strict] [--target <dir>]

Verify indexed SQL and Magik files, print the source tree, and report graph integrity issues.
`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return 0;
  }

  const report = await verifySourceTree(options.target);
  if (options.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else if (options.markdown) process.stdout.write(formatMarkdownTree(report));
  else process.stdout.write(formatAsciiTree(report));

  if (options.strict) {
    const failures = strictFailures(report);
    if (failures.length > 0) {
      if (!options.json) {
        process.stderr.write(`Strict source-tree verification failed (${failures.length}):\n`);
        for (const item of failures) process.stderr.write(`- ${item.code}: ${item.message}\n`);
      }
      return 1;
    }
  }

  return report.summary.errors > 0 && options.strict ? 1 : 0;
}

try {
  process.exit(await main());
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
