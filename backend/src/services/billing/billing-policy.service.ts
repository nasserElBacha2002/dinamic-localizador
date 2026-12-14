import sql from "mssql";
import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";
import { billingCommercialModalityService } from "./billing-commercial-modality.service";
import { billingFinancialSuspensionRepository } from "../../repositories/billing/billing-financial-suspension.repository";
import { applyFinancialSuspensionPolicyOverlay } from "./billing-financial-suspension-policy";

/**
 * Central commercial policy resolution (DIN-584).
 * Lifecycle admin and security controls override commercial modality elsewhere.
 */
export const billingPolicyService = {
  async getCompanyBillingPolicy(companyId: string): Promise<CompanyBillingPolicy> {
    const policy = await billingCommercialModalityService.resolveCompanyBillingPolicy(companyId);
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
    const openSuspension =
      await billingFinancialSuspensionRepository.findOpenAutomaticByCompanyInTransaction(
        transaction,
        companyId,
      );
    return applyFinancialSuspensionPolicyOverlay(policy, openSuspension);
  },
};