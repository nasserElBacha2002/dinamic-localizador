import {
  getDateIsoInTimezone,
  getOperationDayUtcBounds,
  parseAbsenceDateInput,
} from "../absence-date";

/** Company billing reminders use Argentina civil calendar days (aligned with email copy). */
export const BILLING_FINANCIAL_NOTIFICATION_TIMEZONE = "America/Argentina/Buenos_Aires";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const startOfBillingDayInArgentina = (at: Date): Date =>
  getOperationDayUtcBounds(at, BILLING_FINANCIAL_NOTIFICATION_TIMEZONE).dayStartUtc;

export const addArgentinaCalendarDaysFromInstant = (at: Date, deltaDays: number): Date => {
  const iso = getDateIsoInTimezone(at, BILLING_FINANCIAL_NOTIFICATION_TIMEZONE);
  const parsed = parseAbsenceDateInput(iso);
  if (!parsed) {
    throw new Error("Invalid billing notification calendar day");
  }
  const shiftedUtc = new Date(
    Date.UTC(parsed.year, parsed.month - 1, parsed.day + deltaDays, 12, 0, 0, 0),
  );
  return startOfBillingDayInArgentina(shiftedUtc);
};

export const scheduleDueReminderOnAt = (dueAt: Date): Date =>
  startOfBillingDayInArgentina(dueAt);

export const scheduleDueReminderBeforeAt = (dueAt: Date, leadDays: number): Date =>
  addArgentinaCalendarDaysFromInstant(dueAt, -leadDays);

export const calendarDaysUntilDueInArgentina = (dueAt: Date, at: Date): number | null => {
  const dueDay = startOfBillingDayInArgentina(dueAt).getTime();
  const today = startOfBillingDayInArgentina(at).getTime();
  if (today >= dueDay) {
    return null;
  }
  return Math.round((dueDay - today) / MS_PER_DAY);
};

export const isSameBillingDayInArgentina = (left: Date, right: Date): boolean =>
  startOfBillingDayInArgentina(left).getTime() === startOfBillingDayInArgentina(right).getTime();