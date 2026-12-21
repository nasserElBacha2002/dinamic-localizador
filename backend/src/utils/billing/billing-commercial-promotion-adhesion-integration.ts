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
import { addCalendarMonths } from "./billing-commercial-promotion-calendar";
import type { BillingCommercialPromotionCalendarStage } from "../../types/billing-commercial-promotion";
import {
  civilRangesOverlap,
  contractPeriodOverlapsPromotionCalendar,
} from "./billing-commercial-promotion-obligation-period";
import { parseStoredPromotionSnapshot } from "./billing-commercial-promotion-snapshot";
import { compareDecimal18_6 } from "./commercial-benefit-decimal";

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

const assertSubscriptionTermsCoverPromotionCalendar = (
  terms: readonly BillingSubscriptionTerm[],
  calendarStartOn: string,
  calendarEndsOn: string,
  stages: readonly BillingCommercialPromotionCalendarStage[],
  promotionBillingPlanId: string,
): void => {
  const checkpoints = new Set<string>([calendarStartOn, calendarEndsOn]);
  for (const stage of stages) {
    checkpoints.add(stage.startsOn);
    checkpoints.add(stage.endsOn);
    for (let index = 0; index < stage.periodCount; index += 1) {
      checkpoints.add(addCalendarMonths(stage.startsOn, index));
    }
  }
  let monthCursor = calendarStartOn;
  while (monthCursor <= calendarEndsOn) {
    checkpoints.add(monthCursor);
    monthCursor = addCalendarMonths(monthCursor, 1);
  }
  for (const term of terms) {
    if (term.cancelledAt != null) {
      continue;
    }
    const from = term.effectiveFrom.slice(0, 10);
    const to = term.effectiveTo ? term.effectiveTo.slice(0, 10) : calendarEndsOn;
    if (civilRangesOverlap(from, to, calendarStartOn, calendarEndsOn)) {
      checkpoints.add(from);
      if (term.effectiveTo) {
        checkpoints.add(to);
      }
    }
  }
  for (const civilDate of checkpoints) {
    if (civilDate < calendarStartOn || civilDate > calendarEndsOn) {
      continue;
    }
    assertTermPlanAtCivilDate(
      terms,
      civilDate,
      promotionBillingPlanId,
      "BILLING_PROMOTION_PLAN_MISMATCH",
      "La suscripción no mantiene cobertura contractual continua en el calendario promocional.",
    );
  }

  assertContinuousTermCoverageOnPromotionRange(
    terms,
    calendarStartOn,
    calendarEndsOn,
    promotionBillingPlanId,
  );
};

