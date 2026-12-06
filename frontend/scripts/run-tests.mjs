#!/usr/bin/env node
/**
 * Frontend tests (Node test runner via tsx).
 * Sin argumentos corre toda la suite del paquete (la que usa CI).
 * Con argumentos corre solo esos archivos.
 */
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const frontendRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const requested = process.argv.slice(2).filter((arg) => arg !== "--" && !arg.startsWith("-"));
const patterns = requested.length > 0 ? requested : ["src/**/*.test.ts", "src/**/*.test.tsx"];

const tsxBin = join(frontendRoot, "node_modules", ".bin", "tsx");
if (!existsSync(tsxBin)) {
  console.error(`tsx binary not found at ${tsxBin}. Run npm ci in frontend/.`);
  process.exit(1);
}

const result = spawnSync(
  tsxBin,
  [
    "--experimental-test-module-mocks",
    "--tsconfig",
    "tsconfig.app.json",
    "--import",
    "./src/test/register-marked-alias.mjs",
    "--import",
    "./src/test/setup-vite-env.mjs",
    "--import",
    "./src/test/register-css-mock.mjs",
    "--test",
    "--test-concurrency=1",
    "--test-force-exit",
    ...patterns,
  ],
  {
    cwd: frontendRoot,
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
