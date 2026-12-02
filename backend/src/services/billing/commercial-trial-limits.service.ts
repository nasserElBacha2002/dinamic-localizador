import sql from "mssql";
import { defaultTrialLocationMax } from "../../constants/billing-trial";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import { serviceRepository } from "../../repositories/locations/service.repository";
import { billingPolicyService } from "./billing-policy.service";

export const commercialTrialLimitsService = {
  async assertCanCreateOperationalLocation(companyId: string): Promise<void> {
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      await this.assertCanCreateOperationalLocationInTransaction(transaction, companyId);
      await transaction.commit();
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // preserve root
      }
      throw error;
    }
  },

  async assertCanCreateOperationalLocationInTransaction(
    transaction: sql.Transaction,
    companyId: string,
    additionalActive: number = 1,
  ): Promise<void> {
    const policy = await billingPolicyService.getCompanyBillingPolicyInTransaction(
      transaction,
      companyId,
    );
    if (policy.operationalRestriction !== "TRIAL_LIMITS") {
      return;
    }

    const locationMax = defaultTrialLocationMax();
    const activeCount = await serviceRepository.countActiveByCompanyInTransaction(
      transaction,
      companyId,
    );
    if (activeCount + additionalActive > locationMax) {
      throw new AppError(
        409,
        "COMMERCIAL_TRIAL_LOCATION_LIMIT",
        `Durante la prueba solo podés tener hasta ${locationMax} ubicaciones operativas activas.`,
      );
    }
  },
};