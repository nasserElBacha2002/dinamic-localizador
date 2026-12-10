import type { AbsenceType } from "../../types/absence";
import type { CompanyWorkCalendar, CompanyWorkCalendarWeekday } from "../../types/absence-calendar";
import { omitAudit } from "./omit-audit";

export type DefaultAbsenceCalendarWeekdayListItem = Omit<
  CompanyWorkCalendarWeekday,
  "createdAt" | "updatedAt"
>;

export type DefaultAbsenceCalendarListItem = Omit<
  CompanyWorkCalendar,
  "createdAt" | "updatedAt" | "weekdays"
> & {
  weekdays: DefaultAbsenceCalendarWeekdayListItem[];
};

export const toDefaultAbsenceCalendarListItem = (
  calendar: CompanyWorkCalendar,
): DefaultAbsenceCalendarListItem => {
  const leanCalendar = omitAudit(calendar);
  return {
    id: leanCalendar.id,
    companyId: leanCalendar.companyId,
    name: leanCalendar.name,
    isDefault: leanCalendar.isDefault,
    timezone: leanCalendar.timezone,
    isActive: leanCalendar.isActive,
    version: leanCalendar.version,
    weekdays: calendar.weekdays.map((weekday) => omitAudit(weekday)),
  };
};

export type AbsenceTypeListItem = Omit<AbsenceType, "createdAt" | "updatedAt">;

export const toAbsenceTypeListItem = (absenceType: AbsenceType): AbsenceTypeListItem =>
  omitAudit(absenceType);
