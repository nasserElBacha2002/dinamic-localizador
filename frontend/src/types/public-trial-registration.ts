export type PublicTrialRegistrationStatus = {
  enabled: boolean;
  available: boolean;
};

export type PublicTrialRegistrationOffer = {
  planDisplayName: string;
  tierDisplayName: string;
  amount: string;
  currency: string;
  billingPeriod: string;
  priceKind: string;
  seatMin: number;
  seatMax: number | null;
  durationDays: number;
  validatedAt: string;
};

export type PublicTrialRegistrationSubmitResult = {
  requestId: string;
  status: "PENDING_EMAIL_VERIFICATION" | "ACTIVATED";
  message: string;
  ownerEmailMasked?: string;
  companyId?: string;
  trialEndsAt?: string;
};

export type PublicTrialRegistrationVerifyResult = {
  status: "ACTIVATED";
  companyId?: string;
  message: string;
  trialEndsAt?: string;
};