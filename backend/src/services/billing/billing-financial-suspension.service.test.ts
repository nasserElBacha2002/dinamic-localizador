import assert from "node:assert/strict";
import sql from "mssql";
import { afterEach, describe, it, mock } from "node:test";
import { billingFinancialSuspensionRepository } from "../../repositories/billing/billing-financial-suspension.repository";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";
import {
  billingFinancialSuspensionRuntime,
  billingFinancialSuspensionService,
} from "./billing-financial-suspension.service";

describe("billing financial suspension service", () => {
  afterEach(() => {
    mock.reset();
  });

  it("builds public view inactive when enforcement-effective flag is false", () => {
    const active = {
      id: "11111111-1111-1111-1111-111111111111",
      companyId: "22222222-2222-2222-2222-222222222222",
      suspensionCause: "AUTOMATIC_DELINQUENCY" as const,
      origin: "AUTOMATIC_SYSTEM" as const,
      startedAt: "2030-02-01T00:00:00.000Z",
      resolvedAt: null,
      resolutionCause: null,
      adminActorUserId: null,
      createdAt: "2030-02-01T00:00:00.000Z",
      updatedAt: "2030-02-01T00:00:00.000Z",
      obligations: [],
    };
    assert.deepEqual(
      billingFinancialSuspensionService.buildPublicView(active, { enforcementEffective: false }),
      { active: false, startedAt: null },
    );
  });

  it("payment source skips suspension I/O when enforcement is off or dry-run is on", async () => {
    setupUnitTestEnv();
    const previousEnforcement = process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED;
    mock.method(
      billingFinancialSuspensionRepository,
      "findOpenAutomaticByCompany",
      async () => {
        throw new Error("must not query suspensions from payments when transitions are disabled");
      },
    );
    mock.method(billingFinancialSuspensionRepository, "resolveInTransaction", async () => {
      throw new Error("must not write suspensions from payments when transitions are disabled");
    });
    mock.method(billingFinancialSuspensionRepository, "listHistoryByCompany", async () => {
      throw new Error("must not list suspensions from payments when transitions are disabled");
    });
    mock.method(billingFinancialSuspensionService, "planCompanyReevaluation", async () => {
      throw new Error("must not plan suspension transitions from payments when disabled");
    });

    const tx = {} as sql.Transaction;
    const companyId = "22222222-2222-2222-2222-222222222222";

    try {
      process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED = "false";
      const off = await billingFinancialSuspensionService.reevaluateCompanyInTransaction(tx, {
        companyId,
        source: "payment",
      });
      assert.equal(off, "skipped_enforcement");

      process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED = "true";
      const dryRun = await billingFinancialSuspensionService.reevaluateCompanyInTransaction(tx, {
        companyId,
        source: "payment",
      });
      assert.equal(dryRun, "skipped_enforcement");
    } finally {
      if (previousEnforcement === undefined) {
        delete process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED;
      } else {
        process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED = previousEnforcement;
      }
    }
  });

  it("processBatch returns zero evaluated when worker disabled", async () => {
    const counts = await billingFinancialSuspensionService.processBatch(new Date("2030-01-01T00:00:00.000Z"));
    assert.equal(counts.evaluated, 0);
  });

  it("dry-run evaluates each company once without wrapping the scan", async () => {
    const afterIds: Array<string | null> = [];
    mock.method(billingFinancialSuspensionRuntime, "workerEnabled", () => true);
    mock.method(billingFinancialSuspensionRuntime, "batchSize", () => 10);
    mock.method(
      billingFinancialSuspensionRepository,
      "listCompanyIdsForWorkerBatch",
      async (input: { afterCompanyId: string | null }) => {
        afterIds.push(input.afterCompanyId);
        if (input.afterCompanyId == null) {
          return ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"];
        }
        return [];
      },
    );
    mock.method(
      billingFinancialSuspensionService,
      "planCompanyReevaluation",
      async () => ({ outcome: "unchanged" as const }),
    );

    const counts = await billingFinancialSuspensionService.processBatch(
      new Date("2030-01-01T00:00:00.000Z"),
    );
    assert.equal(counts.evaluated, 2);
    assert.equal(counts.dryRun, 2);
    assert.deepEqual(afterIds, [null]);
  });

  it("buildHistoricalEpisodeView snapshots closed episodes for audit", () => {
    const rows = billingFinancialSuspensionService.buildHistoricalEpisodeView({
      id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      companyId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
      suspensionCause: "AUTOMATIC_DELINQUENCY",
      origin: "AUTOMATIC_SYSTEM",
      startedAt: "2030-01-01T00:00:00.000Z",
      resolvedAt: "2030-02-01T00:00:00.000Z",
      resolutionCause: "AUTOMATIC_DEBT_CLEARED",
      adminActorUserId: null,
      createdAt: "2030-01-01T00:00:00.000Z",
      updatedAt: "2030-02-01T00:00:00.000Z",
      obligations: [
        {
          obligationId: "cccccccc-cccc-cccc-cccc-cccccccccccc",
          snapshotPendingBalance: "10.000000",
          snapshotCurrency: "USD",
          snapshotDueAt: "2030-01-10T00:00:00.000Z",
        },
      ],
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.episodeResolvedAt, "2030-02-01T00:00:00.000Z");
  });
});