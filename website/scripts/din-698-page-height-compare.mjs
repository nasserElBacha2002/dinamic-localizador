/**
 * Compara scrollHeight de la home (preview local) contra main empaquetado en dist-main/.
 * Uso: checkout main, npm run build, mv dist dist-main; volver a la rama, build, luego:
 *   node scripts/din-698-page-height-compare.mjs
 */
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const websiteRoot = path.resolve(__dirname, "..");
const outFile = process.env.DIN698_HEIGHT_OUT ?? "/opt/cursor/artifacts/din-698/page-height-compare.txt";

async function measure(distDir, port) {
  const preview = spawn(
    "npx",
    ["vite", "preview", "--outDir", distDir, "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    { cwd: websiteRoot, stdio: "ignore", detached: true },
  );
  try {
    const baseUrl = `http://127.0.0.1:${port}/`;
    const start = Date.now();
    while (Date.now() - start < 20000) {
      try {
        const res = await fetch(baseUrl);
        if (res.ok) break;
      } catch {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    const { chromium } = await import("playwright");
    const browser = await chromium.launch();
    const lines = [];
    for (const [name, width, height] of [
      ["desktop", 1440, 900],
      ["mobile", 390, 844],
      ["mobile-320", 320, 844],
    ]) {
      const page = await browser.newPage({ viewport: { width, height } });
      await page.addInitScript(() => localStorage.setItem("dop_cookie_consent", "essential"));
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      const scrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
      lines.push(`${distDir}\t${name}\t${scrollHeight}`);
      await page.close();
    }
    await browser.close();
    return lines;
  } finally {
    process.kill(-preview.pid, "SIGTERM");
  }
}

const branchLines = await measure("dist", 4175);
const mainDist = path.join(websiteRoot, "dist-main");
let mainLines = [];
try {
  mainLines = await measure("dist-main", 4176);
} catch (e) {
  mainLines = [`dist-main\t(skipped)\t${e.message}`];
}

const report = [...mainLines, ...branchLines].join("\n") + "\n";
await writeFile(outFile, report, "utf8");
console.log(report);