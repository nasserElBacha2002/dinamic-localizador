import {
  createBillingAdminRequestIntent,
  type BillingAdminRequestIntent,
} from "../../../utils/billing-commercial-admin-request-key";

const commercialMutationIntentByUser = new Map<string, BillingAdminRequestIntent>();

/** Stable intent object per platform admin; never removed while the app runs. */
export function resolveSharedCompanyCommercialMutationIntent(userId: string): BillingAdminRequestIntent {
  let intent = commercialMutationIntentByUser.get(userId);
  if (!intent) {
    intent = createBillingAdminRequestIntent();
    commercialMutationIntentByUser.set(userId, intent);
  }
  return intent;
}

export function clearResolvedCompanyCommercialMutationIntent(intent: BillingAdminRequestIntent): void {
  if (intent.isLocked()) {
    return;
  }
  intent.release();
}

export function resetSharedCompanyCommercialMutationIntentsForTests(): void {
  commercialMutationIntentByUser.clear();
}

export function sharedCompanyCommercialMutationIntentForTests(userId: string): BillingAdminRequestIntent {
  return resolveSharedCompanyCommercialMutationIntent(userId);
}