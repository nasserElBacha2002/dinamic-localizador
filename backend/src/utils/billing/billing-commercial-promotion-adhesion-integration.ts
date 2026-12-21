import { AppError } from "../../errors/app-error";
import { COMMERCIAL_BENEFIT_ROW_MARKER } from "../../constants/billing-commercial-benefit";
import { billingCommercialPromotionAdhesionRepository } from "../../repositories/billing/billing-commercial-promotion-adhesion.repository";
import { billingSubscriptionRepository } from "../../repositories/billing/billing-subscription.repository";
import { billingSubscriptionTermRepository } from "../../repositories/billing/billing-subscription-term.repository";
import type { BillingSubscriptionTerm } from "../../types/billing-subscription";
import type { BillingCommercialPromotionConditionsSnapshot } from "../../types/billing-commercial-promotion";
import { resolveCancellationPolicyFromSnapshot } from "./billing-commercial-promotion-cancellation-penalty";
import { parseContractInstant } from "./billing-financial-obligation-period";
import { normalizeUuid } from "./billing-commercial-promotion-policy";

const civilRangesOverlap = (
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean => aStart <= bEnd && bStart <= aEnd;

const civilDateReferenceInstant = (civilDate: string): Date =>
  new Date(`${civilDate.trim()}T12:00:00.000Z`);

const resolveTermAtInstant = (
  terms: readonly BillingSubscriptionTerm[],
  at: Date,
): BillingSubscriptionTerm | null => {
  const atMs = at.getTime();
  const matches = terms
    .filter((term) => term.cancelledAt == null)
    .filter((term) => {
      const fromMs = parseContractInstant(term.effectiveFrom).getTime();
      const toMs = term.effectiveTo
        ? parseContractInstant(term.effectiveTo).getTime()
        : Number.POSITIVE_INFINITY;
      return fromMs <= atMs && atMs < toMs;
    })
    .sort(
      (left, right) =>
        parseContractInstant(right.effectiveFrom).getTime() -
        parseContractInstant(left.effectiveFrom).getTime(),
    );
  return matches[0] ?? null;
};

const assertTermPlanAtCivilDate = (
  terms: readonly BillingSubscriptionTerm[],
  civilDate: string,
  promotionBillingPlanId: string,
  code: string,
  message: string,
): void => {
  const term = resolveTermAtInstant(terms, civilDateReferenceInstant(civilDate));
  const planId = term?.billingPlanId?.toLowerCase() ?? null;
  if (!planId || planId !== promotionBillingPlanId.toLowerCase()) {
    throw new AppError(409, code, message);
  }
};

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
  referenceCivilDate: string;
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

  const subscriptionStart = subscription.effectiveFrom.slice(0, 10);
  const subscriptionEnd = subscription.effectiveTo ? subscription.effectiveTo.slice(0, 10) : null;
  if (subscriptionStart > input.calendarStartOn) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_SUBSCRIPTION_NOT_ELIGIBLE",
      "La suscripción no cubre el inicio del calendario promocional.",
    );
  }
  if (subscriptionEnd && subscriptionEnd < input.calendarEndsOn) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_SUBSCRIPTION_ENDS_BEFORE_COMMITMENT",
      "La suscripción finaliza antes del compromiso promocional.",
    );
  }

  const referenceAt = civilDateReferenceInstant(input.referenceCivilDate);
  const activeTerm = input.transaction
    ? await billingSubscriptionTermRepository.findActiveAtInTransaction(
        input.transaction,
        subscriptionId,
        referenceAt,
      )
    : await billingSubscriptionTermRepository.findActiveAt(subscriptionId, referenceAt);
  const termPlanId = activeTerm?.billingPlanId?.toLowerCase() ?? null;
  if (!termPlanId || termPlanId !== input.promotionBillingPlanId.toLowerCase()) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_PLAN_MISMATCH",
      "El plan de la promoción no coincide con la suscripción vigente en la fecha de referencia.",
    );
  }

  const benefitTerms = await billingSubscriptionTermRepository.listBySubscriptionId(subscriptionId);
  assertTermPlanAtCivilDate(
    benefitTerms,
    input.calendarStartOn,
    input.promotionBillingPlanId,
    "BILLING_PROMOTION_PLAN_MISMATCH",
    "No hay un término contractual que cubra el inicio del calendario promocional.",
  );
  assertTermPlanAtCivilDate(
    benefitTerms,
    input.calendarEndsOn,
    input.promotionBillingPlanId,
    "BILLING_PROMOTION_PLAN_MISMATCH",
    "No hay un término contractual que cubra el fin del calendario promocional.",
  );

  const otherActive = await billingCommercialPromotionAdhesionRepository.listNonTerminalByCompany(
    companyId,
    20,
    input.transaction ?? null,
  );
  if (otherActive.length > 0) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ADHESION_CONFLICT",
      "La empresa ya tiene una adhesión promocional activa.",
    );
  }

  for (const term of benefitTerms) {
    if (term.commercialReference !== COMMERCIAL_BENEFIT_ROW_MARKER) {
      continue;
    }
    const termStart = term.effectiveFrom.slice(0, 10);
    const termEnd = term.effectiveTo ? term.effectiveTo.slice(0, 10) : input.calendarEndsOn;
    if (civilRangesOverlap(termStart, termEnd, input.calendarStartOn, input.calendarEndsOn)) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_BENEFIT_OVERLAP",
        "Existe un beneficio comercial DIN-406 que se superpone con el calendario promocional.",
      );
    }
  }

  return { subscriptionId, billingPlanId: termPlanId };
};

export const assertCommercialBenefitCompatibleWithPromotionAdhesion = async (input: {
  companyId: string;
  billingSubscriptionId: string;
  benefitStartCivil: string;
  benefitEndCivil: string | null;
}): Promise<void> => {
  const adhesion = await billingCommercialPromotionAdhesionRepository.findOpenBySubscriptionId(
    input.companyId,
    input.billingSubscriptionId,
  );
  if (!adhesion) {
    return;
  }
  const benefitEnd = input.benefitEndCivil ?? adhesion.calendarEndsOn;
  if (
    civilRangesOverlap(
      input.benefitStartCivil,
      benefitEnd,
      adhesion.effectiveStartOn,
      adhesion.calendarEndsOn,
    )
  ) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_BENEFIT_OVERLAP",
      "El beneficio comercial se superpone con una adhesión promocional vigente.",
    );
  }
};