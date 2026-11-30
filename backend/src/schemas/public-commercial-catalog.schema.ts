import { z } from "zod";

/** Public catalog is always evaluated at server time — no historical/future override. */
export const publicCommercialCatalogQuerySchema = z.object({}).strict();

export type PublicCommercialCatalogQuery = z.infer<typeof publicCommercialCatalogQuerySchema>;