import { defaultTrialLocationMax, defaultTrialSeatMax } from "../../constants/billing-trial";
import { getPool } from "../../database/connection";
import { employeeRepository } from "../../repositories/employees/employee.repository";
import { serviceRepository } from "../../repositories/locations/service.repository";
import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";
import { billingPolicyService } from "./billing-policy.service";
import { billingFinancialClientService } from "./billing-financial-client.service";
import { systemLogger } from "../../utils/system-logs/logger";
import type { CompanyFinancialDebtAlert } from "../../types/billing-financial-client";
import type {
  FinancialSuspensionDetailedView,
  FinancialSuspensionPublicView,
} from "../../types/billing-financial-suspension";
import { billingFinancialSuspensionService } from "./billing-financial-suspension.service";
import sql from "mssql";

export type CompanyCommercialWorkspace = {
  companyId: string;
  billingPolicy: CompanyBillingPolicy;
  trialDaysRemaining: number | null;
  trialEndsAt: string | null;
  trialStartedAt: string | null;
  seatMax: number | null;
  seatsUsed: number | null;
  locationLimit: number | null;
  locationsUsed: number | null;
  contactHref: string | null;
  financialDebtAlert?: CompanyFinancialDebtAlert | null;
  financialSuspensionPublic?: FinancialSuspensionPublicView | null;
  financialSuspensionRecord?: FinancialSuspensionPublicView | null;
  financialSuspensionView?: FinancialSuspensionDetailedView | null;
};

const computeTrialDaysRemaining = (trialEndsAt: string | null): number | null => {
  if (!trialEndsAt) {
    return null;
  }
  const endsMs = new Date(trialEndsAt).getTime();
  if (Number.isNaN(endsMs)) {
    return null;
  }
  return Math.max(0, Math.ceil((endsMs - Date.now()) / (24 * 60 * 60 * 1000)));
};

export const commercialWorkspaceService = {
  async getCompanyCommercialWorkspace(
    companyId: string,
    options?: {
      includeFinancialDebtAlert?: boolean;
      includeFinancialSuspensionAmounts?: boolean;
    },
  ): Promise<CompanyCommercialWorkspace> {
    const billingPolicy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    const trialEndsAt = billingPolicy.trialEndsAt;
    const trialStartedAt = billingPolicy.trialStartedAt;

    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    let seatsUsed: number | null = null;
    let locationsUsed: number | null = null;
    try {
      seatsUsed = await employeeRepository.countActiveInTransaction(companyId, transaction);
      locationsUsed = await serviceRepository.countActiveByCompanyInTransaction(transaction, companyId);
      await transaction.commit();
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // preserve root
      }
      throw error;
    }

    const trialLimits =
      billingPolicy.operationalRestriction === "TRIAL_LIMITS" ||
      billingPolicy.commercialModality === "TRIAL";

    const workspace: CompanyCommercialWorkspace = {
      companyId,
      billingPolicy,
      trialDaysRemaining: computeTrialDaysRemaining(trialEndsAt),
      trialEndsAt,
      trialStartedAt,
      seatMax: trialLimits ? defaultTrialSeatMax() : null,
      seatsUsed: trialLimits ? seatsUsed : null,
      locationLimit: trialLimits ? defaultTrialLocationMax() : null,
      locationsUsed: trialLimits ? locationsUsed : null,
      contactHref: "/settings/company",
    };

    if (options?.includeFinancialDebtAlert) {
      try {
        workspace.financialDebtAlert =
          await billingFinancialClientService.resolveFinancialDebtAlert(companyId);
      } catch (error) {
        systemLogger.warn({
          module: "commercial-workspace",
          message: "No se pudo resolver el banner de deuda financiera.",
          event: "commercial-workspace.financial-debt-alert-failed",
          companyId,
          error: error instanceof Error ? error.message : String(error),
        });
        workspace.financialDebtAlert = null;
      }
    }

    try {
      const suspensionHistory =
        await billingFinancialSuspensionService.listCompanySuspensionHistory(companyId);
      workspace.financialSuspensionPublic = billingFinancialSuspensionService.buildPublicView(
        suspensionHistory.active,
      );
      if (options?.includeFinancialSuspensionAmounts) {
        workspace.financialSuspensionRecord = suspensionHistory.active
          ? { active: true, startedAt: suspensionHistory.active.startedAt }
          : { active: false, startedAt: null };
      }
      workspace.financialSuspensionView =
        options?.includeFinancialSuspensionAmounts && workspace.financialSuspensionPublic?.active
          ? await billingFinancialSuspensionService.buildLiveCausalDetailedView(
              companyId,
              suspensionHistory.active,
            )
          : null;
    } catch (error) {
      systemLogger.warn({
        module: "commercial-workspace",
        message: "No se pudo resolver el estado de suspensión financiera.",
        event: "commercial-workspace.financial-suspension-failed",
        companyId,
        error: error instanceof Error ? error.message : String(error),
      });
      workspace.financialSuspensionPublic = null;
      workspace.financialSuspensionView = null;
    }

    return workspace;
  },
};