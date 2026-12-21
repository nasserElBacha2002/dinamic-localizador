import sql from "mssql";
import { billingFinancialBankTransferConfig } from "../../config/billing-financial-bank-transfer";
import { AppError } from "../../errors/app-error";
import { getPool } from "../../database/connection";
import { billingFinancialObligationRepository } from "../../repositories/billing/billing-financial-obligation.repository";
import { billingFinancialTransferMovementRepository } from "../../repositories/billing/billing-financial-transfer-movement.repository";
import type {
  BillingFinancialClientBankInstructionsList,
  BillingFinancialClientCompanySummary,
  BillingFinancialClientContractSummary,
  BillingFinancialClientObligationDetail,
  BillingFinancialClientObligationListResult,
  BillingFinancialClientSummaryByCurrency,
  CompanyFinancialDebtAlert,
} from "../../types/billing-financial-client";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { billingPlanTierRepository } from "../../repositories/billing/billing-plan-tier.repository";
import { billingNegotiatedContractService } from "./billing-negotiated-contract.service";
import type { BillingFinancialObligationStatus } from "../../types/billing-financial-transfer-movement";
import { deriveBillingFinancialObligationBalance } from "../../utils/billing/billing-financial-balance";
import { addFinancialAggregateDecimal } from "../../utils/billing/billing-financial-aggregate-arithmetic";
import {
  toClientObligationDetail,
  toClientObligationListItem,
} from "../../utils/billing/billing-financial-client-dto";
import { lockCompanyFinancialScopesInOrder } from "../../utils/billing/billing-financial-scope";
import { parseContractInstant } from "../../utils/billing/billing-financial-obligation-period";
import { billingFinancialAdminService } from "./billing-financial-admin.service";
import { billingPolicyService } from "./billing-policy.service";
import { billingCommercialPromotionClientService } from "./billing-commercial-promotion-client.service";
import { systemLogger } from "../../utils/system-logs/logger";

const EXIGIBLE_STATUSES = new Set<BillingFinancialObligationStatus>([
  "PENDING",
  "PARTIAL",
  "OVERDUE",
]);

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

const shouldSurfaceFinancialDebt = async (companyId: string): Promise<boolean> => {
  const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
  if (policy.isExempt || !policy.requiresPayment) {
    return false;
  }
  if (policy.commercialModality === "TRIAL" || policy.operationalRestriction === "TRIAL_LIMITS") {
    return false;
  }
  return true;
};

const companyHasExigibleFinancialObligations = async (companyId: string): Promise<boolean> => {
  const referenceNow = new Date();
  const scanBatchSize = 100;
  let sqlOffset = 0;
  for (;;) {
    const batch = await billingFinancialObligationRepository.listForAdminFiltersPaged({
      companyId,
      limit: scanBatchSize,
      offset: sqlOffset,
    });
    if (batch.rows.length === 0) {
      return false;
    }
    const movements = await billingFinancialTransferMovementRepository.listByCompanyAndObligationIds(
      companyId,
      batch.rows.map((row) => row.id),
    );
    const grouped = new Map<string, typeof movements>();
    for (const movement of movements) {
      const key = movement.billingFinancialObligationId.toUpperCase();
      const list = grouped.get(key) ?? [];
      list.push(movement);
      grouped.set(key, list);
    }
    for (const row of batch.rows) {
      const balance = deriveBillingFinancialObligationBalance({
        obligation: row,
        movements: grouped.get(row.id.toUpperCase()) ?? [],
        referenceNow,
      });
      if (EXIGIBLE_STATUSES.has(balance.status) && !isZeroDecimal(balance.pendingBalance)) {
        return true;
      }
    }
    sqlOffset += batch.rows.length;
    if (sqlOffset >= batch.total) {
      return false;
    }
  }
};

const isZeroDecimal = (value: string): boolean => value === "0" || value === "0.000000";

