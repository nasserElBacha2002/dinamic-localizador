import { publicTrialRegistrationReadiness } from "../../config/public-trial-registration-readiness";
import { billingCommercialAdminService } from "./billing-commercial-admin.service";
import { buildPublicCommercialCatalog } from "../../utils/billing/public-commercial-catalog";
import type { PublicCommercialCatalogPayload } from "../../types/public-commercial-catalog";

export const publicCommercialCatalogService = {
  async getPublicCatalog(): Promise<PublicCommercialCatalogPayload> {
    const referenceAt = new Date();
    const entries = await billingCommercialAdminService.listPlansAvailableForNewPublicSubscription(
      referenceAt,
    );
    let trialRegistrationAvailable = false;
    try {
      const status = await publicTrialRegistrationReadiness.getPublicStatus();
      trialRegistrationAvailable = status.available;
    } catch {
      trialRegistrationAvailable = false;
    }
    return buildPublicCommercialCatalog(entries, referenceAt, { trialRegistrationAvailable });
  },
};