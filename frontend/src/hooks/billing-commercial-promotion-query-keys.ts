import type { QueryClient } from "@tanstack/react-query";

export const billingCommercialPromotionAuthScope = (
  userId: string | undefined,
  isPlatformAdmin: boolean,
  companyId: string | null,
) =>
  [
    "billing-commercial-promotion-auth",
    userId ?? "anonymous",
    isPlatformAdmin ? "1" : "0",
    companyId ?? "none",
  ] as const;

export type BillingCommercialPromotionAuthScope = ReturnType<typeof billingCommercialPromotionAuthScope>;

export const billingCommercialPromotionQueryKeys = {
  promotions(
    auth: BillingCommercialPromotionAuthScope,
    status?: string,
    page?: number,
    limit?: number,
  ) {
    return [...auth, "platform-billing-promotions", status ?? "all", page ?? 0, limit ?? 25] as const;
  },
  companyAdhesions(auth: BillingCommercialPromotionAuthScope, page?: number) {
    return [...auth, "platform-billing-company-promotion-adhesions", page ?? 0] as const;
  },
  adhesionDetail(auth: BillingCommercialPromotionAuthScope, adhesionId: string | null) {
    return [...auth, "platform-billing-company-promotion-adhesion", adhesionId] as const;
  },
  adhesionEvents(auth: BillingCommercialPromotionAuthScope, adhesionId: string | null) {
    return [...auth, "platform-billing-company-promotion-adhesion-events", adhesionId] as const;
  },
};

export async function invalidateBillingCommercialPromotionQueries(
  queryClient: QueryClient,
  auth: BillingCommercialPromotionAuthScope,
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: [...auth, "platform-billing-promotions"] });
  await queryClient.invalidateQueries({ queryKey: [...auth, "platform-billing-company-promotion-adhesions"] });
  await queryClient.invalidateQueries({ queryKey: [...auth, "platform-billing-company-promotion-adhesion"] });
  await queryClient.invalidateQueries({ queryKey: ["company-commercial-workspace"] });
  await queryClient.invalidateQueries({ queryKey: ["company-financial-portal"] });
}