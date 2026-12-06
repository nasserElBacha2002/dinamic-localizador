import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const backendRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(backendRoot, "..");
const source = join(repoRoot, "shared", "marketing-blog-markdown.ts");
const target = join(backendRoot, "src", "utils", "marketing", "marketing-blog-markdown.ts");

const digest = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

if (!existsSync(source)) {
  if (!existsSync(target)) {
    console.error("marketing-blog-markdown sync failed: shared source and backend copy are missing");
    process.exit(1);
  }
  process.exit(0);
}

copyFileSync(source, target);
const sourceHash = digest(source);
const targetHash = digest(target);
if (sourceHash !== targetHash) {
  console.error("marketing-blog-markdown sync failed: shared and backend copy differ");
  process.exit(1);
}