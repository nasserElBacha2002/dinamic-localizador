import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "./billing-commercial-promotion-argentina-2027.fixture";
import { billingCommercialPromotionRepository } from "../../repositories/billing/billing-commercial-promotion.repository";
import { publicCommercialPromotionService } from "./public-commercial-promotion.service";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";

setupUnitTestEnv();

describe("publicCommercialPromotionService", () => {
  afterEach(() => {
    mock.reset();
  });

  it("returns unavailable when no public promotion matches", async () => {
    mock.method(billingCommercialPromotionRepository, "listPublicWebsiteEligible", async () => []);
    const result = await publicCommercialPromotionService.getLaunchPromotion({
      promotionCode: ARGENTINA_LAUNCH_2027_FIXTURE.promotionCode,
      referenceNow: new Date("2027-02-01T12:00:00.000Z"),
    });
    assert.equal(result.available, false);
    assert.equal(result.promotion, null);
  });

  it("returns sanitized public view when promotion is eligible", async () => {
    const promotionId = "11111111-1111-1111-1111-111111111111";
    mock.method(billingCommercialPromotionRepository, "listPublicWebsiteEligible", async () => [
      {
        id: promotionId,
        promotionCode: ARGENTINA_LAUNCH_2027_FIXTURE.promotionCode,
        displayName: ARGENTINA_LAUNCH_2027_FIXTURE.displayName,
        description: null,
        status: "ACTIVE",
        adhesionOpensAt: "2027-01-01T00:00:00.000Z",
        adhesionClosesAt: null,
        billingPlanId: "22222222-2222-2222-2222-222222222222",
        referenceCurrency: "USD",
        referenceMonthlyAmount: "300.000000",
        termsVersion: "AR-2027-v1",
        cancellationPolicyJson: JSON.stringify({ kind: "NONE" }),
        publicWebsiteEnabled: true,
        createdByUserId: "33333333-3333-3333-3333-333333333333",
        createdAt: "2027-01-01T00:00:00.000Z",
        updatedAt: "2027-01-01T00:00:00.000Z",
      },
    ]);
    mock.method(billingCommercialPromotionRepository, "listStages", async () => ARGENTINA_LAUNCH_2027_FIXTURE.stages);
    const result = await publicCommercialPromotionService.getLaunchPromotion({
      referenceNow: new Date("2027-02-01T12:00:00.000Z"),
    });
    assert.equal(result.available, true);
    assert.ok(result.promotion);
    assert.equal(result.promotion?.stages.length, 3);
    assert.equal(result.promotion?.registrationEligible, true);
    assert.match(result.promotion?.registrationPath ?? "", /promotionCode=ARGENTINA_LAUNCH_2027/);
    assert.match(
      result.promotion?.settlementNote ?? "",
      /Precio de referencia en USD.*FX del producto/,
    );
    const paidStage = result.promotion?.stages.find((stage) => stage.stageKind === "PAID_COMMITMENT");
    assert.match(paidStage?.summary ?? "", /cotización FX vigente/);
  });

  it("returns ARS copy without FX references when reference currency is ARS", async () => {
    const promotionId = "11111111-1111-1111-1111-111111111111";
    mock.method(billingCommercialPromotionRepository, "listPublicWebsiteEligible", async () => [
      {
        id: promotionId,
        promotionCode: ARGENTINA_LAUNCH_2027_FIXTURE.promotionCode,
        displayName: ARGENTINA_LAUNCH_2027_FIXTURE.displayName,
        description: null,
        status: "ACTIVE",
        adhesionOpensAt: "2027-01-01T00:00:00.000Z",
        adhesionClosesAt: null,
        billingPlanId: "22222222-2222-2222-2222-222222222222",
        referenceCurrency: "ARS",
        referenceMonthlyAmount: "500000",
        termsVersion: "AR-2027-v2",
        cancellationPolicyJson: JSON.stringify({ kind: "NONE" }),
        publicWebsiteEnabled: true,
        createdByUserId: "33333333-3333-3333-3333-333333333333",
        createdAt: "2027-01-01T00:00:00.000Z",
        updatedAt: "2027-01-01T00:00:00.000Z",
      },
    ]);
    mock.method(billingCommercialPromotionRepository, "listStages", async () => ARGENTINA_LAUNCH_2027_FIXTURE.stages);
    const result = await publicCommercialPromotionService.getLaunchPromotion({
      referenceNow: new Date("2027-02-01T12:00:00.000Z"),
    });
    assert.equal(result.available, true);
    assert.ok(result.promotion);
    assert.equal(
      result.promotion?.settlementNote,
      "Pago de un importe fijo en pesos argentinos por transferencia bancaria.",
    );
    const paidStage = result.promotion?.stages.find((stage) => stage.stageKind === "PAID_COMMITMENT");
    assert.equal(
      paidStage?.summary,
      "12 meses pagos con compromiso; pago en pesos argentinos por transferencia bancaria.",
    );
    assert.doesNotMatch(result.promotion?.settlementNote ?? "", /FX|cotización/i);
    assert.doesNotMatch(paidStage?.summary ?? "", /FX|cotización/i);
  });
});