#!/usr/bin/env node
/**
 * Website tests (Node test runner via tsx).
 * Sin argumentos corre toda la suite del paquete (la que usa CI).
 * Con argumentos corre solo esos archivos.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const websiteRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const requested = process.argv.slice(2).filter((arg) => arg !== "--" && !arg.startsWith("-"));
const patterns = requested.length > 0 ? requested : ["src/**/*.test.ts", "src/**/*.test.tsx"];

const result = spawnSync(
  process.execPath,
  [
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
    ...patterns,
  ],
  {
    cwd: websiteRoot,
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
