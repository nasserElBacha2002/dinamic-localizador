import { apiClient } from "./client";
import type {
  ConfirmedCommercialReview,
  PublicCheckoutSimulationCapabilities,
  PublicCommercialCatalogPayload,
  PublicCompanyRegistrationCheckoutResult,
  SimulatedCheckoutOutcome,
  ValidatedPublicCommercialOffer,
} from "../types/public-commercial";

export async function getPublicCommercialCatalog(signal?: AbortSignal): Promise<PublicCommercialCatalogPayload> {
  const { data } = await apiClient.get<{ data: PublicCommercialCatalogPayload }>("public/commercial/catalog", {
    signal,
  });
  return data.data;
}

export async function getPublicCheckoutSimulationCapabilities(): Promise<PublicCheckoutSimulationCapabilities> {
  const { data } = await apiClient.get<{ data: PublicCheckoutSimulationCapabilities }>(
    "public/commercial/checkout-simulation",
  );
  return data.data;
}

export async function validatePublicCommercialOffer(input: {
  billingPlanId: string;
  billingPlanTierId: string;
  billingPlanPriceId: string;
}): Promise<ValidatedPublicCommercialOffer> {
  const { data } = await apiClient.post<{ data: ValidatedPublicCommercialOffer }>(
    "public/commercial/registration/validate-offer",
    input,
  );
  return data.data;
}

export type PublicCompanyRegistrationCheckoutInput = {
  registrationRequestKey: string;
  company: { name: string; defaultTimezone: string };
  owner: { name: string; email: string; password: string; passwordConfirmation: string };
  commercialSelection: {
    billingPlanId: string;
    billingPlanTierId: string;
    billingPlanPriceId: string;
  };
  confirmedCommercialReview: ConfirmedCommercialReview;
  checkoutChannel?: "CHECKOUT_SIMULATION" | "BANK_TRANSFER";
  simulationOutcome?: SimulatedCheckoutOutcome;
  acceptedRegistrationTerms?: boolean;
  acceptedRegistrationTermsVersion?: string;
  companyWebsite?: string;
};

export function toConfirmedCommercialReview(offer: ValidatedPublicCommercialOffer): ConfirmedCommercialReview {
  return {
    billingPlanId: offer.billingPlanId,
    billingPlanTierId: offer.billingPlanTierId,
    billingPlanPriceId: offer.billingPlanPriceId,
    amount: offer.amount,
    currency: offer.currency,
    billingPeriod: offer.billingPeriod,
    priceKind: offer.priceKind,
    seatMin: offer.seatMin,
    seatMax: offer.seatMax,
    validatedAt: offer.validatedAt,
  };
}

export async function submitPublicCompanyRegistrationCheckout(
  input: PublicCompanyRegistrationCheckoutInput,
): Promise<PublicCompanyRegistrationCheckoutResult> {
  const { data } = await apiClient.post<{ data: PublicCompanyRegistrationCheckoutResult }>(
    "public/commercial/registration-requests",
    { ...input, companyWebsite: input.companyWebsite ?? "" },
  );
  return data.data;
}

export async function resendPublicRegistrationVerification(input: {
  email: string;
  registrationRequestId?: string;
}): Promise<{ message: string; emailSent: boolean }> {
  const { data } = await apiClient.post<{
    data: { message: string; emailSent: boolean };
  }>("public/commercial/registration-requests/resend-verification", input);
  return data.data;
}

export async function completePublicRegistrationAccess(input: {
  email: string;
  password: string;
  passwordConfirmation: string;
  registrationRequestId?: string;
}): Promise<{
  message: string;
  ownerEmailMasked: string;
  registrationRequestId: string;
  pendingSteps: string[];
  emailResent: boolean;
}> {
  const { data } = await apiClient.post<{
    data: {
      message: string;
      ownerEmailMasked: string;
      registrationRequestId: string;
      pendingSteps: string[];
      emailResent: boolean;
    };
  }>("public/commercial/registration-requests/complete-access", input);
  return data.data;
}