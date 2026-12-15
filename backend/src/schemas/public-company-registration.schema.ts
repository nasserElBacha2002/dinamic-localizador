import { z } from "zod";
import { SIMULATED_CHECKOUT_OUTCOMES } from "../constants/public-commercial-checkout";
import { PUBLIC_REGISTRATION_CHECKOUT_CHANNELS } from "../constants/public-registration-checkout-channel";
import { passwordSchema } from "../utils/password-policy";

const registrationRequestKeySchema = z
  .string()
  .trim()
  .min(8, "registrationRequestKey es obligatorio")
  .max(128);

export const publicCompanyRegistrationValidateOfferSchema = z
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

export const publicCompanyRegistrationOwnerSchema = z
  .object({
    name: z.string().trim().min(1, "El nombre del administrador es obligatorio").max(150),
    email: z.string().trim().email("Ingresá un email válido").max(255),
    password: passwordSchema,
    passwordConfirmation: z.string(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.password !== value.passwordConfirmation) {
      ctx.addIssue({
        code: "custom",
        message: "La confirmación de contraseña no coincide",
        path: ["passwordConfirmation"],
      });
    }
  });

export const submitPublicCompanyRegistrationCheckoutSchema = z
  .object({
    registrationRequestKey: registrationRequestKeySchema,
    company: z.object({
      name: z.string().trim().min(1, "El nombre de la empresa es obligatorio").max(200),
      defaultTimezone: z.string().trim().min(1).default("America/Argentina/Buenos_Aires"),
    }),
    owner: publicCompanyRegistrationOwnerSchema,
    commercialSelection: publicCompanyRegistrationValidateOfferSchema,
    confirmedCommercialReview: confirmedCommercialReviewSchema,
    checkoutChannel: z.enum(PUBLIC_REGISTRATION_CHECKOUT_CHANNELS).optional(),
    simulationOutcome: z.enum(SIMULATED_CHECKOUT_OUTCOMES).optional(),
    acceptedRegistrationTerms: z.boolean().optional(),
    acceptedRegistrationTermsVersion: z.string().trim().length(64).optional(),
    companyWebsite: z
      .string()
      .max(200)
      .optional()
      .transform((value) => value ?? ""),
  })
  .strict();

export const resendPublicRegistrationVerificationSchema = z
  .object({
    email: z.string().trim().email("Ingresá un email válido").max(255),
    registrationRequestId: z.string().uuid().optional(),
  })
  .strict();

export const completePublicRegistrationAccessSchema = z
  .object({
    email: z.string().trim().email("Ingresá un email válido").max(255),
    password: passwordSchema,
    passwordConfirmation: z.string(),
    registrationRequestId: z.string().uuid().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.password !== value.passwordConfirmation) {
      ctx.addIssue({
        code: "custom",
        message: "La confirmación de contraseña no coincide",
        path: ["passwordConfirmation"],
      });
    }
  });

export type PublicCompanyRegistrationCheckoutInput = z.infer<
  typeof submitPublicCompanyRegistrationCheckoutSchema
>;