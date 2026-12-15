import { useQuery } from "@tanstack/react-query";
import { getPublicCheckoutSimulationCapabilities } from "../api/public-commercial.api";
import { shouldRetryRequest } from "../lib/query-client";

export function usePublicRegistrationCheckoutCapabilities() {
  return useQuery({
    queryKey: ["public-registration-checkout-capabilities"],
    queryFn: () => getPublicCheckoutSimulationCapabilities(),
    retry: shouldRetryRequest,
    staleTime: 60_000,
  });
}