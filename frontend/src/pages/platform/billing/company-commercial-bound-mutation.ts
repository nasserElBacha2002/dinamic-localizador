import type {
  BillingCatalogAdminOperation,
  CatalogBoundMutation,
} from "../../../utils/billing-commercial-admin-request-key";
import type {
  CreateNegotiatedAgreementInput,
  ModifyContractualTermsInput,
  RegisterCommercialBenefitInput,
} from "../../../types/billing-company-commercial";
import { runCatalogMutation } from "./catalog-mutation-run";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";
import { catalogBoundMatchesResource } from "./catalog-bound-mutation";

export type CompanyCommercialBoundRetryScope = {
  operation: BillingCatalogAdminOperation;
  resourceId: string;
};

export function companyCommercialResourceId(companyId: string, subscriptionId?: string | null): string {
  if (subscriptionId) {
    return `${companyId}:${subscriptionId}`;
  }
  return companyId;
}

export function parseCompanyCommercialResourceId(resourceId: string): {
  companyId: string;
  subscriptionId: string | null;
} {
  const split = resourceId.indexOf(":");
  if (split === -1) {
    return { companyId: resourceId, subscriptionId: null };
  }
  return {
    companyId: resourceId.slice(0, split),
    subscriptionId: resourceId.slice(split + 1) || null,
  };
}

export function describeCompanyCommercialBoundResource(bound: CatalogBoundMutation): string {
  const { companyId, subscriptionId } = parseCompanyCommercialResourceId(bound.resourceId);
  switch (bound.operation) {
    case "CREATE_NEGOTIATED_AGREEMENT":
      return `acuerdo comercial (empresa ${companyId})`;
    case "MODIFY_CONTRACTUAL_TERMS":
      return `revisión contractual (empresa ${companyId}, suscripción ${subscriptionId ?? "?"})`;
    case "REGISTER_COMMERCIAL_BENEFIT":
      return `beneficio comercial (empresa ${companyId}, suscripción ${subscriptionId ?? "?"})`;
    default:
      return "operación comercial";
  }
}

type CompanyCommercialBoundRetryHooks = {
  intent: CatalogMutationIntentHandle;
  setError: (message: string | null) => void;
  companyId: string;
  createAgreement: (input: CreateNegotiatedAgreementInput) => Promise<unknown>;
  modifyTerms: (subscriptionId: string, input: ModifyContractualTermsInput) => Promise<unknown>;
  registerBenefit: (subscriptionId: string, input: RegisterCommercialBenefitInput) => Promise<unknown>;
};

export async function retryBoundCompanyCommercialMutation(
  bound: CatalogBoundMutation,
  hooks: CompanyCommercialBoundRetryHooks,
  scope?: CompanyCommercialBoundRetryScope,
): Promise<boolean> {
  if (scope && !catalogBoundMatchesResource(bound, scope.operation, scope.resourceId)) {
    hooks.setError("La solicitud pendiente pertenece a otro recurso u operación.");
    return false;
  }

  const { companyId, subscriptionId } = parseCompanyCommercialResourceId(bound.resourceId);
  if (companyId !== hooks.companyId) {
    hooks.setError("La solicitud pendiente pertenece a otra empresa.");
    return false;
  }

  const { adminRequestKey, operation, payload } = bound;
  const body = { ...payload, adminRequestKey };

  const action = async (): Promise<unknown> => {
    switch (operation) {
      case "CREATE_NEGOTIATED_AGREEMENT":
        return hooks.createAgreement(body as CreateNegotiatedAgreementInput);
      case "MODIFY_CONTRACTUAL_TERMS":
        if (!subscriptionId) {
          throw new Error("Suscripción requerida para reintentar.");
        }
        return hooks.modifyTerms(subscriptionId, body as ModifyContractualTermsInput);
      case "REGISTER_COMMERCIAL_BENEFIT":
        if (!subscriptionId) {
          throw new Error("Suscripción requerida para reintentar.");
        }
        return hooks.registerBenefit(subscriptionId, body as RegisterCommercialBenefitInput);
      default:
        throw new Error(`Operación no soportada: ${operation}`);
    }
  };

  const result = await runCatalogMutation(hooks.intent, hooks.setError, action, { boundRetry: true });
  return result.ok;
}