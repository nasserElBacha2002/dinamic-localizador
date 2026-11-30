import { z } from "zod";

export const platformCompanyLookupQuerySchema = z.object({
  search: z.string().trim().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  id: z.string().uuid("id inválido.").optional(),
});

export type PlatformCompanyLookupQuery = z.infer<typeof platformCompanyLookupQuerySchema>;