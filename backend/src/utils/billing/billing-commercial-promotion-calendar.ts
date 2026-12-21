import { AppError } from "../../errors/app-error";
import { BILLING_COMMERCIAL_PROMOTION_TIMEZONE } from "../../constants/billing-commercial-promotion";
import type {
  BillingCommercialPromotionCalendar,
  BillingCommercialPromotionCalendarStage,
  BillingCommercialPromotionStageInput,
  BillingCommercialPromotionStagePosition,
} from "../../types/billing-commercial-promotion";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export type CivilDate = {
  year: number;
  month: number;
  day: number;
};

const pad2 = (value: number): string => String(value).padStart(2, "0");

export const formatCivilDate = (date: CivilDate): string =>
  `${date.year.toString().padStart(4, "0")}-${pad2(date.month)}-${pad2(date.day)}`;

/** Gregorian month length. Uses UTC so the process timezone cannot shift the result. */
export const daysInCivilMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

export const parseCivilDate = (value: string): CivilDate => {
  const match = ISO_DATE.exec(value.trim());
  if (!match) {
    throw new AppError(
      400,
      "BILLING_PROMOTION_INVALID_EFFECTIVE_START",
      "La fecha de inicio debe tener formato YYYY-MM-DD.",
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || year < 2000 || year > 9999) {
    throw new AppError(
      400,
      "BILLING_PROMOTION_INVALID_EFFECTIVE_START",
      "La fecha de inicio no es válida.",
    );
  }
  if (day > daysInCivilMonth(year, month)) {
    throw new AppError(
      400,
      "BILLING_PROMOTION_INVALID_EFFECTIVE_START",
      "La fecha de inicio no existe en el calendario.",
    );
  }
  return { year, month, day };
};

/**
 * Adds calendar months and clamps the day to the target month (31 Jan + 1 month → 28/29 Feb).
 * This is civil arithmetic. It does not apply a commercial proration rule.
 */
export const addCalendarMonths = (isoDate: string, months: number): string => {
  if (!Number.isInteger(months) || months < 0) {
    throw new AppError(
      400,
      "BILLING_PROMOTION_INVALID_STAGES",
      "La duración de la etapa debe ser un entero de meses mayor a cero.",
    );
  }
  const start = parseCivilDate(isoDate);
  const zeroBased = start.month - 1 + months;
  const year = start.year + Math.floor(zeroBased / 12);
  const month = (zeroBased % 12) + 1;
  if (year > 9999) {
    throw new AppError(
      400,
      "BILLING_PROMOTION_INVALID_EFFECTIVE_START",
      "El calendario de la promoción excede el rango soportado.",
    );
  }
  const day = Math.min(start.day, daysInCivilMonth(year, month));
  return formatCivilDate({ year, month, day });
};

const assertTimeZone = (timeZone: string): string => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
  } catch {
    throw new AppError(400, "BILLING_PROMOTION_INVALID_TIME_ZONE", "Zona horaria inválida.");
  }
  return timeZone;
};

/** Calendar date of an instant in the given IANA zone. */
/** Civil month start (YYYY-MM-01) as reference instant for Buenos Aires calendar months (03:00 UTC). */
export const civilMonthStartReferenceInstant = (civilMonthStartOn: string): Date =>
  new Date(`${formatCivilDate(parseCivilDate(civilMonthStartOn))}T03:00:00.000Z`);

export const calendarDateInTimeZone = (instant: Date, timeZone: string): string => {
  if (Number.isNaN(instant.getTime())) {
    throw new AppError(400, "BILLING_PROMOTION_INVALID_REFERENCE", "La fecha de referencia es inválida.");
  }
  const zone = assertTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) {
    throw new AppError(400, "BILLING_PROMOTION_INVALID_REFERENCE", "No se pudo resolver la fecha local.");
  }
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
};

const sortStages = (
  stages: readonly BillingCommercialPromotionStageInput[],
): BillingCommercialPromotionStageInput[] =>
  [...stages].sort((left, right) => left.stageOrder - right.stageOrder);

/**
 * Builds a deterministic calendar from an effective start and ordered stages.
 * Intervals are half-open: [startsOn, endsOn). The effective start is not inferred
 * from a registration timestamp.
 */
