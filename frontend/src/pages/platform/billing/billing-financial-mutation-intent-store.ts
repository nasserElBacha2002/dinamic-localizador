import {
  createBillingAdminRequestIntent,
  type BillingAdminRequestIntent,
} from "../../../utils/billing-commercial-admin-request-key";

export type BillingFinancialMutationIntentSlot = "payment" | "reversal";

const financialMutationIntentByUser = new Map<string, BillingAdminRequestIntent>();

export function financialMutationIntentStoreKey(
  userId: string,
  slot: BillingFinancialMutationIntentSlot,
): string {
  return `${userId}:${slot}`;
}

/** Stable intent object per admin + slot; never removed while the app runs. */
export function resolveSharedFinancialMutationIntent(
  userId: string,
  slot: BillingFinancialMutationIntentSlot,
): BillingAdminRequestIntent {
  const key = financialMutationIntentStoreKey(userId, slot);
  let intent = financialMutationIntentByUser.get(key);
  if (!intent) {
    intent = createBillingAdminRequestIntent();
    financialMutationIntentByUser.set(key, intent);
  }
  return intent;
}

export function clearResolvedFinancialMutationIntent(intent: BillingAdminRequestIntent): void {
  if (intent.isLocked()) {
    return;
  }
  intent.release();
}

export function resetSharedFinancialMutationIntentsForTests(): void {
  financialMutationIntentByUser.clear();
}

export function hasSharedFinancialMutationIntentForTests(
  userId: string,
  slot: BillingFinancialMutationIntentSlot,
): boolean {
  return financialMutationIntentByUser.has(financialMutationIntentStoreKey(userId, slot));
}

export function sharedFinancialMutationIntentForTests(
  userId: string,
  slot: BillingFinancialMutationIntentSlot,
): BillingAdminRequestIntent {
  return resolveSharedFinancialMutationIntent(userId, slot);
}