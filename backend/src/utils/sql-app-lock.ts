import sql from "mssql";
import { AppError } from "../errors/app-error";

/**
 * Transaction-owned SQL Server application lock (sp_getapplock).
 * Released automatically on COMMIT/ROLLBACK when LockOwner = Transaction.
 *
 * Return codes (Microsoft docs):
 *   0  = lock granted synchronously
 *   1  = lock granted after waiting
 *  -1  = timeout
 *  -2  = canceled
 *  -3  = deadlock victim
 *  other negatives = error
 */
export const APP_LOCK_SQL = `
      DECLARE @result INT;
      EXEC @result = sp_getapplock
        @Resource = @resource,
        @LockMode = N'Exclusive',
        @LockOwner = N'Transaction',
        @LockTimeout = @lockTimeout;
      SELECT @result AS lockResult;
    `;

export type SqlAppLockRequest = {
  input: (name: string, type: unknown, value: unknown) => SqlAppLockRequest;
  query: (q: string) => Promise<{ recordset: Array<{ lockResult?: number }> }>;
};

/**
 * Maps sp_getapplock return codes to AppError. Success codes (>= 0) are no-ops.
 */
export const interpretAppLockResult = (
  lockResult: number,
  timeoutError?: AppError,
): void => {
  if (lockResult >= 0) {
    return;
  }

  if (lockResult === -1) {
    throw (
      timeoutError ??
      new AppError(
        409,
        "APP_LOCK_TIMEOUT",
        "No se pudo adquirir el bloqueo. Reintentá.",
      )
    );
  }

  if (lockResult === -2) {
    throw new AppError(
      409,
      "APP_LOCK_CANCELLED",
      "El bloqueo de aplicación fue cancelado. Reintentá.",
    );
  }

  if (lockResult === -3) {
    throw new AppError(
      409,
      "APP_LOCK_DEADLOCK",
      "Conflicto de bloqueo (deadlock). Reintentá.",
    );
  }

  throw new AppError(
    500,
    "APP_LOCK_ERROR",
    "Error al adquirir el bloqueo de aplicación.",
  );
};

export const acquireTransactionAppLockWithRequest = async (
  request: SqlAppLockRequest,
  input: {
    resource: string;
    lockTimeoutMs?: number;
    timeoutError?: AppError;
  },
): Promise<void> => {
  const lockTimeoutMs = input.lockTimeoutMs ?? 15000;
  const result = await request
    .input("resource", sql.NVarChar(255), input.resource)
    .input("lockTimeout", sql.Int, lockTimeoutMs)
    .query(APP_LOCK_SQL);

  const lockResult = Number(result.recordset[0]?.lockResult ?? -999);
  interpretAppLockResult(lockResult, input.timeoutError);
};

export const acquireTransactionAppLock = async (
  transaction: sql.Transaction,
  input: {
    resource: string;
    lockTimeoutMs?: number;
    timeoutError?: AppError;
  },
): Promise<void> => {
  await acquireTransactionAppLockWithRequest(new sql.Request(transaction), input);
};

export const absenceEmployeeLockResource = (companyId: string, employeeId: string): string =>
  `absence:${companyId}:${employeeId}`.toLowerCase();

/** Serializes create/update of active overlapping ranges for one operation shift code. */
export const operationShiftCodeLockResource = (
  companyId: string,
  operationId: string,
  code: string,
): string => `op-shift:${companyId}:${operationId}:${code}`.toLowerCase();

/** Serializes version effective-range writes for one operation shift identity. */
export const operationShiftVersionLockResource = (
  companyId: string,
  operationShiftId: string,
): string => `op-shift-ver:${companyId}:${operationShiftId}`.toLowerCase();

/** Serializes exception upsert + workday reconcile for one shift+date. */
export const operationShiftExceptionLockResource = (
  companyId: string,
  operationId: string,
  operationShiftId: string,
  workDate: string,
): string =>
  `op-shift-ex:${companyId}:${operationId}:${operationShiftId}:${workDate}`.toLowerCase();

