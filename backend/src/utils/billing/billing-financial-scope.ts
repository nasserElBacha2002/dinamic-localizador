import type sql from "mssql";
import { AppError } from "../../errors/app-error";
import { billingFinancialObligationRepository } from "../../repositories/billing/billing-financial-obligation.repository";
import { billingFinancialTransferMovementRepository } from "../../repositories/billing/billing-financial-transfer-movement.repository";
import type { BillingFinancialObligation } from "../../types/billing-financial-obligation";
import type { BillingFinancialTransferMovement } from "../../types/billing-financial-transfer-movement";
import {
  acquireTransactionAppLock,
  billingSubscriptionCompanyLockResource,
} from "../sql-app-lock";

export type ObligationFinancialScope = {
  obligation: BillingFinancialObligation;
  movements: BillingFinancialTransferMovement[];
};

export const acquireCompanyFinancialLock = async (
  transaction: sql.Transaction,
  companyId: string,
  timeoutError: AppError,
): Promise<void> => {
  await acquireTransactionAppLock(transaction, {
    resource: billingSubscriptionCompanyLockResource(companyId),
    timeoutError,
  });
};

const lockObligationRowsInTransaction = async (
  transaction: sql.Transaction,
  companyId: string,
  obligationId: string,
): Promise<ObligationFinancialScope> => {
  const obligation = await billingFinancialObligationRepository.findByIdForCompanyForUpdate(
    transaction,
    companyId,
    obligationId,
  );
  if (!obligation) {
    throw new AppError(
      404,
      "BILLING_FINANCIAL_OBLIGATION_NOT_FOUND",
      "Obligación financiera no encontrada.",
    );
  }

  const movements = await billingFinancialTransferMovementRepository.listByObligationForUpdate(
    transaction,
    companyId,
    obligationId,
  );

  return { obligation, movements };
};

/**
 * V1 company-wide app lock (shared with subscription/obligation generation), then:
 * obligation row (UPDLOCK, HOLDLOCK) → movement rows for that obligation (UPDLOCK, HOLDLOCK).
 */
export const withObligationFinancialScope = async <T>(
  transaction: sql.Transaction,
  input: {
    companyId: string;
    billingFinancialObligationId: string;
    lockTimeoutError: AppError;
  },
  run: (scope: ObligationFinancialScope) => Promise<T>,
): Promise<T> => {
  await acquireCompanyFinancialLock(transaction, input.companyId, input.lockTimeoutError);
  const scope = await lockObligationRowsInTransaction(
    transaction,
    input.companyId,
    input.billingFinancialObligationId,
  );
  return run(scope);
};

export const lockCompanyFinancialScopesInOrder = async (
  transaction: sql.Transaction,
  companyId: string,
  lockTimeoutError: AppError,
): Promise<Map<string, ObligationFinancialScope>> => {
  await acquireCompanyFinancialLock(transaction, companyId, lockTimeoutError);
  const obligationIds =
    await billingFinancialObligationRepository.listObligationIdsByCompanySortedInTransaction(
      transaction,
      companyId,
    );
  const scopes = new Map<string, ObligationFinancialScope>();

  for (const obligationId of obligationIds) {
    const scope = await lockObligationRowsInTransaction(transaction, companyId, obligationId);
    scopes.set(obligationId.toUpperCase(), scope);
  }

  return scopes;
};