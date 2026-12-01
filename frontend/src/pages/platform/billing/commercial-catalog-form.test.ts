import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SQL_INT_MAX,
  assertEffectiveRangeIssue,
  coerceMantineInteger,
  commercialInstantSchemaIssue,
  describePlanCommercialChanges,
  editPlanRequiresCommercialConfirmation,
  editTierRequiresCapacityConfirmation,
  localCommercialDateTimeSchemaIssue,
  validateBenefitPercent,
  validateCreatePlanForm,
  validateMonetaryAmount,
  validatePublishPriceForm,
  validateSeatMax,
  validateSortOrder,
} from "./commercial-catalog-form";

describe("commercial catalog form validation", () => {
  it("rejects amounts that are not decimal strings", () => {
    assert.equal(validateMonetaryAmount("12.34.56"), "Monto inválido.");
    assert.equal(validateMonetaryAmount("350.000000"), null);
    assert.equal(validateMonetaryAmount("1000000000000.5"), "Monto inválido.");
  });

  it("caps benefit percent at 100", () => {
    assert.equal(validateBenefitPercent("10"), null);
    assert.equal(validateBenefitPercent("100"), null);
    assert.equal(validateBenefitPercent("100.0001"), "El porcentaje no puede superar 100.");
    assert.equal(validateBenefitPercent("150"), "El porcentaje no puede superar 100.");
  });

  it("requires timezone on commercial instants", () => {
    assert.match(commercialInstantSchemaIssue("2027-01-01T00:00:00") ?? "", /zona horaria/i);
    assert.equal(commercialInstantSchemaIssue("2027-01-01T00:00:00.000Z"), null);
  });

  it("rejects nonexistent calendar dates", () => {
    assert.equal(commercialInstantSchemaIssue("2027-02-30T00:00:00.000Z"), "Fecha comercial inválida.");
  });

  it("rejects local datetimes that would normalize silently", () => {
    assert.equal(localCommercialDateTimeSchemaIssue("2027-01-01T25:00"), "Fecha comercial inválida.");
  });

  it("does not coerce empty mantine integer input", () => {
    assert.equal(coerceMantineInteger(""), null);
    assert.equal(coerceMantineInteger(0), 0);
  });

  it("rejects inverted effective ranges", () => {
    const issue = assertEffectiveRangeIssue(
      "2027-06-01T00:00:00.000Z",
      "2027-05-01T00:00:00.000Z",
    );
    assert.match(issue ?? "", /posterior/i);
  });

  it("validates publish price payload with local datetimes", () => {
    const errors = validatePublishPriceForm({
      amount: "not-a-number",
      currency: "USD",
      billingPeriod: "MONTHLY",
      priceKind: "REGULAR",
      effectiveFromLocal: "2027-01-01T00:00",
      effectiveToLocal: "",
    });
    assert.ok(errors.amount);
    assert.equal(localCommercialDateTimeSchemaIssue("2027-01-01T00:00"), null);
  });

  it("requires confirmation when plan availability changes", () => {
    const initial = {
      displayName: "Plan A",
      description: "",
      sortOrder: 0,
      isActive: true,
      isPublicForNewSubscription: true,
    };
    const next = { ...initial, isPublicForNewSubscription: false };
    assert.equal(editPlanRequiresCommercialConfirmation(initial, next), true);
    assert.equal(
      editPlanRequiresCommercialConfirmation(initial, { ...initial, displayName: "Plan B" }),
      false,
    );
  });

  it("lists plan commercial changes for confirmation copy", () => {
    const initial = {
      displayName: "Plan A",
      description: "",
      sortOrder: 0,
      isActive: true,
      isPublicForNewSubscription: true,
    };
    const changes = describePlanCommercialChanges(initial, {
      ...initial,
      isActive: false,
    });
    assert.equal(changes.length, 1);
    assert.equal(changes[0]?.before, "Sí");
    assert.equal(changes[0]?.after, "No");
  });

  it("requires confirmation when tier capacity changes", () => {
    const initial = {
      seatMin: 1,
      seatMax: 10,
      unlimitedSeatMax: false,
      isActive: true,
    };
    assert.equal(
      editTierRequiresCapacityConfirmation(initial, {
        ...initial,
        unlimitedSeatMax: true,
        seatMax: null,
      }),
      true,
    );
  });

  it("allows unlimited seat max when flagged", () => {
    assert.equal(validateSeatMax(null, 5, true), null);
    assert.match(validateSeatMax(null, 5, false) ?? "", /ilimitada/i);
  });

  it("validates SQL integer bounds for order and seats", () => {
    assert.equal(validateSortOrder(SQL_INT_MAX), null);
    assert.equal(validateSortOrder(SQL_INT_MAX + 1), "Orden inválido.");
    assert.equal(validateSortOrder(undefined), "Orden inválido.");
    assert.equal(validateSortOrder(null), "Orden inválido.");
  });

  it("validates create plan required fields", () => {
    const errors = validateCreatePlanForm({
      planCode: "",
      displayName: "",
      description: "",
      marketingBadge: "",
      marketingDrive: "",
      marketingDescription: "",
      marketingFeaturesMultiline: "",
      planKind: "STANDARD",
      sortOrder: 0,
      isActive: true,
    });
    assert.ok(errors.planCode);
    assert.ok(errors.displayName);
  });
});