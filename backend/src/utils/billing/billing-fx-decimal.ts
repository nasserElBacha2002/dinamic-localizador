import { AppError } from "../../errors/app-error";
import { BILLING_FX_RATE_DECIMAL_SCALE } from "../../constants/billing-fx";
import { isDecimalString, normalizeDecimalString } from "../money-decimal";

const RATE_SCALE = 100_000_000n;
const MAX_WHOLE_DIGITS = 10;

export const quantizeFxRate = (value: string): string => {
  const normalized = normalizeDecimalString(value);
  if (!normalized || !isDecimalString(normalized) || normalized.startsWith("-")) {
    throw new AppError(400, "BILLING_FX_INVALID_RATE", "La cotización no es válida.");
  }
  const [whole, fraction = ""] = normalized.split(".");
  if (whole.replace(/^0+(?=\d)/, "").length > MAX_WHOLE_DIGITS) {
    throw new AppError(400, "BILLING_FX_RATE_OUT_OF_RANGE", "La cotización está fuera de rango.");
  }
  const padded = `${fraction}00000000`.slice(0, BILLING_FX_RATE_DECIMAL_SCALE);
  const trimmedFraction = padded.replace(/0+$/, "");
  if (!trimmedFraction) {
    return whole.replace(/^0+(?=\d)/, "") || "0";
  }
  return `${whole.replace(/^0+(?=\d)/, "") || "0"}.${trimmedFraction}`;
};

export const toScaledFxRate = (value: string): bigint => {
  const quantized = quantizeFxRate(value);
  const [whole, fraction = ""] = quantized.split(".");
  const padded = `${fraction}00000000`.slice(0, BILLING_FX_RATE_DECIMAL_SCALE);
  return BigInt(whole) * RATE_SCALE + BigInt(padded || "0");
};

export const fxRateEqual = (left: string, right: string): boolean =>
  toScaledFxRate(left) === toScaledFxRate(right);

export const parseSqlServerFxRate = (value: unknown): string => {
  if (value === null || value === undefined) {
    throw new Error("fx rate missing");
  }
  return quantizeFxRate(String(value).trim());
};