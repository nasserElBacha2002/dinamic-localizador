import type { BillingFinancialObligationStatus } from "../types/billing-financial-admin";

export const companyFinancialPortalAuthScope = (
  userId: string | null | undefined,
  companyId: string | null,
  role: string | null | undefined,
  canAccessFinancialPortal: boolean,
) =>
  [
    "company-financial-portal-auth",
    userId ?? "anonymous",
    companyId ?? "none",
    role ?? "none",
    canAccessFinancialPortal ? "allowed" : "denied",
  ] as const;

export type CompanyFinancialPortalAuthScope = ReturnType<typeof companyFinancialPortalAuthScope>;

export const companyFinancialPortalSummaryKey = (authScope: CompanyFinancialPortalAuthScope) =>
  [...authScope, "summary"] as const;

export const companyFinancialPortalObligationsKey = (
  authScope: CompanyFinancialPortalAuthScope,
  filters?: {
    currency?: string;
    status?: BillingFinancialObligationStatus;
    limit?: number;
    offset?: number;
  },
) => [...authScope, "obligations", filters ?? {}] as const;

export const companyFinancialPortalObligationDetailKey = (
  authScope: CompanyFinancialPortalAuthScope,
  obligationId: string | null,
) => [...authScope, "obligation-detail", obligationId] as const;

export const companyFinancialPortalBankInstructionsKey = (authScope: CompanyFinancialPortalAuthScope) =>
  [...authScope, "bank-instructions"] as const;