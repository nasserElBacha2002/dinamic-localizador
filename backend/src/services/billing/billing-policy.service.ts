import sql from "mssql";
import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";
import { billingCommercialModalityService } from "./billing-commercial-modality.service";

/**
 * Central commercial policy resolution (DIN-584).
 * Lifecycle admin and security controls override commercial modality elsewhere.
 */
export const billingPolicyService = {
  async getCompanyBillingPolicy(companyId: string): Promise<CompanyBillingPolicy> {
    return billingCommercialModalityService.resolveCompanyBillingPolicy(companyId);
  },

  async getCompanyBillingPolicyInTransaction(
    transaction: sql.Transaction,
    companyId: string,
    at: Date = new Date(),
  ): Promise<CompanyBillingPolicy> {
    return billingCommercialModalityService.resolveCompanyBillingPolicyInTransaction(
      transaction,
      companyId,
      at,
    );
  },
};