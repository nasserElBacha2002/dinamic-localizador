import { z } from "zod";
import {
  resendPublicTrialVerificationSchema,
  submitPublicTrialRegistrationSchema,
  verifyPublicTrialRegistrationSchema,
} from "./public-company-registration-trial.schema";

export const submitPublicPromotionRegistrationSchema = submitPublicTrialRegistrationSchema.extend({
  promotionCode: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Za-z0-9_]+$/, "Código de promoción inválido.")
    .transform((value) => value.toUpperCase()),
  attribution: z.record(z.string(), z.unknown()).optional(),
});

export const verifyPublicPromotionRegistrationSchema = verifyPublicTrialRegistrationSchema;

export const resendPublicPromotionVerificationSchema = resendPublicTrialVerificationSchema;

export const publicPromotionVerificationContextQuerySchema = z
  .object({
    token: z.string().trim().min(32).max(256),
    registrationRequestId: z.string().uuid().optional(),
  })
  .strict();

export type SubmitPublicPromotionRegistrationInput = z.infer<
  typeof submitPublicPromotionRegistrationSchema
>;