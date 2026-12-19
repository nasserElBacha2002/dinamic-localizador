import sql from "mssql";
import { AppError } from "../../errors/app-error";
import { getPool } from "../../database/connection";
import { billingFinancialObligationRepository } from "../../repositories/billing/billing-financial-obligation.repository";
import { billingFinancialTransferMovementRepository } from "../../repositories/billing/billing-financial-transfer-movement.repository";
import type {
  BillingFinancialObligationBalance,
  CompanyFinancialSummaryByCurrency,
  RegisterBillingFinancialMovementResult,
  RegisterBillingFinancialPaymentInput,
  RegisterBillingFinancialReversalInput,
} from "../../types/billing-financial-transfer-movement";
import type { BillingFinancialTransferMovement } from "../../types/billing-financial-transfer-movement";
import {
  assertPaymentDoesNotExceedPendingBalance,
  BillingFinancialInconsistencyError,
  deriveBillingFinancialObligationBalance,
} from "../../utils/billing/billing-financial-balance";
import {
  assertFinancialBankReference,
  assertFinancialNotes,
  assertFinancialReversalReason,
  assertMovementEffectiveAtNotInFuture,
  assertPaymentEffectiveAtNotInFuture,
  assertReversalEffectiveAtNotBeforePayment,
} from "../../utils/billing/billing-financial-movement-input";
import {
  lockCompanyFinancialScopesInOrder,
  withObligationFinancialScope,
} from "../../utils/billing/billing-financial-scope";
import { addFinancialAggregateDecimal } from "../../utils/billing/billing-financial-aggregate-arithmetic";
import { quantizeToSqlDecimal18_6 } from "../../utils/billing/commercial-benefit-decimal";
import { parseContractInstant } from "../../utils/billing/billing-financial-obligation-period";
import {
  paymentMatchesFingerprint,
  reversalMatchesFingerprint,
  type FinancialPaymentFingerprint,
  type FinancialReversalFingerprint,
} from "../../utils/billing/billing-financial-transfer-idempotency";
import { getDuplicateKeyConstraint, isDuplicateKeyError } from "../../utils/sql-server-errors";
import { shouldPersistFinancialSuspensionChanges } from "../../utils/billing/billing-financial-suspension-enforcement";
import { billingFinancialNotificationService } from "./billing-financial-notification.service";
import { billingFinancialSuspensionService } from "./billing-financial-suspension.service";

const movementLockTimeout = (message: string) =>
  new AppError(409, "BILLING_FINANCIAL_MOVEMENT_LOCK_TIMEOUT", message);

const assertUuid = (value: string, field: string): void => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new AppError(400, "BILLING_FINANCIAL_INVALID_ID", `${field} inválido.`);
  }
};

const assertIdempotencyKey = (value: string): void => {
  const trimmed = value.trim();
  if (trimmed.length < 8 || trimmed.length > 128) {
    throw new AppError(400, "BILLING_FINANCIAL_INVALID_IDEMPOTENCY_KEY", "Clave de idempotencia inválida.");
  }
};

const mapDuplicateMovement = (error: unknown): AppError | null => {
  if (!isDuplicateKeyError(error)) {
    return null;
  }
  const constraint = getDuplicateKeyConstraint(error)?.toUpperCase() ?? "";
  if (constraint.includes("UQ_BFTM_COMPANY_IDEMPOTENCY")) {
    return new AppError(
      409,
      "BILLING_FINANCIAL_MOVEMENT_IDEMPOTENCY_CONFLICT",
      "Conflicto de idempotencia al registrar el movimiento.",
    );
  }
  if (constraint.includes("UX_BFTM_COMPANY_REVERSED_MOVEMENT")) {
    return new AppError(
      409,
      "BILLING_FINANCIAL_PAYMENT_ALREADY_REVERSED",
      "El pago ya fue revertido.",
    );
  }
  return new AppError(
    409,
    "BILLING_FINANCIAL_MOVEMENT_CONFLICT",
    "Conflicto al registrar el movimiento financiero.",
  );
};

