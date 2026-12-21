import { Stack, Tabs } from "@mantine/core";
import { lazy, Suspense, useCallback } from "react";
import { useSearchParams } from "react-router";
import { LoadingState, PageHeader } from "../../design-system";
import { isSystemLogsUiEnabled } from "../../utils/system-logs-config";
import { isWhatsappObservabilityUiEnabled } from "../../utils/whatsapp-observability-config";
import { ServerStatusPage } from "./ServerStatusPage";
import {
  parsePlatformInfrastructureTab,
  type PlatformInfrastructureTab,
} from "./billing/commercial-management-routes";

const WhatsappObservabilityPage = lazy(
  () => import("./observability/WhatsappObservabilityPage").then((module) => ({
    default: module.WhatsappObservabilityPage,
  })),
);
const WhatsappMessageCostsPage = lazy(
  () => import("./observability/WhatsappMessageCostsPage").then((module) => ({
    default: module.WhatsappMessageCostsPage,
  })),
);
const SystemLogsPage = lazy(
  () => import("./observability/SystemLogsPage").then((module) => ({
    default: module.SystemLogsPage,
  })),
);

const INFRA_TAB_LABELS: Record<PlatformInfrastructureTab, string> = {
  servers: "Estado de servidores",
  whatsapp: "Observabilidad WhatsApp",
  costs: "Costos de mensajería",
  "system-logs": "Logs del sistema",
};

export function PlatformInfrastructurePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parsePlatformInfrastructureTab(searchParams.get("tab"));
  const showWhatsapp = isWhatsappObservabilityUiEnabled();
  const showSystemLogs = isSystemLogsUiEnabled();

  const setTab = useCallback(
    (nextTab: PlatformInfrastructureTab) => {
      setSearchParams({ tab: nextTab });
    },
    [setSearchParams],
  );

  const availableTabs = (
    ["servers", ...(showWhatsapp ? (["whatsapp", "costs"] as const) : []), ...(showSystemLogs ? (["system-logs"] as const) : [])] as PlatformInfrastructureTab[]
  ).filter((key) => {
    if (key === "whatsapp" || key === "costs") return showWhatsapp;
    if (key === "system-logs") return showSystemLogs;
    return true;
  });

  const activeTab = availableTabs.includes(tab) ? tab : "servers";

  return (
    <Stack gap="lg">
      <PageHeader
        title="Infraestructura"
        description="Servidores, observabilidad de WhatsApp y costos de mensajería (separados de las finanzas comerciales)."
      />

      <Tabs value={activeTab} keepMounted={false} onChange={(value) => setTab(parsePlatformInfrastructureTab(value))}>
        <Tabs.List>
          {availableTabs.map((key) => (
            <Tabs.Tab key={key} value={key}>
              {INFRA_TAB_LABELS[key]}
            </Tabs.Tab>
          ))}
        </Tabs.List>

        <Tabs.Panel value="servers" pt="md">
          <ServerStatusPage embedded />
        </Tabs.Panel>

        {showWhatsapp ? (
          <>
            <Tabs.Panel value="whatsapp" pt="md">
              <Suspense fallback={<LoadingState message="Cargando observabilidad..." />}>
                <WhatsappObservabilityPage />
              </Suspense>
            </Tabs.Panel>
            <Tabs.Panel value="costs" pt="md">
              <Suspense fallback={<LoadingState message="Cargando costos de mensajería..." />}>
                <WhatsappMessageCostsPage />
              </Suspense>
            </Tabs.Panel>
          </>
        ) : null}

        {showSystemLogs ? (
          <Tabs.Panel value="system-logs" pt="md">
            <Suspense fallback={<LoadingState message="Cargando logs del sistema..." />}>
              <SystemLogsPage />
            </Suspense>
          </Tabs.Panel>
        ) : null}
      </Tabs>
    </Stack>
  );
}