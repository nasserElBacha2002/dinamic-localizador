import { useCallback, useMemo, useRef } from "react";
import {
  createBillingAdminRequestIntent,
  type CatalogBoundMutation,
  type CatalogMutationIntentScope,
  type CatalogMutationOutcome,
} from "../../../utils/billing-commercial-admin-request-key";

export type CatalogMutationIntentHandle = {
  beginIntent: (scope: CatalogMutationIntentScope) => string;
  clearIntent: () => void;
  releaseIntent: () => void;
  forceClearIntent: () => void;
  markInFlight: () => void;
  markUncertain: () => void;
  markSettled: () => void;
  isIntentLocked: () => boolean;
  peekIntent: () => string | null;
  peekOutcome: () => CatalogMutationOutcome;
  peekBoundMutation: () => CatalogBoundMutation | null;
};

/**
 * Binds adminRequestKey to operation + resource + normalized payload; reuses on identical retries.
 */
export function useCatalogMutationIntent(): CatalogMutationIntentHandle {
  const intentRef = useRef(createBillingAdminRequestIntent());

  const clearIntent = useCallback(() => {
    intentRef.current.clear();
  }, []);

  const releaseIntent = useCallback(() => {
    intentRef.current.release();
  }, []);

  const forceClearIntent = useCallback(() => {
    intentRef.current.forceClear();
  }, []);

  const beginIntent = useCallback((scope: CatalogMutationIntentScope): string => {
    return intentRef.current.begin(scope);
  }, []);

  const markInFlight = useCallback(() => {
    intentRef.current.markInFlight();
  }, []);

  const markUncertain = useCallback(() => {
    intentRef.current.markUncertain();
  }, []);

  const markSettled = useCallback(() => {
    intentRef.current.markSettled();
  }, []);

  const isIntentLocked = useCallback(() => intentRef.current.isLocked(), []);

  const peekIntent = useCallback(() => intentRef.current.key, []);

  const peekOutcome = useCallback(() => intentRef.current.outcome, []);

  const peekBoundMutation = useCallback(() => intentRef.current.getBoundMutation(), []);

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