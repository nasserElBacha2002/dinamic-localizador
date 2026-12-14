import {
  calendarDaysUntilDueInArgentina,
  isSameBillingDayInArgentina,
  startOfBillingDayInArgentina,
} from "./billing-financial-notification-temporal-policy";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const isDueReminderOnInWindow = (dueAt: Date, at: Date): boolean =>
  isSameBillingDayInArgentina(dueAt, at);

export const computeReminderDaysUntilDue = (dueAt: Date, at: Date): number | null =>
  calendarDaysUntilDueInArgentina(dueAt, at);

export const isDueReminderBeforeInWindow = (
  dueAt: Date,
  at: Date,
  leadDays: number,
): boolean => {
  const dueDay = startOfBillingDayInArgentina(dueAt).getTime();
  const today = startOfBillingDayInArgentina(at).getTime();
  if (today >= dueDay) {
    return false;
  }
  return dueDay - today <= leadDays * MS_PER_DAY;
};