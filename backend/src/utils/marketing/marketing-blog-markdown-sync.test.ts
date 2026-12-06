import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const repoRoot = join(__dirname, "..", "..", "..", "..");
const sharedPath = join(repoRoot, "shared", "marketing-blog-markdown.ts");
const backendPath = join(
  repoRoot,
  "backend",
  "src",
  "utils",
  "marketing",
  "marketing-blog-markdown.ts",
);

const sha = (path: string): string =>
  createHash("sha256").update(readFileSync(path)).digest("hex");

describe("marketing blog markdown sync", () => {
  it("backend renderer matches shared source (CI/Docker prebuild copy)", () => {
    assert.equal(sha(sharedPath), sha(backendPath));
  });
});