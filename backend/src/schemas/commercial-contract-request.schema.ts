import { z } from "zod";

export const commercialContractRequestSchema = z
  .object({
    message: z
      .string()
      .trim()
      .max(1000)
      .optional()
      .transform((value) => (value ? value : undefined)),
  })
  .strict();

export type CommercialContractRequestInput = z.infer<typeof commercialContractRequestSchema>;
