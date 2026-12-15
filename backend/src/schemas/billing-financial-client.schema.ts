import { z } from "zod";
import { listCompanyFinancialObligationsQuerySchema } from "./billing-financial-admin.schema";

export const companyFinancialObligationParamsSchema = z
  .object({
    companyId: z.string().uuid(),
    obligationId: z.string().uuid(),
  })
  .strict();

export { listCompanyFinancialObligationsQuerySchema as listCompanyFinancialPortalObligationsQuerySchema };