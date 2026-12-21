import type { BillingCommercialPromotionCalendarStage } from "../../types/billing-commercial-promotion";
import { calendarDateInTimeZone } from "./billing-commercial-promotion-calendar";

export const civilRangesOverlap = (
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean => aStart <= bEnd && bStart <= aEnd;

/** Civil [start, end] for a half-open contract period in the promotion time zone. */
export const contractPeriodCivilRange = (input: {
  periodStart: Date;
  periodEnd: Date;
  timeZone: string;
}): { startOn: string; endOn: string } => {
  const startOn = calendarDateInTimeZone(input.periodStart, input.timeZone);
  const endInstant = new Date(input.periodEnd.getTime() - 1);
  const endOn =
    endInstant.getTime() < input.periodStart.getTime()
      ? startOn
      : calendarDateInTimeZone(endInstant, input.timeZone);
  return { startOn, endOn };
};

export const stagesOverlappingCivilRange = (
  stages: readonly BillingCommercialPromotionCalendarStage[],
  rangeStart: string,
  rangeEnd: string,
): BillingCommercialPromotionCalendarStage[] =>
  stages.filter(
    (stage) => stage.startsOn <= rangeEnd && rangeStart < stage.endsOn,
  );

/** Half-open promotion calendar: [calendarStartOn, calendarExclusiveEndOn). */
export const contractPeriodOverlapsPromotionCalendar = (input: {
  periodStartOn: string;
  periodEndOn: string;
  calendarStartOn: string;
  calendarExclusiveEndOn: string;
  /** When set, last inclusive civil day still governed (e.g. cancellation). */
  governingInclusiveLastDay?: string | null;
}): boolean => {
  if (input.governingInclusiveLastDay) {
    return (
      input.periodStartOn <= input.governingInclusiveLastDay &&
      input.calendarStartOn <= input.periodEndOn
    );
  }
  return (
    input.periodStartOn < input.calendarExclusiveEndOn &&
    input.calendarStartOn <= input.periodEndOn
  );
};

export const adhesionGoverningCalendarEnd = (input: {
  calendarEndsOn: string;
  cancelledAt: string | null;
  timeZone: string;
  status: string;
}): string => {
  if (input.status !== "CANCELLED" && input.status !== "COMPLETED") {
    return input.calendarEndsOn;
  }
  if (!input.cancelledAt) {
    return input.calendarEndsOn;
  }
  const cancelOn = calendarDateInTimeZone(new Date(input.cancelledAt), input.timeZone);
  return cancelOn < input.calendarEndsOn ? cancelOn : input.calendarEndsOn;
};