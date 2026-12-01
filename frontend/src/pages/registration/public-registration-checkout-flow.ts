import type { PublicRegistrationConflictResolution } from "./public-registration-conflict";

export type CheckoutOfferRefreshOutcome =
  | { kind: "refreshed"; userMessage: string }
  | { kind: "validation_failed" }
  | { kind: "not_applicable" };

/**
 * After a checkout 409 that requires re-validation, never overwrite a specific validation error
 * with the original checkout message.
 */
export function resolveCheckoutOfferRefresh(
  resolution: PublicRegistrationConflictResolution | null,
  refreshedOffer: unknown,
): CheckoutOfferRefreshOutcome {
  if (!resolution || resolution.action !== "refresh_offer") {
    return { kind: "not_applicable" };
  }
  if (refreshedOffer) {
    return { kind: "refreshed", userMessage: resolution.userMessage };
  }
  return { kind: "validation_failed" };
}