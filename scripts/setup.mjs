#!/usr/bin/env node
/**
 * Prepare CodeGraphy SQL and Magik plugins for this workspace.
 *
 * npm GitHub installs honor each plugin's package.json "files" list, which
 * currently publishes dist/ but the repositories do not commit dist/. The
 * installed package therefore has no runtime. This script clones the plugin
 * repos, builds them, copies dist/ into node_modules when present, then
 * registers and enables the plugins with the real CodeGraphy CLI.
 *
 * Usage:
 *   node scripts/setup.mjs              # build + link + enable
 *   node scripts/setup.mjs --build-only # used by npm postinstall
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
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
    fallbackRef: "cursor/codegraphy-plugin-sql-3eaf",
    entry: "dist/index.js",
  },
  {
    packageName: "codegraphy-plugin-magik",
    pluginId: "codegraphy.magik",
    repo: "https://github.com/wesleyspo/codegraphy-plugin-magik.git",
    fallbackRef: "cursor/codegraphy-plugin-magik-3d95",
    entry: "dist/index.js",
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

function clonePlugin(plugin, ref, destination) {
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(path.dirname(destination), { recursive: true });
  process.stdout.write(`Cloning ${plugin.packageName} (${ref})...\n`);
  run("git", ["clone", "--depth", "1", "--branch", ref, plugin.repo, destination]);
}

function checkoutUsablePlugin(plugin) {
  const destination = cacheRoot(plugin.packageName);
  if (hasRuntime(destination, plugin.entry) && hasSources(destination)) {
    return destination;
  }

  const mainProbe = spawnSync(
    "git",
    ["ls-remote", "--heads", plugin.repo, "main"],
    { encoding: "utf8" },
  );
  const mainExists = (mainProbe.stdout ?? "").includes("refs/heads/main");

  if (mainExists) {
    clonePlugin(plugin, "main", destination);
    if (existsSync(path.join(destination, "package.json")) && hasSources(destination)) {
      return destination;
    }
    process.stdout.write(
      `${plugin.packageName} main does not contain the plugin package yet; using ${plugin.fallbackRef}.\n`,
    );
  }

  clonePlugin(plugin, plugin.fallbackRef, destination);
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
  return builtRoot;
}

function ensurePluginReady(plugin) {
  const moduleRoot = pluginModuleRoot(plugin.packageName);
  if (hasRuntime(moduleRoot, plugin.entry)) {
    return moduleRoot;
  }
  if (hasSources(moduleRoot) && existsSync(path.join(moduleRoot, "package.json"))) {
    process.stdout.write(`Building ${plugin.packageName} from node_modules...\n`);
    buildPlugin(moduleRoot);
    if (hasRuntime(moduleRoot, plugin.entry)) {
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
  return materializeRuntime(plugin, builtRoot);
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
