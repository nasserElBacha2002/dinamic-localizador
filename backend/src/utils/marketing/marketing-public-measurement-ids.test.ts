import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { FORBIDDEN_MARKETING_MEASUREMENT_IDS } from "./marketing-public-measurement-ids";

const utilsRoot = dirname(fileURLToPath(import.meta.url));
const backendSrc = join(utilsRoot, "../..");

function marketingBlogSourceFiles(): string[] {
  const roots = [
    join(backendSrc, "utils/marketing"),
    join(backendSrc, "middleware/marketing-blog-public-security.ts"),
  ];
  const found: string[] = [];
  const walk = (path: string) => {
    if (!existsSync(path)) {
      return;
    }
    const stat = statSync(path);
    if (stat.isFile()) {
      if (path.endsWith(".test.ts")) {
        return;
      }
      found.push(path);
      return;
    }
    for (const entry of readdirSync(path)) {
      if (entry === "node_modules") {
        continue;
      }
      walk(join(path, entry));
    }
  };
  for (const root of roots) {
    walk(root);
  }
  return found;
}

describe("marketing public measurement ids", () => {
  it("no referencia IDs de medición prohibidos en el blog público del backend", () => {
    const offenders: string[] = [];
    for (const file of marketingBlogSourceFiles()) {
      if (file.endsWith("marketing-public-measurement-ids.ts")) {
        continue;
      }
      const text = readFileSync(file, "utf8");
      for (const id of FORBIDDEN_MARKETING_MEASUREMENT_IDS) {
        if (text.includes(id)) {
          offenders.push(`${relative(backendSrc, file)}:${id}`);
        }
      }
    }
    assert.deepEqual(offenders, []);
  });
});