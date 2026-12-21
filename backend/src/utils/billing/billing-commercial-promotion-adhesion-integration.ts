import { AppError } from "../../errors/app-error";
import { COMMERCIAL_BENEFIT_ROW_MARKER } from "../../constants/billing-commercial-benefit";
import { billingCommercialPromotionAdhesionRepository } from "../../repositories/billing/billing-commercial-promotion-adhesion.repository";
import { billingSubscriptionRepository } from "../../repositories/billing/billing-subscription.repository";
import { billingSubscriptionTermRepository } from "../../repositories/billing/billing-subscription-term.repository";
import type { BillingCommercialPromotionConditionsSnapshot } from "../../types/billing-commercial-promotion";
import { resolveCancellationPolicyFromSnapshot } from "./billing-commercial-promotion-cancellation-penalty";
import { normalizeUuid } from "./billing-commercial-promotion-policy";

const civilRangesOverlap = (
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean => aStart <= bEnd && bStart <= aEnd;

export const assertPromotionConditionsAcceptable = (
  conditions: BillingCommercialPromotionConditionsSnapshot,
): void => {
  if (!conditions.stages?.length) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ACCEPTANCE_CONDITIONS_INCOMPLETE",
      "Las condiciones promocionales no incluyen etapas válidas.",
    );
  }
  if (!conditions.termsVersion?.trim()) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ACCEPTANCE_CONDITIONS_INCOMPLETE",
      "Faltan términos comerciales aprobados para esta promoción.",
    );
  }
  const policy = resolveCancellationPolicyFromSnapshot(conditions);
  if (policy.kind === "UNDEFINED") {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ACCEPTANCE_CONDITIONS_INCOMPLETE",
      "La política de cancelación está pendiente de definición. No se puede aceptar la oferta.",
    );
  }
};

export const listPromotionAcceptanceBlockers = (
  conditions: BillingCommercialPromotionConditionsSnapshot,
): string[] => {
  const blockers: string[] = [];
  if (!conditions.stages?.length) {
    blockers.push("Faltan etapas contractuales configuradas.");
  }
  if (!conditions.termsVersion?.trim()) {
    blockers.push("Faltan términos comerciales aprobados.");
  }
  const policy = resolveCancellationPolicyFromSnapshot(conditions);
  if (policy.kind === "UNDEFINED") {
    blockers.push("La política de cancelación está pendiente de definición.");
  }
  return blockers;
};

export const assertPromotionAdhesionSubscriptionLink = async (input: {
  companyId: string;
  billingSubscriptionId: string;
  promotionBillingPlanId: string;
  calendarStartOn: string;
  calendarEndsOn: string;
  transaction?: import("mssql").Transaction;
}): Promise<{ subscriptionId: string; billingPlanId: string }> => {
  const companyId = normalizeUuid(
    input.companyId,
    "BILLING_PROMOTION_INVALID_COMPANY",
    "Empresa inválida.",
  );
  const subscriptionId = normalizeUuid(
    input.billingSubscriptionId,
    "BILLING_PROMOTION_INVALID_SUBSCRIPTION",
    "La suscripción es inválida.",
  );
  const subscription = await billingSubscriptionRepository.findById(
    subscriptionId,
    input.transaction,
  );
  if (!subscription || subscription.companyId.toLowerCase() !== companyId) {
    throw new AppError(
      404,
      "BILLING_PROMOTION_SUBSCRIPTION_NOT_FOUND",
      "La suscripción no pertenece a la empresa.",
    );
  }
  if (
    subscription.subscriptionStatus !== "ACTIVE" &&
    subscription.subscriptionStatus !== "SCHEDULED"
  ) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_SUBSCRIPTION_NOT_ELIGIBLE",
      "La suscripción no está abierta para una adhesión promocional.",
    );
  }
  const activeTerm = input.transaction
    ? await billingSubscriptionTermRepository.findActiveAtInTransaction(
        input.transaction,
        subscriptionId,
        new Date(),
      )
    : await billingSubscriptionTermRepository.findActiveAt(subscriptionId, new Date());
  const termPlanId = activeTerm?.billingPlanId?.toLowerCase() ?? null;
  if (!termPlanId || termPlanId !== input.promotionBillingPlanId.toLowerCase()) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_PLAN_MISMATCH",
      "El plan de la promoción no coincide con la suscripción vigente.",
    );
  }

  const otherActive = await billingCommercialPromotionAdhesionRepository.listNonTerminalByCompany(
    companyId,
    20,
  );
  if (otherActive.length > 0) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ADHESION_CONFLICT",
      "La empresa ya tiene una adhesión promocional activa.",
    );
  }

  const benefitTerms = await billingSubscriptionTermRepository.listBySubscriptionId(subscriptionId);
  for (const term of benefitTerms) {
    if (term.commercialReference !== COMMERCIAL_BENEFIT_ROW_MARKER) {
      continue;
    }
    const termStart = term.effectiveFrom.slice(0, 10);
    const termEnd = term.effectiveTo ? term.effectiveTo.slice(0, 10) : input.calendarEndsOn;
    if (
      civilRangesOverlap(termStart, termEnd, input.calendarStartOn, input.calendarEndsOn)
    ) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_BENEFIT_OVERLAP",
        "Existe un beneficio comercial DIN-406 que se superpone con el calendario promocional.",
      );
    }
  }

  return { subscriptionId, billingPlanId: termPlanId };
};