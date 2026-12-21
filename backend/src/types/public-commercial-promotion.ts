import type { BillingCommercialPromotionStageKind } from "../constants/billing-commercial-promotion";

export type PublicCommercialPromotionStageView = {
  stageOrder: number;
  stageKind: BillingCommercialPromotionStageKind;
  periodCount: number;
  contractualCommitment: boolean;
  summary: string;
};

/** Marketing-safe projection of a promotion enabled for the public website. */
export type PublicCommercialLaunchPromotionView = {
  promotionCode: string;
  displayName: string;
  description: string | null;
  termsVersion: string;
  referenceCurrency: string;
  referenceMonthlyAmount: string;
  billingPlanId: string;
  adhesionOpensAt: string | null;
  adhesionClosesAt: string | null;
  settlementNote: string;
  stages: PublicCommercialPromotionStageView[];
  /** False when contractual cancellation policy is still undefined (no public adhesion). */
  registrationEligible: boolean;
  registrationPath: string;
};

export type PublicCommercialLaunchPromotionResponse = {
  available: boolean;
  promotion: PublicCommercialLaunchPromotionView | null;
};