const assertContinuousTermCoverageOnPromotionRange = (
  terms: readonly BillingSubscriptionTerm[],
  rangeStartOn: string,
  rangeEndOn: string,
  promotionBillingPlanId: string,
): void => {
  const rangeStartMs = civilDateReferenceInstant(rangeStartOn).getTime();
  const rangeEndMs = civilDateReferenceInstant(rangeEndOn).getTime();
  const segments = terms
    .filter((term) => term.cancelledAt == null)
    .map((term) => {
      const fromMs = parseContractInstant(term.effectiveFrom).getTime();
      const toMs = term.effectiveTo
        ? parseContractInstant(term.effectiveTo).getTime()
        : Number.POSITIVE_INFINITY;
      return {
        fromMs,
        toMs,
        planId: term.billingPlanId?.toLowerCase() ?? null,
      };
    })
    .filter((segment) => segment.toMs > rangeStartMs && segment.fromMs <= rangeEndMs)
    .sort((left, right) => left.fromMs - right.fromMs);

  if (segments.length === 0) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_PLAN_MISMATCH",
      "La suscripción no mantiene cobertura contractual continua en el calendario promocional.",
    );
  }

  let cursorMs = rangeStartMs;
  for (const segment of segments) {
    if (segment.fromMs > cursorMs) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_PLAN_MISMATCH",
        "La suscripción no mantiene cobertura contractual continua en el calendario promocional.",
      );
    }
    if (!segment.planId || segment.planId !== promotionBillingPlanId.toLowerCase()) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_PLAN_MISMATCH",
        "La suscripción no mantiene cobertura contractual continua en el calendario promocional.",
      );
    }
    cursorMs = Math.max(cursorMs, Math.min(segment.toMs, Number.POSITIVE_INFINITY));
    if (cursorMs > rangeEndMs) {
      return;
    }
  }

  if (cursorMs <= rangeEndMs) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_PLAN_MISMATCH",
      "La suscripción no mantiene cobertura contractual continua en el calendario promocional.",
    );
  }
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
  calendarStages: readonly BillingCommercialPromotionCalendarStage[];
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

  const benefitTerms = await billingSubscriptionTermRepository.listBySubscriptionId(
    subscriptionId,
    input.transaction,
  );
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
  assertSubscriptionTermsCoverPromotionCalendar(
    benefitTerms,
    input.calendarStartOn,
    input.calendarEndsOn,
    input.calendarStages,
    input.promotionBillingPlanId,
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

export const projectSubscriptionTermsAfterNewVersion = (
  terms: readonly BillingSubscriptionTerm[],
  input: {
    billingSubscriptionId: string;
    billingPlanId: string;
    effectiveFrom: Date;
    effectiveTo: Date | null;
    agreedAmount: string;
    currency: string;
    billingPeriod: BillingSubscriptionTerm["billingPeriod"];
    priceKind: BillingSubscriptionTerm["priceKind"];
    seatMin: number;
    seatMax: number | null;
    contractKind: BillingSubscriptionTerm["contractKind"];
  },
): BillingSubscriptionTerm[] => {
  const fromMs = input.effectiveFrom.getTime();
  const adjusted: BillingSubscriptionTerm[] = terms
    .filter((term) => term.cancelledAt == null)
    .map((term) => {
      const termFromMs = parseContractInstant(term.effectiveFrom).getTime();
      const termToMs = term.effectiveTo
        ? parseContractInstant(term.effectiveTo).getTime()
        : Number.POSITIVE_INFINITY;
      if (termFromMs < fromMs && (termToMs > fromMs || term.effectiveTo == null)) {
        return {
          ...term,
          effectiveTo: input.effectiveFrom.toISOString(),
        };
      }
      return term;
    })
    .filter((term) => {
      const termToMs = term.effectiveTo
        ? parseContractInstant(term.effectiveTo).getTime()
        : Number.POSITIVE_INFINITY;
      return termToMs > fromMs;
    });

  adjusted.push({
    id: "00000000-0000-4000-8000-000000000099",
    billingSubscriptionId: input.billingSubscriptionId,
    agreedAmount: input.agreedAmount,
    currency: input.currency,
    billingPeriod: input.billingPeriod,
    priceKind: input.priceKind,
    seatMin: input.seatMin,
    seatMax: input.seatMax,
    billingPlanId: input.billingPlanId,
    billingPlanTierId: null,
    billingPlanPriceId: null,
    effectiveFrom: input.effectiveFrom.toISOString(),
    effectiveTo: input.effectiveTo?.toISOString() ?? null,
    cancelledAt: null,
    commercialReference: null,
    commercialBenefitKind: null,
    commercialBenefitBaseAmount: null,
    commercialBenefitDiscountPercent: null,
    commercialBenefitDiscountAmount: null,
    commercialBenefitReason: null,
    contractKind: input.contractKind,
    createdByUserId: null,
    adminRequestKey: null,
    adminRequestIdempotencyDigest: null,
    createdAt: input.effectiveFrom.toISOString(),
  });

  return adjusted;
};

const assertProjectedTermsPreservePromotionCommitment = (
  projectedTerms: readonly BillingSubscriptionTerm[],
  conditions: BillingCommercialPromotionConditionsSnapshot,
  calendarStartOn: string,
  calendarExclusiveEndOn: string,
): void => {
  for (const term of projectedTerms) {
    if (term.cancelledAt != null) {
      continue;
    }
    if (term.commercialBenefitKind != null) {
      continue;
    }
    const termFrom = term.effectiveFrom.slice(0, 10);
    const termExclusiveEndOn = term.effectiveTo?.slice(0, 10) ?? calendarExclusiveEndOn;
    const overlapsCommitmentCalendar =
      termFrom < calendarExclusiveEndOn && calendarStartOn < termExclusiveEndOn;
    if (!overlapsCommitmentCalendar) {
      continue;
    }
    const currency = term.currency.trim().toUpperCase();
    const referenceCurrency = conditions.referenceCurrency.trim().toUpperCase();
    if (currency !== referenceCurrency) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_COMMITMENT_TERMS_LOCKED",
        "La moneda contractual no puede alterarse mientras el compromiso promocional está vigente.",
      );
    }
    if (compareDecimal18_6(term.agreedAmount, conditions.referenceMonthlyAmount) !== 0) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_COMMITMENT_TERMS_LOCKED",
        "El precio acordado no puede alterarse mientras el compromiso promocional está vigente.",
      );
    }
    if (term.billingPeriod !== "MONTHLY") {
      throw new AppError(
        409,
        "BILLING_PROMOTION_COMMITMENT_TERMS_LOCKED",
        "La periodicidad contractual no puede alterarse mientras el compromiso promocional está vigente.",
      );
    }
  }
};

export const assertProjectedTermsCompatibleWithLinkedPromotionAdhesions = async (input: {
  companyId: string;
  billingSubscriptionId: string;
  projectedTerms: readonly BillingSubscriptionTerm[];
  transaction?: import("mssql").Transaction | null;
}): Promise<void> => {
  const adhesions = await billingCommercialPromotionAdhesionRepository.listLinkedBySubscriptionId(
    input.companyId,
    input.billingSubscriptionId,
    input.transaction ?? null,
  );
  for (const adhesion of adhesions) {
    if (adhesion.status === "CANCELLED" || adhesion.status === "COMPLETED") {
      continue;
    }
    const conditions = parseStoredPromotionSnapshot(
      adhesion.conditionsSnapshot,
      adhesion.conditionsDigest,
    );
    try {
      assertProjectedTermsPreservePromotionCommitment(
        input.projectedTerms,
        conditions,
        adhesion.effectiveStartOn,
        adhesion.calendarEndsOn,
      );
      assertSubscriptionTermsCoverPromotionCalendar(
        input.projectedTerms,
        adhesion.effectiveStartOn,
        adhesion.calendarEndsOn,
        conditions.calendar.stages,
        conditions.billingPlanId,
      );
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError(
        409,
        "BILLING_PROMOTION_CONTRACT_TERMS_INCOMPATIBLE",
        "Las condiciones contractuales no son compatibles con una adhesión promocional vigente.",
      );
    }
  }
};

export const assertCommercialBenefitCompatibleWithPromotionAdhesion = async (input: {
  companyId: string;
  billingSubscriptionId: string;
  benefitStartCivil: string;
  benefitEndCivil: string | null;
  transaction?: import("mssql").Transaction | null;
}): Promise<void> => {
  const adhesion = await billingCommercialPromotionAdhesionRepository.findOpenBySubscriptionId(
    input.companyId,
    input.billingSubscriptionId,
    input.transaction ?? null,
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