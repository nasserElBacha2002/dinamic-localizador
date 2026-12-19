import { AppError } from "../../errors/app-error";
import type { BillingFxRoundingPolicy } from "../../constants/billing-fx";
import { quantizeToSqlDecimal18_6, toScaledPersistedDecimal18_6 } from "./commercial-benefit-decimal";
import { toScaledFxRate } from "./billing-fx-decimal";

/**
 * Converts a contract amount through an FX rate (destination per 1 origin) using exact decimal arithmetic.
 *
 * - Quote precision: rate up to 8 decimals (see billing-fx-decimal).
 * - Contract precision: DECIMAL(18,6).
 * - Settlement HALF_UP_2DP_ARS: rounds exigible ARS to cents (half-up) after multiplication.
 */
export const convertContractAmountWithFxRate = (input: {
  contractAmount: string;
  rate: string;
  settlementCurrency: string;
  roundingPolicy: BillingFxRoundingPolicy;
}): string => {
  const contractScaled = toScaledPersistedDecimal18_6(quantizeToSqlDecimal18_6(input.contractAmount));
  const rateScaled = toScaledFxRate(input.rate);
  const productScaled = contractScaled * rateScaled;

  const settlementCurrency = input.settlementCurrency.trim().toUpperCase();

  if (input.roundingPolicy === "PRESERVE_18_6") {
    const settlementScaled = productScaled / 100_000_000n;
    const whole = settlementScaled / 1_000_000n;
    const frac = settlementScaled % 1_000_000n;
    const sign = settlementScaled < 0n ? "-" : "";
    const absWhole = whole < 0n ? -whole : whole;
    const absFrac = frac < 0n ? -frac : frac;
    const fracText = absFrac.toString().padStart(6, "0").replace(/0+$/, "");
    const raw = fracText ? `${sign}${absWhole}.${fracText}` : `${sign}${absWhole}`;
    return quantizeToSqlDecimal18_6(raw);
  }

  if (input.roundingPolicy === "HALF_UP_2DP_ARS") {
    if (settlementCurrency !== "ARS") {
      throw new AppError(
        400,
        "BILLING_FX_ROUNDING_CURRENCY_MISMATCH",
        "La política de redondeo ARS solo aplica a liquidación en ARS.",
      );
    }
    /** contract(6) × rate(8) → micros(6); round to cents with half-up. */
    const centScaleDivisor = 1_000_000_000_000n;
    const halfCentRemainder = 500_000_000_000n;
    const truncatedCents = productScaled / centScaleDivisor;
    const remainder = productScaled % centScaleDivisor;
    const roundedCents =
      productScaled >= 0n
        ? truncatedCents + (remainder >= halfCentRemainder ? 1n : 0n)
        : truncatedCents - (remainder <= -halfCentRemainder ? 1n : 0n);
    const settlementMicros = roundedCents * 10_000n;
    const whole = settlementMicros / 1_000_000n;
    const fracMicros = settlementMicros % 1_000_000n;
    const sign = settlementMicros < 0n ? "-" : "";
    const absWhole = whole < 0n ? -whole : whole;
    const absFrac = fracMicros < 0n ? -fracMicros : fracMicros;
    const fracText = absFrac.toString().padStart(6, "0").replace(/0+$/, "");
    if (!fracText) {
      return quantizeToSqlDecimal18_6(`${sign}${absWhole}`);
    }
    return quantizeToSqlDecimal18_6(`${sign}${absWhole}.${fracText}`);
  }

  throw new AppError(400, "BILLING_FX_UNKNOWN_ROUNDING", "Política de redondeo desconocida.");
};

export const resolveDefaultRoundingPolicy = (settlementCurrency: string): BillingFxRoundingPolicy =>
  settlementCurrency.trim().toUpperCase() === "ARS" ? "HALF_UP_2DP_ARS" : "PRESERVE_18_6";