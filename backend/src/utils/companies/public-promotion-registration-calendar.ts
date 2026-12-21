import { BILLING_COMMERCIAL_PROMOTION_TIMEZONE } from "../../constants/billing-commercial-promotion";
import {
  calendarDateInTimeZone,
  civilMonthStartReferenceInstant,
} from "../billing/billing-commercial-promotion-calendar";

/** First civil day of the registration month in America/Argentina/Buenos_Aires. */
export const promotionEffectiveStartOnFromInstant = (registeredAt: Date): string => {
  const civil = calendarDateInTimeZone(registeredAt, BILLING_COMMERCIAL_PROMOTION_TIMEZONE);
  return `${civil.slice(0, 7)}-01`;
};

export const promotionCalendarStartInstant = (effectiveStartOn: string): Date =>
  civilMonthStartReferenceInstant(effectiveStartOn);