#!/usr/bin/env node
/**
 * Run backend unit tests (excludes integration suites).
 *
 * Important: do not rely on shell recursive globs for test discovery.
 * macOS npm/sh expands star-star like star (shallow), while Linux CI dash
 * passes the glob literally to tsx (recursive) — causing local/CI mismatch.
 *
 * Optional arguments are unit-test paths. Integration files are rejected.
 */
import { readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const backendRoot = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const srcRoot = join(backendRoot, "src");

const collectUnitTests = (dir, acc = []) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      collectUnitTests(path, acc);
      continue;
    }
    if (name.endsWith(".integration.test.ts")) continue;
    if (name.endsWith(".test.ts")) {
      acc.push(relative(backendRoot, path));
    }
  }
  return acc;
};

const requested = process.argv.slice(2).filter((arg) => arg !== "--" && !arg.startsWith("-"));

const normalizeRequested = (raw) => {
  let rel = raw.replaceAll("\\", "/").replace(/^\.\//, "");
  if (rel.startsWith("backend/")) rel = rel.slice("backend/".length);
  if (rel.endsWith(".integration.test.ts")) {
    console.error(
      `[run-unit-tests] ${rel} es un test de integración SQL. Corré: npm run test:integration -- ${rel}`,
    );
    process.exit(1);
  }
  if (!rel.endsWith(".test.ts")) {
    console.error(`[run-unit-tests] no es un test unitario: ${raw}`);
    process.exit(1);
  }
  const fromRoot = relative(backendRoot, join(backendRoot, rel)).replaceAll("\\", "/");
  if (fromRoot.startsWith("..") || !existsSync(join(backendRoot, fromRoot))) {
    console.error(`[run-unit-tests] no existe: ${rel}`);
    process.exit(1);
  }
  return fromRoot;
};

const files = (requested.length > 0 ? requested.map(normalizeRequested) : collectUnitTests(srcRoot)).sort();
if (files.length === 0) {
  console.error("No unit test files found under src/");
  process.exit(1);
}

const tsxBin = join(backendRoot, "node_modules", ".bin", "tsx");
if (!existsSync(tsxBin)) {
  console.error(`tsx binary not found at ${tsxBin}. Run npm ci in backend/.`);
  process.exit(1);
}

console.log(`[run-unit-tests] running ${files.length} unit test files`);

const result = spawnSync(
  tsxBin,
  [
    "--import",
    "./src/test-helpers/preload-test-env.ts",
    "--test",
    "--test-concurrency=1",
    "--test-force-exit",
    ...files,
  ],
  {
    cwd: backendRoot,
    stdio: "inherit",
    env: process.env,
    shell: process.platform === "win32",
  },
);

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

process.exit(result.status === null ? 1 : result.status);
