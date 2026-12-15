import type { BillingPeriod } from "../../constants/billing-catalog";
import { AppError } from "../../errors/app-error";
import { effectivePeriodEndMs } from "./effective-period";

export const parseContractInstant = (value: Date | string): Date => {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError(
      400,
      "BILLING_FINANCIAL_INVALID_INSTANT",
      "Fecha u hora contractual inválida.",
    );
  }
  return date;
};

export const startOfUtcDay = (instant: Date): Date =>
  new Date(
    Date.UTC(instant.getUTCFullYear(), instant.getUTCMonth(), instant.getUTCDate(), 0, 0, 0, 0),
  );

/** Adds whole calendar days in UTC, preserving time-of-day. */
export const addUtcCalendarDays = (instant: Date, calendarDays: number): Date => {
  if (!Number.isInteger(calendarDays) || calendarDays < 0) {
    throw new AppError(
      400,
      "BILLING_FINANCIAL_INVALID_DUE_OFFSET",
      "Plazo de vencimiento inválido.",
    );
  }
  const next = new Date(instant.getTime());
  next.setUTCDate(next.getUTCDate() + calendarDays);
  return next;
};

const utcDaysInMonth = (year: number, monthIndex0: number): number =>
  new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();

/** Adds calendar months in UTC, clamping the day-of-month (e.g. Jan 31 → Feb 28/29). */
const addUtcCalendarMonthsWithAnchorDay = (
  start: Date,
  monthsToAdd: number,
  anniversaryAnchorDay: number,
): Date => {
  const totalMonths = start.getUTCMonth() + monthsToAdd;
  const year = start.getUTCFullYear() + Math.floor(totalMonths / 12);
  const month = ((totalMonths % 12) + 12) % 12;
  const day = Math.min(anniversaryAnchorDay, utcDaysInMonth(year, month));
  return new Date(
    Date.UTC(
      year,
      month,
      day,
      start.getUTCHours(),
      start.getUTCMinutes(),
      start.getUTCSeconds(),
      start.getUTCMilliseconds(),
    ),
  );
};

/** Day-of-month from the original contractual anniversary instant (preserved across months). */
export const resolveContractAnniversaryAnchorDay = (anniversaryAnchor: Date): number =>
  anniversaryAnchor.getUTCDate();

export const addUtcBillingPeriodEnd = (
  billingPeriod: BillingPeriod,
  periodStart: Date,
  anniversaryAnchorDay?: number,
): Date => {
  const anchorDay = anniversaryAnchorDay ?? periodStart.getUTCDate();
  if (billingPeriod === "MONTHLY") {
    return addUtcCalendarMonthsWithAnchorDay(periodStart, 1, anchorDay);
  }
  if (billingPeriod === "YEARLY") {
    return addUtcCalendarMonthsWithAnchorDay(periodStart, 12, anchorDay);
  }
  throw new AppError(
    400,
    "BILLING_FINANCIAL_UNSUPPORTED_BILLING_PERIOD",
    "Período de facturación no soportado para obligaciones financieras.",
  );
};

export const assertContractBillingPeriodWindow = (
  billingPeriod: BillingPeriod,
  periodStart: Date,
  periodEnd: Date,
  anniversaryAnchorDay?: number,
): void => {
  const expectedEnd = addUtcBillingPeriodEnd(billingPeriod, periodStart, anniversaryAnchorDay);
  if (periodEnd.getTime() !== expectedEnd.getTime()) {
    throw new AppError(
      400,
      "BILLING_FINANCIAL_BILLING_PERIOD_WINDOW_MISMATCH",
      "El período solicitado no coincide con el ciclo mensual o anual del contrato.",
    );
  }
};

/** Retroactivity guard: period start before the UTC calendar day of the reference instant. */
export const isRetroactiveFinancialObligationPeriod = (input: {
  periodStart: Date;
  referenceNow: Date;
}): boolean => input.periodStart.getTime() < startOfUtcDay(input.referenceNow).getTime();

/** Half-open contract billing windows [start, end). */
export const doContractPeriodsOverlap = (input: {
  periodStart: Date;
  periodEnd: Date;
  otherPeriodStart: Date;
  otherPeriodEnd: Date;
}): boolean => {
  if (input.periodEnd.getTime() <= input.periodStart.getTime()) {
    return false;
  }
  if (input.otherPeriodEnd.getTime() <= input.otherPeriodStart.getTime()) {
    return false;
  }
  return (
    input.periodStart.getTime() < input.otherPeriodEnd.getTime() &&
    input.otherPeriodStart.getTime() < input.periodEnd.getTime()
  );
};

export const assertContractPeriodRange = (periodStart: Date, periodEnd: Date): void => {
  if (periodEnd.getTime() <= periodStart.getTime()) {
    throw new AppError(
      400,
      "BILLING_FINANCIAL_INVALID_CONTRACT_PERIOD",
      "El período contractual debe terminar después de su inicio.",
    );
  }
};

/** Contract period must sit inside the term effective window (half-open). */
export const assertContractPeriodWithinTerm = (input: {
  periodStart: Date;
  periodEnd: Date;
  termEffectiveFrom: Date;
  termEffectiveTo: Date | null;
}): void => {
  const termEndMs = effectivePeriodEndMs(input.termEffectiveTo);
  if (input.periodStart.getTime() < input.termEffectiveFrom.getTime()) {
    throw new AppError(
      409,
      "BILLING_FINANCIAL_PERIOD_OUTSIDE_CONTRACT",
      "El período indicado no está cubierto por la vigencia contractual.",
    );
  }
  if (input.periodEnd.getTime() > termEndMs) {
    throw new AppError(
      409,
      "BILLING_FINANCIAL_PERIOD_OUTSIDE_CONTRACT",
      "El período indicado no está cubierto por la vigencia contractual.",
    );
  }
};

export const assertContractPeriodWithinSubscription = (input: {
  periodStart: Date;
  periodEnd: Date;
  subscriptionEffectiveFrom: Date;
  subscriptionEffectiveTo: Date | null;
}): void => {
  const subEndMs = effectivePeriodEndMs(input.subscriptionEffectiveTo);
  if (input.periodStart.getTime() < input.subscriptionEffectiveFrom.getTime()) {
    throw new AppError(
      409,
      "BILLING_FINANCIAL_PERIOD_OUTSIDE_CONTRACT",
      "El período indicado no está cubierto por la vigencia de la suscripción.",
    );
  }
  if (input.periodEnd.getTime() > subEndMs) {
    throw new AppError(
      409,
      "BILLING_FINANCIAL_PERIOD_OUTSIDE_CONTRACT",
      "El período indicado no está cubierto por la vigencia de la suscripción.",
    );
  }
};

/** Term must cover the obligation generation instant for temporal trial/exemption checks. */
export const assertTermCoversInstant = (
  termEffectiveFrom: Date,
  termEffectiveTo: Date | null,
  at: Date,
): void => {
  const endMs = effectivePeriodEndMs(termEffectiveTo);
  if (at.getTime() < termEffectiveFrom.getTime() || at.getTime() >= endMs) {
    throw new AppError(
      409,
      "BILLING_FINANCIAL_TERM_NOT_EFFECTIVE",
      "La condición contractual no está vigente para la fecha indicada.",
    );
  }
};