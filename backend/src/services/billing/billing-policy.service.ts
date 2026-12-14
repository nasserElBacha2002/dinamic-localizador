import sql from "mssql";
import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";
import { billingCommercialModalityService } from "./billing-commercial-modality.service";
import { billingFinancialSuspensionRepository } from "../../repositories/billing/billing-financial-suspension.repository";
import { applyFinancialSuspensionPolicyOverlay } from "./billing-financial-suspension-policy";
import { shouldExposeEffectiveFinancialSuspension } from "../../utils/billing/billing-financial-suspension-enforcement";
import { acquireCompanyFinancialLock } from "../../utils/billing/billing-financial-scope";
import { AppError } from "../../errors/app-error";

/**
 * Central commercial policy resolution (DIN-584).
 * Lifecycle admin and security controls override commercial modality elsewhere.
 */
export const billingPolicyService = {
  async getCompanyBillingPolicy(companyId: string): Promise<CompanyBillingPolicy> {
    const policy = await billingCommercialModalityService.resolveCompanyBillingPolicy(companyId);
    if (!shouldExposeEffectiveFinancialSuspension()) {
      return applyFinancialSuspensionPolicyOverlay(policy, null);
    }
    const openSuspension =
      await billingFinancialSuspensionRepository.findOpenAutomaticByCompany(companyId);
    return applyFinancialSuspensionPolicyOverlay(policy, openSuspension);
  },

  async getCompanyBillingPolicyInTransaction(
    transaction: sql.Transaction,
    companyId: string,
    at: Date = new Date(),
  ): Promise<CompanyBillingPolicy> {
    const policy = await billingCommercialModalityService.resolveCompanyBillingPolicyInTransaction(
      transaction,
      companyId,
      at,
    );
    if (!shouldExposeEffectiveFinancialSuspension()) {
      return applyFinancialSuspensionPolicyOverlay(policy, null);
    }
    await acquireCompanyFinancialLock(
      transaction,
      companyId,
      new AppError(409, "BILLING_FINANCIAL_MOVEMENT_LOCK_TIMEOUT", "No se pudo leer la política financiera."),
    );
    const openSuspension =
      await billingFinancialSuspensionRepository.findOpenAutomaticByCompanyInTransaction(
        transaction,
        companyId,
      );
    return applyFinancialSuspensionPolicyOverlay(policy, openSuspension);
  },
};