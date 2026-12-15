import { AppError } from "../../errors/app-error";
import { isDecimalString, normalizeDecimalString } from "../money-decimal";
import { quantizeToSqlDecimal18_6, toScaledPersistedDecimal18_6 } from "./commercial-benefit-decimal";

const AGGREGATE_SCALE = 1_000_000n;
/** Wider than a single DECIMAL(18,6) column; still bounded for safety. */
const MAX_AGGREGATE_WHOLE_DIGITS = 24;

export const formatFinancialAggregateScaled = (scaled: bigint): string => {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const whole = abs / AGGREGATE_SCALE;
  const fraction = abs % AGGREGATE_SCALE;
  const fractionText = fraction.toString().padStart(6, "0").replace(/0+$/, "");
  const body = fractionText.length > 0 ? `${whole}.${fractionText}` : `${whole}`;
  return negative ? `-${body}` : body;
};

/** Parses derived financial totals that may exceed one DECIMAL(18,6) column. */
export const toScaledFinancialAggregate = (value: string): bigint => {
  const normalized = normalizeDecimalString(value);
  if (!normalized || !isDecimalString(normalized)) {
    throw new AppError(400, "BILLING_INVALID_AMOUNT", "Monto inválido.");
  }
  const negative = normalized.startsWith("-");
  const unsigned = negative ? normalized.slice(1) : normalized;
  const [whole, fraction = ""] = unsigned.split(".");
  if (fraction.length > 6) {
    throw new AppError(400, "BILLING_AMOUNT_OUT_OF_RANGE", "Monto fuera de rango permitido.");
  }
  const wholeNormalized = whole.replace(/^0+(?=\d)/, "") || "0";
  if (wholeNormalized.length > MAX_AGGREGATE_WHOLE_DIGITS) {
    throw new AppError(400, "BILLING_AMOUNT_OUT_OF_RANGE", "Monto fuera de rango permitido.");
  }
  const padded = `${fraction}000000`.slice(0, 6);
  const scaled = BigInt(whole) * AGGREGATE_SCALE + BigInt(padded || "0");
  return negative ? -scaled : scaled;
};

export const compareFinancialAggregateScaled = (left: bigint, right: bigint): -1 | 0 | 1 => {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
};

export const scaledPersistedMovementAmount = (amount: string): bigint =>
  toScaledPersistedDecimal18_6(quantizeToSqlDecimal18_6(amount));

export const addFinancialAggregateDecimal = (left: string, right: string): string => {
  const sum = toScaledFinancialAggregate(left) + toScaledFinancialAggregate(right);
  return formatFinancialAggregateScaled(sum);
};