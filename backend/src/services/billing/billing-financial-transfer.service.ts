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
  deriveBillingFinancialObligationBalance,
} from "../../utils/billing/billing-financial-balance";
import { addDecimal18_6, quantizeToSqlDecimal18_6 } from "../../utils/billing/commercial-benefit-decimal";
import { parseContractInstant } from "../../utils/billing/billing-financial-obligation-period";
import {
  paymentMatchesFingerprint,
  reversalMatchesFingerprint,
  type FinancialPaymentFingerprint,
  type FinancialReversalFingerprint,
} from "../../utils/billing/billing-financial-transfer-idempotency";
import {
  acquireTransactionAppLock,
  billingFinancialObligationLockResource,
} from "../../utils/sql-app-lock";
import { getDuplicateKeyConstraint, isDuplicateKeyError } from "../../utils/sql-server-errors";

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

const returnReplay = async (
  movement: BillingFinancialTransferMovement,
  ownsTransaction: boolean,
  transaction: sql.Transaction,
): Promise<RegisterBillingFinancialMovementResult> => {
  if (ownsTransaction) {
    await transaction.commit();
  }
  return { movement, idempotentReplay: true };
};

const loadObligationOrThrow = async (
  transaction: sql.Transaction,
  companyId: string,
  obligationId: string,
) => {
  const obligation = await billingFinancialObligationRepository.findByIdForCompany(
    companyId,
    obligationId,
    transaction,
  );
  if (!obligation) {
    throw new AppError(
      404,
      "BILLING_FINANCIAL_OBLIGATION_NOT_FOUND",
      "Obligación financiera no encontrada.",
    );
  }
  return obligation;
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
    const referenceNow = input.referenceNow ? parseContractInstant(input.referenceNow) : new Date();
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
      bankTransferReference: input.bankTransferReference ?? null,
      notes: input.notes ?? null,
    };

    const ownsTransaction = !input.enlistedTransaction;
    const pool = getPool();
    const transaction = input.enlistedTransaction ?? new sql.Transaction(pool);
    if (ownsTransaction) {
      await transaction.begin();
    }

    try {
      await acquireTransactionAppLock(transaction, {
        resource: billingFinancialObligationLockResource(
          input.companyId,
          input.billingFinancialObligationId,
        ),
        timeoutError: new AppError(
          409,
          "BILLING_FINANCIAL_MOVEMENT_LOCK_TIMEOUT",
          "No se pudo registrar el pago. Reintentá.",
        ),
      });

      const existing = await billingFinancialTransferMovementRepository.findByCompanyIdempotencyKeyInTransaction(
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
        return returnReplay(existing, ownsTransaction, transaction);
      }

      const obligation = await loadObligationOrThrow(
        transaction,
        input.companyId,
        input.billingFinancialObligationId,
      );
      if (obligation.snapshotCurrency.trim().toUpperCase() !== currency) {
        throw new AppError(
          409,
          "BILLING_FINANCIAL_CURRENCY_MISMATCH",
          "La moneda del pago no coincide con la obligación.",
        );
      }

      const movements = await billingFinancialTransferMovementRepository.listByObligationForUpdate(
        transaction,
        input.companyId,
        input.billingFinancialObligationId,
      );
      const balance = deriveBillingFinancialObligationBalance({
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
            bankTransferReference: input.bankTransferReference ?? null,
            notes: input.notes ?? null,
            idempotencyKey: input.idempotencyKey.trim(),
            recordedByUserId: input.recordedByUserId,
          },
        );
        if (ownsTransaction) {
          await transaction.commit();
        }
        return { movement: inserted, idempotentReplay: false };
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
            return returnReplay(raced, ownsTransaction, transaction);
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
    const reversalReason = input.reversalReason.trim();
    if (reversalReason.length < 1) {
      throw new AppError(400, "BILLING_FINANCIAL_REVERSAL_REASON_REQUIRED", "Falta el motivo de reversión.");
    }

    const referenceNow = input.referenceNow ? parseContractInstant(input.referenceNow) : new Date();

    const fingerprint: FinancialReversalFingerprint = {
      companyId: input.companyId,
      billingFinancialObligationId: input.billingFinancialObligationId,
      movementKind: "REVERSAL",
      reversedMovementId: input.paymentMovementId,
      reversalReason,
    };

    const ownsTransaction = !input.enlistedTransaction;
    const pool = getPool();
    const transaction = input.enlistedTransaction ?? new sql.Transaction(pool);
    if (ownsTransaction) {
      await transaction.begin();
    }

    try {
      await acquireTransactionAppLock(transaction, {
        resource: billingFinancialObligationLockResource(
          input.companyId,
          input.billingFinancialObligationId,
        ),
        timeoutError: new AppError(
          409,
          "BILLING_FINANCIAL_MOVEMENT_LOCK_TIMEOUT",
          "No se pudo registrar la reversión. Reintentá.",
        ),
      });

      const existing = await billingFinancialTransferMovementRepository.findByCompanyIdempotencyKeyInTransaction(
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
        return returnReplay(existing, ownsTransaction, transaction);
      }

      await loadObligationOrThrow(transaction, input.companyId, input.billingFinancialObligationId);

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

      await billingFinancialTransferMovementRepository.listByObligationForUpdate(
        transaction,
        input.companyId,
        input.billingFinancialObligationId,
      );

      try {
        const inserted = await billingFinancialTransferMovementRepository.insertInTransaction(
          transaction,
          {
            companyId: input.companyId,
            billingFinancialObligationId: input.billingFinancialObligationId,
            movementKind: "REVERSAL",
            amount: payment.amount,
            currency: payment.currency,
            effectiveAt: referenceNow,
            idempotencyKey: input.idempotencyKey.trim(),
            reversedMovementId: payment.id,
            reversalReason,
            recordedByUserId: input.recordedByUserId,
          },
        );
        if (ownsTransaction) {
          await transaction.commit();
        }
        return { movement: inserted, idempotentReplay: false };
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
            return returnReplay(raced, ownsTransaction, transaction);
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
    const obligation = await billingFinancialObligationRepository.findByIdForCompany(
      input.companyId,
      input.billingFinancialObligationId,
    );
    if (!obligation) {
      throw new AppError(
        404,
        "BILLING_FINANCIAL_OBLIGATION_NOT_FOUND",
        "Obligación financiera no encontrada.",
      );
    }
    const movements = await billingFinancialTransferMovementRepository.listByCompany(
      input.companyId,
      input.billingFinancialObligationId,
    );
    return deriveBillingFinancialObligationBalance({ obligation, movements, referenceNow });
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
    const { obligations } = await billingFinancialObligationRepository.listByCompany({
      companyId: input.companyId,
      limit: 200,
    });
    const movements = await billingFinancialTransferMovementRepository.listByCompany(input.companyId);
    const movementsByObligation = new Map<string, BillingFinancialTransferMovement[]>();
    for (const movement of movements) {
      const key = movement.billingFinancialObligationId.toUpperCase();
      const bucket = movementsByObligation.get(key) ?? [];
      bucket.push(movement);
      movementsByObligation.set(key, bucket);
    }

    const byCurrency = new Map<string, CompanyFinancialSummaryByCurrency>();

    for (const obligation of obligations) {
      const balance = deriveBillingFinancialObligationBalance({
        obligation,
        movements: movementsByObligation.get(obligation.id.toUpperCase()) ?? [],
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
      entry.totalOriginalAmount = addDecimal18_6(entry.totalOriginalAmount, balance.originalAmount);
      entry.totalNetPaidAmount = addDecimal18_6(entry.totalNetPaidAmount, balance.netPaidAmount);
      entry.totalPendingBalance = addDecimal18_6(entry.totalPendingBalance, balance.pendingBalance);
      entry.statusCounts[balance.status] += 1;
      byCurrency.set(currency, entry);
    }

    return [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency));
  },
};