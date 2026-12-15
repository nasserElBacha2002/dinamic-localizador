/**
 * DIN-634 Fase 5 — suspension repository (ephemeral SQL only).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import sql from "mssql";
import { getPool } from "../../database/connection";
import { isDatabaseIntegrationEnabled } from "../../test-helpers/integration-test";
import {
  activateEphemeralBillingExemptionDatabase,
  createEphemeralBillingExemptionDatabase,
  destroyEphemeralBillingExemptionDatabase,
  type EphemeralBillingExemptionHandle,
} from "../../test-helpers/ephemeral-billing-exemption-database";
import { billingFinancialSuspensionRepository } from "./billing-financial-suspension.repository";

const ephemeralEnabled =
  isDatabaseIntegrationEnabled() && process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

describeEphemeral("billing financial suspension repository", () => {
  let handle: EphemeralBillingExemptionHandle;

  before(async () => {
    handle = await createEphemeralBillingExemptionDatabase();
    await activateEphemeralBillingExemptionDatabase(handle);
  });

  after(async () => {
    await destroyEphemeralBillingExemptionDatabase(handle);
  });

  it("inserts, finds open and resolves an automatic suspension", async () => {
    const companyId = randomUUID();
    const pool = getPool();
    await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        INSERT INTO dbo.companies (id, name, default_timezone, status)
        VALUES (@companyId, N'Suspension repo', N'America/Argentina/Buenos_Aires', N'ACTIVE');
      `);

    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const inserted = await billingFinancialSuspensionRepository.insertSuspensionInTransaction(
        transaction,
        {
          companyId,
          suspensionCause: "AUTOMATIC_DELINQUENCY",
          origin: "AUTOMATIC_SYSTEM",
          startedAt: new Date("2030-02-01T00:00:00.000Z"),
        },
      );
      const open =
        await billingFinancialSuspensionRepository.findOpenAutomaticByCompanyInTransaction(
          transaction,
          companyId,
        );
      assert.equal(open?.id, inserted.id);
      await billingFinancialSuspensionRepository.resolveInTransaction(transaction, {
        suspensionId: inserted.id,
        companyId,
        resolvedAt: new Date("2030-02-02T00:00:00.000Z"),
        resolutionCause: "AUTOMATIC_DEBT_CLEARED",
      });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }

    const history = await billingFinancialSuspensionRepository.listHistoryByCompany(companyId);
    assert.equal(history.length, 1);
    assert.ok(history[0].resolvedAt);
  });
});