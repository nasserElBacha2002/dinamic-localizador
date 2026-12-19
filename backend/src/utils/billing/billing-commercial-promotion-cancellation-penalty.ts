/**
 * DIN-642 Fase 3 — configurable early-cancellation penalty preview (no financial issuance).
 */
import type { BillingCommercialPromotionConditionsSnapshot } from "../../types/billing-commercial-promotion";
import type {
  PromotionCancellationPenaltyAssessment,
  PromotionCancellationPhase,
  PromotionCancellationPolicyDefinition,
  PromotionCancellationPolicyKind,
} from "../../types/billing-commercial-promotion-lifecycle";
import {
  applyPercentOfAmount,
  compareDecimal18_6,
  multiplyDecimal18_6ByInt,
  quantizeToSqlDecimal18_6,
} from "./commercial-benefit-decimal";
import { countPaidMonthsInCalendar } from "./billing-commercial-promotion-lifecycle";
import { normalizeCancellationPolicySnapshot } from "./billing-commercial-promotion-policy";

export const resolveCancellationPolicyFromSnapshot = (
  conditions: BillingCommercialPromotionConditionsSnapshot,
): PromotionCancellationPolicyDefinition => {
  if (!conditions.cancellationPolicy) {
    return { kind: "UNDEFINED" };
  }
  try {
    const normalized = normalizeCancellationPolicySnapshot(conditions.cancellationPolicy);
    if (!normalized) {
      return { kind: "UNDEFINED" };
    }
    switch (normalized.kind) {
      case "NONE":
        return { kind: "NONE" };
      case "RECOVER_BONIFIED":
        return { kind: "RECOVER_BONIFIED" };
      case "FIXED_MONTHS":
        return { kind: "FIXED_MONTHS", months: normalized.months };
      case "PERCENT_REMAINING":
        return { kind: "PERCENT_REMAINING", percent: normalized.percent };
      default:
        return { kind: "UNDEFINED" };
    }
  } catch {
    const kind = String((conditions.cancellationPolicy as { kind?: string }).kind ?? "").toUpperCase();
    if ((kind as PromotionCancellationPolicyKind) === "NONE") {
      return { kind: "NONE" };
    }
    return { kind: "UNDEFINED" };
  }
};

export const assessCancellationPenalty = (input: {
  phase: PromotionCancellationPhase;
  policy: PromotionCancellationPolicyDefinition;
  conditions: BillingCommercialPromotionConditionsSnapshot;
  calendarDate: string;
  commitmentStartedOn?: string | null;
  settlementCurrency?: string | null;
}): PromotionCancellationPenaltyAssessment => {
  const monthly = quantizeToSqlDecimal18_6(input.conditions.referenceMonthlyAmount);
  const contractCurrency = input.conditions.referenceCurrency.trim().toUpperCase();
  const counts = countPaidMonthsInCalendar({
    conditions: input.conditions,
    calendarDate: input.calendarDate,
    commitmentStartedOn: input.commitmentStartedOn ?? null,
  });

  if (
    input.phase === "TRIAL_NO_COMMITMENT" ||
    input.phase === "AFTER_CALENDAR_END" ||
    input.phase === "PENDING_OR_NON_COMMERCIAL"
  ) {
    return {
      phase: input.phase,
      policy: { kind: "NONE" },
      requiresAdministrativeResolution: false,
      contractCurrency,
      settlementCurrency: input.settlementCurrency ?? null,
      totalPenaltyAmount: "0.000000",
      breakdown: [],
      ...counts,
    };
  }

  if (input.policy.kind === "UNDEFINED") {
    return {
      phase: input.phase,
      policy: input.policy,
      requiresAdministrativeResolution: true,
      contractCurrency,
      settlementCurrency: input.settlementCurrency ?? null,
      totalPenaltyAmount: null,
      breakdown: [],
      ...counts,
    };
  }

  if (input.policy.kind === "NONE") {
    return {
      phase: input.phase,
      policy: input.policy,
      requiresAdministrativeResolution: false,
      contractCurrency,
      settlementCurrency: input.settlementCurrency ?? null,
      totalPenaltyAmount: "0.000000",
      breakdown: [],
      ...counts,
    };
  }

  let total = "0.000000";
  const breakdown: PromotionCancellationPenaltyAssessment["breakdown"] = [];

  if (input.policy.kind === "RECOVER_BONIFIED" && counts.consumedBonifiedMonths > 0) {
    const amount = multiplyDecimal18_6ByInt(monthly, counts.consumedBonifiedMonths);
    total = amount;
    breakdown.push({
      code: "RECOVER_BONIFIED",
      label: "Recuperación de meses bonificados consumidos",
      amount,
      currency: contractCurrency,
    });
  }

  if (input.policy.kind === "FIXED_MONTHS") {
    const amount = multiplyDecimal18_6ByInt(monthly, input.policy.months);
    total = amount;
    breakdown.push({
      code: "FIXED_MONTHS",
      label: `Cargo fijo por ${input.policy.months} mes(es) de referencia`,
      amount,
      currency: contractCurrency,
    });
  }

  if (input.policy.kind === "PERCENT_REMAINING" && counts.remainingPaidMonths > 0) {
    const pending = multiplyDecimal18_6ByInt(monthly, counts.remainingPaidMonths);
    const amount = applyPercentOfAmount(pending, input.policy.percent);
    if (compareDecimal18_6(amount, "0") > 0) {
      total = amount;
      breakdown.push({
        code: "PERCENT_REMAINING",
        label: `Porcentaje del saldo contractual pendiente (${input.policy.percent}%)`,
        amount,
        currency: contractCurrency,
      });
    }
  }

  if (compareDecimal18_6(total, "0") <= 0 && breakdown.length === 0) {
    total = "0.000000";
  }

  return {
    phase: input.phase,
    policy: input.policy,
    requiresAdministrativeResolution: false,
    contractCurrency,
    settlementCurrency: input.settlementCurrency ?? null,
    totalPenaltyAmount: total,
    breakdown,
    ...counts,
  };
};