import type sql from "mssql";
import { AppError } from "../../errors/app-error";
import { acquireCompanyFinancialLock } from "./billing-financial-scope";
import {
  acquireTransactionAppLock,
  billingCommercialPromotionCompanyLockResource,
  billingCommercialPromotionLockResource,
} from "../sql-app-lock";

/**
 * Canonical lock order for billing + commercial promotion mutations (deadlock-safe).
 * 1. Company financial (subscriptions / obligations)
 * 2. Company promotion scope
 * 3. Promotion catalog row (when mutating a specific promotion)
 */
export const billingCommercialMutationLocksRuntime = {
  async acquire(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      promotionId?: string | null;
      timeoutError: AppError;
    },
  ): Promise<void> {
    await acquireCompanyFinancialLock(transaction, input.companyId, input.timeoutError);
    await acquireTransactionAppLock(transaction, {
      resource: billingCommercialPromotionCompanyLockResource(input.companyId),
      timeoutError: input.timeoutError,
    });
    const promotionId = input.promotionId?.trim();
    if (promotionId) {
      await acquireTransactionAppLock(transaction, {
        resource: billingCommercialPromotionLockResource(promotionId),
        timeoutError: input.timeoutError,
      });
    }
  },
};

export const acquireCompanyBillingAndPromotionLocks = async (
  transaction: sql.Transaction,
  input: {
    companyId: string;
    promotionId?: string | null;
    timeoutError: AppError;
  },
): Promise<void> => billingCommercialMutationLocksRuntime.acquire(transaction, input);