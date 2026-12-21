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
  clearResolvedCommercialCatalogMutationIntent,
  resolveSharedCommercialCatalogMutationIntent,
} from "./billing-commercial-catalog-mutation-intent-store";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";

export {
  hasSharedCommercialCatalogMutationIntentForTests,
  resetSharedCommercialCatalogMutationIntentsForTests as resetCommercialCatalogMutationIntentsForTests,
  sharedCommercialCatalogMutationIntentForTests,
} from "./billing-commercial-catalog-mutation-intent-store";

/**
 * Persists uncertain catalog mutations per authenticated platform admin across tab unmounts.
 */
export function useCommercialCatalogMutationIntent(): CatalogMutationIntentHandle {
  const { user } = useAuth();
  const [ephemeralIntent] = useState(() => createBillingAdminRequestIntent());
  const [renderTick, setRenderTick] = useState(0);

  const sessionUserId = user?.id && user.isPlatformAdmin ? user.id : null;

  const engine =
    sessionUserId !== null
      ? resolveSharedCommercialCatalogMutationIntent(sessionUserId)
      : ephemeralIntent;

  const bumpRender = useCallback(() => {
    setRenderTick((value) => value + 1);
  }, []);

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
    clearResolvedCommercialCatalogMutationIntent(engine);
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
    clearResolvedCommercialCatalogMutationIntent(engine);
    bumpRender();
  }, [engine, sessionUserId, bumpRender]);

  const forceClearIntent = useCallback(() => {
    if (!sessionUserId) {
      ephemeralIntent.forceClear();
      bumpRender();
      return;
    }
    engine.forceClear();
    clearResolvedCommercialCatalogMutationIntent(engine);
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
    ],
  );
}