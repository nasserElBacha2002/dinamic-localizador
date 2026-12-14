import type { SimulatedCheckoutOutcome } from "../../constants/public-commercial-checkout";
import type { PublicRegistrationCheckoutChannel } from "../../constants/public-registration-checkout-channel";
import type { CompanyRegistrationRequest } from "../../types/company-registration-request";
import type { PublicCompanyRegistrationCheckoutInput } from "../../schemas/public-company-registration.schema";
import { AppError } from "../../errors/app-error";
import { quantizeToSqlDecimal18_6 } from "../billing/commercial-benefit-decimal";
import { computePublicRegistrationDigestCandidatesFromConfirmedReview } from "./public-registration-idempotency";
import {
  parseRegistrationCommercialSnapshot,
  type RegistrationCommercialSnapshot,
} from "./public-registration-request-snapshot";
import { normalizeEmail } from "../password";

const idempotencyConflict = () =>
  new AppError(
    409,
    "PUBLIC_REGISTRATION_IDEMPOTENCY_CONFLICT",
    "La clave de registro ya fue usada con otras condiciones comerciales.",
  );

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

const resolveExplicitIncomingCheckoutChannel = (
  input: PublicCompanyRegistrationCheckoutInput,
): PublicRegistrationCheckoutChannel | null => {
  if (input.checkoutChannel === "BANK_TRANSFER" || input.checkoutChannel === "CHECKOUT_SIMULATION") {
    return input.checkoutChannel;
  }
  return null;
};

const resolveStoredSimulationOutcome = (
  row: CompanyRegistrationRequest,
  snapshot: RegistrationCommercialSnapshot | null,
  input: PublicCompanyRegistrationCheckoutInput,
): SimulatedCheckoutOutcome | null => {
  if (snapshot?.submitted?.simulationOutcome !== undefined) {
    return snapshot.submitted.simulationOutcome;
  }
  if (row.simulationOutcome != null) {
    return row.simulationOutcome;
  }
  return input.simulationOutcome ?? null;
};

const resolveStoredTermsFingerprint = (
  snapshot: RegistrationCommercialSnapshot | null,
): string | null =>
  snapshot?.acceptedContract?.registrationTermsFingerprint ??
  snapshot?.submitted?.registrationTermsFingerprint ??
  null;

export const computeIncomingDigestCandidatesForStoredRegistration = (
  existing: CompanyRegistrationRequest,
  input: PublicCompanyRegistrationCheckoutInput,
): string[] => {
  const snapshot = parseRegistrationCommercialSnapshot(existing.commercialSnapshot);
  const storedChannel = resolveStoredCheckoutChannel(existing, snapshot);
  return computePublicRegistrationDigestCandidatesFromConfirmedReview({
    companyName: input.company.name.trim(),
    defaultTimezone: input.company.defaultTimezone,
    ownerName: input.owner.name.trim(),
    ownerEmail: normalizeEmail(input.owner.email),
    confirmedCommercialReview: input.confirmedCommercialReview,
    checkoutChannel: storedChannel,
    simulationOutcome: resolveStoredSimulationOutcome(existing, snapshot, input),
    registrationTermsFingerprint: resolveStoredTermsFingerprint(snapshot),
  });
};

const decimalMatches = (left: string, right: string): boolean =>
  quantizeToSqlDecimal18_6(left) === quantizeToSqlDecimal18_6(right);

export const assertIncomingRegistrationMatchesStoredConditions = (
  existing: CompanyRegistrationRequest,
  input: PublicCompanyRegistrationCheckoutInput,
): void => {
  const snapshot = parseRegistrationCommercialSnapshot(existing.commercialSnapshot);
  const storedChannel = resolveStoredCheckoutChannel(existing, snapshot);
  const storedSimulation = resolveStoredSimulationOutcome(existing, snapshot, input);
  const storedTermsFingerprint = resolveStoredTermsFingerprint(snapshot);
  const review = input.confirmedCommercialReview;

  if (existing.ownerEmailNormalized !== normalizeEmail(input.owner.email)) {
    throw idempotencyConflict();
  }
  if (existing.companyName.trim() !== input.company.name.trim()) {
    throw idempotencyConflict();
  }
  if (existing.defaultTimezone.trim() !== input.company.defaultTimezone.trim()) {
    throw idempotencyConflict();
  }
  if (existing.ownerName.trim() !== input.owner.name.trim()) {
    throw idempotencyConflict();
  }

  const explicitIncomingChannel = resolveExplicitIncomingCheckoutChannel(input);
  if (explicitIncomingChannel !== null && explicitIncomingChannel !== storedChannel) {
    throw idempotencyConflict();
  }

  const selection = input.commercialSelection;
  if (
    existing.billingPlanId.toLowerCase() !== selection.billingPlanId.toLowerCase() ||
    existing.billingPlanTierId.toLowerCase() !== selection.billingPlanTierId.toLowerCase() ||
    existing.billingPlanPriceId.toLowerCase() !== selection.billingPlanPriceId.toLowerCase()
  ) {
    throw idempotencyConflict();
  }

  if (
    existing.billingPlanId.toLowerCase() !== review.billingPlanId.toLowerCase() ||
    existing.billingPlanTierId.toLowerCase() !== review.billingPlanTierId.toLowerCase() ||
    existing.billingPlanPriceId.toLowerCase() !== review.billingPlanPriceId.toLowerCase()
  ) {
    throw idempotencyConflict();
  }
  if (!decimalMatches(existing.agreedAmount, review.amount)) {
    throw idempotencyConflict();
  }
  if (existing.currency !== review.currency.trim().toUpperCase()) {
    throw idempotencyConflict();
  }
  if (existing.billingPeriod !== review.billingPeriod) {
    throw idempotencyConflict();
  }
  if (existing.priceKind !== review.priceKind) {
    throw idempotencyConflict();
  }
  if (existing.seatMin !== review.seatMin || existing.seatMax !== review.seatMax) {
    throw idempotencyConflict();
  }

  const incomingSimulation = input.simulationOutcome ?? null;
  if (storedChannel === "CHECKOUT_SIMULATION" && incomingSimulation !== storedSimulation) {
    throw idempotencyConflict();
  }

  if (storedChannel === "BANK_TRANSFER") {
    const incomingTermsVersion = input.acceptedRegistrationTermsVersion?.trim() ?? null;
    if (storedTermsFingerprint && incomingTermsVersion !== storedTermsFingerprint) {
      throw idempotencyConflict();
    }
    if (input.acceptedRegistrationTerms !== true) {
      throw idempotencyConflict();
    }
  }

  const incomingCandidates = computeIncomingDigestCandidatesForStoredRegistration(existing, input);
  if (!incomingCandidates.includes(existing.requestDigest)) {
    throw idempotencyConflict();
  }
};