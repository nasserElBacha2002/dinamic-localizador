import { AppError } from "../../errors/app-error";
import type { BillingContractKind } from "../../constants/billing-contract-kind";
import { isTrialContractKind } from "../../constants/billing-contract-kind";

export const assertTrialTermEffectiveWindow = (input: {
  contractKind: BillingContractKind | null | undefined;
  effectiveFrom: Date;
  effectiveTo: Date | null | undefined;
}): void => {
  if (!isTrialContractKind(input.contractKind ?? null)) {
    return;
  }
  if (!input.effectiveTo) {
    throw new AppError(
      400,
      "BILLING_TRIAL_TERM_END_REQUIRED",
      "El período de prueba debe tener fecha de vencimiento.",
    );
  }
  if (input.effectiveTo.getTime() <= input.effectiveFrom.getTime()) {
    throw new AppError(
      400,
      "BILLING_TRIAL_TERM_INVALID_RANGE",
      "El vencimiento del trial debe ser posterior al inicio.",
    );
  }
};

export const inferDefaultContractKindForNewTerm = (input: {
  explicitKind: BillingContractKind | null | undefined;
  previousKind: BillingContractKind | null | undefined;
}): BillingContractKind | null => {
  if (input.explicitKind === "STANDARD_TRIAL") {
    return "STANDARD_TRIAL";
  }
  if (input.explicitKind) {
    return input.explicitKind;
  }
  if (isTrialContractKind(input.previousKind ?? null)) {
    return null;
  }
  return "STANDARD_PAID";
};

/** Trial→paid/custom requires an explicit new contract_kind (never implicit). */
export const assertExplicitCommercialTransition = (input: {
  previousKind: BillingContractKind | null | undefined;
  nextKind: BillingContractKind | null | undefined;
}): void => {
  if (!isTrialContractKind(input.previousKind ?? null)) {
    return;
  }
  if (!input.nextKind) {
    throw new AppError(
      409,
      "BILLING_TRIAL_IMPLICIT_CONVERSION_BLOCKED",
      "La conversión desde trial requiere una transición comercial explícita.",
    );
  }
  if (isTrialContractKind(input.nextKind)) {
    return;
  }
  if (input.nextKind === "STANDARD_PAID" || input.nextKind === "CUSTOM_NEGOTIATED" || input.nextKind === "ADMIN_STANDARD") {
    return;
  }
  throw new AppError(
    409,
    "BILLING_TRIAL_CONVERSION_INVALID",
    "Tipo contractual no válido para convertir desde trial.",
  );
};