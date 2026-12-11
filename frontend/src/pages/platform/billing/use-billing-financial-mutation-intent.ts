import { useCallback, useMemo, useState } from "react";
import { useAuth } from "../../../hooks/useAuth";
import {
  CatalogMutationIntentLockedError,
  createBillingAdminRequestIntent,
  type CatalogBoundMutation,
  type CatalogMutationIntentScope,
  type CatalogMutationOutcome,
} from "../../../utils/billing-commercial-admin-request-key";
import {
  clearResolvedFinancialMutationIntent,
  resolveSharedFinancialMutationIntent,
  type BillingFinancialMutationIntentSlot,
} from "./billing-financial-mutation-intent-store";
import type { FinancialMutationExecutionSnapshot } from "./financial-mutation-execution-binding";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";

export type { BillingFinancialMutationIntentSlot } from "./billing-financial-mutation-intent-store";

export {
  hasSharedFinancialMutationIntentForTests,
  resetSharedFinancialMutationIntentsForTests as resetBillingFinancialMutationIntentsForTests,
  sharedFinancialMutationIntentForTests,
} from "./billing-financial-mutation-intent-store";

export type FinancialMutationIntent = CatalogMutationIntentHandle & {
  captureExecutionSnapshot: () => FinancialMutationExecutionSnapshot | null;
  notifyExecutionStateChange: () => void;
};

function bindEngine(
  engine: ReturnType<typeof resolveSharedFinancialMutationIntent>,
): CatalogMutationIntentHandle {
  return {
    beginIntent: (scope: CatalogMutationIntentScope) => engine.begin(scope),
    clearIntent: () => engine.clear(),
    releaseIntent: () => engine.release(),
    forceClearIntent: () => engine.forceClear(),
    markInFlight: () => engine.markInFlight(),
    markUncertain: () => engine.markUncertain(),
    markSettled: () => engine.markSettled(),
    isIntentLocked: () => engine.isLocked(),
    peekIntent: () => engine.key,
    peekOutcome: (): CatalogMutationOutcome => engine.outcome,
    peekBoundMutation: (): CatalogBoundMutation | null => engine.getBoundMutation(),
  };
}

/**
 * Persists uncertain financial mutations per authenticated platform admin across
 * section unmounts. Engine instance is stable per admin + slot for the app lifetime.
 */
export function useBillingFinancialMutationIntent(
  slot: BillingFinancialMutationIntentSlot,
): FinancialMutationIntent {
  const { user } = useAuth();
  const [ephemeralIntent] = useState(() => createBillingAdminRequestIntent());
  const [renderTick, setRenderTick] = useState(0);

  const sessionUserId = user?.id && user.isPlatformAdmin ? user.id : null;

  const engine =
    sessionUserId !== null
      ? resolveSharedFinancialMutationIntent(sessionUserId, slot)
      : ephemeralIntent;

  const bumpRender = useCallback(() => {
    setRenderTick((value) => value + 1);
  }, []);

  const notifyExecutionStateChange = useCallback(() => {
    bumpRender();
  }, [bumpRender]);

  const captureExecutionSnapshot = useCallback((): FinancialMutationExecutionSnapshot | null => {
    if (!sessionUserId) {
      return null;
    }
    const intentKey = engine.key;
    if (!intentKey) {
      return null;
    }
    return {
      engine,
      intentKey,
      ownerUserId: sessionUserId,
    };
  }, [engine, sessionUserId]);

  const beginIntent = useCallback(
    (scope: CatalogMutationIntentScope): string => {
      if (!sessionUserId) {
        throw new CatalogMutationIntentLockedError();
      }
      return engine.begin(scope);
    },
    [engine, sessionUserId],
  );

  const clearIntent = useCallback(() => {
    if (!sessionUserId) {
      return;
    }
    engine.clear();
    clearResolvedFinancialMutationIntent(engine);
    bumpRender();
  }, [engine, sessionUserId, bumpRender]);

  const releaseIntent = useCallback(() => {
    if (!sessionUserId) {
      return;
    }
    if (engine.outcome === "uncertain") {
      return;
    }
    engine.release();
    clearResolvedFinancialMutationIntent(engine);
    bumpRender();
  }, [engine, sessionUserId, bumpRender]);

  const forceClearIntent = useCallback(() => {
    if (!sessionUserId) {
      ephemeralIntent.forceClear();
      bumpRender();
      return;
    }
    engine.forceClear();
    clearResolvedFinancialMutationIntent(engine);
    bumpRender();
  }, [engine, ephemeralIntent, sessionUserId, bumpRender]);

  const markInFlight = useCallback(() => {
    if (!sessionUserId) {
      return;
    }
    engine.markInFlight();
    bumpRender();
  }, [engine, sessionUserId, bumpRender]);

  const markUncertain = useCallback(() => {
    if (!sessionUserId) {
      return;
    }
    engine.markUncertain();
    bumpRender();
  }, [engine, sessionUserId, bumpRender]);

  const markSettled = useCallback(() => {
    if (!sessionUserId) {
      return;
    }
    engine.markSettled();
    bumpRender();
  }, [engine, sessionUserId, bumpRender]);

  const isIntentLocked = useCallback(() => {
    if (!sessionUserId) {
      return false;
    }
    return engine.isLocked();
  }, [engine, sessionUserId]);

  const peekIntent = useCallback(() => {
    if (!sessionUserId) {
      return null;
    }
    void renderTick;
    return engine.key;
  }, [engine, sessionUserId, renderTick]);

  const peekOutcome = useCallback((): CatalogMutationOutcome => {
    if (!sessionUserId) {
      return "idle";
    }
    void renderTick;
    return engine.outcome;
  }, [engine, sessionUserId, renderTick]);

  const peekBoundMutation = useCallback((): CatalogBoundMutation | null => {
    if (!sessionUserId) {
      return null;
    }
    void renderTick;
    return engine.getBoundMutation();
  }, [engine, sessionUserId, renderTick]);

  return useMemo(
    () => ({
      beginIntent,
      clearIntent,
      releaseIntent,
      forceClearIntent,
      markInFlight,
      markUncertain,
      markSettled,
      isIntentLocked,
      peekIntent,
      peekOutcome,
      peekBoundMutation,
      captureExecutionSnapshot,
      notifyExecutionStateChange,
    }),
    [
      beginIntent,
      clearIntent,
      releaseIntent,
      forceClearIntent,
      markInFlight,
      markUncertain,
      markSettled,
      isIntentLocked,
      peekIntent,
      peekOutcome,
      peekBoundMutation,
      captureExecutionSnapshot,
      notifyExecutionStateChange,
    ],
  );
}

export function billingFinancialMutationIntentEngineForTests(
  userId: string,
  slot: BillingFinancialMutationIntentSlot,
): CatalogMutationIntentHandle {
  return bindEngine(resolveSharedFinancialMutationIntent(userId, slot));
}