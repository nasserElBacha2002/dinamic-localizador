import { useQuery } from "@tanstack/react-query";
import { getPublicCommercialCatalog } from "../api/public-commercial.api";

export const publicCommercialCatalogQueryKey = ["public-commercial-catalog"] as const;

export function usePublicCommercialCatalog() {
  return useQuery({
    queryKey: publicCommercialCatalogQueryKey,
    queryFn: ({ signal }) => getPublicCommercialCatalog(signal),
    staleTime: 60_000,
  });
}