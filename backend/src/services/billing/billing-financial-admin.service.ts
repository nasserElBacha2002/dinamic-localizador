import sql from "mssql";
import { AppError } from "../../errors/app-error";
import { getPool } from "../../database/connection";
import { billingFinancialObligationRepository } from "../../repositories/billing/billing-financial-obligation.repository";
import { billingFinancialTransferMovementRepository } from "../../repositories/billing/billing-financial-transfer-movement.repository";
import { companyRepository } from "../../repositories/companies/company.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import type {
  BillingFinancialAdminCompanySummary,
  BillingFinancialAdminMovementView,
  BillingFinancialAdminObligationDetail,
  BillingFinancialAdminObligationListItem,
  BillingFinancialAdminObligationListResult,
  BillingFinancialAdminSummaryByCurrency,
  RegisterBillingFinancialAdminPaymentResult,
  RegisterBillingFinancialAdminReversalResult,
} from "../../types/billing-financial-admin";
import type { BillingFinancialObligation } from "../../types/billing-financial-obligation";
import type {
  BillingFinancialObligationBalance,
  BillingFinancialObligationStatus,
  BillingFinancialTransferMovement,
} from "../../types/billing-financial-transfer-movement";
import { deriveBillingFinancialObligationBalance } from "../../utils/billing/billing-financial-balance";
import { addFinancialAggregateDecimal } from "../../utils/billing/billing-financial-aggregate-arithmetic";
import {
  lockCompanyFinancialScopesInOrder,
  withObligationFinancialScope,
} from "../../utils/billing/billing-financial-scope";
import { parseContractInstant } from "../../utils/billing/billing-financial-obligation-period";
import { parseStrictCommercialInstant } from "../../utils/billing/commercial-instant";
import { billingFinancialTransferService } from "./billing-financial-transfer.service";
import { billingSubscriptionService } from "./billing-subscription.service";

const movementLockTimeout = (message: string) =>
  new AppError(409, "BILLING_FINANCIAL_MOVEMENT_LOCK_TIMEOUT", message);

const assertUuid = (value: string, field: string): void => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new AppError(400, "BILLING_FINANCIAL_INVALID_ID", `${field} inválido.`);
  }
};

const assertFinancialStatus = (value: string | undefined): BillingFinancialObligationStatus | undefined => {
  if (value == null || value.trim() === "") {
    return undefined;
  }
  const normalized = value.trim().toUpperCase();
  if (normalized === "PENDING" || normalized === "PARTIAL" || normalized === "PAID" || normalized === "OVERDUE") {
    return normalized;
  }
  throw new AppError(400, "BILLING_FINANCIAL_INVALID_STATUS", "Estado financiero inválido.");
};

const parseDueInstant = (value: Date | string): Date => {
  if (value instanceof Date) {
    return value;
  }
  return parseStrictCommercialInstant(value);
};

const assertDueRange = (dueAtFrom?: Date, dueAtTo?: Date): void => {
  if (dueAtFrom && dueAtTo && dueAtFrom.getTime() > dueAtTo.getTime()) {
    throw new AppError(
      400,
      "BILLING_FINANCIAL_INVALID_DUE_RANGE",
      "El vencimiento desde no puede ser posterior al vencimiento hasta.",
    );
  }
};

const groupMovementsByObligation = (
  movements: BillingFinancialTransferMovement[],
): Map<string, BillingFinancialTransferMovement[]> => {
  const grouped = new Map<string, BillingFinancialTransferMovement[]>();
  for (const movement of movements) {
    const key = movement.billingFinancialObligationId.toUpperCase();
    const list = grouped.get(key) ?? [];
    list.push(movement);
    grouped.set(key, list);
  }
  return grouped;
};

const deriveBalanceForObligation = (input: {
  obligation: BillingFinancialObligation;
  movements: BillingFinancialTransferMovement[];
  referenceNow: Date;
}): BillingFinancialObligationBalance =>
  deriveBillingFinancialObligationBalance({
    obligation: input.obligation,
    movements: input.movements,
    referenceNow: input.referenceNow,
  });

