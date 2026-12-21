import { z } from "zod";
import {
  BILLING_COMMERCIAL_PROMOTION_ADHESION_STATUSES,
  BILLING_COMMERCIAL_PROMOTION_STAGE_KINDS,
  BILLING_COMMERCIAL_PROMOTION_STATUSES,
} from "../constants/billing-commercial-promotion";

const uuidSchema = z
  .string()
  .trim()
  .uuid({ message: "Identificador inválido." });

const isoDateTime = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !Number.isNaN(Date.parse(value)), { message: "Fecha inválida." });

const civilDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha civil inválida.");

const monetaryAmountSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^\d+(\.\d{1,6})?$/, "Monto inválido.");

const fxRateSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^\d+(\.\d{1,8})?$/, "Cotización inválida.");

const idempotencyKeySchema = z.string().trim().min(8).max(128);

const promotionStageSchema = z.object({
  stageOrder: z.number().int().min(1),
  stageKind: z.enum(BILLING_COMMERCIAL_PROMOTION_STAGE_KINDS),
  periodCount: z.number().int().min(1),
  contractualCommitment: z.boolean(),
});

const cancellationPolicySchema = z
  .discriminatedUnion("kind", [
    z.object({ kind: z.literal("NONE") }),
    z.object({ kind: z.literal("RECOVER_BONIFIED") }),
    z.object({ kind: z.literal("FIXED_MONTHS"), months: z.number().int().min(1).max(600) }),
    z.object({ kind: z.literal("PERCENT_REMAINING"), percent: monetaryAmountSchema }),
  ])
  .optional()
  .nullable();

const promotionDraftBodySchema = z.object({
  displayName: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000).optional().nullable(),
  adhesionOpensAt: isoDateTime.optional().nullable(),
  adhesionClosesAt: isoDateTime.optional().nullable(),
  billingPlanId: uuidSchema,
  referenceCurrency: z.string().trim().length(3),
  referenceMonthlyAmount: monetaryAmountSchema,
  termsVersion: z.string().trim().min(1).max(40),
  stages: z.array(promotionStageSchema).min(1).max(32),
  cancellationPolicy: cancellationPolicySchema,
});

export const promotionIdParamsSchema = z.object({
  promotionId: uuidSchema,
});

export const promotionAdhesionParamsSchema = z.object({
  companyId: uuidSchema,
  adhesionId: uuidSchema,
});

export const listPromotionsQuerySchema = z.object({
  status: z.enum(BILLING_COMMERCIAL_PROMOTION_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export const listCompanyPromotionAdhesionsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export const createPromotionSchema = promotionDraftBodySchema.extend({
  promotionCode: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Z0-9_]+$/, "Código de promoción inválido."),
});

export const updatePromotionDraftSchema = promotionDraftBodySchema;

export const createPromotionAdhesionSchema = z.object({
  promotionId: uuidSchema,
  billingSubscriptionId: uuidSchema,
  effectiveStartOn: civilDateSchema,
  idempotencyKey: idempotencyKeySchema,
});

export const cancelPromotionAdhesionSchema = z.object({
  idempotencyKey: idempotencyKeySchema,
  reason: z.string().trim().min(1).max(500),
});

export const recordPromotionAcceptanceSchema = z.object({
  idempotencyKey: idempotencyKeySchema,
  termsVersion: z.string().trim().min(1).max(40),
  conditionsDigest: z.string().trim().min(8).max(128),
});

export const reconcilePromotionAdhesionQuerySchema = z.object({
  dryRun: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value !== "false"),
});

export const promotionPeriodEconomicsQuerySchema = z.object({
  contractPeriodStartOn: civilDateSchema.optional(),
});

export const registerBillingFxQuoteSchema = z.object({
  fromCurrency: z.string().trim().length(3),
  toCurrency: z.string().trim().length(3),
  rate: fxRateSchema,
  source: z.string().trim().min(1).max(40).optional(),
  effectiveAt: isoDateTime,
  adjustmentReason: z.string().trim().max(500).optional().nullable(),
});

export const listBillingFxQuotesQuerySchema = z.object({
  fromCurrency: z.string().trim().length(3).optional(),
  toCurrency: z.string().trim().length(3).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export const setPromotionPublicWebsiteSchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict();

export const transitionAdhesionBodySchema = z.object({
  toStatus: z.enum(BILLING_COMMERCIAL_PROMOTION_ADHESION_STATUSES),
  idempotencyKey: idempotencyKeySchema,
});

export type CreatePromotionBody = z.infer<typeof createPromotionSchema>;
export type UpdatePromotionDraftBody = z.infer<typeof updatePromotionDraftSchema>;
export type CreatePromotionAdhesionBody = z.infer<typeof createPromotionAdhesionSchema>;
export type CancelPromotionAdhesionBody = z.infer<typeof cancelPromotionAdhesionSchema>;
export type RecordPromotionAcceptanceBody = z.infer<typeof recordPromotionAcceptanceSchema>;
export type ReconcilePromotionAdhesionQuery = z.infer<typeof reconcilePromotionAdhesionQuerySchema>;
export type ListPromotionsQuery = z.infer<typeof listPromotionsQuerySchema>;
export type ListCompanyPromotionAdhesionsQuery = z.infer<
  typeof listCompanyPromotionAdhesionsQuerySchema
>;
export type ListBillingFxQuotesQuery = z.infer<typeof listBillingFxQuotesQuerySchema>;
export type RegisterBillingFxQuoteBody = z.infer<typeof registerBillingFxQuoteSchema>;