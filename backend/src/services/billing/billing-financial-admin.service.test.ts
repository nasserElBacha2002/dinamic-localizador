import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import { AppError } from "../../errors/app-error";
import { billingFinancialObligationRepository } from "../../repositories/billing/billing-financial-obligation.repository";
import { billingFinancialTransferMovementRepository } from "../../repositories/billing/billing-financial-transfer-movement.repository";
import { companyRepository } from "../../repositories/companies/company.repository";
import { billingFinancialAdminService } from "./billing-financial-admin.service";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";

setupUnitTestEnv();

const COMPANY_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const COMPANY_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OBLIGATION_A = "11111111-1111-4111-8111-111111111111";
const OBLIGATION_B = "22222222-2222-4222-8222-222222222222";

const baseObligation = (
  id: string,
  companyId: string,
  currency: string,
  dueAt: string,
) => ({
  id,
  companyId,
  billingSubscriptionId: "00000000-0000-4000-8000-000000000099",
  billingSubscriptionTermId: "00000000-0000-4000-8000-000000000098",
  contractPeriodStart: "2027-01-01T00:00:00.000Z",
  contractPeriodEnd: "2027-02-01T00:00:00.000Z",
  snapshotAgreedAmount: "100.000000",
  snapshotCurrency: currency,
  settlementAgreedAmount: "100.000000",
  settlementCurrency: currency,
  fxQuoteId: null,
  fxQuoteRate: null,
  fxQuoteSource: null,
  fxQuoteEffectiveAt: null,
  fxRoundingPolicy: null,
  dueAt,
  createdByUserId: null,
  createdAt: "2027-01-01T00:00:00.000Z",
  companyName: companyId === COMPANY_A ? "Empresa A" : "Empresa B",
});

describe("billing financial admin service", () => {
  beforeEach(() => {
    mock.reset();
  });

  const mockObligationPages = (
    rows: Array<ReturnType<typeof baseObligation>>,
  ) => {
    mock.method(
      billingFinancialObligationRepository,
      "listForAdminFiltersPaged",
      async (input: { limit: number; offset: number }) => ({
        rows: rows.slice(input.offset, input.offset + input.limit),
        total: rows.length,
      }),
    );
  };

  it("filters obligations by status over the full result set before pagination", async () => {
    mockObligationPages([
      baseObligation(OBLIGATION_A, COMPANY_A, "USD", "2027-01-10T00:00:00.000Z"),
      baseObligation(OBLIGATION_B, COMPANY_B, "USD", "2027-01-20T00:00:00.000Z"),
    ]);
    mock.method(
      billingFinancialTransferMovementRepository,
      "listByCompanyAndObligationIds",
      async (companyId: string) => {
        if (companyId === COMPANY_A) {
          return [
            {
              id: "p1",
              companyId: COMPANY_A,
              billingFinancialObligationId: OBLIGATION_A,
              movementKind: "PAYMENT",
              amount: "100.000000",
              currency: "USD",
              effectiveAt: "2027-01-05T00:00:00.000Z",
              bankTransferReference: null,
              notes: null,
              idempotencyKey: "k1",
              reversedMovementId: null,
              reversalReason: null,
              recordedByUserId: "00000000-0000-4000-8000-000000000001",
              createdAt: "2027-01-05T00:00:00.000Z",
            },
          ];
        }
        return [];
      },
    );

    const result = await billingFinancialAdminService.listFinancialObligations({
      status: "PENDING",
      referenceNow: "2027-01-15T00:00:00.000Z",
      limit: 10,
      offset: 0,
    });

    assert.equal(result.total, 1);
    assert.equal(result.items[0]?.obligation.id, OBLIGATION_B);
    assert.equal(result.items[0]?.status, "PENDING");
  });

  it("rejects invalid due date range", async () => {
    await assert.rejects(
      () =>
        billingFinancialAdminService.listFinancialObligations({
          dueAtFrom: "2027-02-01T00:00:00.000Z",
          dueAtTo: "2027-01-01T00:00:00.000Z",
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_INVALID_DUE_RANGE",
    );
  });

  it("returns company not found for summary when company is missing", async () => {
    mock.method(companyRepository, "findById", async () => null);
    await assert.rejects(
      () => billingFinancialAdminService.getCompanyFinancialSummary({ companyId: COMPANY_A }),
      (error: unknown) => error instanceof AppError && error.code === "COMPANY_NOT_FOUND",
    );
  });

  it("loads movements only for the current page when status filter is absent", async () => {
    const rows = [
      baseObligation(OBLIGATION_A, COMPANY_A, "USD", "2027-01-10T00:00:00.000Z"),
      baseObligation(OBLIGATION_B, COMPANY_B, "USD", "2027-01-20T00:00:00.000Z"),
      baseObligation("33333333-3333-4333-8333-333333333333", COMPANY_A, "USD", "2027-01-30T00:00:00.000Z"),
    ];
    mockObligationPages(rows);
    const calls: Array<{ companyId: string; obligationIds: string[] }> = [];
    mock.method(
      billingFinancialTransferMovementRepository,
      "listByCompanyAndObligationIds",
      async (companyId: string, obligationIds: string[]) => {
        calls.push({ companyId, obligationIds: [...obligationIds] });
        return [];
      },
    );

    await billingFinancialAdminService.listFinancialObligations({
      limit: 1,
      offset: 1,
      referenceNow: "2027-01-15T00:00:00.000Z",
    });

    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0]?.obligationIds, [OBLIGATION_B]);
  });

  it("loads movements only for listed obligations per company", async () => {
    mockObligationPages([
      baseObligation(OBLIGATION_A, COMPANY_A, "USD", "2027-01-10T00:00:00.000Z"),
      baseObligation(OBLIGATION_B, COMPANY_B, "USD", "2027-01-20T00:00:00.000Z"),
    ]);
    const calls: Array<{ companyId: string; obligationIds: string[] }> = [];
    mock.method(
      billingFinancialTransferMovementRepository,
      "listByCompanyAndObligationIds",
      async (companyId: string, obligationIds: string[]) => {
        calls.push({ companyId, obligationIds: [...obligationIds] });
        return [];
      },
    );

    await billingFinancialAdminService.listFinancialObligations({ limit: 50, offset: 0 });

    assert.equal(calls.length, 2);
    calls.sort((a, b) => a.companyId.localeCompare(b.companyId));
    assert.deepEqual(calls[0]?.obligationIds, [OBLIGATION_A]);
    assert.deepEqual(calls[1]?.obligationIds, [OBLIGATION_B]);
  });

});