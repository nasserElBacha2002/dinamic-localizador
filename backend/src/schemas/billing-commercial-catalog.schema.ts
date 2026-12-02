import { z } from "zod";
import {
  BILLING_PERIODS,
  BILLING_PLAN_KINDS,
  BILLING_PRICE_KINDS,
} from "../constants/billing-catalog";
import { commercialInstantSchemaIssue } from "../utils/billing/commercial-instant";

const commercialInstantSchema = z
  .string()
  .trim()
  .min(1)
  .superRefine((value, ctx) => {
    const issue = commercialInstantSchemaIssue(value);
    if (issue) {
      ctx.addIssue({ code: "custom", message: issue });
    }
  });

const adminRequestKeySchema = z.string().trim().min(1).max(128);

const patchHasCatalogMutationField = (body: Record<string, unknown>): boolean =>
  Object.keys(body).some((key) => key !== "adminRequestKey");

/** Matches SQL DECIMAL(18,6): up to 12 integer digits and up to 6 fractional digits. */
const monetaryAmountSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^\d{1,12}(\.\d{1,6})?$/, "Monto inválido.");

const planCodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .refine((value) => !value.includes(" "), { message: "Código de plan inválido." });

const tierCodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .refine((value) => !value.includes(" "), { message: "Código de escalón inválido." });

const marketingFeatureSchema = z.string().trim().min(1).max(200);

const optionalMarketingText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined) {
        return undefined;
      }
      if (value === null || value.length === 0) {
        return null;
      }
      return value;
    });

const marketingFeaturesSchema = z
  .array(marketingFeatureSchema)
  .max(24)
  .optional()
  .nullable()
  .transform((value) => {
    if (value === undefined) {
      return undefined;
    }
    if (value === null || value.length === 0) {
      return null;
    }
    return value;
  });

export const listCommercialCatalogQuerySchema = z.object({
  at: commercialInstantSchema.optional(),
  activeOnly: z
    .union([z.literal("true"), z.literal("false")])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === "true")),
});

export const planIdParamsSchema = z.object({
  planId: z.string().uuid("planId inválido."),
});

export const tierIdParamsSchema = z.object({
  tierId: z.string().uuid("tierId inválido."),
});

export const createBillingPlanSchema = z.object({
  planCode: planCodeSchema,
  displayName: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional().nullable(),
  marketingBadge: optionalMarketingText(80),
  marketingDrive: optionalMarketingText(200),
  marketingDescription: optionalMarketingText(500),
  marketingFeatures: marketingFeaturesSchema,
  planKind: z.enum(BILLING_PLAN_KINDS).optional(),
  sortOrder: z.number().int().min(0).max(2_147_483_647).optional(),
  isActive: z.boolean().optional(),
  adminRequestKey: adminRequestKeySchema,
});

export const updateBillingPlanSchema = z
  .object({
    displayName: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).optional().nullable(),
    marketingBadge: optionalMarketingText(80),
    marketingDrive: optionalMarketingText(200),
    marketingDescription: optionalMarketingText(500),
    marketingFeatures: marketingFeaturesSchema,
    sortOrder: z.number().int().min(0).max(2_147_483_647).optional(),
    isActive: z.boolean().optional(),
    isPublicForNewSubscription: z.boolean().optional(),
    adminRequestKey: adminRequestKeySchema,
  })
  .refine(patchHasCatalogMutationField, {
    message: "Debe enviar al menos un campo para actualizar.",
  });

export const createBillingPlanTierSchema = z.object({
  tierCode: tierCodeSchema,
  displayName: z.string().trim().min(1).max(120),
  seatMin: z.number().int().min(1).max(2_147_483_647),
  seatMax: z.number().int().min(1).max(2_147_483_647).optional().nullable(),
  sortOrder: z.number().int().min(0).max(2_147_483_647).optional(),
  isActive: z.boolean().optional(),
  adminRequestKey: adminRequestKeySchema,
});

export const updateBillingPlanTierSchema = z
  .object({
    displayName: z.string().trim().min(1).max(120).optional(),
    seatMin: z.number().int().min(1).max(2_147_483_647).optional(),
    seatMax: z.number().int().min(1).max(2_147_483_647).optional().nullable(),
    sortOrder: z.number().int().min(0).max(2_147_483_647).optional(),
    isActive: z.boolean().optional(),
    adminRequestKey: adminRequestKeySchema,
  })
  .refine(patchHasCatalogMutationField, {
    message: "Debe enviar al menos un campo para actualizar.",
  });

export const publishBillingCatalogPriceSchema = z.object({
  amount: monetaryAmountSchema,
  currency: z
    .string()
    .trim()
    .length(3)
    .regex(/^[A-Za-z]{3}$/, "Moneda inválida.")
    .transform((value) => value.toUpperCase()),
  billingPeriod: z.enum(BILLING_PERIODS),
  priceKind: z.enum(BILLING_PRICE_KINDS).optional(),
  effectiveFrom: commercialInstantSchema,
  effectiveTo: commercialInstantSchema.optional().nullable(),
  adminRequestKey: adminRequestKeySchema,
});

export type ListCommercialCatalogQuery = z.infer<typeof listCommercialCatalogQuerySchema>;
export type CreateBillingPlanBody = z.infer<typeof createBillingPlanSchema>;
export type UpdateBillingPlanBody = z.infer<typeof updateBillingPlanSchema>;
export type CreateBillingPlanTierBody = z.infer<typeof createBillingPlanTierSchema>;
export type UpdateBillingPlanTierBody = z.infer<typeof updateBillingPlanTierSchema>;
export type PublishBillingCatalogPriceBody = z.infer<typeof publishBillingCatalogPriceSchema>;