import type {
  BillingCatalogAdminOperation,
  CatalogBoundMutation,
} from "../../../utils/billing-commercial-admin-request-key";
import type {
  BillingPlanCatalogEntry,
  CreateBillingPlanInput,
  CreateBillingPlanTierInput,
  PublishBillingCatalogPriceInput,
  UpdateBillingPlanInput,
  UpdateBillingPlanTierInput,
} from "../../../types/billing-commercial-catalog";
import { runCatalogMutation } from "./catalog-mutation-run";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";

export const CREATE_PLAN_BOUND_RESOURCE_ID = "new";

export type CatalogBoundRetryScope = {
  operation: BillingCatalogAdminOperation;
  resourceId: string;
};

export function catalogBoundMatchesResource(
  bound: CatalogBoundMutation | null | undefined,
  operation: BillingCatalogAdminOperation,
  resourceId: string,
): bound is CatalogBoundMutation {
  return Boolean(bound && bound.operation === operation && bound.resourceId === resourceId);
}

export function describeCatalogBoundResource(bound: CatalogBoundMutation): string {
  switch (bound.operation) {
    case "CREATE_PLAN":
      return "creación de plan comercial";
    case "UPDATE_PLAN":
      return `edición del plan ${bound.resourceId}`;
    case "CREATE_TIER":
      return `alta de escalón (plan ${bound.resourceId})`;
    case "UPDATE_TIER":
      return `edición del escalón ${bound.resourceId}`;
    case "PUBLISH_PRICE":
      return `publicación de precio (escalón ${bound.resourceId})`;
    default:
      return "operación de catálogo";
  }
}

type BoundRetryHooks = {
  intent: CatalogMutationIntentHandle;
  setError: (message: string | null) => void;
  createPlan: (input: CreateBillingPlanInput) => Promise<unknown>;
  updatePlan: (planId: string, patch: UpdateBillingPlanInput) => Promise<unknown>;
  createTier: (planId: string, input: CreateBillingPlanTierInput) => Promise<unknown>;
  updateTier: (tierId: string, patch: UpdateBillingPlanTierInput) => Promise<unknown>;
  publishPrice: (tierId: string, body: PublishBillingCatalogPriceInput) => Promise<unknown>;
};

export async function retryBoundCatalogMutation(
  bound: CatalogBoundMutation,
  hooks: BoundRetryHooks,
  scope?: CatalogBoundRetryScope,
): Promise<boolean> {
  if (scope && !catalogBoundMatchesResource(bound, scope.operation, scope.resourceId)) {
    hooks.setError("La solicitud pendiente pertenece a otro recurso u operación.");
    return false;
  }
  const { adminRequestKey, operation, resourceId, payload } = bound;
  const body = { ...payload, adminRequestKey };

  const action = async (): Promise<unknown> => {
    switch (operation) {
      case "CREATE_PLAN":
        return hooks.createPlan({
          planCode: String(payload.planCode),
          displayName: String(payload.displayName),
          description: (payload.description as string | null) ?? null,
          marketingBadge: (payload.marketingBadge as string | null | undefined) ?? null,
          marketingDrive: (payload.marketingDrive as string | null | undefined) ?? null,
          marketingDescription: (payload.marketingDescription as string | null | undefined) ?? null,
          marketingFeatures: (payload.marketingFeatures as string[] | null | undefined) ?? null,
          planKind: payload.planKind as BillingPlanCatalogEntry["planKind"],
          sortOrder: Number(payload.sortOrder),
          isActive: Boolean(payload.isActive),
          adminRequestKey,
        });
      case "UPDATE_PLAN":
        return hooks.updatePlan(resourceId, body as UpdateBillingPlanInput);
      case "CREATE_TIER":
        return hooks.createTier(resourceId, body as CreateBillingPlanTierInput);
      case "UPDATE_TIER":
        return hooks.updateTier(resourceId, body as UpdateBillingPlanTierInput);
      case "PUBLISH_PRICE":
        return hooks.publishPrice(resourceId, body as PublishBillingCatalogPriceInput);
      default:
        throw new Error(`Operación no soportada: ${operation}`);
    }
  };

  const result = await runCatalogMutation(hooks.intent, hooks.setError, action, { boundRetry: true });
  return result.ok;
}