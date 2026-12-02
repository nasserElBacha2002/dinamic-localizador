import { z } from "zod";
import { passwordSchema } from "../utils/password-policy";

export const submitPublicTrialRegistrationSchema = z
  .object({
    registrationRequestKey: z.string().trim().min(8).max(128),
    company: z.object({
      name: z.string().trim().min(1).max(200),
      defaultTimezone: z.string().trim().min(1).default("America/Argentina/Buenos_Aires"),
      taxId: z.string().trim().min(8).max(20).optional(),
    }),
    owner: z
      .object({
        name: z.string().trim().min(1).max(150),
        email: z.string().trim().email().max(255),
      })
      .strict(),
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
    owner: z
      .object({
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
      }),
  })
  .strict();

export const resendPublicTrialVerificationSchema = z
  .object({
    email: z.string().trim().email().max(255),
    registrationRequestId: z.string().uuid().optional(),
  })
  .strict();

export type SubmitPublicTrialRegistrationInput = z.infer<typeof submitPublicTrialRegistrationSchema>;
export type VerifyPublicTrialRegistrationInput = z.infer<typeof verifyPublicTrialRegistrationSchema>;