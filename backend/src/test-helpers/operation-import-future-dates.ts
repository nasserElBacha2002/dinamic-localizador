import { DateTime } from "luxon";
import { DEFAULT_COMPANY_OPERATIONAL_SETTINGS } from "../constants/company-settings";

const operationTimezone = DEFAULT_COMPANY_OPERATIONAL_SETTINGS.operationTimezone;

/**
 * Rolling future dates for operation-import unit tests.
 * Hardcoded calendar strings go stale when CI runs on/after that civil day.
 */
export const getOperationImportFutureDates = (daysAhead = 45) => {
  const day = DateTime.now().setZone(operationTimezone).plus({ days: daysAhead }).startOf("day");
  const nextDay = day.plus({ days: 1 });
  const overnightStart = day.set({ hour: 20, minute: 30 }).toUTC();
  const overnightEnd = nextDay.set({ hour: 3, minute: 0 }).toUTC();

  return {
    latin: day.toFormat("dd/LL/yyyy"),
    latinPreviousDay: day.minus({ days: 1 }).toFormat("dd/LL/yyyy"),
    latinNextDay: nextDay.toFormat("dd/LL/yyyy"),
    iso: day.toISODate()!,
    isoPlus9Days: day.plus({ days: 9 }).toISODate()!,
    isoPlus19Days: day.plus({ days: 19 }).toISODate()!,
    scheduledStartUtc: overnightStart.toISO()!,
    scheduledEndUtc: overnightEnd.toISO()!,
  };
};

export const OPERATION_IMPORT_FUTURE = getOperationImportFutureDates();