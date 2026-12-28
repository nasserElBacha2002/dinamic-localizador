import { AppError } from "../../errors/app-error";
import { quantizeToSqlDecimal18_6 } from "../billing/commercial-benefit-decimal";

export const assertPromotionRegistrationOfferMatchesActive = (input: {
  storedCurrency: string;
  storedAgreedAmount: string;
  activeReferenceCurrency: string;
  activeReferenceMonthlyAmount: string;
}): void => {
  const storedCurrency = input.storedCurrency.trim().toUpperCase();
  const activeCurrency = input.activeReferenceCurrency.trim().toUpperCase();
  const amountMatches =
    quantizeToSqlDecimal18_6(input.storedAgreedAmount) ===
    quantizeToSqlDecimal18_6(input.activeReferenceMonthlyAmount);
  if (storedCurrency !== activeCurrency || !amountMatches) {
    throw new AppError(
      409,
      "PUBLIC_PROMOTION_OFFER_MISMATCH",
      "La promoción cambió desde que iniciaste el registro. Solicitá una nueva adhesión con las condiciones vigentes.",
    );
  }
};