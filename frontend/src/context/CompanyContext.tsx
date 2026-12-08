import { useCallback, useEffect, useMemo, useRef, useState, type PropsWithChildren } from "react";
import { getCompanies } from "../api/companies.api";
import {
  getActiveCompanyId,
  getStoredCompanyId,
  setCompanySelectionRequiredHandler,
  setRuntimeCompanyId,
} from "../api/company-path";
import { useAuth } from "../hooks/useAuth";
import { queryClient } from "../lib/query-client";
import { shouldClearQueryCacheOnMembershipChange } from "./company-cache";
import { CompanyContext, type CompanyContextValue } from "./company-context";
import type { CompanyMembershipSummary } from "../types/company";

function resolveInitialCompany(
  companies: CompanyMembershipSummary[],
): CompanyMembershipSummary | null {
  if (companies.length === 0) {
    return null;
  }

  if (companies.length === 1) {
    return companies[0];
  }

  const storedId = getStoredCompanyId();
  if (storedId) {
    const stored = companies.find((company) => company.companyId === storedId);
    if (stored) {
      return stored;
    }
  }

  return null;
}

export function CompanyProviderGate({ children }: PropsWithChildren) {
  const { isAuthenticated, token } = useAuth();
  const providerKey = isAuthenticated && token ? token : "logged-out";

  return (
    <CompanyProvider key={providerKey}>
      {children}
    </CompanyProvider>
  );
}

export function CompanyProvider({ children }: PropsWithChildren) {
  const { isAuthenticated } = useAuth();
  const [companies, setCompanies] = useState<CompanyMembershipSummary[]>([]);
  const [activeCompany, setActiveCompany] = useState<CompanyMembershipSummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const activeCompanyRef = useRef<CompanyMembershipSummary | null>(null);

  useEffect(() => {
    activeCompanyRef.current = activeCompany;
  }, [activeCompany]);

  /** DIN-595: aplica la membresía activa y vacía la caché si cambió la empresa o el rol. */
  const applyActiveCompany = useCallback((next: CompanyMembershipSummary | null) => {
    if (shouldClearQueryCacheOnMembershipChange(activeCompanyRef.current, next)) {
      queryClient.clear();
    }
    activeCompanyRef.current = next;
    setActiveCompany(next);
    setRuntimeCompanyId(next?.companyId ?? null);
  }, []);

  const clearActiveCompany = useCallback(() => {
    activeCompanyRef.current = null;
    setActiveCompany(null);
    setRuntimeCompanyId(null);
    queryClient.clear();
  }, []);

  const refreshCompanies = useCallback(async () => {
    const memberships = await getCompanies();
    setCompanies(memberships);

    const currentCompanyId = getActiveCompanyId();
    if (currentCompanyId) {
      const currentMembership = memberships.find(
        (membership) => membership.companyId === currentCompanyId,
      );
      if (currentMembership) {
        applyActiveCompany(currentMembership);
        return;
      }
    }

    applyActiveCompany(resolveInitialCompany(memberships));
  }, [applyActiveCompany]);

  useEffect(() => {
    setCompanySelectionRequiredHandler(() => {
      clearActiveCompany();
    });

    return () => {
      setCompanySelectionRequiredHandler(null);
    };
  }, [clearActiveCompany]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    let cancelled = false;

    void (async () => {
      setIsLoading(true);
      try {
        await refreshCompanies();
      } catch {
        if (!cancelled) {
          setCompanies([]);
          clearActiveCompany();
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, refreshCompanies, clearActiveCompany]);

  const selectCompany = useCallback(
    (companyId: string) => {
      const selected = companies.find((company) => company.companyId === companyId) ?? null;
      activeCompanyRef.current = selected;
      setActiveCompany(selected);
      setRuntimeCompanyId(selected?.companyId ?? null);
      // Cambio de empresa: nunca reutilizar datos de la empresa anterior.
      queryClient.clear();
    },
    [companies],
  );

  const value = useMemo<CompanyContextValue>(
    () => ({
      companies,
      activeCompany,
      isLoading,
      isReady: !isLoading && Boolean(activeCompany?.companyId),
      requiresSelection: !isLoading && companies.length > 1 && !activeCompany,
      hasNoCompanies: !isLoading && companies.length === 0,
      selectCompany,
      refreshCompanies,
      clearActiveCompany,
    }),
    [companies, activeCompany, isLoading, selectCompany, refreshCompanies, clearActiveCompany],
  );

  return <CompanyContext.Provider value={value}>{children}</CompanyContext.Provider>;
}
