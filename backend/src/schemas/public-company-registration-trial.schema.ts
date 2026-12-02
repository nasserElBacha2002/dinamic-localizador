import { z } from "zod";
import { passwordSchema } from "../utils/password-policy";
import { publicCompanyRegistrationOwnerSchema } from "./public-company-registration.schema";

export const publicTrialRegistrationValidateOfferSchema = z
  .object({
    billingPlanId: z.string().uuid(),
    billingPlanTierId: z.string().uuid(),
    billingPlanPriceId: z.string().uuid(),
  })
  .strict();

const confirmedCommercialReviewSchema = z
  .object({
    billingPlanId: z.string().uuid(),
    billingPlanTierId: z.string().uuid(),
    billingPlanPriceId: z.string().uuid(),
    amount: z.string().trim().min(1).max(40),
    currency: z.string().trim().length(3),
    billingPeriod: z.enum(["MONTHLY", "YEARLY"]),
    priceKind: z.enum(["REGULAR", "PROMOTIONAL"]),
    seatMin: z.number().int().nonnegative(),
    seatMax: z.number().int().positive().nullable(),
    validatedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const submitPublicTrialRegistrationSchema = z
  .object({
    registrationRequestKey: z.string().trim().min(8).max(128),
    company: z.object({
      name: z.string().trim().min(1).max(200),
      defaultTimezone: z.string().trim().min(1).default("America/Argentina/Buenos_Aires"),
      taxId: z.string().trim().min(8).max(20),
    }),
    owner: publicCompanyRegistrationOwnerSchema,
    commercialSelection: publicTrialRegistrationValidateOfferSchema,
    confirmedCommercialReview: confirmedCommercialReviewSchema,
    companyWebsite: z
      .string()
      .max(200)
      .optional()
      .transform((value) => value ?? ""),
  })
  .strict();

export const verifyPublicTrialRegistrationSchema = z
  .object({
    verificationToken: z.string().trim().min(32).max(256),
    registrationRequestId: z.string().uuid().optional(),
  })
  .strict();

export const resendPublicTrialVerificationSchema = z
  .object({
    email: z.string().trim().email().max(255),
    registrationRequestId: z.string().uuid().optional(),
  })
  .strict();

export type SubmitPublicTrialRegistrationInput = z.infer<typeof submitPublicTrialRegistrationSchema>;