const enrichMovements = async (
  movements: BillingFinancialTransferMovement[],
): Promise<BillingFinancialAdminMovementView[]> => {
  const reversalByPayment = new Map<string, string>();
  const paymentById = new Map<string, BillingFinancialTransferMovement>();
  for (const movement of movements) {
    if (movement.movementKind === "PAYMENT") {
      paymentById.set(movement.id.toUpperCase(), movement);
    }
    if (movement.movementKind === "REVERSAL" && movement.reversedMovementId) {
      reversalByPayment.set(movement.reversedMovementId.toUpperCase(), movement.id);
    }
  }

  const userIds = [...new Set(movements.map((row) => row.recordedByUserId))];
  const users = new Map<string, { name: string; email: string }>();
  await Promise.all(
    userIds.map(async (userId) => {
      const user = await userRepository.findById(userId);
      if (user) {
        users.set(userId.toUpperCase(), { name: user.name, email: user.email });
      }
    }),
  );

  return movements.map((movement) => {
    const actor = users.get(movement.recordedByUserId.toUpperCase());
    const isReversed =
      movement.movementKind === "PAYMENT"
        ? reversalByPayment.has(movement.id.toUpperCase())
        : false;
    const reversedPayment =
      movement.movementKind === "REVERSAL" && movement.reversedMovementId
        ? paymentById.get(movement.reversedMovementId.toUpperCase()) ?? null
        : null;
    return {
      ...movement,
      recordedByUserName: actor?.name ?? null,
      recordedByUserEmail: actor?.email ?? null,
      reversalMovementId:
        movement.movementKind === "PAYMENT"
          ? reversalByPayment.get(movement.id.toUpperCase()) ?? null
          : null,
      isReversed,
      reversedPayment: reversedPayment
        ? {
            id: reversedPayment.id,
            amount: reversedPayment.amount,
            currency: reversedPayment.currency,
            effectiveAt: reversedPayment.effectiveAt,
            bankTransferReference: reversedPayment.bankTransferReference,
          }
        : null,
    };
  });
};

const loadMovementsForObligationRows = async (
  rows: Array<BillingFinancialObligation & { companyName: string }>,
): Promise<Map<string, BillingFinancialTransferMovement[]>> => {
  const idsByCompany = new Map<string, { companyId: string; obligationIds: string[] }>();
  for (const row of rows) {
    const companyKey = row.companyId.toUpperCase();
    const entry = idsByCompany.get(companyKey) ?? { companyId: row.companyId, obligationIds: [] };
    entry.obligationIds.push(row.id);
    idsByCompany.set(companyKey, entry);
  }

  const grouped = new Map<string, BillingFinancialTransferMovement[]>();
  await Promise.all(
    [...idsByCompany.values()].map(async ({ companyId, obligationIds }) => {
      const movements =
        await billingFinancialTransferMovementRepository.listByCompanyAndObligationIds(
          companyId,
          obligationIds,
        );
      for (const movement of movements) {
        const key = movement.billingFinancialObligationId.toUpperCase();
        const list = grouped.get(key) ?? [];
        list.push(movement);
        grouped.set(key, list);
      }
    }),
  );
  return grouped;
};

const deriveBalanceAfterMutationInTransaction = async (
  transaction: sql.Transaction,
  input: {
    companyId: string;
    obligationId: string;
    referenceNow: Date;
  },
): Promise<BillingFinancialObligationBalance> =>
  withObligationFinancialScope(
    transaction,
    {
      companyId: input.companyId,
      billingFinancialObligationId: input.obligationId,
      lockTimeoutError: movementLockTimeout("No se pudo leer el saldo. Reintentá."),
    },
    async ({ obligation, movements }) =>
      deriveBalanceForObligation({
        obligation,
        movements,
        referenceNow: input.referenceNow,
      }),
  );

