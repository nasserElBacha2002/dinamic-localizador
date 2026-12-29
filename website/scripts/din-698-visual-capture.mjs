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

const MOCK_CATALOG = {
  data: {
    plans: [
      {
        planId: "launch",
        planCode: "LANZAMIENTO",
        planKind: "STANDARD",
        displayName: "Plan Lanzamiento",
        marketingFeatures: ["Soporte"],
        tiers: [{
          tierId: "tier",
          seatMin: 1,
          seatMax: null,
          priceOptions: [{ priceId: "price", billingPeriod: "MONTHLY", amount: "300", currency: "USD" }],
        }],
      },
      {
        planId: "trial",
        offerKind: "TRIAL",
        planKind: "STANDARD",
        displayName: "Prueba",
        marketingFeatures: [],
        trialLimits: {
          durationDays: 15,
          seatMax: 12,
          locationMax: 4,
          registrationAvailable: true,
        },
        tiers: [{
          tierId: "trial-tier",
          seatMin: 1,
          seatMax: 12,
          priceOptions: [{ priceId: "trial-price", billingPeriod: "MONTHLY", amount: "0", currency: "USD" }],
        }],
      },
    ],
  },
};

const MOCK_LAUNCH_PROMOTION = {
  data: {
    available: true,
    promotion: {
      billingPlanId: "launch",
      promotionCode: "ARGENTINA_LAUNCH_2027",
      displayName: "Lanzamiento Argentina 2027",
      registrationEligible: true,
      referenceCurrency: "USD",
      referenceMonthlyAmount: "300",
      settlementNote: "Transferencia bancaria.",
      registrationPath: "https://app.dinamicoperations.com/registro/promocion",
      stages: [
        { stageOrder: 1, stageKind: "TRIAL_NO_COMMITMENT", periodCount: 1, summary: "Mes 1 sin compromiso." },
        { stageOrder: 2, stageKind: "BONIFIED", periodCount: 2, summary: "2 meses bonificados." },
        { stageOrder: 3, stageKind: "PAID_COMMITMENT", periodCount: 12, summary: "12 meses pagos." },
      ],
    },
  },
};

async function mockCommercialApi(context) {
  await context.route("**/api/public/commercial/**", (route) => {
    const url = route.request().url();
    if (url.includes("/catalog")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_CATALOG),
      });
    }
    if (url.includes("/launch-promotion")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_LAUNCH_PROMOTION),
      });
    }
    if (url.includes("/trial-registration")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: { enabled: true, available: true } }),
      });
    }
    return route.continue();
  });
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
  await mockCommercialApi(desktop);
  const mobile = await mobileBrowser.newContext({
    ...devices["iPhone 12 Pro"],
    viewport: { width: 390, height: 844 },
  });
  await blockExternalNetwork(mobile);
  await mockCommercialApi(mobile);

  const initPage = async (page) => {
    await page.addInitScript(() => {
      localStorage.setItem("dop_cookie_consent", "essential");
      globalThis.__VITE_API_URL__ = `${globalThis.location.origin}/api`;
    });
  };

  const narrow = await mobileBrowser.newContext({ viewport: { width: 320, height: 844 } });
  await blockExternalNetwork(narrow);
  await mockCommercialApi(narrow);
  const mobile360 = await mobileBrowser.newContext({ viewport: { width: 360, height: 780 } });
  await blockExternalNetwork(mobile360);
  await mockCommercialApi(mobile360);

  for (const [label, context] of [
    ["desktop", desktop],
    ["mobile", mobile],
    ["mobile-360", mobile360],
    ["mobile-320", narrow],
  ]) {
    const page = await context.newPage();
    await initPage(page);
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Aceptar" }).click({ timeout: 3000 }).catch(() => {});
    await page.locator('a[href="#comercial"]').first().waitFor({ timeout: 12000 }).catch(() => {});
    const docHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.screenshot({ path: path.join(outDir, `home-hero-${label}.png`) });
    const promoBar = page.locator('a[href="#comercial"]').first();
    if (await promoBar.count()) {
      await promoBar.screenshot({ path: path.join(outDir, `promotion-bar-${label}.png`) });
    }
    await page.evaluate((h) => {
      globalThis.__din698DocHeight = h;
    }, docHeight);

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

  for (const [shotLabel, width, height] of [
    ["first-screen-1440-promo-cookie", 1440, 900],
    ["first-screen-390-promo-cookie", 390, 844],
    ["first-screen-320x568-promo-cookie", 320, 568],
  ]) {
    const shotBrowser = width >= 768 ? desktopBrowser : mobileBrowser;
    const shotContext = await shotBrowser.newContext({ viewport: { width, height } });
    await blockExternalNetwork(shotContext);
    await mockCommercialApi(shotContext);
    const shotPage = await shotContext.newPage();
    await shotPage.addInitScript(() => {
      globalThis.__VITE_API_URL__ = `${globalThis.location.origin}/api`;
      localStorage.removeItem("dop_cookie_consent");
      localStorage.removeItem("dop-cookie-consent");
    });
    await shotPage.goto(baseUrl, { waitUntil: "networkidle" });
    await shotPage.locator('a[href="#comercial"]').first().waitFor({ timeout: 12000 });
    await shotPage.locator("#dop-cookie-banner").waitFor({ timeout: 8000 });
    await shotPage.screenshot({ path: path.join(outDir, `${shotLabel}.png`) });
    await shotContext.close();
  }

  console.log(`Capturas DIN-698 en ${outDir}`);
} finally {
  if (desktopBrowser) await desktopBrowser.close();
  if (mobileBrowser) await mobileBrowser.close();
  process.kill(-preview.pid, "SIGTERM");
}
