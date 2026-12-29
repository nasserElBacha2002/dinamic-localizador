/**
 * Capturas DIN-749: preview del build de producción (red local únicamente).
 * Uso: npm run build && node scripts/din-749-visual-capture.mjs
 * Variables: DIN749_OUT_DIR, DIN749_PORT (default 4173).
 */
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const websiteRoot = path.resolve(__dirname, "..");
const outDir = process.env.DIN749_OUT_DIR ?? "/opt/cursor/artifacts/din-749";
const port = process.env.DIN749_PORT ?? "4173";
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

function clearConsentInit() {
  return () => {
    localStorage.removeItem("dop_cookie_consent");
    localStorage.removeItem("dop-cookie-consent");
  };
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

async function measureBanner(page) {
  return page.locator("#dop-cookie-banner").evaluate((banner) => {
    const buttons = [...banner.querySelectorAll("button")];
    return {
      bannerHeightPx: banner.getBoundingClientRect().height,
      buttonHeightsPx: buttons.map((button) => button.getBoundingClientRect().height),
    };
  });
}

const preview = spawn(
  "npm",
  ["run", "preview", "--", "--host", "127.0.0.1", "--port", port, "--strictPort"],
  {
    cwd: websiteRoot,
    stdio: "ignore",
    detached: true,
  },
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
  const mobile390 = await mobileBrowser.newContext({
    ...devices["iPhone 12 Pro"],
    viewport: { width: 390, height: 844 },
  });
  await blockExternalNetwork(mobile390);
  const mobile320 = await mobileBrowser.newContext({
    viewport: { width: 320, height: 740 },
    userAgent: devices["iPhone 12 Pro"].userAgent,
    isMobile: true,
    hasTouch: true,
  });
  await blockExternalNetwork(mobile320);

  const desktopPage = await desktop.newPage();
  await desktopPage.addInitScript(clearConsentInit());
  await desktopPage.goto(baseUrl, { waitUntil: "networkidle" });
  await desktopPage.screenshot({ path: path.join(outDir, "desktop-1440-first-screen-banner.png") });
  await desktopPage.getByRole("button", { name: "Aceptar" }).click();
  await desktopPage.screenshot({ path: path.join(outDir, "desktop-1440-banner-closed.png") });
  await desktopPage.screenshot({ path: path.join(outDir, "desktop-1440-page-scroll.png"), fullPage: true });

  const page390 = await mobile390.newPage();
  await page390.addInitScript(clearConsentInit());
  await page390.goto(baseUrl, { waitUntil: "networkidle" });
  const metrics390 = await measureBanner(page390);
  await page390.screenshot({ path: path.join(outDir, "mobile-390-first-screen-banner.png") });
  await page390.getByRole("button", { name: "Aceptar" }).click();
  await page390.screenshot({ path: path.join(outDir, "mobile-390-banner-closed.png") });
  await page390.screenshot({ path: path.join(outDir, "mobile-390-page-scroll.png"), fullPage: true });
  await page390.locator("[data-testid='hero-mobile-dashboard-still']").scrollIntoViewIfNeeded();
  await page390.screenshot({ path: path.join(outDir, "mobile-390-hero-still.png") });

  const page320 = await mobile320.newPage();
  await page320.addInitScript(clearConsentInit());
  await page320.goto(baseUrl, { waitUntil: "networkidle" });
  const metrics320 = await measureBanner(page320);
  await page320.screenshot({ path: path.join(outDir, "mobile-320-first-screen-banner.png") });

  const meta = {
    outDir,
    port,
    mobile390: metrics390,
    mobile320: metrics320,
    capturedAt: new Date().toISOString(),
  };
  await writeFile(path.join(outDir, "capture-meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
  console.log(JSON.stringify(meta, null, 2));
} finally {
  await desktopBrowser?.close().catch(() => {});
  await mobileBrowser?.close().catch(() => {});
  if (preview.pid) {
    process.kill(-preview.pid, "SIGTERM");
  }
}
