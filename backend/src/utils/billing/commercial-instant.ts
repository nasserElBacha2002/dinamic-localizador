import { DateTime } from "luxon";
import { AppError } from "../../errors/app-error";

const TIMEZONE_REQUIRED =
  "La fecha debe incluir zona horaria (Z o desplazamiento ±hh:mm).";
const INVALID_INSTANT = "Fecha comercial inválida.";

const hasExplicitZone = (value: string): boolean =>
  /(?:Z|[+-]\d{2}:\d{2})$/.test(value.trim());

/**
 * Parses a commercial effective instant. Rejects date-only values, invalid calendar
 * dates, ambiguous inputs without an explicit offset, and silent normalizations.
 */
export const parseStrictCommercialInstant = (value: string): Date => {
  const trimmed = value.trim();
  if (!trimmed.includes("T")) {
    throw new AppError(400, "BILLING_INVALID_INSTANT", INVALID_INSTANT);
  }
  if (!hasExplicitZone(trimmed)) {
    throw new AppError(400, "BILLING_INVALID_INSTANT", TIMEZONE_REQUIRED);
  }

  const parsed = DateTime.fromISO(trimmed, { setZone: true });
  if (!parsed.isValid) {
    throw new AppError(400, "BILLING_INVALID_INSTANT", INVALID_INSTANT);
  }

  const normalized = parsed.toUTC().toISO({ suppressMilliseconds: false });
  if (!normalized) {
    throw new AppError(400, "BILLING_INVALID_INSTANT", INVALID_INSTANT);
  }

  const roundTrip = DateTime.fromISO(normalized, { zone: "utc" });
  if (!roundTrip.isValid || roundTrip.toMillis() !== parsed.toUTC().toMillis()) {
    throw new AppError(400, "BILLING_INVALID_INSTANT", INVALID_INSTANT);
  }

  return parsed.toUTC().toJSDate();
};

export const commercialInstantSchemaIssue = (value: string): string | null => {
  try {
    parseStrictCommercialInstant(value);
    return null;
  } catch (error) {
    if (error instanceof AppError) {
      return error.message;
    }
    return INVALID_INSTANT;
  }
};