export const billingFinancialAdminService = {
  async listFinancialObligations(input: {
    companyId?: string;
    currency?: string;
    status?: string;
    dueAtFrom?: Date | string;
    dueAtTo?: Date | string;
    limit?: number;
    offset?: number;
    referenceNow?: Date | string;
  }): Promise<BillingFinancialAdminObligationListResult> {
    if (input.companyId) {
      assertUuid(input.companyId, "companyId");
    }
    if (input.currency && !/^[A-Za-z]{3}$/.test(input.currency.trim())) {
      throw new AppError(400, "BILLING_FINANCIAL_INVALID_CURRENCY", "Moneda inválida.");
    }
    const statusFilter = assertFinancialStatus(input.status);
    const referenceNow = input.referenceNow ? parseContractInstant(input.referenceNow) : new Date();
    const dueAtFrom = input.dueAtFrom ? parseDueInstant(input.dueAtFrom) : undefined;
    const dueAtTo = input.dueAtTo ? parseDueInstant(input.dueAtTo) : undefined;
    assertDueRange(dueAtFrom, dueAtTo);
    const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
    const offset = Math.max(input.offset ?? 0, 0);

    const filterInput = {
      companyId: input.companyId,
      currency: input.currency?.trim().toUpperCase(),
      dueAtFrom,
      dueAtTo,
    };

    const toListItem = (
      row: BillingFinancialObligation & { companyName: string },
      movements: BillingFinancialTransferMovement[],
    ): BillingFinancialAdminObligationListItem => {
      const balance = deriveBalanceForObligation({
        obligation: row,
        movements,
        referenceNow,
      });
      return {
        companyId: row.companyId,
        companyName: row.companyName,
        obligation: row,
        originalAmount: balance.originalAmount,
        netPaidAmount: balance.netPaidAmount,
        pendingBalance: balance.pendingBalance,
        currency: balance.currency,
        dueAt: balance.dueAt,
        status: balance.status,
        isOverdue: balance.isOverdue,
      };
    };

    if (!statusFilter) {
      const paged = await billingFinancialObligationRepository.listForAdminFiltersPaged({
        ...filterInput,
        limit,
        offset,
      });
      const obligationMovements = await loadMovementsForObligationRows(paged.rows);
      const items = paged.rows.map((row) =>
        toListItem(row, obligationMovements.get(row.id.toUpperCase()) ?? []),
      );
      return {
        items,
        total: paged.total,
        limit,
        offset,
      };
    }

    const scanBatchSize = Math.max(limit * 4, 50);
    const filtered: BillingFinancialAdminObligationListItem[] = [];
    let sqlOffset = 0;

    for (;;) {
      const batch = await billingFinancialObligationRepository.listForAdminFiltersPaged({
        ...filterInput,
        limit: scanBatchSize,
        offset: sqlOffset,
      });
      if (batch.rows.length === 0) {
        break;
      }
      const obligationMovements = await loadMovementsForObligationRows(batch.rows);
      for (const row of batch.rows) {
        const movements = obligationMovements.get(row.id.toUpperCase()) ?? [];
        const item = toListItem(row, movements);
        if (item.status === statusFilter) {
          filtered.push(item);
        }
      }
      sqlOffset += batch.rows.length;
      if (sqlOffset >= batch.total) {
        break;
      }
    }

    return {
      items: filtered.slice(offset, offset + limit),
      total: filtered.length,
      limit,
      offset,
    };
  },

  async getFinancialObligationDetail(input: {
    companyId: string;
    obligationId: string;
    referenceNow?: Date | string;
  }): Promise<BillingFinancialAdminObligationDetail> {
    assertUuid(input.companyId, "companyId");
    assertUuid(input.obligationId, "obligationId");
    const referenceNow = input.referenceNow ? parseContractInstant(input.referenceNow) : new Date();

    const company = await companyRepository.findById(input.companyId);
    if (!company) {
      throw new AppError(404, "COMPANY_NOT_FOUND", "Empresa no encontrada.");
    }

    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    let obligation: BillingFinancialObligation;
    let balance: BillingFinancialObligationBalance;
    let movements: BillingFinancialTransferMovement[];
    try {
      const scoped = await withObligationFinancialScope(
        transaction,
        {
          companyId: input.companyId,
          billingFinancialObligationId: input.obligationId,
          lockTimeoutError: movementLockTimeout("No se pudo consultar la obligación financiera. Reintentá."),
        },
        async (scope) => ({
          obligation: scope.obligation,
          balance: deriveBalanceForObligation({
            obligation: scope.obligation,
            movements: scope.movements,
            referenceNow,
          }),
          movements: scope.movements,
        }),
      );
      obligation = scoped.obligation;
      balance = scoped.balance;
      movements = scoped.movements;
      await transaction.commit();
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // may already be aborted
      }
      throw error;
    }

    const movementViews = await enrichMovements(movements);
    const contractualTermsHistory = await billingSubscriptionService.listTermsHistory(
      obligation.billingSubscriptionId,
    );

    return {
      companyId: input.companyId,
      companyName: company.name,
      obligation,
      balance,
      movements: movementViews,
      contractualTermsHistory,
    };
  },

  async getCompanyFinancialSummary(input: {
    companyId: string;
    referenceNow?: Date | string;
  }): Promise<BillingFinancialAdminCompanySummary> {
    assertUuid(input.companyId, "companyId");
    const referenceNow = input.referenceNow ? parseContractInstant(input.referenceNow) : new Date();
    const company = await companyRepository.findById(input.companyId);
    if (!company) {
      throw new AppError(404, "COMPANY_NOT_FOUND", "Empresa no encontrada.");
    }

    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const scopes = await lockCompanyFinancialScopesInOrder(
        transaction,
        input.companyId,
        movementLockTimeout("No se pudo leer el resumen financiero. Reintentá."),
      );
      const byCurrency = new Map<string, BillingFinancialAdminSummaryByCurrency>();

      for (const scope of scopes.values()) {
        const balance = deriveBalanceForObligation({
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
            totalOverduePendingBalance: "0",
            statusCounts: { PENDING: 0, PARTIAL: 0, PAID: 0, OVERDUE: 0 },
          } satisfies BillingFinancialAdminSummaryByCurrency);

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
        if (balance.isOverdue) {
          entry.totalOverduePendingBalance = addFinancialAggregateDecimal(
            entry.totalOverduePendingBalance,
            balance.pendingBalance,
          );
        }
        entry.statusCounts[balance.status] += 1;
        byCurrency.set(currency, entry);
      }

      await transaction.commit();
      return {
        companyId: input.companyId,
        companyName: company.name,
        byCurrency: [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
      };
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // may already be aborted
      }
      throw error;
    }
  },

  async registerPayment(input: {
    companyId: string;
    obligationId: string;
    amount: string;
    currency: string;
    effectiveAt: Date | string;
    bankTransferReference?: string | null;
    notes?: string | null;
    idempotencyKey: string;
    actorUserId: string;
  }): Promise<RegisterBillingFinancialAdminPaymentResult> {
    assertUuid(input.companyId, "companyId");
    assertUuid(input.obligationId, "obligationId");
    assertUuid(input.actorUserId, "actorUserId");

    const referenceNow = new Date();
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const registered = await billingFinancialTransferService.registerPayment({
        companyId: input.companyId,
        billingFinancialObligationId: input.obligationId,
        amount: input.amount,
        currency: input.currency,
        effectiveAt: input.effectiveAt,
        bankTransferReference: input.bankTransferReference,
        notes: input.notes,
        idempotencyKey: input.idempotencyKey,
        recordedByUserId: input.actorUserId,
        referenceNow,
        enlistedTransaction: transaction,
      });
      const balance = await deriveBalanceAfterMutationInTransaction(transaction, {
        companyId: input.companyId,
        obligationId: input.obligationId,
        referenceNow,
      });
      await transaction.commit();
      return {
        movement: registered.movement,
        balance,
        idempotentReplay: registered.idempotentReplay,
      };
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // may already be aborted
      }
      throw error;
    }
  },

  async registerReversal(input: {
    companyId: string;
    obligationId: string;
    paymentMovementId: string;
    reversalReason: string;
    idempotencyKey: string;
    actorUserId: string;
  }): Promise<RegisterBillingFinancialAdminReversalResult> {
    assertUuid(input.companyId, "companyId");
    assertUuid(input.obligationId, "obligationId");
    assertUuid(input.paymentMovementId, "paymentMovementId");
    assertUuid(input.actorUserId, "actorUserId");

    const referenceNow = new Date();
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const registered = await billingFinancialTransferService.registerReversal({
        companyId: input.companyId,
        billingFinancialObligationId: input.obligationId,
        paymentMovementId: input.paymentMovementId,
        reversalReason: input.reversalReason,
        idempotencyKey: input.idempotencyKey,
        recordedByUserId: input.actorUserId,
        referenceNow,
        enlistedTransaction: transaction,
      });
      const balance = await deriveBalanceAfterMutationInTransaction(transaction, {
        companyId: input.companyId,
        obligationId: input.obligationId,
        referenceNow,
      });
      await transaction.commit();
      return {
        movement: registered.movement,
        balance,
        idempotentReplay: registered.idempotentReplay,
      };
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