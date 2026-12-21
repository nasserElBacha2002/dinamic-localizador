import { Anchor, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { Link } from "react-router";
import { MetricCard, ErrorState, LoadingState, SectionCard } from "../../../design-system";
import { useCommercialPromotions } from "../../../hooks/useBillingCommercialPromotion";
import { useFinancialObligations } from "../../../hooks/useBillingFinancialAdmin";
import { useAuth } from "../../../hooks/useAuth";
import { getApiErrorMessage } from "../../../utils/errors";
import { formatFinancialAmount } from "./billing-financial-labels";
import {
  buildCommercialManagementHref,
  buildPlatformCompanyDetailHref,
} from "./commercial-management-routes";

const COUNT_QUERY = { limit: 1, offset: 0 } as const;

export function CommercialManagementSummaryPanel() {
  const { user } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  const pendingCountQuery = useFinancialObligations(
    { status: "PENDING", ...COUNT_QUERY },
    isPlatformAdmin,
  );
  const overdueCountQuery = useFinancialObligations(
    { status: "OVERDUE", ...COUNT_QUERY },
    isPlatformAdmin,
  );
  const overdueSamplesQuery = useFinancialObligations(
    { status: "OVERDUE", limit: 12, offset: 0 },
    isPlatformAdmin,
  );
  const promotionsQuery = useCommercialPromotions("ACTIVE", 0, 1, isPlatformAdmin);

  const metricsLoading =
    pendingCountQuery.isLoading || overdueCountQuery.isLoading || promotionsQuery.isLoading;
  const metricsError =
    pendingCountQuery.error ?? overdueCountQuery.error ?? promotionsQuery.error ?? null;

  const activePromotions = promotionsQuery.data?.total ?? 0;

  return (
    <Stack gap="lg">
      {metricsLoading ? <LoadingState message="Cargando resumen comercial..." /> : null}
      {metricsError ? (
        <ErrorState title="No se pudo cargar el resumen" message={getApiErrorMessage(metricsError)} />
      ) : null}

      {!metricsLoading && !metricsError ? (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
          <MetricCard
            title="Obligaciones pendientes"
            value={String(pendingCountQuery.data?.total ?? 0)}
            description="Estado PENDING en toda la plataforma"
          />
          <MetricCard
            title="Obligaciones vencidas"
            value={String(overdueCountQuery.data?.total ?? 0)}
            description="Estado OVERDUE en toda la plataforma"
          />
          <MetricCard
            title="Promociones activas"
            value={String(activePromotions)}
            description="Catálogo publicado en estado ACTIVE"
          />
        </SimpleGrid>
      ) : null}

      <SectionCard
        title="Asuntos que requieren atención"
        description="Obligaciones vencidas recientes con acceso directo a la empresa y al área financiera."
      >
        {overdueSamplesQuery.isLoading ? <LoadingState message="Cargando vencimientos..." /> : null}
        {overdueSamplesQuery.isError ? (
          <ErrorState
            title="No se pudieron cargar obligaciones vencidas"
            message={getApiErrorMessage(overdueSamplesQuery.error)}
          />
        ) : null}
        {!overdueSamplesQuery.isLoading && !overdueSamplesQuery.isError ? (
          <Stack gap="sm">
            {(overdueSamplesQuery.data?.items.length ?? 0) === 0 ? (
              <Text size="sm" c="dimmed">
                No hay obligaciones vencidas registradas.
              </Text>
            ) : (
              overdueSamplesQuery.data?.items.map((row) => (
                <Group key={row.obligation.id} justify="space-between" wrap="wrap" gap="xs">
                  <Stack gap={2}>
                    <Text size="sm" fw={600}>
                      {row.companyName}
                    </Text>
                    <Text size="xs" c="dimmed">
                      Vence {new Date(row.dueAt).toLocaleDateString("es-AR")} ·{" "}
                      {formatFinancialAmount(row.pendingBalance, row.currency)} pendiente
                    </Text>
                  </Stack>
                  <Group gap="md">
                    <Anchor
                      component={Link}
                      size="sm"
                      to={buildPlatformCompanyDetailHref(row.companyId, "finance")}
                    >
                      Ver empresa
                    </Anchor>
                    <Anchor
                      component={Link}
                      size="sm"
                      to={buildCommercialManagementHref({
                        tab: "finance",
                        companyId: row.companyId,
                      })}
                    >
                      Gestionar finanzas
                    </Anchor>
                  </Group>
                </Group>
              ))
            )}
            {(overdueCountQuery.data?.total ?? 0) > (overdueSamplesQuery.data?.items.length ?? 0) ? (
              <Anchor component={Link} to={buildCommercialManagementHref({ tab: "finance" })} size="sm">
                Ver todas las finanzas de plataforma
              </Anchor>
            ) : null}
          </Stack>
        ) : null}
      </SectionCard>
    </Stack>
  );
}