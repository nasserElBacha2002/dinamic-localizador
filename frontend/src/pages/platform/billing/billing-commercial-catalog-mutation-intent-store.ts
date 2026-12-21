import {
  createBillingAdminRequestIntent,
  type BillingAdminRequestIntent,
} from "../../../utils/billing-commercial-admin-request-key";

const catalogMutationIntentByUser = new Map<string, BillingAdminRequestIntent>();

/** Stable catalog intent per platform admin; never removed while the app runs. */
export function resolveSharedCommercialCatalogMutationIntent(userId: string): BillingAdminRequestIntent {
  let intent = catalogMutationIntentByUser.get(userId);
  if (!intent) {
    intent = createBillingAdminRequestIntent();
    catalogMutationIntentByUser.set(userId, intent);
  }
  return intent;
}

export function clearResolvedCommercialCatalogMutationIntent(intent: BillingAdminRequestIntent): void {
  if (intent.isLocked()) {
    return;
  }
  intent.release();
}

export function resetSharedCommercialCatalogMutationIntentsForTests(): void {
  catalogMutationIntentByUser.clear();
}

export function sharedCommercialCatalogMutationIntentForTests(userId: string): BillingAdminRequestIntent {
  return resolveSharedCommercialCatalogMutationIntent(userId);
}

export function hasSharedCommercialCatalogMutationIntentForTests(userId: string): boolean {
  return catalogMutationIntentByUser.has(userId);
}