import type {
  BillingAdminRequestIntent,
  CatalogBoundMutation,
  CatalogMutationIntentScope,
  CatalogMutationOutcome,
} from "../../../utils/billing-commercial-admin-request-key";
import { clearResolvedFinancialMutationIntent } from "./billing-financial-mutation-intent-store";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";

/** Snapshot taken synchronously before the first await of a financial mutation run. */
export type FinancialMutationExecutionSnapshot = {
  engine: BillingAdminRequestIntent;
  intentKey: string;
  ownerUserId: string;
};

function outcomeForSnapshot(engine: BillingAdminRequestIntent, intentKey: string): CatalogMutationOutcome {
  if (engine.key !== intentKey) {
    return "idle";
  }
  return engine.outcome;
}

function boundMutationForSnapshot(
  engine: BillingAdminRequestIntent,
  intentKey: string,
): CatalogBoundMutation | null {
  if (engine.key !== intentKey) {
    return null;
  }
  return engine.getBoundMutation();
}

/**
 * Handle whose lifecycle methods only touch the captured engine/key pair.
 */
export function bindFinancialMutationExecution(
  snapshot: FinancialMutationExecutionSnapshot,
  onStateChange?: () => void,
): CatalogMutationIntentHandle {
  const { engine, intentKey } = snapshot;
  const touch = (): void => {
    onStateChange?.();
  };
  const stillActive = (): boolean => engine.key === intentKey;

  return {
    beginIntent(scope: CatalogMutationIntentScope): string {
      void scope;
      return intentKey;
    },
    clearIntent: () => undefined,
    releaseIntent: () => {
      if (!stillActive()) {
        return;
      }
      engine.release();
      clearResolvedFinancialMutationIntent(engine);
      touch();
    },
    forceClearIntent: () => {
      if (!stillActive()) {
        return;
      }
      engine.forceClear();
      clearResolvedFinancialMutationIntent(engine);
      touch();
    },
    markInFlight: () => {
      if (!stillActive() || engine.outcome === "in_flight") {
        return;
      }
      engine.markInFlight();
      touch();
    },
    markUncertain: () => {
      if (!stillActive() || engine.outcome !== "in_flight") {
        return;
      }
      engine.markUncertain();
      touch();
    },
    markSettled: () => {
      if (!stillActive()) {
        return;
      }
      engine.markSettled();
      touch();
    },
    isIntentLocked: () => stillActive() && engine.isLocked(),
    peekIntent: () => (stillActive() ? engine.key : intentKey),
    peekOutcome: () => outcomeForSnapshot(engine, intentKey),
    peekBoundMutation: () => boundMutationForSnapshot(engine, intentKey),
  };
}