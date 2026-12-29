#!/usr/bin/env node
/**
 * Website tests (Node test runner via tsx).
 * Sin argumentos corre toda la suite del paquete (la que usa CI), un archivo por proceso.
 * Con argumentos corre solo esos archivos en un solo proceso.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const websiteRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const requested = process.argv.slice(2).filter((arg) => arg !== "--" && !arg.startsWith("-"));

const collectTests = (dir, acc = []) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      collectTests(path, acc);
      continue;
    }
    if (/\.test\.tsx?$/.test(name)) {
      acc.push(relative(websiteRoot, path).replaceAll("\\", "/"));
    }
  }
  return acc;
};

const nodeTestArgs = [
  "--import",
  "tsx",
  "--experimental-test-module-mocks",
  "--import",
  "./src/test/setup-vite-env.mjs",
  "--import",
  "./src/test/register-css-mock.mjs",
  "--test",
  "--test-concurrency=1",
  "--test-force-exit",
];

function runFiles(files) {
  const result = spawnSync(process.execPath, [...nodeTestArgs, ...files], {
    cwd: websiteRoot,
    stdio: "inherit",
    env: process.env,
    shell: process.platform === "win32",
  });
  if (result.error) {
    console.error(result.error);
    return 1;
  }
  return result.status === null ? 1 : result.status;
}

let exitCode = 0;

if (requested.length > 0) {
  const files = requested.map((raw) => raw.replaceAll("\\", "/").replace(/^\.\//, ""));
  for (const rel of files) {
    if (!existsSync(join(websiteRoot, rel))) {
      console.error(`[run-tests] no existe: ${rel}`);
      process.exit(1);
    }
  }
  if (files.length === 1) {
    exitCode = runFiles(files);
  } else {
    for (const file of files) {
      const status = runFiles([file]);
      if (status !== 0) {
        exitCode = status;
      }
    }
  }
} else {
  const files = collectTests(join(websiteRoot, "src")).sort();
  if (files.length === 0) {
    console.error("No test files found under src/");
    process.exit(1);
  }
  console.log(`[run-tests] running ${files.length} test files (one process per file)`);
  for (const file of files) {
    const status = runFiles([file]);
    if (status !== 0) {
      exitCode = status;
    }
  }
}

process.exit(exitCode);