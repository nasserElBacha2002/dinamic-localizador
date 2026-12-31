import { apiClient } from "./client";

export type PublicPromotionRegistrationOffer = {
  promotion: {
    promotionCode: string;
    displayName: string;
    description: string | null;
    referenceCurrency: string;
    referenceMonthlyAmount: string;
    settlementNote: string;
    stages: Array<{ stageOrder: number; stageKind: string; periodCount: number; summary: string }>;
  };
  planDisplayName: string;
  tierDisplayName: string;
  amount: string;
  currency: string;
  billingPeriod: string;
  priceKind: string;
  seatMin: number;
  seatMax: number | null;
  validatedAt: string;
};

export async function getPublicPromotionVerificationContext(input: {
  token: string;
  registrationRequestId?: string;
}) {
  const { data } = await apiClient.get<{
    data: {
      requestId: string;
      promotionCode: string | null;
      alreadyProvisioned: boolean;
      companyId?: string;
    };
  }>("public/commercial/promotion-registration/verify-context", {
    params: input,
  });
  return data.data;
}

export async function getPublicPromotionRegistrationOffer(
  promotionCode: string,
): Promise<PublicPromotionRegistrationOffer> {
  const { data } = await apiClient.get<{ data: PublicPromotionRegistrationOffer }>(
    "public/commercial/promotion-registration/offer",
    { params: { promotionCode } },
  );
  return data.data;
}

export type PublicPromotionRegistrationAttribution = Record<string, string>;

export async function submitPublicPromotionRegistration(input: {
  registrationRequestKey: string;
  promotionCode: string;
  company: { name: string; defaultTimezone: string; taxId?: string };
  owner: { name: string; email: string };
  companyWebsite?: string;
  attribution?: PublicPromotionRegistrationAttribution;
}) {
  const body = { ...input, companyWebsite: input.companyWebsite ?? "" };
  try {
    const { data } = await apiClient.post<{ data: Record<string, unknown> }>(
      "public/commercial/promotion-registration-requests",
      body,
    );
    return data.data;
  } catch (error) {
    if (!input.attribution) {
      throw error;
    }
    const status = (error as { response?: { status?: number } }).response?.status;
    if (status !== 400) {
      throw error;
    }
    const retryBody = {
      registrationRequestKey: body.registrationRequestKey,
      promotionCode: body.promotionCode,
      company: body.company,
      owner: body.owner,
      companyWebsite: body.companyWebsite,
    };
    const { data } = await apiClient.post<{ data: Record<string, unknown> }>(
      "public/commercial/promotion-registration-requests",
      retryBody,
    );
    return data.data;
  }
}

export async function verifyPublicPromotionRegistration(input: {
  verificationToken: string;
  registrationRequestId?: string;
  owner: { password: string; passwordConfirmation: string };
}) {
  const { data } = await apiClient.post<{ data: Record<string, unknown> }>(
    "public/commercial/promotion-registration-requests/verify",
    input,
  );
  return data.data;
}

export async function resendPublicPromotionVerification(input: {
  email: string;
  registrationRequestId?: string;
}) {
  const { data } = await apiClient.post<{ data: { message: string } }>(
    "public/commercial/promotion-registration-requests/resend-verification",
    input,
  );
  return data.data;
}