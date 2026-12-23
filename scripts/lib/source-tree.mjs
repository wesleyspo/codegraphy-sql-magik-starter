import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { analyzeTarget, directoryScore, isDynamicFallback } from "./analyze.mjs";
import { codegraphyBin } from "./plugins.mjs";
import {
  ROOT,
  VENDOR_MAGIK_MODULES,
  fileName,
  isMagikFile,
  isSqlFile,
  relativeTo,
  toPosix,
} from "./paths.mjs";

function issue(severity, code, message, extra = {}) {
  return { severity, code, message, ...extra };
}

function moduleNameFromDef(file) {
  const symbol = file.symbols.find((entry) => entry.kind === "module");
  return symbol?.name ?? path.basename(path.dirname(file.filePath));
}

function parseRequires(file) {
  return file.dependencies
    .filter((dep) => dep.kind === "requires_module")
    .map((dep) => dep.targetId.replace(/^module:/, ""));
}

function resolveInclude(fromFile, includePath) {
  const cleaned = includePath.replace(/^sql:/, "").replace(/^@@?/, "");
  const candidates = [
    path.resolve(path.dirname(fromFile), cleaned),
    path.resolve(path.dirname(fromFile), `${cleaned}.sql`),
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function collectIncludes(file) {
  return file.dependencies
    .filter((dep) => dep.kind === "includes")
    .map((dep) => ({
      line: dep.line,
      target: dep.targetId,
    }));
}

function detectCycles(graph) {
  const cycles = [];
  const visiting = new Set();
  const visited = new Set();
  const stack = [];

  function dfs(node) {
    if (visiting.has(node)) {
      const start = stack.indexOf(node);
      cycles.push([...stack.slice(start), node]);
      return;
    }
    if (visited.has(node)) return;
    visiting.add(node);
    stack.push(node);
    for (const next of graph.get(node) ?? []) dfs(next);
    stack.pop();
    visiting.delete(node);
    visited.add(node);
  }

  for (const node of graph.keys()) dfs(node);
  return cycles;
}

function validateRanges(file, issues) {
  const seen = new Map();
  for (const symbol of file.symbols) {
    const start = symbol.startLine ?? symbol.line;
    const end = symbol.endLine ?? symbol.line;
    if (!(start >= 1 && start <= end && end <= file.lineCount)) {
      issues.push(
        issue("error", "INVALID_RANGE", `Symbol ${symbol.id} has invalid range ${start}-${end} in ${file.lineCount}-line file`, {
          file: file.relativePath,
          symbolId: symbol.id,
          startLine: start,
          endLine: end,
        }),
      );
    }
    const key = `${file.relativePath}::${symbol.id}`;
    if (seen.has(key)) {
      issues.push(
        issue("error", "DUPLICATE_SYMBOL", `Duplicate symbol id ${symbol.id} in ${file.relativePath}`, {
          file: file.relativePath,
          symbolId: symbol.id,
        }),
      );
    }
    seen.set(key, symbol);
  }
}

function sqlKindBucket(kind) {
  if (["procedure", "function", "trigger", "view", "materialized_view"].includes(kind)) return kind;
  if (["package", "package_body", "type", "type_body"].includes(kind)) return kind;
  return kind;
}

function buildMagikTree(files) {
  const products = [];
  const modules = new Map();
  const loadLists = new Map();

  for (const file of files) {
    const name = fileName(file.filePath);
    if (name === "product.def") {
      products.push({
        name: moduleNameFromDef(file),
        file: file.relativePath,
        score: file.confidence.score,
        level: file.confidence.level,
        modules: parseRequires(file),
      });
    } else if (name === "module.def") {
      const moduleName = moduleNameFromDef(file);
      modules.set(moduleName, {
        name: moduleName,
        file: file.relativePath,
        dir: toPosix(path.dirname(file.relativePath)),
        score: file.confidence.score,
        level: file.confidence.level,
        requires: parseRequires(file),
        files: [],
      });
    } else if (name === "load_list.txt") {
      loadLists.set(toPosix(path.dirname(file.relativePath)), file);
    }
  }

  for (const file of files) {
    if (!file.relativePath.endsWith(".magik")) continue;
    const dir = toPosix(path.dirname(file.relativePath));
    const owner =
      [...modules.values()].find((module) => module.dir === dir) ??
      [...modules.values()].find((module) => dir.startsWith(`${module.dir}/`));
    const node = {
      file: file.relativePath,
      score: file.confidence.score,
      level: file.confidence.level,
      exemplars: [],
      mixins: [],
      methods: [],
      slots: [],
      procs: [],
      globals: [],
    };
    for (const symbol of file.symbols) {
      const item = {
        id: symbol.id,
        name: symbol.name,
        kind: symbol.kind,
        startLine: symbol.startLine,
        endLine: symbol.endLine,
      };
      if (symbol.kind === "exemplar") node.exemplars.push(item);
      else if (symbol.kind === "mixin") node.mixins.push(item);
      else if (symbol.kind === "method") node.methods.push(item);
      else if (["slot_access", "pseudo_slot", "property", "shared_constant", "shared_variable"].includes(symbol.kind)) {
        node.slots.push(item);
      } else if (symbol.kind === "global" && /_proc/.test(symbol.signature ?? symbol.name)) {
        node.procs.push(item);
      } else if (symbol.kind === "global") {
        node.globals.push(item);
      }
    }
    if (owner) owner.files.push(node);
    else {
      if (!modules.has(`orphan:${dir}`)) {
        modules.set(`orphan:${dir}`, {
          name: path.basename(dir) || dir,
          file: null,
          dir,
          score: file.confidence.score,
          level: file.confidence.level,
          requires: [],
          files: [],
          orphan: true,
        });
      }
      modules.get(`orphan:${dir}`).files.push(node);
    }
  }

  return { products, modules: [...modules.values()], loadLists: [...loadLists.keys()] };
}

function buildSqlTree(files) {
  const dialects = new Map();
  for (const file of files) {
    const dialect = file.dialect || "generic";
    if (!dialects.has(dialect)) {
      dialects.set(dialect, { dialect, score: 0, files: [] });
    }
    const containers = [];
    const routines = [];
    for (const symbol of file.symbols) {
      const item = {
        id: symbol.id,
        name: symbol.name,
        kind: sqlKindBucket(symbol.kind),
        schema: symbol.schema,
        startLine: symbol.startLine,
        endLine: symbol.endLine,
        containerId: symbol.containerId,
      };
      if (["package", "package_body", "type", "type_body", "table", "view", "materialized_view", "trigger", "sequence", "script"].includes(symbol.kind)) {
        containers.push(item);
      } else {
        routines.push(item);
      }
    }
    dialects.get(dialect).files.push({
      file: file.relativePath,
      score: file.confidence.score,
      level: file.confidence.level,
      dialect,
      containers,
      routines,
      edges: file.dependencies.map((dep) => ({
        sourceId: dep.sourceId,
        targetId: dep.targetId,
        kind: dep.kind,
        line: dep.line,
        unresolved: Boolean(dep.unresolved),
      })),
    });
  }

  for (const dialect of dialects.values()) {
    const scored = dialect.files;
    dialect.score = scored.length
      ? Math.round(scored.reduce((sum, file) => sum + file.score, 0) / scored.length)
      : 100;
  }
  return [...dialects.values()];
}

function inspectIntegrity(analysis, issues) {
  const magikFiles = analysis.magikFiles;
  const sqlFiles = analysis.sqlFiles;
  const definedModules = new Map();
  const moduleGraph = new Map();
  const referencedMagik = new Set();
  const referencedSql = new Set();

  for (const file of analysis.files) {
    validateRanges(file, issues);
    if (file.symbols.length === 0 && (isSqlFile(file.filePath) || file.relativePath.endsWith(".magik"))) {
      issues.push(
        issue("warning", "NO_SYMBOLS", `No symbols mapped in ${file.relativePath}`, { file: file.relativePath }),
      );
    }
  }

  for (const file of magikFiles) {
    const name = fileName(file.filePath);
    if (name === "module.def" || name === "product.def") {
      const moduleName = moduleNameFromDef(file);
      definedModules.set(moduleName, file);
      const requires = parseRequires(file);
      moduleGraph.set(moduleName, requires.filter((req) => !VENDOR_MAGIK_MODULES.has(req)));
      for (const required of requires) {
        referencedMagik.add(required);
      }
    }
    if (name === "load_list.txt") {
      const dir = path.dirname(file.filePath);
      for (const dep of file.dependencies.filter((entry) => entry.kind === "loads_file")) {
        const loaded = dep.targetId.replace(/^.*:/, "");
        referencedMagik.add(toPosix(path.join(relativeTo(analysis.root, dir), path.basename(loaded))));
        referencedMagik.add(path.basename(loaded));
      }
      for (const line of file.content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        referencedMagik.add(trimmed);
        referencedMagik.add(path.basename(trimmed));
      }
    }
  }

  for (const [moduleName, file] of definedModules) {
    for (const required of parseRequires(file)) {
      if (definedModules.has(required) || VENDOR_MAGIK_MODULES.has(required)) continue;
      issues.push(
        issue("error", "BROKEN_REQUIRES", `${file.relativePath} requires missing module ${required}`, {
          file: file.relativePath,
          module: required,
        }),
      );
    }
  }

  for (const cycle of detectCycles(moduleGraph)) {
    issues.push(
      issue("error", "CIRCULAR_MODULE_DEP", `Circular Magik module dependency: ${cycle.join(" -> ")}`, {
        cycle,
      }),
    );
  }

  for (const file of sqlFiles) {
    for (const include of collectIncludes(file)) {
      const resolved = resolveInclude(file.filePath, include.target);
      if (!resolved) {
        issues.push(
          issue("error", "BROKEN_SQLPLUS_INCLUDE", `${file.relativePath}:${include.line} includes missing file ${include.target}`, {
            file: file.relativePath,
            line: include.line,
            target: include.target,
          }),
        );
      } else {
        referencedSql.add(relativeTo(analysis.root, resolved));
      }
    }
    for (const dep of file.dependencies) {
      if (dep.unresolved) {
        issues.push(
          issue("warning", "UNRESOLVED_SQL_REF", `${file.relativePath}:${dep.line} unresolved ${dep.kind} ${dep.targetId}`, {
            file: file.relativePath,
            line: dep.line,
            target: dep.targetId,
          }),
        );
      }
    }
  }

  const productModules = new Set();
  for (const file of magikFiles.filter((entry) => fileName(entry.filePath) === "product.def")) {
    for (const required of parseRequires(file)) productModules.add(required);
  }

  for (const file of magikFiles) {
    if (!file.relativePath.endsWith(".magik")) continue;
    const base = path.basename(file.relativePath);
    const dirModule = [...definedModules.values()].find(
      (moduleFile) => toPosix(path.dirname(moduleFile.relativePath)) === toPosix(path.dirname(file.relativePath)),
    );
    const listed = referencedMagik.has(base) || referencedMagik.has(file.relativePath);
    if (!listed && dirModule) {
      issues.push(
        issue("info", "ORPHAN_SOURCE", `${file.relativePath} is not listed in load_list.txt`, {
          file: file.relativePath,
        }),
      );
    } else if (!dirModule) {
      issues.push(
        issue("warning", "ORPHAN_SOURCE", `${file.relativePath} is not inside a module.def directory`, {
          file: file.relativePath,
        }),
      );
    }
  }

  for (const file of sqlFiles) {
    const base = path.basename(file.relativePath);
    if (base.startsWith("master_") || file.dependencies.some((dep) => dep.kind === "includes")) continue;
    if (referencedSql.size > 0 && !referencedSql.has(file.relativePath) && !file.relativePath.includes("/includes/")) {
      issues.push(
        issue("info", "ORPHAN_SOURCE", `${file.relativePath} is not referenced by a SQL master script`, {
          file: file.relativePath,
        }),
      );
    }
  }

  for (const file of analysis.files) {
    const metrics = file.confidence?.metrics ?? {};
    if ((file.confidence?.score ?? 100) < 50 && !isDynamicFallback(file)) {
      issues.push(
        issue("warning", "LOW_CONFIDENCE", `${file.relativePath} scored ${file.confidence.score} (${file.confidence.level})`, {
          file: file.relativePath,
          score: file.confidence.score,
        }),
      );
    }
    if ((metrics.unresolvedReceivers ?? 0) > 0 || (file.unresolvedReferences?.length ?? 0) > 0) {
      issues.push(
        issue("info", "UNRESOLVED_INTERNAL", `${file.relativePath} has unresolved internal references`, {
          file: file.relativePath,
        }),
      );
    }
  }

  return { definedModules: [...definedModules.keys()], productModules: [...productModules] };
}

function runCodegraphy(args, cwd) {
  return spawnSync(codegraphyBin(), args, {
    cwd,
    encoding: "utf8",
    env: process.env,
  });
}

function inspectGraphCache(targetRoot, analysis, issues) {
  const workspaceRoot = ROOT;
  const graphPath = path.join(workspaceRoot, ".codegraphy", "graph.sqlite");
  const targetIsWorkspace =
    path.resolve(targetRoot) === workspaceRoot || path.resolve(targetRoot).startsWith(`${workspaceRoot}${path.sep}`);

  const graph = {
    used: false,
    indexed: false,
    doctorHealthy: null,
    files: 0,
    nodes: 0,
    edges: 0,
    missingFiles: [],
  };

  if (!targetIsWorkspace) {
    return graph;
  }

  const status = runCodegraphy(["status"], workspaceRoot);
  let statusJson = null;
  try {
    statusJson = JSON.parse(status.stdout || "{}");
  } catch {
    statusJson = null;
  }
  const cacheState = statusJson?.data?.state ?? statusJson?.data?.cache?.state;
  if (status.status !== 0 || cacheState === "missing" || cacheState === "stale" || !existsSync(graphPath)) {
    const index = runCodegraphy(["index"], workspaceRoot);
    graph.indexed = index.status === 0;
    if (index.status !== 0) {
      issues.push(issue("error", "GRAPH_INDEX_FAILED", "codegraphy index failed while verifying the source tree"));
      return graph;
    }
  }

  const doctor = runCodegraphy(["doctor"], workspaceRoot);
  try {
    const doctorJson = JSON.parse(doctor.stdout || "{}");
    graph.doctorHealthy = Boolean(doctorJson?.data?.healthy);
    graph.files = doctorJson?.data?.checks?.cache?.records?.indexedFiles ?? 0;
    graph.nodes = doctorJson?.data?.checks?.cache?.records?.nodes ?? 0;
    graph.edges = doctorJson?.data?.checks?.cache?.records?.edges ?? 0;
  } catch {
    graph.doctorHealthy = doctor.status === 0;
  }
  graph.used = true;

  if (!existsSync(graphPath)) {
    issues.push(issue("error", "GRAPH_CACHE_MISSING", "Graph Cache is missing after index"));
    return graph;
  }

  const indexedPaths = new Set();
  let offset = 0;
  while (true) {
    const nodes = runCodegraphy(["nodes", "--limit", "200", "--offset", String(offset)], workspaceRoot);
    try {
      const payload = JSON.parse(nodes.stdout || "{}");
      for (const node of payload?.data?.nodes ?? []) indexedPaths.add(node.path);
      const next = payload?.data?.page?.nextOffset;
      if (next == null) break;
      offset = next;
    } catch {
      break;
    }
  }

  for (const file of analysis.files) {
    const workspaceRelative = relativeTo(workspaceRoot, file.filePath);
    if (workspaceRelative.startsWith("..")) continue;
    if (indexedPaths.size > 0 && !indexedPaths.has(workspaceRelative) && workspaceRelative.startsWith("examples/")) {
      graph.missingFiles.push(workspaceRelative);
      issues.push(
        issue("warning", "GRAPH_FILE_MISSING", `CodeGraphy nodes did not list indexed file ${workspaceRelative}`, {
          file: workspaceRelative,
        }),
      );
    }
  }

  const sample = analysis.files.find((file) => relativeTo(workspaceRoot, file.filePath).startsWith("examples/"));
  if (sample) {
    const query = runCodegraphy(["query", relativeTo(workspaceRoot, sample.filePath)], workspaceRoot);
    if (query.status !== 0) {
      issues.push(issue("warning", "GRAPH_QUERY_FAILED", `codegraphy query failed for ${sample.relativePath}`));
    }
  }

  return graph;
}

export async function verifySourceTree(targetPath, options = {}) {
  const analysis = await analyzeTarget(targetPath);
  const issues = [];
  inspectIntegrity(analysis, issues);
  const graph = options.skipGraph ? { used: false } : inspectGraphCache(analysis.root, analysis, issues);

  const magikTree = buildMagikTree(analysis.magikFiles);
  const sqlTree = buildSqlTree(analysis.sqlFiles);
  const summary = {
    fileCount: analysis.files.length,
    sql: directoryScore(analysis.sqlFiles),
    magik: directoryScore(analysis.magikFiles),
    symbolCount: analysis.files.reduce((sum, file) => sum + file.symbols.length, 0),
    edgeCount: analysis.files.reduce((sum, file) => sum + file.dependencies.length, 0),
    errors: issues.filter((item) => item.severity === "error").length,
    warnings: issues.filter((item) => item.severity === "warning").length,
    infos: issues.filter((item) => item.severity === "info").length,
  };

  const files = analysis.files.map((file) => ({
    path: file.relativePath,
    plugin: file.plugin,
    dialect: file.dialect,
    lineCount: file.lineCount,
    score: file.confidence.score,
    level: file.confidence.level,
    strategy: file.confidence.recommendedStrategy,
    symbols: file.symbols.map((symbol) => ({
      id: symbol.id,
      name: symbol.name,
      kind: symbol.kind,
      startLine: symbol.startLine,
      endLine: symbol.endLine,
    })),
    edges: file.dependencies,
    anomalies: file.syntaxAnomalies,
  }));

  return {
    generatedAt: new Date().toISOString(),
    target: analysis.root,
    summary,
    graph,
    tree: {
      magik: magikTree,
      sql: sqlTree,
    },
    files,
    issues,
  };
}

function asciiBranch(lines, prefix, isLast, label) {
  lines.push(`${prefix}${isLast ? "└── " : "├── "}${label}`);
  return `${prefix}${isLast ? "    " : "│   "}`;
}

export function formatAsciiTree(report) {
  const lines = [];
  lines.push(`Source tree  ${report.target}`);
  lines.push(
    `files ${report.summary.fileCount}  symbols ${report.summary.symbolCount}  edges ${report.summary.edgeCount}  ` +
      `sql ${report.summary.sql.score}  magik ${report.summary.magik.score}`,
  );

  const magik = report.tree.magik;
  const sql = report.tree.sql;
  const roots = [];
  if (magik.products.length || magik.modules.length) roots.push("magik");
  if (sql.length) roots.push("sql");

  roots.forEach((rootName, rootIndex) => {
    const rootLast = rootIndex === roots.length - 1;
    const rootPrefix = asciiBranch(lines, "", rootLast, rootName);
    if (rootName === "magik") {
      const products = magik.products.length ? magik.products : [{ name: "(no product.def)", modules: magik.modules.map((m) => m.name), score: report.summary.magik.score }];
      products.forEach((product, productIndex) => {
        const productLast = productIndex === products.length - 1;
        const productPrefix = asciiBranch(
          lines,
          rootPrefix,
          productLast,
          `product ${product.name}${product.score != null ? ` [${product.score}]` : ""}`,
        );
        const moduleNames = product.modules?.length ? product.modules : magik.modules.map((module) => module.name);
        moduleNames.forEach((moduleName, moduleIndex) => {
          const module = magik.modules.find((entry) => entry.name === moduleName) ?? { name: moduleName, files: [], score: null };
          const moduleLast = moduleIndex === moduleNames.length - 1;
          const modulePrefix = asciiBranch(
            lines,
            productPrefix,
            moduleLast,
            `module ${module.name}${module.score != null ? ` [${module.score}]` : ""}`,
          );
          (module.files ?? []).forEach((file, fileIndex) => {
            const fileLast = fileIndex === module.files.length - 1;
            const filePrefix = asciiBranch(lines, modulePrefix, fileLast, `${file.file} [${file.score}]`);
            const groups = [
              ...file.exemplars.map((item) => ({ label: `exemplar ${item.name}`, children: file.methods.filter((method) => method.name.startsWith(`${item.name}.`)) })),
              ...file.mixins.map((item) => ({ label: `mixin ${item.name}`, children: file.methods.filter((method) => method.name.startsWith(`${item.name}.`)) })),
            ];
            const leftoverMethods = file.methods.filter(
              (method) => !groups.some((group) => group.children.includes(method)),
            );
            const leaves = [
              ...groups,
              ...file.slots.map((item) => ({ label: `${item.kind} ${item.name}`, children: [] })),
              ...file.procs.map((item) => ({ label: `proc ${item.name}`, children: [] })),
              ...leftoverMethods.map((item) => ({ label: `method ${item.name}`, children: [] })),
            ];
            leaves.forEach((leaf, leafIndex) => {
              const leafLast = leafIndex === leaves.length - 1;
              const leafPrefix = asciiBranch(lines, filePrefix, leafLast, leaf.label);
              leaf.children.forEach((child, childIndex) => {
                asciiBranch(lines, leafPrefix, childIndex === leaf.children.length - 1, `method ${child.name} (${child.startLine}-${child.endLine})`);
              });
            });
          });
        });
      });
    } else {
      sql.forEach((dialect, dialectIndex) => {
        const dialectLast = dialectIndex === sql.length - 1;
        const dialectPrefix = asciiBranch(lines, rootPrefix, dialectLast, `${dialect.dialect} [${dialect.score}]`);
        dialect.files.forEach((file, fileIndex) => {
          const fileLast = fileIndex === dialect.files.length - 1;
          const filePrefix = asciiBranch(lines, dialectPrefix, fileLast, `${file.file} [${file.score}]`);
          const nodes = [...file.containers, ...file.routines];
          nodes.forEach((node, nodeIndex) => {
            const nodeLast = nodeIndex === nodes.length - 1 && file.edges.length === 0;
            const nodePrefix = asciiBranch(
              lines,
              filePrefix,
              nodeLast,
              `${node.kind} ${node.name} (${node.startLine}-${node.endLine})`,
            );
            if (nodeIndex === nodes.length - 1) {
              file.edges.slice(0, 8).forEach((edge, edgeIndex) => {
                asciiBranch(
                  lines,
                  filePrefix,
                  edgeIndex === Math.min(file.edges.length, 8) - 1,
                  `${edge.kind} ${edge.sourceId} -> ${edge.targetId}`,
                );
              });
            }
            void nodePrefix;
          });
        });
      });
    }
  });

  if (report.issues.length) {
    lines.push("");
    lines.push("Issues");
    for (const item of report.issues) {
      lines.push(`- [${item.severity}] ${item.code}: ${item.message}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export function formatMarkdownTree(report) {
  const lines = [
    `# Source tree`,
    ``,
    `- Target: \`${report.target}\``,
    `- Files: ${report.summary.fileCount}`,
    `- Symbols: ${report.summary.symbolCount}`,
    `- Edges: ${report.summary.edgeCount}`,
    `- SQL score: ${report.summary.sql.score}`,
    `- Magik score: ${report.summary.magik.score}`,
    ``,
    `## Magik`,
    ``,
  ];
  for (const product of report.tree.magik.products) {
    lines.push(`### Product \`${product.name}\` (${product.score})`);
    for (const moduleName of product.modules) {
      const module = report.tree.magik.modules.find((entry) => entry.name === moduleName);
      lines.push(`- Module \`${moduleName}\`${module ? ` (${module.score})` : " (external or missing)"}`);
      for (const file of module?.files ?? []) {
        lines.push(`  - \`${file.file}\` [${file.score}]`);
        for (const exemplar of file.exemplars) lines.push(`    - exemplar \`${exemplar.name}\``);
        for (const method of file.methods) lines.push(`    - method \`${method.name}\` (${method.startLine}-${method.endLine})`);
      }
    }
  }
  lines.push("", "## SQL", "");
  for (const dialect of report.tree.sql) {
    lines.push(`### ${dialect.dialect} (${dialect.score})`);
    for (const file of dialect.files) {
      lines.push(`- \`${file.file}\` [${file.score}]`);
      for (const node of [...file.containers, ...file.routines]) {
        lines.push(`  - ${node.kind} \`${node.name}\` (${node.startLine}-${node.endLine})`);
      }
    }
  }
  if (report.issues.length) {
    lines.push("", "## Issues", "");
    for (const item of report.issues) {
      lines.push(`- **${item.severity}** \`${item.code}\`: ${item.message}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export function strictFailures(report) {
  const failures = [];
  for (const item of report.issues) {
    if (item.severity === "error") failures.push(item);
  }
  for (const file of report.files) {
    const cleanDir = !file.path.includes("syntax-errors") && !file.path.includes("fixtures");
    if (!cleanDir) continue;
    if (file.anomalies?.length) {
      failures.push(issue("error", "STRICT_ANOMALY", `${file.path} has syntax anomalies`, { file: file.path }));
    }
    const dynamicFallback = file.strategy === "read-source-directly" && file.level !== "high";
    if (file.level === "low" && !dynamicFallback) {
      failures.push(
        issue("error", "STRICT_LOW_CONFIDENCE", `${file.path} is low confidence on a clean directory`, {
          file: file.path,
        }),
      );
    }
  }
  return failures;
}
