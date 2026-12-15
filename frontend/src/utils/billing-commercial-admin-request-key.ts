/** Idempotency key for a single catalog admin mutation intent (stable across retries). */
export function createBillingAdminRequestKey(scope = "catalog"): string {
  const suffix =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${scope}-${suffix}`.slice(0, 128);
}

export type BillingCatalogAdminOperation =
  | "CREATE_PLAN"
  | "UPDATE_PLAN"
  | "CREATE_TIER"
  | "UPDATE_TIER"
  | "PUBLISH_PRICE"
  | "CREATE_NEGOTIATED_AGREEMENT"
  | "MODIFY_CONTRACTUAL_TERMS"
  | "REGISTER_COMMERCIAL_BENEFIT"
  | "CREATE_COMMERCIAL_ONBOARDING"
  | "EXTEND_COMPANY_TRIAL"
  | "CONVERT_COMPANY_TRIAL"
  | "REVOKE_PERMANENT_EXEMPTION"
  | "REGISTER_FINANCIAL_PAYMENT"
  | "REGISTER_FINANCIAL_REVERSAL";

export type CatalogMutationIntentScope = {
  operation: BillingCatalogAdminOperation;
  resourceId: string;
  /** Mutation body without adminRequestKey — must match API payload shape. */
  payload: Record<string, unknown>;
};

export type CatalogMutationOutcome = "idle" | "in_flight" | "uncertain" | "settled";

export class CatalogMutationIntentLockedError extends Error {
  constructor() {
    super("La solicitud anterior aún no tiene resultado confirmado.");
    this.name = "CatalogMutationIntentLockedError";
  }
}

/** Stable digest for binding adminRequestKey to a normalized mutation payload. */
export function stableCatalogPayloadDigest(payload: Record<string, unknown>): string {
  const keys = Object.keys(payload).sort();
  const normalized: Record<string, unknown> = {};
  for (const key of keys) {
    normalized[key] = payload[key];
  }
  return JSON.stringify(normalized);
}

export type CatalogBoundMutation = CatalogMutationIntentScope & {
  adminRequestKey: string;
};

export type BillingAdminRequestIntent = {
  key: string | null;
  boundScopeId: string | null;
  outcome: CatalogMutationOutcome;
  isLocked: () => boolean;
  begin: (scope: CatalogMutationIntentScope) => string;
  getBoundMutation: () => CatalogBoundMutation | null;
  markInFlight: () => void;
  markUncertain: () => void;
  markSettled: () => void;
  release: () => void;
  clear: () => void;
  forceClear: () => void;
};

export function createBillingAdminRequestIntent(initialKey: string | null = null): BillingAdminRequestIntent {
  let key = initialKey;
  let boundScopeId: string | null = null;
  let boundScope: CatalogMutationIntentScope | null = null;
  let outcome: CatalogMutationOutcome = "idle";

  const scopeId = (scope: CatalogMutationIntentScope): string =>
    `${scope.operation}:${scope.resourceId}:${stableCatalogPayloadDigest(scope.payload)}`;

  const isLocked = (): boolean => outcome === "in_flight" || outcome === "uncertain";

  return {
    get key() {
      return key;
    },
    get boundScopeId() {
      return boundScopeId;
    },
    get outcome() {
      return outcome;
    },
    isLocked,
    getBoundMutation(): CatalogBoundMutation | null {
      if (!key || !boundScope) {
        return null;
      }
      return { ...boundScope, adminRequestKey: key };
    },
    begin(scope: CatalogMutationIntentScope) {
      const nextScopeId = scopeId(scope);
      if (isLocked()) {
        if (boundScopeId !== nextScopeId) {
          throw new CatalogMutationIntentLockedError();
        }
        if (!key) {
          key = createBillingAdminRequestKey();
        }
        return key;
      }

      if (boundScopeId !== null && boundScopeId !== nextScopeId) {
        key = null;
      }
      boundScopeId = nextScopeId;
      boundScope = scope;
      outcome = "idle";
      if (!key) {
        key = createBillingAdminRequestKey();
      }
      return key;
    },
    markInFlight() {
      outcome = "in_flight";
    },
    markUncertain() {
      outcome = "uncertain";
    },
    markSettled() {
      outcome = "settled";
    },
    release() {
      key = null;
      boundScopeId = null;
      boundScope = null;
      outcome = "idle";
    },
    clear() {
      if (isLocked()) {
        return;
      }
      key = null;
      boundScopeId = null;
      boundScope = null;
      outcome = "idle";
    },
    forceClear() {
      key = null;
      boundScopeId = null;
      boundScope = null;
      outcome = "idle";
    },
  };
}