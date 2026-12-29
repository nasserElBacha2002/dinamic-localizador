/**
 * Capturas DIN-698: preview del build (desktop 1440×900 y móvil 390×844).
 * Uso: npm run build && node scripts/din-698-visual-capture.mjs
 */
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const websiteRoot = path.resolve(__dirname, "..");
const outDir = process.env.DIN698_OUT_DIR ?? "/opt/cursor/artifacts/din-698";
const port = process.env.DIN698_PORT ?? "4174";
const baseUrl = `http://127.0.0.1:${port}/`;

async function waitForServer(ms = 15000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try {
      const res = await fetch(baseUrl);
      if (res.ok) return;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error(`Preview no respondió en :${port}`);
}

async function blockExternalNetwork(context) {
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1:") || url.startsWith("http://localhost:")) {
      return route.continue();
    }
    return route.abort("blockedbyclient");
  });
}

const preview = spawn(
  "npm",
  ["run", "preview", "--", "--host", "127.0.0.1", "--port", port, "--strictPort"],
  { cwd: websiteRoot, stdio: "ignore", detached: true },
);

let desktopBrowser;
let mobileBrowser;

try {
  await waitForServer();
  await mkdir(outDir, { recursive: true });

  const { chromium, devices } = await import("playwright");

  desktopBrowser = await chromium.launch();
  mobileBrowser = await chromium.launch();

  const desktop = await desktopBrowser.newContext({ viewport: { width: 1440, height: 900 } });
  await blockExternalNetwork(desktop);
  const mobile = await mobileBrowser.newContext({
    ...devices["iPhone 12 Pro"],
    viewport: { width: 390, height: 844 },
  });
  await blockExternalNetwork(mobile);

  const initPage = async (page) => {
    await page.addInitScript(() => {
      localStorage.setItem("dop_cookie_consent", "essential");
    });
  };

  for (const [label, context] of [
    ["desktop", desktop],
    ["mobile", mobile],
  ]) {
    const page = await context.newPage();
    await initPage(page);
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(outDir, `home-hero-${label}.png`) });

    const commercial = page.locator("[data-testid='commercial-section']");
    await commercial.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(outDir, `home-commercial-${label}.png`) });

    const ops = page.locator("[data-testid='operations-summary-section']");
    await ops.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(outDir, `home-operations-objections-${label}.png`) });

    await page.goto(`${baseUrl}preguntas-frecuentes/`, { waitUntil: "networkidle" });
    const promoFaq = page.locator('[data-faq-id="launch-vs-standard-trial"]');
    await promoFaq.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(outDir, `faq-demo-trial-promo-${label}.png`) });
    await page.close();
  }

  console.log(`Capturas DIN-698 en ${outDir}`);
} finally {
  if (desktopBrowser) await desktopBrowser.close();
  if (mobileBrowser) await mobileBrowser.close();
  process.kill(-preview.pid, "SIGTERM");
}