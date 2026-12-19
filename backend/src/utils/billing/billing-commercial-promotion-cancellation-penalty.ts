/**
 * DIN-642 Fase 3 — configurable early-cancellation penalty preview (no financial issuance).
 */
import { AppError } from "../../errors/app-error";
import type { BillingCommercialPromotionConditionsSnapshot } from "../../types/billing-commercial-promotion";
import type {
  PromotionCancellationPenaltyAssessment,
  PromotionCancellationPhase,
  PromotionCancellationPolicyDefinition,
  PromotionCancellationPolicyKind,
} from "../../types/billing-commercial-promotion-lifecycle";
import {
  compareDecimal18_6,
  decimal18_6Equal,
  quantizeToSqlDecimal18_6,
} from "./commercial-benefit-decimal";
import { countPaidMonthsInCalendar } from "./billing-commercial-promotion-lifecycle";

export const resolveCancellationPolicyFromSnapshot = (
  conditions: BillingCommercialPromotionConditionsSnapshot,
): PromotionCancellationPolicyDefinition => {
  const raw = (conditions as { cancellationPolicy?: unknown }).cancellationPolicy;
  if (!raw || typeof raw !== "object") {
    return { kind: "UNDEFINED" };
  }
  const kind = String((raw as { kind?: string }).kind ?? "").toUpperCase();
  switch (kind as PromotionCancellationPolicyKind) {
    case "NONE":
      return { kind: "NONE" };
    case "RECOVER_BONIFIED":
      return { kind: "RECOVER_BONIFIED" };
    case "FIXED_MONTHS": {
      const months = Number((raw as { months?: number }).months);
      if (!Number.isInteger(months) || months < 1) {
        throw new AppError(
          400,
          "BILLING_PROMOTION_CANCELLATION_POLICY_INVALID",
          "La política de penalidad por meses fijos es inválida.",
        );
      }
      return { kind: "FIXED_MONTHS", months };
    }
    case "PERCENT_REMAINING": {
      const percent = String((raw as { percent?: string }).percent ?? "").trim();
      if (!percent || compareDecimal18_6(percent, "0") <= 0 || compareDecimal18_6(percent, "100") > 0) {
        throw new AppError(
          400,
          "BILLING_PROMOTION_CANCELLATION_POLICY_INVALID",
          "La política de porcentaje pendiente es inválida.",
        );
      }
      return { kind: "PERCENT_REMAINING", percent: quantizeToSqlDecimal18_6(percent) };
    }
    default:
      return { kind: "UNDEFINED" };
  }
};

const multiplyAmount = (monthly: string, count: number): string => {
  if (count <= 0) {
    return "0.000000";
  }
  const parts = monthly.split(".");
  const whole = BigInt(parts[0] || "0");
  const fraction = parts[1] ?? "0";
  const scaled = whole * 1_000_000n + BigInt(fraction.padEnd(6, "0").slice(0, 6));
  const product = scaled * BigInt(count);
  const wholeOut = product / 1_000_000n;
  const fracOut = product % 1_000_000n;
  const fracText = fracOut.toString().padStart(6, "0").replace(/0+$/, "");
  return quantizeToSqlDecimal18_6(fracText ? `${wholeOut}.${fracText}` : `${wholeOut}`);
};

export const assessCancellationPenalty = (input: {
  phase: PromotionCancellationPhase;
  policy: PromotionCancellationPolicyDefinition;
  conditions: BillingCommercialPromotionConditionsSnapshot;
  calendarDate: string;
  settlementCurrency?: string | null;
}): PromotionCancellationPenaltyAssessment => {
  const monthly = quantizeToSqlDecimal18_6(input.conditions.referenceMonthlyAmount);
  const contractCurrency = input.conditions.referenceCurrency.trim().toUpperCase();
  const counts = countPaidMonthsInCalendar({
    conditions: input.conditions,
    calendarDate: input.calendarDate,
  });

  if (input.phase === "TRIAL_NO_COMMITMENT" || input.phase === "AFTER_CALENDAR_END") {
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
    const amount = multiplyAmount(monthly, counts.consumedBonifiedMonths);
    total = amount;
    breakdown.push({
      code: "RECOVER_BONIFIED",
      label: "Recuperación de meses bonificados consumidos",
      amount,
      currency: contractCurrency,
    });
  }

  if (input.policy.kind === "FIXED_MONTHS") {
    const amount = multiplyAmount(monthly, input.policy.months);
    total = amount;
    breakdown.push({
      code: "FIXED_MONTHS",
      label: `Cargo fijo por ${input.policy.months} mes(es) de referencia`,
      amount,
      currency: contractCurrency,
    });
  }

  if (input.policy.kind === "PERCENT_REMAINING" && counts.remainingPaidMonths > 0) {
    const pending = multiplyAmount(monthly, counts.remainingPaidMonths);
    const pendingScaled = BigInt(pending.replace(".", "").padEnd(7, "0").slice(0, 7));
    const percentParts = input.policy.percent.split(".");
    const percentScaled =
      BigInt(percentParts[0] || "0") * 100n + BigInt((percentParts[1] ?? "0").padStart(2, "0").slice(0, 2));
    const penaltyScaled = (pendingScaled * percentScaled) / 10_000n;
    const whole = penaltyScaled / 1_000_000n;
    const frac = penaltyScaled % 1_000_000n;
    const fracText = frac.toString().padStart(6, "0").replace(/0+$/, "");
    const amount = quantizeToSqlDecimal18_6(fracText ? `${whole}.${fracText}` : `${whole}`);
    total = amount;
    breakdown.push({
      code: "PERCENT_REMAINING",
      label: `Porcentaje del saldo contractual pendiente (${input.policy.percent}%)`,
      amount,
      currency: contractCurrency,
    });
  }

  if (!decimal18_6Equal(total, "0") && breakdown.length === 0) {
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