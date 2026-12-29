import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { buildPromotionBarCompactLabel } from "../content/promotion-bar-copy";

const websiteRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const distIndex = join(websiteRoot, "dist/index.html");

const fixturePromotion = {
  promotionCode: "ARGENTINA_LAUNCH_2027",
  displayName: "Lanzamiento Argentina 2027",
  description: null,
  referenceCurrency: "USD",
  referenceMonthlyAmount: "300",
  settlementNote: "x",
  stages: [
    { stageOrder: 1, stageKind: "BONIFIED", periodCount: 3, contractualCommitment: false, summary: "3 meses" },
  ],
  billingPlanId: "launch",
  registrationEligible: true,
  registrationPath: "/registro",
};

describe("DIN-698 promotion bar layout", () => {
  it("expone etiqueta compacta esperada para viewport móvil", () => {
    assert.equal(buildPromotionBarCompactLabel(fixturePromotion), "Lanzamiento 2027 · 3 meses gratis");
  });

  it("ejecuta gate Playwright cuando DIN698_PROMO_BAR_GATE=1", async (t) => {
    if (process.env.DIN698_PROMO_BAR_GATE !== "1") {
      t.skip(
        "Definir DIN698_PROMO_BAR_GATE=1 tras npm run build (scripts/din-698-promotion-bar-layout-gate.mjs).",
      );
      return;
    }
    if (!existsSync(distIndex)) {
      throw new Error("dist/ requerido: npm run build antes del gate DIN-698 promotion bar.");
    }
    const { execSync } = await import("node:child_process");
    execSync("node scripts/din-698-promotion-bar-layout-gate.mjs", {
      cwd: websiteRoot,
      stdio: "inherit",
      env: { ...process.env },
    });
  });
});
