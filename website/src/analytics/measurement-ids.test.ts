import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { GA4_MEASUREMENT_ID, GOOGLE_ADS_ID } from "./gtag-snippet";

const GTAG_MARKER = "googletagmanager.com/gtag/js?id=";
const websiteRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const repoRoot = join(websiteRoot, "..");
const FORBIDDEN = ["AW-18573101081", "GTM-N7NS8Z47"];
const ALLOWED = [GA4_MEASUREMENT_ID, GOOGLE_ADS_ID];

function filesUnder(root: string): string[] {
  if (!existsSync(root)) {
    return [];
  }
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry === "dist" || entry === "coverage") {
        continue;
      }
      const path = join(dir, entry);
      const stat = statSync(path);
      if (stat.isDirectory()) {
        walk(path);
        continue;
      }
      if (/\.(png|jpg|jpeg|webp|gif|mp4|woff2?|ico)$/i.test(entry)) {
        continue;
      }
      found.push(path);
    }
  };
  walk(root);
  return found;
}

function sourceFiles(): string[] {
  return [
    ...filesUnder(join(websiteRoot, "src")),
    ...filesUnder(join(websiteRoot, "vite-plugins")),
    ...filesUnder(join(repoRoot, "deploy")).filter((path) => path.endsWith(".template") || path.endsWith(".conf")),
    join(websiteRoot, "index.html"),
    join(websiteRoot, "nginx.conf"),
    join(websiteRoot, "software-empresas-limpieza/index.html"),
    join(websiteRoot, "privacidad/index.html"),
  ].filter((path) => existsSync(path) && !path.endsWith(".test.ts") && !path.endsWith(".test.tsx"));
}

describe("measurement ids", () => {
  it("deja los IDs de Dinamic Operations solo en el cargador y no usa IDs ajenos", () => {
    const hits = new Map<string, string[]>();
    for (const file of sourceFiles()) {
      const text = readFileSync(file, "utf8");
      const found = [...FORBIDDEN, ...ALLOWED].filter((id) => text.includes(id));
      if (found.length > 0) {
        hits.set(relative(repoRoot, file), found);
      }
    }
    assert.deepEqual([...hits.keys()], ["website/src/analytics/gtag-snippet.ts"]);
    assert.deepEqual(hits.get("website/src/analytics/gtag-snippet.ts")?.slice().sort(), ALLOWED.slice().sort());
  });

  it("en el build los IDs están en el snippet y no en el bundle de la app", (t) => {
    const dist = join(websiteRoot, "dist");
    if (!existsSync(dist)) {
      t.skip("Requiere npm run build");
      return;
    }
    const files = filesUnder(dist);
    const offenders: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      if (FORBIDDEN.some((id) => text.includes(id))) {
        offenders.push(relative(repoRoot, file));
      }
      const hasAllowed = ALLOWED.some((id) => text.includes(id));
      if (!hasAllowed) {
        continue;
      }
      const rel = relative(dist, file);
      const isHtmlSnippet = rel.endsWith(".html") && text.includes("data-dop-gtag-loader") && text.includes(GTAG_MARKER);
      if (!isHtmlSnippet) {
        offenders.push(relative(repoRoot, file));
      }
    }
    assert.deepEqual(offenders, []);
  });
});