const mapFinancialInconsistency = (error: unknown): never => {
  if (error instanceof BillingFinancialInconsistencyError) {
    throw new AppError(409, error.code, error.message);
  }
  throw error;
};

const deriveBalanceSafe = (input: Parameters<typeof deriveBillingFinancialObligationBalance>[0]) => {
  try {
    return deriveBillingFinancialObligationBalance(input);
  } catch (error) {
    return mapFinancialInconsistency(error);
  }
};

export const billingFinancialTransferService = {
  async registerPayment(
    input: RegisterBillingFinancialPaymentInput,
  ): Promise<RegisterBillingFinancialMovementResult> {
    assertUuid(input.companyId, "companyId");
    assertUuid(input.billingFinancialObligationId, "billingFinancialObligationId");
    assertUuid(input.recordedByUserId, "recordedByUserId");
    assertIdempotencyKey(input.idempotencyKey);

    const effectiveAt = parseContractInstant(input.effectiveAt);
    assertPaymentEffectiveAtNotInFuture(effectiveAt);
    const referenceNow = input.referenceNow ? parseContractInstant(input.referenceNow) : new Date();
    const bankTransferReference = assertFinancialBankReference(input.bankTransferReference);
    const notes = assertFinancialNotes(input.notes);
    let amount: string;
    try {
      amount = quantizeToSqlDecimal18_6(input.amount);
    } catch {
      throw new AppError(400, "BILLING_FINANCIAL_INVALID_AMOUNT", "Importe de pago inválido.");
    }
    const currency = input.currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
      throw new AppError(400, "BILLING_FINANCIAL_INVALID_CURRENCY", "Moneda inválida.");
    }

    const fingerprint: FinancialPaymentFingerprint = {
      companyId: input.companyId,
      billingFinancialObligationId: input.billingFinancialObligationId,
      movementKind: "PAYMENT",
      amount,
      currency,
      effectiveAt,
      bankTransferReference,
      notes,
      recordedByUserId: input.recordedByUserId,
    };

    const ownsTransaction = !input.enlistedTransaction;
    const pool = getPool();
    const transaction = input.enlistedTransaction ?? new sql.Transaction(pool);
    if (ownsTransaction) {
      await transaction.begin();
    }

    try {
      const result = await withObligationFinancialScope(
        transaction,
        {
          companyId: input.companyId,
          billingFinancialObligationId: input.billingFinancialObligationId,
          lockTimeoutError: movementLockTimeout("No se pudo registrar el pago. Reintentá."),
        },
        async ({ obligation, movements }) => {
          const existing =
            await billingFinancialTransferMovementRepository.findByCompanyIdempotencyKeyInTransaction(
              transaction,
              input.companyId,
              input.idempotencyKey.trim(),
            );
          if (existing) {
            if (!paymentMatchesFingerprint(existing, fingerprint)) {
              throw new AppError(
                409,
                "BILLING_FINANCIAL_MOVEMENT_INCOMPATIBLE_REPLAY",
                "La clave de idempotencia ya fue usada con datos distintos.",
              );
            }
            return { kind: "replay" as const, movement: existing, obligation };
          }

          const obligationCurrency = obligation.settlementCurrency.trim().toUpperCase();
          if (obligationCurrency !== currency) {
            throw new AppError(
              409,
              "BILLING_FINANCIAL_CURRENCY_MISMATCH",
              "La moneda del pago no coincide con la obligación.",
            );
          }

          const balance = deriveBalanceSafe({
            obligation,
            movements,
            referenceNow,
          });

          try {
            assertPaymentDoesNotExceedPendingBalance({
              paymentAmount: amount,
              pendingBalance: balance.pendingBalance,
            });
          } catch (error) {
            if (error instanceof Error && error.message === "payment amount must be positive") {
              throw new AppError(400, "BILLING_FINANCIAL_INVALID_AMOUNT", "Importe de pago inválido.");
            }
            throw new AppError(
              409,
              "BILLING_FINANCIAL_PAYMENT_EXCEEDS_BALANCE",
              "El pago supera el saldo pendiente de la obligación.",
            );
          }

          try {
            const inserted = await billingFinancialTransferMovementRepository.insertInTransaction(
              transaction,
              {
                companyId: input.companyId,
                billingFinancialObligationId: input.billingFinancialObligationId,
                movementKind: "PAYMENT",
                amount,
                currency,
                effectiveAt,
                bankTransferReference,
                notes,
                idempotencyKey: input.idempotencyKey.trim(),
                recordedByUserId: input.recordedByUserId,
              },
            );
            return { kind: "inserted" as const, movement: inserted, obligation };
          } catch (error) {
            const mapped = mapDuplicateMovement(error);
            if (mapped?.code === "BILLING_FINANCIAL_MOVEMENT_IDEMPOTENCY_CONFLICT") {
              const raced =
                await billingFinancialTransferMovementRepository.findByCompanyIdempotencyKeyInTransaction(
                  transaction,
                  input.companyId,
                  input.idempotencyKey.trim(),
                );
              if (raced && paymentMatchesFingerprint(raced, fingerprint)) {
                return { kind: "replay" as const, movement: raced, obligation };
              }
              throw new AppError(
                409,
                "BILLING_FINANCIAL_MOVEMENT_INCOMPATIBLE_REPLAY",
                "La clave de idempotencia ya fue usada con datos distintos.",
              );
            }
            if (mapped) {
              throw mapped;
            }
            throw error;
          }
        },
      );

      if (result.kind === "inserted") {
        await billingFinancialNotificationService.enqueuePaymentMovementInTransaction(transaction, {
          obligation: result.obligation,
          movement: result.movement,
          referenceNow,
        });
        if (shouldPersistFinancialSuspensionChanges()) {
          await billingFinancialSuspensionService.reevaluateCompanyInTransaction(transaction, {
            companyId: input.companyId,
            referenceNow,
            source: "payment",
          });
        }
      }

      if (ownsTransaction) {
        await transaction.commit();
      }
      if (result.kind === "replay") {
        return { movement: result.movement, idempotentReplay: true };
      }
      return { movement: result.movement, idempotentReplay: false };
    } catch (error) {
      if (ownsTransaction) {
        try {
          await transaction.rollback();
        } catch {
          // transaction may already be aborted
        }
      }
      throw error;
    }
  },

  async registerReversal(
    input: RegisterBillingFinancialReversalInput,
  ): Promise<RegisterBillingFinancialMovementResult> {
    assertUuid(input.companyId, "companyId");
    assertUuid(input.billingFinancialObligationId, "billingFinancialObligationId");
    assertUuid(input.paymentMovementId, "paymentMovementId");
    assertUuid(input.recordedByUserId, "recordedByUserId");
    assertIdempotencyKey(input.idempotencyKey);
    const reversalReason = assertFinancialReversalReason(input.reversalReason);

    const referenceNow = input.referenceNow ? parseContractInstant(input.referenceNow) : new Date();
    const reversalEffectiveAt = new Date();

    const fingerprint: FinancialReversalFingerprint = {
      companyId: input.companyId,
      billingFinancialObligationId: input.billingFinancialObligationId,
      movementKind: "REVERSAL",
      reversedMovementId: input.paymentMovementId,
      reversalReason,
      recordedByUserId: input.recordedByUserId,
    };

    const ownsTransaction = !input.enlistedTransaction;
    const pool = getPool();
    const transaction = input.enlistedTransaction ?? new sql.Transaction(pool);
    if (ownsTransaction) {
      await transaction.begin();
    }

    try {
      const result = await withObligationFinancialScope(
        transaction,
        {
          companyId: input.companyId,
          billingFinancialObligationId: input.billingFinancialObligationId,
          lockTimeoutError: movementLockTimeout("No se pudo registrar la reversión. Reintentá."),
        },
        async (scope) => {
          const existing =
            await billingFinancialTransferMovementRepository.findByCompanyIdempotencyKeyInTransaction(
              transaction,
              input.companyId,
              input.idempotencyKey.trim(),
            );
          if (existing) {
            if (!reversalMatchesFingerprint(existing, fingerprint)) {
              throw new AppError(
                409,
                "BILLING_FINANCIAL_MOVEMENT_INCOMPATIBLE_REPLAY",
                "La clave de idempotencia ya fue usada con datos distintos.",
              );
            }
            return { kind: "replay" as const, movement: existing, obligation: scope.obligation };
          }

          const payment =
            await billingFinancialTransferMovementRepository.findByIdForCompanyInTransaction(
              transaction,
              input.companyId,
              input.paymentMovementId,
            );
          if (!payment || payment.movementKind !== "PAYMENT") {
            throw new AppError(404, "BILLING_FINANCIAL_PAYMENT_NOT_FOUND", "Pago no encontrado.");
          }
          if (
            payment.billingFinancialObligationId.toUpperCase() !==
            input.billingFinancialObligationId.toUpperCase()
          ) {
            throw new AppError(
              409,
              "BILLING_FINANCIAL_REVERSAL_OBLIGATION_MISMATCH",
              "El pago no pertenece a la obligación indicada.",
            );
          }

          const existingReversal =
            await billingFinancialTransferMovementRepository.findReversalForPaymentInTransaction(
              transaction,
              input.companyId,
              payment.id,
            );
          if (existingReversal) {
            throw new AppError(
              409,
              "BILLING_FINANCIAL_PAYMENT_ALREADY_REVERSED",
              "El pago ya fue revertido.",
            );
          }

          const paymentEffectiveAt = parseContractInstant(payment.effectiveAt);
          assertReversalEffectiveAtNotBeforePayment({
            reversalEffectiveAt,
            paymentEffectiveAt,
          });
          assertMovementEffectiveAtNotInFuture(reversalEffectiveAt);

          try {
            const inserted = await billingFinancialTransferMovementRepository.insertInTransaction(
              transaction,
              {
                companyId: input.companyId,
                billingFinancialObligationId: input.billingFinancialObligationId,
                movementKind: "REVERSAL",
                amount: payment.amount,
                currency: payment.currency,
                effectiveAt: reversalEffectiveAt,
                idempotencyKey: input.idempotencyKey.trim(),
                reversedMovementId: payment.id,
                reversalReason,
                recordedByUserId: input.recordedByUserId,
              },
            );
            return { kind: "inserted" as const, movement: inserted, obligation: scope.obligation };
          } catch (error) {
            const mapped = mapDuplicateMovement(error);
            if (mapped?.code === "BILLING_FINANCIAL_MOVEMENT_IDEMPOTENCY_CONFLICT") {
              const raced =
                await billingFinancialTransferMovementRepository.findByCompanyIdempotencyKeyInTransaction(
                  transaction,
                  input.companyId,
                  input.idempotencyKey.trim(),
                );
              if (raced && reversalMatchesFingerprint(raced, fingerprint)) {
                return { kind: "replay" as const, movement: raced, obligation: scope.obligation };
              }
              throw new AppError(
                409,
                "BILLING_FINANCIAL_MOVEMENT_INCOMPATIBLE_REPLAY",
                "La clave de idempotencia ya fue usada con datos distintos.",
              );
            }
            if (mapped) {
              throw mapped;
            }
            throw error;
          }
        },
      );

      if (result.kind === "inserted") {
        await billingFinancialNotificationService.enqueueReversalInTransaction(transaction, {
          obligation: result.obligation,
          reversalMovement: result.movement,
          referenceNow,
        });
        if (shouldPersistFinancialSuspensionChanges()) {
          await billingFinancialSuspensionService.reevaluateCompanyInTransaction(transaction, {
            companyId: input.companyId,
            referenceNow,
            source: "payment",
          });
        }
      }

      if (ownsTransaction) {
        await transaction.commit();
      }
      if (result.kind === "replay") {
        return { movement: result.movement, idempotentReplay: true };
      }
      return { movement: result.movement, idempotentReplay: false };
    } catch (error) {
      if (ownsTransaction) {
        try {
          await transaction.rollback();
        } catch {
          // transaction may already be aborted
        }
      }
      throw error;
    }
  },

  async getObligationBalance(input: {
    companyId: string;
    billingFinancialObligationId: string;
    referenceNow?: Date | string;
  }): Promise<BillingFinancialObligationBalance> {
    assertUuid(input.companyId, "companyId");
    assertUuid(input.billingFinancialObligationId, "billingFinancialObligationId");
    const referenceNow = input.referenceNow ? parseContractInstant(input.referenceNow) : new Date();
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const balance = await withObligationFinancialScope(
        transaction,
        {
          companyId: input.companyId,
          billingFinancialObligationId: input.billingFinancialObligationId,
          lockTimeoutError: movementLockTimeout("No se pudo consultar el saldo. Reintentá."),
        },
        async ({ obligation, movements }) =>
          deriveBalanceSafe({ obligation, movements, referenceNow }),
      );
      await transaction.commit();
      return balance;
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // may already be aborted
      }
      throw error;
    }
  },

  async listObligationMovements(
    companyId: string,
    obligationId: string,
  ): Promise<BillingFinancialTransferMovement[]> {
    assertUuid(companyId, "companyId");
    assertUuid(obligationId, "obligationId");
    const obligation = await billingFinancialObligationRepository.findByIdForCompany(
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
    return billingFinancialTransferMovementRepository.listByCompany(companyId, obligationId);
  },

  async getCompanyFinancialSummary(input: {
    companyId: string;
    referenceNow?: Date | string;
  }): Promise<CompanyFinancialSummaryByCurrency[]> {
    assertUuid(input.companyId, "companyId");
    const referenceNow = input.referenceNow ? parseContractInstant(input.referenceNow) : new Date();
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const scopes = await lockCompanyFinancialScopesInOrder(
        transaction,
        input.companyId,
        movementLockTimeout("No se pudo leer el resumen financiero. Reintentá."),
      );
      const byCurrency = new Map<string, CompanyFinancialSummaryByCurrency>();

      for (const scope of scopes.values()) {
        const balance = deriveBalanceSafe({
          obligation: scope.obligation,
          movements: scope.movements,
          referenceNow,
        });
        const currency = balance.currency;
        const entry =
          byCurrency.get(currency) ??
          ({
            currency,
            obligationCount: 0,
            totalOriginalAmount: "0",
            totalNetPaidAmount: "0",
            totalPendingBalance: "0",
            statusCounts: { PENDING: 0, PARTIAL: 0, PAID: 0, OVERDUE: 0 },
          } satisfies CompanyFinancialSummaryByCurrency);

        entry.obligationCount += 1;
        entry.totalOriginalAmount = addFinancialAggregateDecimal(
          entry.totalOriginalAmount,
          balance.originalAmount,
        );
        entry.totalNetPaidAmount = addFinancialAggregateDecimal(
          entry.totalNetPaidAmount,
          balance.netPaidAmount,
        );
        entry.totalPendingBalance = addFinancialAggregateDecimal(
          entry.totalPendingBalance,
          balance.pendingBalance,
        );
        entry.statusCounts[balance.status] += 1;
        byCurrency.set(currency, entry);
      }

      await transaction.commit();
      return [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency));
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // may already be aborted
      }
      throw error;
    }
  },
};