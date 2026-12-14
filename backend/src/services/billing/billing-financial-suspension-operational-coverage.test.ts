import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it, mock } from "node:test";
import { AppError } from "../../errors/app-error";
import { commercialOperationalAccessService } from "./commercial-operational-access.service";
import { commercialOperationalWriteGuard } from "../../middleware/commercial-operational-write-guard";
import { billingPolicyService } from "./billing-policy.service";
import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";
import type { NextFunction, Request, Response } from "express";

const suspendedPolicy = (): CompanyBillingPolicy => ({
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
  financialSuspensionStartedAt: "2030-01-01T00:00:00.000Z",
});

const guardNextError = async (req: Request): Promise<AppError> =>
  new Promise((resolve, reject) => {
  void commercialOperationalWriteGuard(req, {} as Response, ((error?: unknown) => {
      if (error instanceof AppError) {
        resolve(error);
        return;
      }
      if (error) {
        reject(error);
        return;
      }
      reject(new Error("Expected guard to reject"));
    }) as NextFunction);
  });

describe("DIN-634 operational coverage — authorization", () => {
  let policyMock: ReturnType<typeof mock.method> | null = null;

  afterEach(() => {
    policyMock?.mock.restore();
    policyMock = null;
  });

  it("blocks imports and new attendance under financial suspension", async () => {
    policyMock = mock.method(billingPolicyService, "getCompanyBillingPolicy", async () =>
      suspendedPolicy(),
    );

    await assert.rejects(
      () => commercialOperationalAccessService.assertCanRunImport(suspendedPolicy().companyId),
      (error: unknown) =>
        error instanceof AppError && error.code === "COMMERCIAL_FINANCIAL_SUSPENDED_IMPORT",
    );

    await assert.rejects(
      () => commercialOperationalAccessService.assertCanStartAttendance(suspendedPolicy().companyId),
      (error: unknown) =>
        error instanceof AppError &&
        error.code === "COMMERCIAL_FINANCIAL_SUSPENDED_NEW_ATTENDANCE",
    );
  });

  it("allows checkout when arrival predates suspension", async () => {
    policyMock = mock.method(billingPolicyService, "getCompanyBillingPolicy", async () =>
      suspendedPolicy(),
    );
    await assert.doesNotReject(() =>
      commercialOperationalAccessService.assertCanCompleteAttendance(suspendedPolicy().companyId, {
        receivedAt: "2029-12-31T10:00:00.000Z",
      }),
    );
  });

  it("rejects checkout when arrival is after suspension start", async () => {
    policyMock = mock.method(billingPolicyService, "getCompanyBillingPolicy", async () =>
      suspendedPolicy(),
    );
    await assert.rejects(
      () =>
        commercialOperationalAccessService.assertCanCompleteAttendance(suspendedPolicy().companyId, {
          receivedAt: "2030-02-01T10:00:00.000Z",
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "COMMERCIAL_FINANCIAL_SUSPENDED_CHECKOUT",
    );
  });

  it("rejects WhatsApp exit-without-arrival as a new attendance under financial suspension", async () => {
    policyMock = mock.method(billingPolicyService, "getCompanyBillingPolicy", async () =>
      suspendedPolicy(),
    );
    await assert.rejects(
      () => commercialOperationalAccessService.assertCanCompleteAttendance(suspendedPolicy().companyId, null),
      (error: unknown) =>
        error instanceof AppError &&
        error.code === "COMMERCIAL_FINANCIAL_SUSPENDED_NEW_ATTENDANCE",
    );
  });

  it("write guard passes checkout POST and blocks other mutations", async () => {
    policyMock = mock.method(billingPolicyService, "getCompanyBillingPolicy", async () =>
      suspendedPolicy(),
    );

    let nextCount = 0;
    await commercialOperationalWriteGuard(
      {
        method: "POST",
        path: "/attendance/manual",
        companyId: suspendedPolicy().companyId,
        body: { kind: "CHECK_OUT" },
      } as Request,
      {} as Response,
      () => {
        nextCount += 1;
      },
    );
    assert.equal(nextCount, 1);

    const error = await guardNextError({
      method: "POST",
      path: "/operations",
      companyId: suspendedPolicy().companyId,
      body: {},
    } as Request);
    assert.equal(error.code, "COMMERCIAL_FINANCIAL_SUSPENDED_MUTATION");
  });

  it("WhatsApp checkout command requires commercial complete-attendance asserts", () => {
    const source = readFileSync(
      join(process.cwd(), "src/services/workdays/employee-workday-checkout.command.ts"),
      "utf8",
    );
    assert.match(source, /assertCanCompleteAttendance/);
    assert.match(
      source,
      /async registerExitWithoutArrival\([\s\S]*?assertCanCompleteAttendance\(input\.companyId, null\)/,
    );
  });

  it("WhatsApp absence edits and internal sync jobs require commercial mutation asserts", () => {
    const absenceSource = readFileSync(
      join(process.cwd(), "src/services/absence/absence-request.service.ts"),
      "utf8",
    );
    assert.match(
      absenceSource,
      /async updateFromWhatsapp\([\s\S]*?assertCanMutateAbsenceRequests\(companyId\)/,
    );

    const jobSource = readFileSync(
      join(process.cwd(), "src/services/absence/absence-operational-reconciliation.service.ts"),
      "utf8",
    );
    assert.match(
      jobSource,
      /async executeClaimedJob\([\s\S]*?assertCanMutateAbsenceRequests\(job\.companyId\)/,
    );

    const transferSource = readFileSync(
      join(process.cwd(), "src/services/billing/billing-financial-transfer.service.ts"),
      "utf8",
    );
    assert.match(transferSource, /shouldPersistFinancialSuspensionChanges\(\)/);
  });
});