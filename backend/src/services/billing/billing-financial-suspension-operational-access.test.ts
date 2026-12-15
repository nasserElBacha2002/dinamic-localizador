import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../../errors/app-error";
import { commercialOperationalAccessService } from "./commercial-operational-access.service";
import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";

const financialSuspendedPolicy = (): CompanyBillingPolicy => ({
  companyId: "22222222-2222-2222-2222-222222222222",
  isExempt: false,
  exemptionReason: null,
  requiresPayment: true,
  enforceSeatLimit: true,
  allowCommercialSuspension: false,
  commercialModality: "STANDARD",
  operationalRestriction: "FINANCIAL_PAYMENT_SUSPENDED",
  trialEndsAt: null,
  trialStartedAt: null,
  financialSuspensionActive: true,
  financialSuspensionStartedAt: "2030-02-01T00:00:00.000Z",
});

describe("commercial operational access — financial suspension", () => {
  it("blocks operational mutations under financial suspension", () => {
    assert.throws(
      () =>
        commercialOperationalAccessService.assertOperationalAllowedForPolicy(
          financialSuspendedPolicy(),
          "NEW_OPERATION",
          "blocked",
        ),
      (error: unknown) =>
        error instanceof AppError && error.code === "COMMERCIAL_FINANCIAL_SUSPENDED_NEW_OPERATION",
    );
  });
});