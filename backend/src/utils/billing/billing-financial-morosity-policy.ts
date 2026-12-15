import type { BillingFinancialObligation } from "../../types/billing-financial-obligation";
import type { BillingFinancialTransferMovement } from "../../types/billing-financial-transfer-movement";
import {
  BillingFinancialInconsistencyError,
  deriveBillingFinancialObligationBalance,
} from "./billing-financial-balance";
import {
  addArgentinaCalendarDaysFromInstant,
  startOfBillingDayInArgentina,
} from "./billing-financial-notification-temporal-policy";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const isZeroDecimal = (value: string): boolean => value === "0" || value === "0.000000";

export type MorosityObligationSnapshot = {
  obligationId: string;
  pendingBalance: string;
  currency: string;
  dueAt: string;
  suspensionStartsAt: string;
};

export type MorosityObligationEvaluation =
  | { kind: "none" }
  | { kind: "proximity"; snapshot: MorosityObligationSnapshot }
  | { kind: "eligible"; snapshot: MorosityObligationSnapshot }
  | { kind: "evaluation_error" };

export type CompanyMorosityEvaluation = {
  eligible: MorosityObligationSnapshot[];
  proximity: MorosityObligationSnapshot[];
  hasEvaluationError: boolean;
};

const daysUntilSuspensionStart = (suspensionStartsAt: Date, referenceNow: Date): number => {
  const suspensionDay = startOfBillingDayInArgentina(suspensionStartsAt).getTime();
  const today = startOfBillingDayInArgentina(referenceNow).getTime();
  return Math.round((suspensionDay - today) / MS_PER_DAY);
};

export const evaluateObligationMorosity = (input: {
  obligation: BillingFinancialObligation;
  movements: BillingFinancialTransferMovement[];
  referenceNow: Date;
  graceDays: number;
  proximityLeadDays: number;
}): MorosityObligationEvaluation => {
  let balance;
  try {
    balance = deriveBillingFinancialObligationBalance({
      obligation: input.obligation,
      movements: input.movements,
      referenceNow: input.referenceNow,
    });
  } catch (error) {
    if (error instanceof BillingFinancialInconsistencyError) {
      return { kind: "evaluation_error" };
    }
    throw error;
  }

  if (balance.status === "PAID" || isZeroDecimal(balance.pendingBalance)) {
    return { kind: "none" };
  }

  const dueAt = new Date(balance.dueAt);
  const suspensionStartsAt = addArgentinaCalendarDaysFromInstant(dueAt, input.graceDays);
  const snapshot: MorosityObligationSnapshot = {
    obligationId: input.obligation.id,
    pendingBalance: balance.pendingBalance,
    currency: balance.currency,
    dueAt: balance.dueAt,
    suspensionStartsAt: suspensionStartsAt.toISOString(),
  };

  const todayStart = startOfBillingDayInArgentina(input.referenceNow);
  const suspensionDayStart = startOfBillingDayInArgentina(suspensionStartsAt);

  if (todayStart.getTime() > suspensionDayStart.getTime()) {
    return { kind: "eligible", snapshot };
  }

  const daysUntil = daysUntilSuspensionStart(suspensionStartsAt, input.referenceNow);
  if (daysUntil > 0 && daysUntil <= input.proximityLeadDays) {
    return { kind: "proximity", snapshot };
  }

  return { kind: "none" };
};

export const evaluateCompanyMorosity = (input: {
  scopes: Array<{
    obligation: BillingFinancialObligation;
    movements: BillingFinancialTransferMovement[];
  }>;
  referenceNow: Date;
  graceDays: number;
  proximityLeadDays: number;
}): CompanyMorosityEvaluation => {
  const eligible: MorosityObligationSnapshot[] = [];
  const proximity: MorosityObligationSnapshot[] = [];
  let hasEvaluationError = false;

  for (const scope of input.scopes) {
    const evaluation = evaluateObligationMorosity({
      obligation: scope.obligation,
      movements: scope.movements,
      referenceNow: input.referenceNow,
      graceDays: input.graceDays,
      proximityLeadDays: input.proximityLeadDays,
    });
    if (evaluation.kind === "evaluation_error") {
      hasEvaluationError = true;
      continue;
    }
    if (evaluation.kind === "eligible") {
      eligible.push(evaluation.snapshot);
    } else if (evaluation.kind === "proximity") {
      proximity.push(evaluation.snapshot);
    }
  }

  eligible.sort(
    (left, right) => new Date(left.dueAt).getTime() - new Date(right.dueAt).getTime(),
  );
  proximity.sort(
    (left, right) => new Date(left.dueAt).getTime() - new Date(right.dueAt).getTime(),
  );

  return { eligible, proximity, hasEvaluationError };
};