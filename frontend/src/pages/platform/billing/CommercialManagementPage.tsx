import { Stack, Tabs } from "@mantine/core";
import { useCallback } from "react";
import { useSearchParams } from "react-router";
import { PageHeader } from "../../../design-system";
import { usePlatformCompanies } from "../../../hooks/usePlatformCompanies";
import { CommercialCatalogPage } from "./CommercialCatalogPage";
import { CommercialCatalogPromotionsPanel } from "./CommercialCatalogPromotionsPanel";
import { CommercialManagementSummaryPanel } from "./CommercialManagementSummaryPanel";
import { CompanyCommercialPage } from "./CompanyCommercialPage";
import { CompanyFinancialAdminSection } from "./CompanyFinancialAdminSection";
import {
  COMMERCIAL_MANAGEMENT_TAB_LABELS,
  parseCommercialManagementTab,
  type CommercialManagementTab,
} from "./commercial-management-routes";

export function CommercialManagementPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseCommercialManagementTab(searchParams.get("tab"));
  const companyId = searchParams.get("companyId");

  const companiesQuery = usePlatformCompanies();
  const companyFilterOptions =
    companiesQuery.data?.map((company) => ({
      value: company.id,
      label: company.name,
    })) ?? [];

  const setTab = useCallback(
    (nextTab: CommercialManagementTab) => {
      setSearchParams((current) => {
        const params = new URLSearchParams(current);
        params.set("tab", nextTab);
        return params;
      });
    },
    [setSearchParams],
  );

  const setCompanyId = useCallback(
    (nextCompanyId: string | null) => {
      setSearchParams((current) => {
        const params = new URLSearchParams(current);
        if (nextCompanyId) {
          params.set("companyId", nextCompanyId);
        } else {
          params.delete("companyId");
        }
        return params;
      });
    },
    [setSearchParams],
  );

  return (
    <Stack gap="lg">
      <PageHeader
        title="Gestión comercial"
        description="Catálogo, promociones, contratos y finanzas de clientes en un solo espacio de plataforma."
      />

      <Tabs value={tab} keepMounted={false} onChange={(value) => setTab(parseCommercialManagementTab(value))}>
        <Tabs.List>
          {(Object.keys(COMMERCIAL_MANAGEMENT_TAB_LABELS) as CommercialManagementTab[]).map((key) => (
            <Tabs.Tab key={key} value={key}>
              {COMMERCIAL_MANAGEMENT_TAB_LABELS[key]}
            </Tabs.Tab>
          ))}
        </Tabs.List>

        <Tabs.Panel value="summary" pt="md">
          <CommercialManagementSummaryPanel />
        </Tabs.Panel>

        <Tabs.Panel value="catalog" pt="md">
          <CommercialCatalogPage embedded />
        </Tabs.Panel>

        <Tabs.Panel value="promotions" pt="md">
          <CommercialCatalogPromotionsPanel />
        </Tabs.Panel>

        <Tabs.Panel value="subscriptions" pt="md">
          <CompanyCommercialPage
            embedded
            initialCompanyId={companyId}
            onCompanyIdChange={setCompanyId}
            showFinancialTab={false}
            showPageHeader={false}
          />
        </Tabs.Panel>

        <Tabs.Panel value="finance" pt="md">
          <CompanyFinancialAdminSection
            companyId={companyId}
            showCompanyColumn={!companyId}
            companyFilterOptions={companyFilterOptions}
            onCompanyFilterChange={setCompanyId}
          />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}