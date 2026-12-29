/**
 * Compara scrollHeight de la home (preview local) contra main en dist-main/.
 * Modos: sin mock (consent cookie) y con mock /api (barra promo + catálogo).
 */
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const websiteRoot = path.resolve(__dirname, "..");
const outFile = process.env.DIN698_HEIGHT_OUT ?? "/opt/cursor/artifacts/din-698/page-height-compare.txt";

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
      settlementNote: "Transferencia.",
      registrationPath: "https://app.dinamicoperations.com/registro/promocion",
      stages: [
        { stageOrder: 1, stageKind: "TRIAL_NO_COMMITMENT", periodCount: 1, summary: "Mes 1 sin compromiso." },
        { stageOrder: 2, stageKind: "BONIFIED", periodCount: 2, summary: "2 meses bonificados." },
        { stageOrder: 3, stageKind: "PAID_COMMITMENT", periodCount: 12, summary: "12 meses pagos." },
      ],
    },
  },
};

async function measure(distDir, port, { mockApi }) {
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
      const context = await browser.newContext({ viewport: { width, height } });
      if (mockApi) {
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
      const page = await context.newPage();
      await page.addInitScript(({ useMock }) => {
        localStorage.setItem("dop_cookie_consent", "essential");
        if (useMock) {
          globalThis.__VITE_API_URL__ = `${globalThis.location.origin}/api`;
        }
      }, { useMock: mockApi });
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      if (mockApi) {
        await page.getByRole("button", { name: "Aceptar" }).click({ timeout: 2000 }).catch(() => {});
        await page.locator('a[href="#comercial"]').first().waitFor({ timeout: 10000 }).catch(() => {});
      }
      const scrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
      lines.push(`${distDir}\t${mockApi ? "mock" : "plain"}\t${name}\t${scrollHeight}`);
      await context.close();
    }
    await browser.close();
    return lines;
  } finally {
    process.kill(-preview.pid, "SIGTERM");
  }
}

const mainDist = path.join(websiteRoot, "dist-main");
const allLines = [];
let port = 4175;
for (const mockApi of [false, true]) {
  allLines.push(...await measure("dist-main", port++, { mockApi }));
  allLines.push(...await measure("dist", port++, { mockApi }));
}

const report = `# mode: plain=sin /api, mock=barra+catálogo\n${allLines.join("\n")}\n`;
await writeFile(outFile, report, "utf8");
console.log(report);
