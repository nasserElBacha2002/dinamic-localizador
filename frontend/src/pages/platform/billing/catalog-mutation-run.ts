import {
  getApiErrorMessage,
  shouldPreserveUncertainCatalogIntent,
} from "../../../utils/errors";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";

export async function runCatalogMutation<T>(
  intent: CatalogMutationIntentHandle,
  setError: (message: string | null) => void,
  action: () => Promise<T>,
  options?: { boundRetry?: boolean },
): Promise<{ ok: true; value: T } | { ok: false; skipped?: boolean }> {
  if (intent.peekOutcome() === "in_flight") {
    return { ok: false, skipped: true };
  }
  if (options?.boundRetry && intent.peekOutcome() !== "uncertain") {
    return { ok: false, skipped: true };
  }
  intent.markInFlight();
  setError(null);
  try {
    const value = await action();
    intent.markSettled();
    intent.releaseIntent();
    return { ok: true, value };
  } catch (error) {
    if (shouldPreserveUncertainCatalogIntent(error, Boolean(options?.boundRetry))) {
      intent.markUncertain();
    } else {
      intent.markSettled();
    }
    setError(getApiErrorMessage(error));
    return { ok: false };
  }
}