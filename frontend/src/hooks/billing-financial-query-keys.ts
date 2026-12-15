import type { QueryClient } from "@tanstack/react-query";
import type { ListFinancialObligationsQuery } from "../types/billing-financial-admin";

/** DIN-595: scope financial cache to the active authenticated platform admin session. */
export const billingFinancialAuthScope = (
  userId: string | undefined,
  isPlatformAdmin: boolean,
) => ["billing-financial-auth", userId ?? "anonymous", isPlatformAdmin ? "1" : "0"] as const;

export type BillingFinancialAuthScope = ReturnType<typeof billingFinancialAuthScope>;

const OBLIGATIONS_SEGMENT = "platform-billing-financial-obligations" as const;
const COMPANY_OBLIGATIONS_SEGMENT = "platform-billing-company-financial-obligations" as const;
const SUMMARY_SEGMENT = "platform-billing-company-financial-summary" as const;
const DETAIL_SEGMENT = "platform-billing-financial-obligation-detail" as const;
const SUSPENSIONS_SEGMENT = "platform-company-financial-suspensions" as const;

export const billingFinancialQueryKeys = {
  obligations(auth: BillingFinancialAuthScope, query: ListFinancialObligationsQuery) {
    return [...auth, OBLIGATIONS_SEGMENT, query] as const;
  },
  companyObligations(
    auth: BillingFinancialAuthScope,
    companyId: string | null,
    query: ListFinancialObligationsQuery,
  ) {
    return [...auth, COMPANY_OBLIGATIONS_SEGMENT, companyId, query] as const;
  },
  summary(auth: BillingFinancialAuthScope, companyId: string | null) {
    return [...auth, SUMMARY_SEGMENT, companyId] as const;
  },
  detail(auth: BillingFinancialAuthScope, companyId: string | null, obligationId: string | null) {
    return [...auth, DETAIL_SEGMENT, companyId, obligationId] as const;
  },
  detailPrefix(auth: BillingFinancialAuthScope, companyId: string) {
    return [...auth, DETAIL_SEGMENT, companyId] as const;
  },
  suspensions(auth: BillingFinancialAuthScope, companyId: string | null) {
    return [...auth, SUSPENSIONS_SEGMENT, companyId] as const;
  },
};

export async function invalidateBillingFinancialQueries(
  queryClient: QueryClient,
  auth: BillingFinancialAuthScope,
  input: { companyId: string },
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: [...auth, OBLIGATIONS_SEGMENT] });
  await queryClient.invalidateQueries({ queryKey: [...auth, COMPANY_OBLIGATIONS_SEGMENT] });
  await queryClient.invalidateQueries({
    queryKey: billingFinancialQueryKeys.summary(auth, input.companyId),
  });
  await queryClient.invalidateQueries({
    queryKey: billingFinancialQueryKeys.detailPrefix(auth, input.companyId),
  });
  await queryClient.invalidateQueries({
    queryKey: billingFinancialQueryKeys.suspensions(auth, input.companyId),
  });
  await queryClient.invalidateQueries({ queryKey: ["company-commercial-workspace"] });
}