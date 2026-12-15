import type { SimulatedCheckoutOutcome } from "../../constants/public-commercial-checkout";
import type { PublicRegistrationCheckoutChannel } from "../../constants/public-registration-checkout-channel";
import type { CompanyRegistrationRequest } from "../../types/company-registration-request";
import type { PublicCompanyRegistrationCheckoutInput } from "../../schemas/public-company-registration.schema";
import { AppError } from "../../errors/app-error";
import { computePublicRegistrationDigestCandidatesFromConfirmedReview } from "./public-registration-idempotency";
import { normalizeEmail } from "../password";

export type RegistrationCommercialSnapshot = {
  offer?: Record<string, unknown>;
  confirmed?: PublicCompanyRegistrationCheckoutInput["confirmedCommercialReview"];
  submitted?: {
    companyName?: string;
    defaultTimezone?: string;
    ownerName?: string;
    ownerEmail?: string;
    checkoutChannel?: PublicRegistrationCheckoutChannel;
    simulationOutcome?: SimulatedCheckoutOutcome | null;
    registrationTermsFingerprint?: string | null;
  };
  acceptedContract?: {
    registrationTermsText?: string;
    registrationTermsFingerprint?: string;
    initialObligationDueCalendarDays?: number;
    initialObligationDueAt?: string;
  };
};

export const parseRegistrationCommercialSnapshot = (
  raw: string,
): RegistrationCommercialSnapshot | null => {
  try {
    const parsed = JSON.parse(raw) as RegistrationCommercialSnapshot;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};

export const readInitialObligationDueAtFromRequest = (
  row: CompanyRegistrationRequest,
): string | undefined => {
  const snapshot = parseRegistrationCommercialSnapshot(row.commercialSnapshot);
  return snapshot?.acceptedContract?.initialObligationDueAt;
};

const resolveStoredCheckoutChannel = (
  row: CompanyRegistrationRequest,
  snapshot: RegistrationCommercialSnapshot | null,
): PublicRegistrationCheckoutChannel => {
  const fromSnapshot = snapshot?.submitted?.checkoutChannel;
  if (fromSnapshot === "BANK_TRANSFER" || fromSnapshot === "CHECKOUT_SIMULATION") {
    return fromSnapshot;
  }
  return row.registrationFlow === "CHECKOUT_BANK_TRANSFER" ? "BANK_TRANSFER" : "CHECKOUT_SIMULATION";
};

export const computeDigestCandidatesFromStoredRegistrationRequest = (
  row: CompanyRegistrationRequest,
): string[] => {
  const snapshot = parseRegistrationCommercialSnapshot(row.commercialSnapshot);
  const submitted = snapshot?.submitted;
  const confirmed = snapshot?.confirmed;
  const agreedAmount = confirmed?.amount ?? row.agreedAmount;
  return computePublicRegistrationDigestCandidatesFromConfirmedReview({
    companyName: submitted?.companyName ?? row.companyName,
    defaultTimezone: submitted?.defaultTimezone ?? row.defaultTimezone,
    ownerName: submitted?.ownerName ?? row.ownerName,
    ownerEmail: submitted?.ownerEmail ?? row.ownerEmailNormalized,
    confirmedCommercialReview: confirmed ?? {
      billingPlanId: row.billingPlanId,
      billingPlanTierId: row.billingPlanTierId,
      billingPlanPriceId: row.billingPlanPriceId,
      amount: agreedAmount,
      currency: row.currency,
      billingPeriod: row.billingPeriod,
      priceKind: row.priceKind,
      seatMin: row.seatMin,
      seatMax: row.seatMax,
    },
    checkoutChannel: resolveStoredCheckoutChannel(row, snapshot),
    simulationOutcome:
      submitted?.simulationOutcome ?? row.simulationOutcome,
    registrationTermsFingerprint:
      snapshot?.acceptedContract?.registrationTermsFingerprint ??
      submitted?.registrationTermsFingerprint ??
      null,
  });
};

export const assertReplayRegistrationIdentityMatches = (
  row: CompanyRegistrationRequest,
  input: {
    company: { name: string; defaultTimezone: string };
    owner: { name: string; email: string };
    confirmedCommercialReview: PublicCompanyRegistrationCheckoutInput["confirmedCommercialReview"];
  },
): void => {
  const ownerEmail = normalizeEmail(input.owner.email);
  const conflict = () =>
    new AppError(
      409,
      "PUBLIC_REGISTRATION_IDEMPOTENCY_CONFLICT",
      "La clave de registro ya fue usada con otras condiciones comerciales.",
    );
  if (row.ownerEmailNormalized !== ownerEmail) {
    throw conflict();
  }
  if (row.companyName.trim() !== input.company.name.trim()) {
    throw conflict();
  }
  const review = input.confirmedCommercialReview;
  if (
    row.billingPlanId.toLowerCase() !== review.billingPlanId.toLowerCase() ||
    row.billingPlanTierId.toLowerCase() !== review.billingPlanTierId.toLowerCase() ||
    row.billingPlanPriceId.toLowerCase() !== review.billingPlanPriceId.toLowerCase()
  ) {
    throw conflict();
  }
};