const resolveClientContractSummary = async (
  companyId: string,
  referenceNow: Date,
): Promise<BillingFinancialClientContractSummary | null> => {
  const contracts = await billingNegotiatedContractService.getCompanyCommercialContracts(
    companyId,
    referenceNow,
  );
  const terms = contracts.currentTerms;
  if (!terms) {
    return null;
  }
  const plan = contracts.currentSubscription
    ? await billingPlanRepository.findById(contracts.currentSubscription.billingPlanId)
    : null;
  const tier =
    terms.billingPlanTierId != null
      ? await billingPlanTierRepository.findById(terms.billingPlanTierId)
      : null;
  return {
    planDisplayName: plan?.displayName ?? null,
    tierDisplayName: tier?.displayName ?? null,
    agreedAmount: terms.agreedAmount,
    currency: terms.currency,
    billingPeriod: terms.billingPeriod,
    priceKind: terms.priceKind,
    commercialBenefitKind: terms.commercialBenefitKind,
  };
};

export const billingFinancialClientService = {
  async getBankInstructionsForCompany(
    companyId: string,
    currency?: string,
  ): Promise<BillingFinancialClientBankInstructionsList> {
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    if (policy.commercialModality === "TRIAL" || policy.operationalRestriction === "TRIAL_LIMITS") {
      return { accounts: [] };
    }
    if (policy.isExempt || !policy.requiresPayment) {
      if (!(await companyHasExigibleFinancialObligations(companyId))) {
        return { accounts: [] };
      }
    }
    if (currency) {
      return {
        accounts: [billingFinancialBankTransferConfig.getBankInstructionsForCurrency(currency)],
      };
    }
    return {
      accounts: billingFinancialBankTransferConfig.listBankInstructions(),
    };
  },

  async listObligations(input: {
    companyId: string;
    currency?: string;
    status?: string;
    dueAtFrom?: Date | string;
    dueAtTo?: Date | string;
    limit?: number;
    offset?: number;
    referenceNow?: Date | string;
  }): Promise<BillingFinancialClientObligationListResult> {
    assertUuid(input.companyId, "companyId");
    const admin = await billingFinancialAdminService.listFinancialObligations({
      companyId: input.companyId,
      currency: input.currency,
      status: assertFinancialStatus(input.status),
      dueAtFrom: input.dueAtFrom,
      dueAtTo: input.dueAtTo,
      limit: input.limit,
      offset: input.offset,
      referenceNow: input.referenceNow,
    });
    return {
      items: admin.items.map(toClientObligationListItem),
      total: admin.total,
      limit: admin.limit,
      offset: admin.offset,
    };
  },

  async getObligationDetail(input: {
    companyId: string;
    obligationId: string;
    referenceNow?: Date | string;
  }): Promise<BillingFinancialClientObligationDetail> {
    assertUuid(input.companyId, "companyId");
    assertUuid(input.obligationId, "obligationId");
    const admin = await billingFinancialAdminService.getFinancialObligationDetail({
      companyId: input.companyId,
      obligationId: input.obligationId,
      referenceNow: input.referenceNow,
    });
    return toClientObligationDetail({
      obligation: admin.obligation,
      balance: admin.balance,
      movements: admin.movements,
    });
  },

  async getCompanySummary(input: {
    companyId: string;
    referenceNow?: Date | string;
  }): Promise<BillingFinancialClientCompanySummary> {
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
      const byCurrency = new Map<string, BillingFinancialClientSummaryByCurrency>();
      for (const scope of scopes.values()) {
        const balance = deriveBillingFinancialObligationBalance({
          obligation: scope.obligation,
          movements: scope.movements,
          referenceNow,
        });
        const entry =
          byCurrency.get(balance.currency) ??
          ({
            currency: balance.currency,
            obligationCount: 0,
            totalOriginalAmount: "0",
            totalNetPaidAmount: "0",
            totalPendingBalance: "0",
            totalOverduePendingBalance: "0",
            nextFutureDueAt: null,
            earliestOverdueDueAt: null,
            statusCounts: {
              PENDING: 0,
              PARTIAL: 0,
              PAID: 0,
              OVERDUE: 0,
            },
          } satisfies BillingFinancialClientSummaryByCurrency);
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
        if (
          balance.status !== "PAID" &&
          !isZeroDecimal(balance.pendingBalance)
        ) {
          if (balance.isOverdue) {
            if (
              !entry.earliestOverdueDueAt ||
              new Date(balance.dueAt).getTime() <
                new Date(entry.earliestOverdueDueAt).getTime()
            ) {
              entry.earliestOverdueDueAt = balance.dueAt;
            }
          } else if (
            !entry.nextFutureDueAt ||
            new Date(balance.dueAt).getTime() < new Date(entry.nextFutureDueAt).getTime()
          ) {
            entry.nextFutureDueAt = balance.dueAt;
          }
        }
        byCurrency.set(balance.currency, entry);
      }
      await transaction.commit();
      const contractSummary = await resolveClientContractSummary(input.companyId, referenceNow);
      let promotionSummary: BillingFinancialClientCompanySummary["promotionSummary"] = null;
      try {
        const promotionPortal = await billingCommercialPromotionClientService.getPortalContext(
          input.companyId,
        );
        promotionSummary =
          promotionPortal.adhesion == null
            ? null
            : {
                promotionDisplayName: promotionPortal.promotionDisplayName,
                promotionCode: promotionPortal.promotionCode,
                adhesionStatus: promotionPortal.adhesion.adhesion.status,
                acceptanceRequired: promotionPortal.acceptanceRequired,
                acceptanceRecorded: promotionPortal.acceptanceRecorded,
              };
      } catch (error) {
        systemLogger.warn({
          module: "billing-financial-client",
          message: "No se pudo adjuntar promotionSummary al resumen financiero.",
          event: "financial-client.promotion-summary-failed",
          companyId: input.companyId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return {
        companyId: input.companyId,
        byCurrency: [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
        contractSummary,
        promotionSummary,
      };
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // preserve root
      }
      throw error;
    }
  },

  async resolveFinancialDebtAlert(companyId: string): Promise<CompanyFinancialDebtAlert | null> {
    assertUuid(companyId, "companyId");
    if (!(await shouldSurfaceFinancialDebt(companyId))) {
      return null;
    }

    const referenceNow = new Date();
    const scanBatchSize = 100;
    let sqlOffset = 0;
    let chosen: CompanyFinancialDebtAlert | null = null;

    for (;;) {
      const batch = await billingFinancialObligationRepository.listForAdminFiltersPaged({
        companyId,
        limit: scanBatchSize,
        offset: sqlOffset,
      });
      if (batch.rows.length === 0) {
        break;
      }

      const movements =
        await billingFinancialTransferMovementRepository.listByCompanyAndObligationIds(
          companyId,
          batch.rows.map((row) => row.id),
        );
      const grouped = new Map<string, typeof movements>();
      for (const movement of movements) {
        const key = movement.billingFinancialObligationId.toUpperCase();
        const list = grouped.get(key) ?? [];
        list.push(movement);
        grouped.set(key, list);
      }

      for (const row of batch.rows) {
        const balance = deriveBillingFinancialObligationBalance({
          obligation: row,
          movements: grouped.get(row.id.toUpperCase()) ?? [],
          referenceNow,
        });
        if (!EXIGIBLE_STATUSES.has(balance.status) || isZeroDecimal(balance.pendingBalance)) {
          continue;
        }
        const candidate: CompanyFinancialDebtAlert = {
          obligationId: row.id,
          pendingBalance: balance.pendingBalance,
          currency: balance.currency,
          dueAt: balance.dueAt,
          status: balance.status,
          isOverdue: balance.isOverdue,
        };
        if (!chosen) {
          chosen = candidate;
          continue;
        }
        if (candidate.isOverdue && !chosen.isOverdue) {
          chosen = candidate;
          continue;
        }
        if (candidate.isOverdue === chosen.isOverdue && new Date(candidate.dueAt).getTime() < new Date(chosen.dueAt).getTime()) {
          chosen = candidate;
        }
      }

      sqlOffset += batch.rows.length;
      if (sqlOffset >= batch.total) {
        break;
      }
    }

    return chosen;
  },
};