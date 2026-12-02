import { z } from "zod";
import { BILLING_PERIODS, BILLING_PRICE_KINDS } from "../constants/billing-catalog";
import { createPlatformCompanySchema } from "./platform-company.schema";

const commercialOnboardingModalities = [
  "TRIAL",
  "STANDARD",
  "CUSTOM",
  "EXEMPTION_TEMP",
  "EXEMPTION_PERM",
] as const;

const subscriptionTermsSchema = z.object({
  billingPlanId: z.string().uuid(),
  billingPlanTierId: z.string().uuid().optional().nullable(),
  agreedAmount: z.string().trim().min(1),
  currency: z.string().trim().length(3),
  billingPeriod: z.enum(BILLING_PERIODS),
  priceKind: z.enum(BILLING_PRICE_KINDS).optional(),
  seatMin: z.coerce.number().int().positive(),
  seatMax: z.coerce.number().int().positive().optional().nullable(),
  billingPlanPriceId: z.string().uuid().optional().nullable(),
  effectiveFrom: z.string().datetime().optional(),
  effectiveTo: z.string().datetime().optional().nullable(),
});

export const commercialOnboardingSchema = z.object({
  company: createPlatformCompanySchema,
  modality: z.enum(commercialOnboardingModalities),
  adminRequestKey: z.string().trim().min(8).max(120).optional().nullable(),
  trialEndsAt: z.string().datetime().optional().nullable(),
  subscription: subscriptionTermsSchema.optional(),
  temporaryExemption: z
    .object({
      exemptionReason: z.string().trim().min(3).max(500),
      expiresAt: z.string().datetime(),
    })
    .optional(),
  permanentExemptionReason: z.string().trim().min(3).max(500).optional().nullable(),
});

export const extendTrialSchema = z.object({
  newTrialEndsAt: z.string().datetime(),
  adminRequestKey: z.string().trim().min(8).max(120).optional().nullable(),
});

const convertTrialTargets = ["STANDARD", "CUSTOM", "EXEMPTION_TEMP", "EXEMPTION_PERM"] as const;

export const convertTrialSchema = z.object({
  target: z.enum(convertTrialTargets),
  adminRequestKey: z.string().trim().min(8).max(120).optional().nullable(),
  paidTerms: subscriptionTermsSchema.optional(),
  temporaryExemption: z
    .object({
      exemptionReason: z.string().trim().min(3).max(500),
      expiresAt: z.string().datetime(),
    })
    .optional(),
  permanentExemptionReason: z.string().trim().min(3).max(500).optional().nullable(),
});

export const grantPermanentExemptionSchema = z.object({
  exemptionReason: z.string().trim().min(3).max(500),
});

export const grantTemporaryExemptionSchema = z.object({
  exemptionReason: z.string().trim().min(3).max(500),
  expiresAt: z.string().datetime(),
});

export const extendTemporaryExemptionSchema = grantTemporaryExemptionSchema;

export const revokeTemporaryExemptionSchema = z.object({
  at: z.string().datetime().optional(),
});

export const revokePermanentExemptionSchema = z.object({
  revocationReason: z.string().trim().min(3).max(500),
  adminRequestKey: z.string().trim().min(8).max(120).optional().nullable(),
});