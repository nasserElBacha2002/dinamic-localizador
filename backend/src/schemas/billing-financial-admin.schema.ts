import { z } from "zod";
import { companyIdParamsSchema } from "./billing-negotiated-contract.schema";

const isoDateTime = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "Fecha inválida.",
  });

const monetaryAmountSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^\d+(\.\d{1,6})?$/, "Monto inválido.");

const financialStatusSchema = z.enum(["PENDING", "PARTIAL", "PAID", "OVERDUE"]);

const paginationLimitSchema = z.coerce.number().int().min(1).max(200).optional();
const paginationOffsetSchema = z.coerce.number().int().min(0).optional();

const listFinancialObligationsQueryBase = z.object({
  companyId: z.string().uuid().optional(),
  currency: z.string().trim().length(3).optional(),
  status: financialStatusSchema.optional(),
  dueAtFrom: isoDateTime.optional(),
  dueAtTo: isoDateTime.optional(),
  limit: paginationLimitSchema,
  offset: paginationOffsetSchema,
});

const withDueRangeRefinement = <T extends z.ZodType<{
  dueAtFrom?: string;
  dueAtTo?: string;
}>>(schema: T) =>
  schema.superRefine((value, ctx) => {
    if (value.dueAtFrom && value.dueAtTo) {
      const fromMs = Date.parse(value.dueAtFrom);
      const toMs = Date.parse(value.dueAtTo);
      if (!Number.isNaN(fromMs) && !Number.isNaN(toMs) && fromMs > toMs) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "El vencimiento desde no puede ser posterior al vencimiento hasta.",
          path: ["dueAtTo"],
        });
      }
    }
  });

export const listFinancialObligationsQuerySchema = withDueRangeRefinement(
  listFinancialObligationsQueryBase,
);

export const listCompanyFinancialObligationsQuerySchema = withDueRangeRefinement(
  listFinancialObligationsQueryBase.omit({ companyId: true }),
);

export const financialObligationParamsSchema = companyIdParamsSchema.extend({
  obligationId: z.string().uuid("obligationId inválido."),
});

export const financialPaymentParamsSchema = financialObligationParamsSchema.extend({
  paymentMovementId: z.string().uuid("paymentMovementId inválido."),
});

export const registerFinancialPaymentSchema = z
  .object({
    amount: monetaryAmountSchema,
    currency: z.string().trim().length(3),
    effectiveAt: isoDateTime,
    bankTransferReference: z.string().trim().min(1).max(200).optional().nullable(),
    notes: z.string().trim().min(1).max(500).optional().nullable(),
    idempotencyKey: z.string().trim().min(8).max(128),
  })
  .strict();

export const registerFinancialReversalSchema = z
  .object({
    reversalReason: z.string().trim().min(1).max(500),
    idempotencyKey: z.string().trim().min(8).max(128),
  })
  .strict();