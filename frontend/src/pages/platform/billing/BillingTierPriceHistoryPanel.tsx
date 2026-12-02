import { Alert, Stack, Text } from "@mantine/core";
import {
  DataTable,
  ErrorState,
  LoadingState,
  StatusBadge,
  type DataTableColumn,
} from "../../../design-system";
import { useBillingTierPriceHistory } from "../../../hooks/useBillingCommercialCatalog";
import type { BillingPlanPrice, BillingPlanTierWithPrices } from "../../../types/billing-commercial-catalog";
import {
  classifyCatalogPriceLifecycle,
  sortCatalogPricesForHistory,
} from "../../../utils/billing-commercial-catalog-price-lifecycle";
import { getApiErrorMessage } from "../../../utils/errors";
import { formatDateTime } from "../../../utils/dates";
import {
  formatBillingPeriod,
  formatCatalogAmount,
  formatPriceKind,
  formatPriceLifecycle,
  priceLifecycleTone,
} from "./commercial-catalog-labels";

export function BillingTierPriceHistoryPanel({
  tier,
  enabled,
}: {
  tier: BillingPlanTierWithPrices;
  enabled: boolean;
}) {
  const historyQuery = useBillingTierPriceHistory(tier.id, enabled);
  const referenceAt = new Date();
  const rows = sortCatalogPricesForHistory(historyQuery.data ?? [], referenceAt);

  const columns: DataTableColumn<BillingPlanPrice>[] = [
    {
      key: "lifecycle",
      header: "Estado",
      render: (row) => {
        const lifecycle = classifyCatalogPriceLifecycle(row, referenceAt);
        return <StatusBadge label={formatPriceLifecycle(lifecycle)} tone={priceLifecycleTone(lifecycle)} />;
      },
    },
    {
      key: "amount",
      header: "Importe",
      render: (row) => formatCatalogAmount(row.amount, row.currency),
    },
    {
      key: "period",
      header: "Período",
      render: (row) => formatBillingPeriod(row.billingPeriod),
    },
    {
      key: "kind",
      header: "Tipo",
      render: (row) => formatPriceKind(row.priceKind),
    },
    {
      key: "effectiveFrom",
      header: "Desde",
      render: (row) => formatDateTime(row.effectiveFrom),
    },
    {
      key: "effectiveTo",
      header: "Hasta",
      render: (row) => (row.effectiveTo ? formatDateTime(row.effectiveTo) : "Abierto"),
    },
  ];

  return (
    <Stack gap="sm">
      <Text size="sm" fw={600}>
        Historial de precios — {tier.displayName}
      </Text>
      <Text size="xs" c="dimmed">
        Las versiones históricas son de solo lectura. Publique una nueva versión para cambiar el catálogo.
      </Text>
      {historyQuery.isPending ? <LoadingState message="Cargando historial..." height={120} /> : null}
      {historyQuery.isError ? (
        <ErrorState message={getApiErrorMessage(historyQuery.error)} />
      ) : null}
      {!historyQuery.isPending && !historyQuery.isError && rows.length === 0 ? (
        <Alert color="gray">Sin versiones de precio registradas.</Alert>
      ) : null}
      {!historyQuery.isPending && !historyQuery.isError && rows.length > 0 ? (
        <DataTable
          rows={rows}
          columns={columns}
          getRowKey={(row) => row.id}
          aria-label={`Historial de precios de ${tier.displayName}`}
          mobileView="cards"
          mobileCard={{
            title: (row) => formatCatalogAmount(row.amount, row.currency),
            subtitle: (row) => formatBillingPeriod(row.billingPeriod),
            fields: [
              {
                key: "lifecycle",
                label: "Estado",
                getValue: (row) => formatPriceLifecycle(classifyCatalogPriceLifecycle(row, referenceAt)),
              },
            ],
          }}
        />
      ) : null}
    </Stack>
  );
}