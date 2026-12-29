/**
 * Capturas DIN-749: preview del build de producción.
 * Uso: npm run build && node scripts/din-749-visual-capture.mjs
 */
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const websiteRoot = path.resolve(__dirname, "..");
const outDir = "/opt/cursor/artifacts/din-749";
const baseUrl = "http://127.0.0.1:4173/";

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
  throw new Error("Preview no respondió en :4173");
}

function clearConsentInit() {
  return () => {
    localStorage.removeItem("dop_cookie_consent");
    localStorage.removeItem("dop-cookie-consent");
  };
}

const preview = spawn("npm", ["run", "preview", "--", "--host", "127.0.0.1", "--port", "4173"], {
  cwd: websiteRoot,
  stdio: "ignore",
  detached: true,
});

try {
  await waitForServer();
  await mkdir(outDir, { recursive: true });

  const { chromium, devices } = await import("playwright");

  const desktopBrowser = await chromium.launch();
  const mobileBrowser = await chromium.launch();
  const desktop = await desktopBrowser.newContext({ viewport: { width: 1440, height: 900 } });
  const mobile = await mobileBrowser.newContext({
    ...devices["iPhone 12 Pro"],
    viewport: { width: 390, height: 844 },
  });

  const desktopPage = await desktop.newPage();
  await desktopPage.addInitScript(clearConsentInit());
  await desktopPage.goto(baseUrl, { waitUntil: "networkidle" });
  await desktopPage.screenshot({ path: path.join(outDir, "desktop-1440-first-screen-banner.png") });
  await desktopPage.getByRole("button", { name: "Aceptar" }).click();
  await desktopPage.screenshot({ path: path.join(outDir, "desktop-1440-banner-closed.png") });
  await desktopPage.screenshot({ path: path.join(outDir, "desktop-1440-page-scroll.png"), fullPage: true });

  const mobilePage = await mobile.newPage();
  await mobilePage.addInitScript(clearConsentInit());
  await mobilePage.goto(baseUrl, { waitUntil: "networkidle" });
  const mobileBannerHeightPx = await mobilePage.locator("#dop-cookie-banner").evaluate((el) =>
    Math.ceil(el.getBoundingClientRect().height),
  );
  await mobilePage.screenshot({ path: path.join(outDir, "mobile-390-first-screen-banner.png") });
  await mobilePage.getByRole("button", { name: "Aceptar" }).click();
  await mobilePage.screenshot({ path: path.join(outDir, "mobile-390-banner-closed.png") });
  await mobilePage.screenshot({ path: path.join(outDir, "mobile-390-page-scroll.png"), fullPage: true });
  await mobilePage.locator("[data-testid='hero-mobile-dashboard-still']").scrollIntoViewIfNeeded();
  await mobilePage.screenshot({ path: path.join(outDir, "mobile-390-hero-still.png") });

  const meta = { outDir, mobileBannerHeightPx, capturedAt: new Date().toISOString() };
  await writeFile(path.join(outDir, "capture-meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
  console.log(JSON.stringify(meta, null, 2));

  await desktopBrowser.close();
  await mobileBrowser.close();
} finally {
  process.kill(-preview.pid);
}