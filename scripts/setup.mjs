#!/usr/bin/env node
/**
 * Prepare CodeGraphy SQL and Magik plugins for this workspace.
 *
 * npm GitHub installs honor each plugin's package.json "files" list, which
 * publishes dist/, but the plugin repositories do not commit dist/. The
 * installed package therefore has no runtime until this script builds it.
 *
 * The starter pins both plugins to the hardened main commits:
 *   SQL   aee26ec038bfcb7671ac2bb107889b334e24d660
 *   Magik c0fa202d29cd814431e0fb63330e8bad2006c574
 *
 * Usage:
 *   node scripts/setup.mjs              # build + link + enable
 *   node scripts/setup.mjs --build-only # used by npm postinstall
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUILD_ONLY = process.argv.includes("--build-only");
const CACHE_ROOT = path.join(ROOT, ".cache", "codegraphy-plugins");

const PLUGINS = [
  {
    packageName: "codegraphy-plugin-sql",
    pluginId: "codegraphy.sql",
    repo: "https://github.com/wesleyspo/codegraphy-plugin-sql.git",
    commit: "aee26ec038bfcb7671ac2bb107889b334e24d660",
    fallbackRef: "main",
    entry: "dist/index.js",
    auditBin: "codegraphy-plugin-sql-audit",
    auditEntry: "dist/cli.js",
  },
  {
    packageName: "codegraphy-plugin-magik",
    pluginId: "codegraphy.magik",
    repo: "https://github.com/wesleyspo/codegraphy-plugin-magik.git",
    commit: "c0fa202d29cd814431e0fb63330e8bad2006c574",
    fallbackRef: "main",
    entry: "dist/index.js",
    auditBin: "codegraphy-plugin-magik-audit",
    auditEntry: "dist/cli.js",
  },
];

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? ROOT,
    stdio: options.stdio ?? "inherit",
    env: process.env,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    const detail = result.error ? `: ${result.error.message}` : "";
    throw new Error(`${command} ${args.join(" ")} failed${detail}`);
  }
  return result;
}

function pluginModuleRoot(packageName) {
  return path.join(ROOT, "node_modules", packageName);
}

function cacheRoot(packageName) {
  return path.join(CACHE_ROOT, packageName);
}

function codegraphyBin() {
  const local = path.join(ROOT, "node_modules", ".bin", "codegraphy");
  return existsSync(local) ? local : "codegraphy";
}

function hasRuntime(root, entry) {
  return existsSync(path.join(root, entry));
}

function hasSources(root) {
  return existsSync(path.join(root, "src")) && existsSync(path.join(root, "package.json"));
}

function clonePlugin(plugin, destination) {
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(destination, { recursive: true });
  process.stdout.write(`Fetching ${plugin.packageName} (${plugin.commit})...\n`);
  run("git", ["init"], { cwd: destination });
  run("git", ["remote", "add", "origin", plugin.repo], { cwd: destination });
  const pinned = spawnSync(
    "git",
    ["fetch", "--depth", "1", "origin", plugin.commit],
    { cwd: destination, encoding: "utf8", stdio: "inherit" },
  );
  if (pinned.status === 0) {
    run("git", ["checkout", "--detach", "FETCH_HEAD"], { cwd: destination });
    return;
  }

  process.stdout.write(
    `${plugin.packageName} pin ${plugin.commit} was not fetched; falling back to ${plugin.fallbackRef}.\n`,
  );
  run("git", ["fetch", "--depth", "1", "origin", plugin.fallbackRef], { cwd: destination });
  run("git", ["checkout", "--detach", "FETCH_HEAD"], { cwd: destination });
}

function checkoutUsablePlugin(plugin) {
  const destination = cacheRoot(plugin.packageName);
  if (hasRuntime(destination, plugin.entry) && hasSources(destination)) {
    return destination;
  }
  clonePlugin(plugin, destination);
  if (!hasSources(destination)) {
    throw new Error(`Unable to obtain sources for ${plugin.packageName}`);
  }
  return destination;
}

function buildPlugin(root) {
  if (!existsSync(path.join(root, "node_modules"))) {
    run("npm", ["install", "--no-fund", "--no-audit"], { cwd: root });
  }
  run("npm", ["run", "build"], { cwd: root });
}

function materializeRuntime(plugin, builtRoot) {
  const moduleRoot = pluginModuleRoot(plugin.packageName);
  if (!existsSync(path.join(moduleRoot, "package.json"))) {
    return builtRoot;
  }
  const distSource = path.join(builtRoot, "dist");
  const distTarget = path.join(moduleRoot, "dist");
  rmSync(distTarget, { recursive: true, force: true });
  cpSync(distSource, distTarget, { recursive: true });
  return moduleRoot;
}

function ensureAuditBin(plugin) {
  const cliPath = path.join(pluginModuleRoot(plugin.packageName), plugin.auditEntry);
  if (!existsSync(cliPath)) {
    return;
  }
  chmodSync(cliPath, 0o755);
  const binDir = path.join(ROOT, "node_modules", ".bin");
  mkdirSync(binDir, { recursive: true });
  const binPath = path.join(binDir, plugin.auditBin);
  rmSync(binPath, { force: true });
  try {
    symlinkSync(path.relative(binDir, cliPath), binPath);
  } catch {
    writeFileSync(
      binPath,
      `#!/usr/bin/env node\nimport ${JSON.stringify(cliPath)};\n`,
      { mode: 0o755 },
    );
  }
}

function ensurePluginReady(plugin) {
  const moduleRoot = pluginModuleRoot(plugin.packageName);
  if (hasRuntime(moduleRoot, plugin.entry) && hasRuntime(moduleRoot, plugin.auditEntry)) {
    ensureAuditBin(plugin);
    return moduleRoot;
  }
  if (hasSources(moduleRoot) && existsSync(path.join(moduleRoot, "package.json"))) {
    process.stdout.write(`Building ${plugin.packageName} from node_modules...\n`);
    buildPlugin(moduleRoot);
    if (hasRuntime(moduleRoot, plugin.entry)) {
      ensureAuditBin(plugin);
      return moduleRoot;
    }
  }

  const builtRoot = checkoutUsablePlugin(plugin);
  if (!hasRuntime(builtRoot, plugin.entry)) {
    process.stdout.write(`Building ${plugin.packageName} from git checkout...\n`);
    buildPlugin(builtRoot);
  }
  if (!hasRuntime(builtRoot, plugin.entry)) {
    throw new Error(`${plugin.packageName} build did not produce ${plugin.entry}`);
  }
  const readyRoot = materializeRuntime(plugin, builtRoot);
  ensureAuditBin(plugin);
  return readyRoot;
}

function main() {
  mkdirSync(CACHE_ROOT, { recursive: true });
  const ready = [];

  for (const plugin of PLUGINS) {
    try {
      ready.push({ ...plugin, root: ensurePluginReady(plugin) });
    } catch (error) {
      if (BUILD_ONLY) {
        const message = error instanceof Error ? error.message : String(error);
        process.stdout.write(`${plugin.packageName}: ${message}\n`);
        continue;
      }
      throw error;
    }
  }

  if (BUILD_ONLY) {
    return;
  }

  if (ready.length !== PLUGINS.length) {
    throw new Error("One or more CodeGraphy plugins could not be prepared.");
  }

  const bin = codegraphyBin();
  for (const plugin of ready) {
    run(bin, ["plugins", "link", plugin.root]);
    run(bin, ["plugins", "enable", plugin.pluginId]);
  }

  process.stdout.write(
    "CodeGraphy SQL and Magik plugins are linked and enabled. Run `npm run graph:index` next.\n",
  );
}

try {
  main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}
