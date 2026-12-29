/**
 * Gate DIN-698: barra promo sin overflow horizontal y banner cookies visible (320×568).
 * Uso: npm run build && node scripts/din-698-promotion-bar-layout-gate.mjs
 */
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const websiteRoot = path.resolve(__dirname, "..");
const outFile = process.env.DIN698_LAYOUT_OUT ?? "/opt/cursor/artifacts/din-698/promotion-bar-layout-gate.txt";
const port = process.env.DIN698_PORT ?? "4177";
const baseUrl = `http://127.0.0.1:${port}/`;

const MOCK_CATALOG = {
  data: {
    plans: [
      {
        planId: "launch",
        planKind: "STANDARD",
        displayName: "Plan Lanzamiento",
        marketingFeatures: [],
        tiers: [{ tierId: "t", seatMin: 1, seatMax: null, priceOptions: [{ priceId: "p", billingPeriod: "MONTHLY", amount: "300", currency: "USD" }] }],
      },
      {
        planId: "trial",
        offerKind: "TRIAL",
        planKind: "STANDARD",
        displayName: "Prueba",
        marketingFeatures: [],
        trialLimits: { durationDays: 15, seatMax: 12, locationMax: 4, registrationAvailable: true },
        tiers: [],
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
      settlementNote: "Transferencia.",
      registrationPath: "https://app.example/registro/promocion",
      stages: [
        { stageOrder: 1, stageKind: "TRIAL_NO_COMMITMENT", periodCount: 1, summary: "Mes 1 sin compromiso." },
        { stageOrder: 2, stageKind: "BONIFIED", periodCount: 2, summary: "2 meses bonificados." },
        { stageOrder: 3, stageKind: "PAID_COMMITMENT", periodCount: 12, summary: "12 meses pagos." },
      ],
    },
  },
};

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

const preview = spawn(
  "npm",
  ["run", "preview", "--", "--host", "127.0.0.1", "--port", port, "--strictPort"],
  { cwd: websiteRoot, stdio: "ignore", detached: true },
);

const viewports = [
  ["desktop-1440", 1440, 900],
  ["mobile-390", 390, 844],
  ["mobile-375", 375, 812],
  ["mobile-360", 360, 780],
  ["mobile-320", 320, 844],
];

const lines = [];
const promoBarSelector = 'a[href="#comercial"]';

try {
  await waitForServer();
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();

  for (const [label, width, height] of viewports) {
    const context = await browser.newContext({ viewport: { width, height } });
    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith("http://127.0.0.1:") || url.startsWith("http://localhost:")) {
        return route.continue();
      }
      return route.abort("blockedbyclient");
    });
    await context.route("**/api/public/commercial/**", (route) => {
      const url = route.request().url();
      if (url.includes("/catalog")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(MOCK_CATALOG) });
      }
      if (url.includes("/launch-promotion")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(MOCK_LAUNCH_PROMOTION) });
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
    const page = await context.newPage();
    await page.addInitScript(() => {
      globalThis.__VITE_API_URL__ = `${globalThis.location.origin}/api`;
    });
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.locator(promoBarSelector).first().waitFor({ timeout: 10000 });
    const metrics = await page.evaluate((sel) => {
      const bar = document.querySelector(sel);
      const compact = bar?.querySelector('[class*="promoBarTextCompact"]');
      const full = bar?.querySelector('[class*="promoBarTextFull"]');
      const textEl = compact && getComputedStyle(compact).display !== "none" ? compact : full;
      const emphasis = textEl?.querySelector("strong");
      const messageRect = bar?.querySelector('[class*="promoBarMessage"]')?.getBoundingClientRect();
      return {
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        barFontPx: textEl ? Number.parseFloat(getComputedStyle(textEl).fontSize) : 0,
        benefitFontPx: emphasis ? Number.parseFloat(getComputedStyle(emphasis).fontSize) : 0,
        benefitColor: emphasis ? getComputedStyle(emphasis).color : "",
        messageLines: messageRect ? Math.round(messageRect.height / (Number.parseFloat(getComputedStyle(textEl ?? bar).lineHeight) || 16)) : 0,
        barBackground: bar ? getComputedStyle(bar).backgroundColor : "",
      };
    }, promoBarSelector);
    const overflow = metrics.scrollWidth - metrics.innerWidth;
    lines.push(
      `${label}\tinnerWidth=${metrics.innerWidth}\tscrollWidth=${metrics.scrollWidth}\tdelta=${overflow}\tbarFontPx=${metrics.barFontPx}\tbenefitFontPx=${metrics.benefitFontPx}\tbenefitColor=${metrics.benefitColor}\tmsgLines≈${metrics.messageLines}`,
    );
    if (overflow !== 0) {
      throw new Error(`${label}: overflow horizontal (${metrics.scrollWidth} > ${metrics.innerWidth})`);
    }
    if (width <= 767 && metrics.barFontPx < 16) {
      throw new Error(`${label}: bar text font ${metrics.barFontPx}px < 16px (tipografía main)`);
    }
    await context.close();
  }

  const cookieContext = await browser.newContext({ viewport: { width: 320, height: 568 } });
  await cookieContext.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1:") || url.startsWith("http://localhost:")) {
      return route.continue();
    }
    return route.abort("blockedbyclient");
  });
  await cookieContext.route("**/api/public/commercial/**", (route) => {
    const url = route.request().url();
    if (url.includes("/catalog")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(MOCK_CATALOG) });
    }
    if (url.includes("/launch-promotion")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(MOCK_LAUNCH_PROMOTION) });
    }
    return route.continue();
  });
  const cookiePage = await cookieContext.newPage();
  await cookiePage.addInitScript(() => {
    globalThis.__VITE_API_URL__ = `${globalThis.location.origin}/api`;
    localStorage.removeItem("dop_cookie_consent");
    localStorage.removeItem("dop-cookie-consent");
  });
  await cookiePage.goto(baseUrl, { waitUntil: "networkidle" });
  await cookiePage.locator("#dop-cookie-banner").waitFor({ timeout: 8000 });
  const banner = await cookiePage.locator("#dop-cookie-banner").evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { height: rect.height, bottom: rect.bottom, top: rect.top };
  });
  lines.push(`cookie-320x568\tbannerHeightPx=${banner.height}\ttop=${banner.top}\tbottom=${banner.bottom}`);
  if (banner.height < 60 || banner.height > 80) {
    throw new Error(`Banner cookies altura ${banner.height}px fuera de 60–80px (DIN-749)`);
  }
  if (banner.bottom > 568 || banner.top < 0) {
    throw new Error("Banner cookies no visible en primera pantalla 320×568");
  }
  await browser.close();
  lines.push("result\tOK");
} finally {
  process.kill(-preview.pid, "SIGTERM");
}

const report = `${lines.join("\n")}\n`;
await writeFile(outFile, report, "utf8");
console.log(report);