/** Serializes charge-holder period writes for one user on one operation. */
export const operationChargeAssignmentLockResource = (
  companyId: string,
  operationId: string,
  userId: string,
): string => `op-charge:${companyId}:${operationId}:${userId}`.toLowerCase();

/** Serializes user ↔ employee link create/replace for one user in a company. */
export const publicCompanyRegistrationLockResource = (idempotencyKey: string): string =>
  `public-reg:${idempotencyKey.trim().toLowerCase()}`;

export const publicTrialRegistrationTaxLockResource = (taxIdNormalized: string): string =>
  `public-trial-tax:${taxIdNormalized.trim()}`;

export const companyUserEmployeeLinkLockResource = (
  companyId: string,
  userId: string,
): string => `user-employee-link:${companyId}:${userId}`.toLowerCase();

/** Serializes tier seat-range writes for one commercial plan. */
export const billingPlanTierLockResource = (billingPlanId: string): string =>
  `billing-tier:${billingPlanId}`.toLowerCase();

/** Serializes versioned price writes for one tier applicability key (includes price_kind). */
export const billingPlanPriceLockResource = (
  billingPlanTierId: string,
  currency: string,
  billingPeriod: string,
  priceKind: string,
): string =>
  `billing-price:${billingPlanTierId}:${currency}:${billingPeriod}:${priceKind}`.toLowerCase();

/** Serializes subscription and term writes for one company. */
export const billingSubscriptionCompanyLockResource = (companyId: string): string =>
  `billing-subscription:${companyId}`.toLowerCase();

/** Serializes payments and reversals for one financial obligation. */
export const billingFinancialObligationLockResource = (
  companyId: string,
  obligationId: string,
): string => `billing-financial-obligation:${companyId}:${obligationId}`.toLowerCase();

/** Serializes commercial seat quota admission for one company (DIN-463). */
export const commercialSeatCompanyLockResource = (companyId: string): string =>
  `commercial-seat:${companyId}`.toLowerCase();

/** Serializes SERVICE month rank + repricing for one sender billing key and calendar month. */
export const whatsappServiceMonthLockResource = (
  senderBillingKey: string,
  monthStartUtcIso: string,
): string => `wmcl-service-month:${senderBillingKey}:${monthStartUtcIso}`.toLowerCase();

/** Serializes WhatsApp quick-reply and web manual coverage for one absent workday vacancy. */
export const replacementVacancyLockResource = (
  companyId: string,
  employeeWorkdayId: string,
): string => `replacement-vacancy:${companyId}:${employeeWorkdayId}`.toLowerCase();

/** Serializes replacement selection for one candidate employee in a company. */
export const replacementCandidateLockResource = (
  companyId: string,
  employeeId: string,
): string => `replacement-candidate:${companyId}:${employeeId}`.toLowerCase();

/** Serializes promotion publish, pause, and draft edits for one promotion. */
export const billingCommercialPromotionLockResource = (promotionId: string): string =>
  `billing-commercial-promotion:${promotionId}`.toLowerCase();

/** Serializes promotion creation for one code. */
export const billingCommercialPromotionCodeLockResource = (promotionCode: string): string =>
  `billing-commercial-promotion-code:${promotionCode}`.toLowerCase();

/**
 * Serializes adhesions of one company.
 * Acquire billingCommercialPromotionLockResource first when both locks are required.
 */
export const billingCommercialPromotionCompanyLockResource = (companyId: string): string =>
  `billing-commercial-promotion-company:${companyId}`.toLowerCase();

/**
 * Stable charge-assignment lock order (deadlock-safe across assign / end / cancel / revoke / link flows):
 * 1. companyUserEmployeeLinkLockResource
 * 2. operationChargeAssignmentLockResource
 * 3. Row locks (UPDLOCK) on operation_charge_assignments
 */
