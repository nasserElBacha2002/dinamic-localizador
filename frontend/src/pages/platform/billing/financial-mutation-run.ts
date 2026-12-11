import { runCatalogMutation } from "./catalog-mutation-run";
import { bindFinancialMutationExecution } from "./financial-mutation-execution-binding";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";
import type { FinancialMutationIntent } from "./use-billing-financial-mutation-intent";

type RunFinancialMutationIntent = CatalogMutationIntentHandle &
  Partial<Pick<FinancialMutationIntent, "captureExecutionSnapshot" | "notifyExecutionStateChange">>;

/** Financial admin mutations share the catalog intent lifecycle (in_flight vs uncertain). */
export async function runFinancialMutation<T>(
  intent: RunFinancialMutationIntent,
  setError: (message: string | null) => void,
  action: () => Promise<T>,
  options?: { boundRetry?: boolean },
): Promise<{ ok: true; value: T } | { ok: false; skipped?: boolean }> {
  if (typeof intent.captureExecutionSnapshot !== "function") {
    return runCatalogMutation(intent, setError, action, options);
  }
  const snapshot = intent.captureExecutionSnapshot();
  if (!snapshot) {
    return { ok: false, skipped: true };
  }
  const bound = bindFinancialMutationExecution(snapshot, intent.notifyExecutionStateChange);
  return runCatalogMutation(bound, setError, action, options);
}