export const buildPromotionCalendar = (input: {
  effectiveStartOn: string;
  stages: readonly BillingCommercialPromotionStageInput[];
  timeZone?: string;
}): BillingCommercialPromotionCalendar => {
  const timeZone = input.timeZone ?? BILLING_COMMERCIAL_PROMOTION_TIMEZONE;
  assertTimeZone(timeZone);
  const stages = sortStages(input.stages);
  if (stages.length === 0) {
    throw new AppError(
      400,
      "BILLING_PROMOTION_INVALID_STAGES",
      "La promoción necesita al menos una etapa.",
    );
  }
  const seenOrders = new Set<number>();
  let cursor = formatCivilDate(parseCivilDate(input.effectiveStartOn));
  let commitmentEndsOn: string | null = null;
  let paidPeriodStartsOn: string | null = null;
  const calendarStages: BillingCommercialPromotionCalendarStage[] = [];

  for (const stage of stages) {
    if (!Number.isInteger(stage.stageOrder) || seenOrders.has(stage.stageOrder)) {
      throw new AppError(
        400,
        "BILLING_PROMOTION_INVALID_STAGES",
        "El orden de las etapas debe ser único.",
      );
    }
    seenOrders.add(stage.stageOrder);
    if (!Number.isInteger(stage.periodCount) || stage.periodCount < 1) {
      throw new AppError(
        400,
        "BILLING_PROMOTION_INVALID_STAGES",
        "La duración de la etapa debe ser un entero de meses mayor a cero.",
      );
    }
    const startsOn = cursor;
    const endsOn = addCalendarMonths(startsOn, stage.periodCount);
    if (stage.contractualCommitment) {
      commitmentEndsOn = endsOn;
    }
    if (stage.stageKind === "PAID_COMMITMENT" && paidPeriodStartsOn === null) {
      paidPeriodStartsOn = startsOn;
    }
    calendarStages.push({
      stageOrder: stage.stageOrder,
      stageKind: stage.stageKind,
      periodCount: stage.periodCount,
      contractualCommitment: stage.contractualCommitment,
      startsOn,
      endsOn,
    });
    cursor = endsOn;
  }

  return {
    timeZone,
    effectiveStartOn: calendarStages[0].startsOn,
    calendarEndsOn: cursor,
    commitmentEndsOn,
    paidPeriodStartsOn,
    stages: calendarStages,
  };
};

export const resolvePromotionStage = (input: {
  calendar: BillingCommercialPromotionCalendar;
  calendarDate?: string;
  instant?: Date;
  timeZone?: string;
}): {
  calendarDate: string;
  position: BillingCommercialPromotionStagePosition;
  stage: BillingCommercialPromotionCalendarStage | null;
} => {
  const calendarDate = input.calendarDate
    ? formatCivilDate(parseCivilDate(input.calendarDate))
    : calendarDateInTimeZone(
        input.instant ?? new Date(),
        input.timeZone ?? input.calendar.timeZone,
      );
  const first = input.calendar.stages[0];
  if (!first || calendarDate < first.startsOn) {
    return { calendarDate, position: "BEFORE_START", stage: null };
  }
  if (calendarDate >= input.calendar.calendarEndsOn) {
    return { calendarDate, position: "AFTER_END", stage: null };
  }
  const stage =
    input.calendar.stages.find(
      (candidate) => calendarDate >= candidate.startsOn && calendarDate < candidate.endsOn,
    ) ?? null;
  if (!stage) {
    throw new AppError(
      500,
      "BILLING_PROMOTION_CALENDAR_GAP",
      "El calendario de la adhesión tiene un hueco entre etapas.",
    );
  }
  return { calendarDate, position: "IN_STAGE", stage };
};

export type ContractualPeriodConsumption = {
  completed: number;
  remaining: number;
  inProgress: number;
};

/** Counts contractual month periods by real [start, end) bounds; an in-progress period is not completed. */
export const countContractualPeriodsInStage = (
  stage: BillingCommercialPromotionCalendarStage,
  calendarDate: string,
): ContractualPeriodConsumption => {
  const date = formatCivilDate(parseCivilDate(calendarDate));
  const total = stage.periodCount;
  if (date < stage.startsOn) {
    return { completed: 0, remaining: total, inProgress: 0 };
  }
  if (date >= stage.endsOn) {
    return { completed: total, remaining: 0, inProgress: 0 };
  }
  let completed = 0;
  let inProgress = 0;
  for (let index = 0; index < total; index += 1) {
    const periodStart = addCalendarMonths(stage.startsOn, index);
    const periodEnd = addCalendarMonths(stage.startsOn, index + 1);
    if (date >= periodEnd) {
      completed += 1;
      continue;
    }
    if (date >= periodStart) {
      inProgress = 1;
      break;
    }
  }
  return {
    completed,
    remaining: total - completed,
    inProgress,
  };
};
