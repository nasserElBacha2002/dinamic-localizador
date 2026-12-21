import { Accordion, Alert, Button, Group, SegmentedControl, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useCallback, useMemo, useState } from "react";
import {
  DataTable,
  ErrorState,
  LoadingState,
  PageHeader,
  SectionCard,
  StatusBadge,
  type DataTableColumn,
} from "../../../design-system";
import {
  useCommercialCatalog,
  useCreateBillingPlan,
  useCreateBillingPlanTier,
  usePublishBillingCatalogPrice,
  useUpdateBillingPlan,
  useUpdateBillingPlanTier,
} from "../../../hooks/useBillingCommercialCatalog";
import { useAuth } from "../../../hooks/useAuth";
import type {
  BillingPlanCatalogEntry,
  BillingPlanTierWithPrices,
  CreateBillingPlanTierInput,
  PublishBillingCatalogPriceInput,
  UpdateBillingPlanInput,
  UpdateBillingPlanTierInput,
} from "../../../types/billing-commercial-catalog";
import { getApiErrorMessage } from "../../../utils/errors";
import type { CatalogBoundMutation } from "../../../utils/billing-commercial-admin-request-key";
import {
  CREATE_PLAN_BOUND_RESOURCE_ID,
  type CatalogBoundRetryScope,
  retryBoundCatalogMutation,
} from "./catalog-bound-mutation";
import { runCatalogMutation } from "./catalog-mutation-run";
import { useCommercialCatalogMutationIntent } from "./use-commercial-catalog-mutation-intent";
import { BillingTierPriceHistoryPanel } from "./BillingTierPriceHistoryPanel";
import {
  CATALOG_CONTRACT_NOTICE,
  formatBillingPeriod,
  formatCatalogAmount,
  formatPlanKind,
  formatPriceKind,
  formatSeatCapacity,
} from "./commercial-catalog-labels";
import {
  buildCreatePlanMarketingPayload,
  type CreatePlanFormState,
} from "./commercial-catalog-form";
import {
  CreateBillingPlanDialog,
  CreateBillingTierDialog,
  EditBillingPlanDialog,
  EditBillingTierDialog,
  PublishBillingPriceDialog,
} from "./CommercialCatalogDialogs";
import {
  COMMERCIAL_CATALOG_PLAN_FILTERS,
  commercialCatalogPlanFilterLabel,
  filterCommercialCatalogPlans,
  type CommercialCatalogPlanFilter,
} from "./commercial-catalog-plan-filter";
type CommercialCatalogPageProps = {
  embedded?: boolean;
};

export function CommercialCatalogPage({ embedded = false }: CommercialCatalogPageProps) {
  const { user } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const catalogQuery = useCommercialCatalog(undefined, isPlatformAdmin);

  const createPlanMutation = useCreateBillingPlan();
  const updatePlanMutation = useUpdateBillingPlan();
  const createTierMutation = useCreateBillingPlanTier();
  const updateTierMutation = useUpdateBillingPlanTier();
  const publishPriceMutation = usePublishBillingCatalogPrice();
  const catalogMutationIntent = useCommercialCatalogMutationIntent();

  const [createPlanOpen, setCreatePlanOpen] = useState(false);
  const [editPlan, setEditPlan] = useState<BillingPlanCatalogEntry | null>(null);
  const [createTierPlan, setCreateTierPlan] = useState<BillingPlanCatalogEntry | null>(null);
  const [editTier, setEditTier] = useState<BillingPlanTierWithPrices | null>(null);
  const [publishPriceTier, setPublishPriceTier] = useState<BillingPlanTierWithPrices | null>(null);
  const [historyTierId, setHistoryTierId] = useState<string | null>(null);

  const [createPlanError, setCreatePlanError] = useState<string | null>(null);
  const [editPlanError, setEditPlanError] = useState<string | null>(null);
  const [createTierError, setCreateTierError] = useState<string | null>(null);
  const [editTierError, setEditTierError] = useState<string | null>(null);
  const [publishPriceError, setPublishPriceError] = useState<string | null>(null);
  const [planFilter, setPlanFilter] = useState<CommercialCatalogPlanFilter>("all");

  const clearCreatePlanError = useCallback(() => setCreatePlanError(null), []);
  const clearEditPlanError = useCallback(() => setEditPlanError(null), []);
  const clearCreateTierError = useCallback(() => setCreateTierError(null), []);
  const clearEditTierError = useCallback(() => setEditTierError(null), []);
  const clearPublishPriceError = useCallback(() => setPublishPriceError(null), []);

  const catalogBoundMutationHooks = useMemo(
    () => ({
      intent: catalogMutationIntent,
      createPlan: (input: Parameters<typeof createPlanMutation.mutateAsync>[0]) =>
        createPlanMutation.mutateAsync(input),
      updatePlan: (planId: string, patch: UpdateBillingPlanInput) =>
        updatePlanMutation.mutateAsync({ planId, input: patch }),
      createTier: (planId: string, input: CreateBillingPlanTierInput) =>
        createTierMutation.mutateAsync({ planId, input }),
      updateTier: (tierId: string, patch: UpdateBillingPlanTierInput) =>
        updateTierMutation.mutateAsync({ tierId, input: patch }),
      publishPrice: (tierId: string, body: PublishBillingCatalogPriceInput) =>
        publishPriceMutation.mutateAsync({ tierId, input: body }),
    }),
    [
      catalogMutationIntent,
      createPlanMutation,
      updatePlanMutation,
      createTierMutation,
      updateTierMutation,
      publishPriceMutation,
    ],
  );

  const retryBound = useCallback(
    async (
      bound: CatalogBoundMutation,
      setError: (message: string | null) => void,
      onSuccess: () => void,
      scope: CatalogBoundRetryScope,
    ): Promise<void> => {
      const ok = await retryBoundCatalogMutation(
        bound,
        {
          ...catalogBoundMutationHooks,
          setError,
        },
        scope,
      );
      if (ok) {
        onSuccess();
      }
    },
    [catalogBoundMutationHooks],
  );

  const sortedPlans = useMemo(
    () =>
      [...(catalogQuery.data ?? [])].sort(
        (a, b) => a.sortOrder - b.sortOrder || a.displayName.localeCompare(b.displayName),
      ),
    [catalogQuery.data],
  );

  const plans = useMemo(
    () => filterCommercialCatalogPlans(sortedPlans, planFilter),
    [sortedPlans, planFilter],
  );

  const tierColumns: DataTableColumn<BillingPlanTierWithPrices>[] = useMemo(
    () => [
      {
        key: "name",
        header: "Escalón",
        render: (row) => (
          <Stack gap={2}>
            <Text size="sm" fw={600}>
              {row.displayName}
            </Text>
            <Text size="xs" c="dimmed">
              {row.tierCode}
            </Text>
          </Stack>
        ),
      },
      {
        key: "capacity",
        header: "Capacidad",
        render: (row) => formatSeatCapacity(row.seatMin, row.seatMax),
      },
      {
        key: "prices",
        header: "Precios vigentes",
        render: (row) =>
          row.prices.length === 0 ? (
            <Text size="sm" c="dimmed">
              —
            </Text>
          ) : (
            <Stack gap={2}>
              {row.prices.map((price) => (
                <Text key={price.id} size="sm">
                  {formatCatalogAmount(price.amount, price.currency)} · {formatBillingPeriod(price.billingPeriod)} ·{" "}
                  {formatPriceKind(price.priceKind)}
                </Text>
              ))}
            </Stack>
          ),
      },
      {
        key: "status",
        header: "Estado",
        render: (row) => (
          <StatusBadge
            label={row.isActive ? "Activo" : "Inactivo"}
            tone={row.isActive ? "success" : "neutral"}
          />
        ),
      },
      {
        key: "actions",
        header: "Acciones",
        render: (row) => (
          <Group gap="xs" wrap="wrap">
            <Button size="compact-sm" variant="light" onClick={() => setEditTier(row)}>
              Editar
            </Button>
            <Button size="compact-sm" variant="light" onClick={() => setPublishPriceTier(row)}>
              Publicar precio
            </Button>
            <Button
              size="compact-sm"
              variant="default"
              onClick={() => setHistoryTierId((current) => (current === row.id ? null : row.id))}
            >
              {historyTierId === row.id ? "Ocultar historial" : "Historial"}
            </Button>
          </Group>
        ),
      },
    ],
    [historyTierId],
  );

  const tierMobileCard = useMemo(
    () => ({
      title: (row: BillingPlanTierWithPrices) => row.displayName,
      subtitle: (row: BillingPlanTierWithPrices) => row.tierCode,
      fields: [
        {
          key: "capacity",
          label: "Capacidad",
          getValue: (row: BillingPlanTierWithPrices) => formatSeatCapacity(row.seatMin, row.seatMax),
        },
      ],
    }),
    [],
  );

  const handleCreatePlan = async (payload: CreatePlanFormState & { adminRequestKey: string }) => {
    const marketing = buildCreatePlanMarketingPayload(payload);
    const result = await runCatalogMutation(catalogMutationIntent, setCreatePlanError, () =>
      createPlanMutation.mutateAsync({
        planCode: payload.planCode.trim(),
        displayName: payload.displayName.trim(),
        description: payload.description.trim() || null,
        ...marketing,
        planKind: payload.planKind,
        sortOrder: payload.sortOrder,
        isActive: payload.isActive,
        adminRequestKey: payload.adminRequestKey,
      }),
    );
    if (!result.ok) {
      return;
    }
    setCreatePlanOpen(false);
    notifications.show({ color: "green", message: "Plan comercial creado." });
  };

  if (!isPlatformAdmin) {
    return (
      <ErrorState message="Solo un superadministrador de plataforma puede administrar el catálogo comercial." />
    );
  }

  const catalogBody = !catalogQuery.isPending && !catalogQuery.isError ? (
        <Stack gap="md">
          <SectionCard title="Filtro de planes" description="Acotá el listado por estado o publicación en la landing.">
            <Stack gap="xs">
              <SegmentedControl
                fullWidth
                value={planFilter}
                onChange={(value) => setPlanFilter(value as CommercialCatalogPlanFilter)}
                data={COMMERCIAL_CATALOG_PLAN_FILTERS.map((value) => ({
                  value,
                  label: commercialCatalogPlanFilterLabel(value),
                }))}
              />
              <Text size="xs" c="dimmed">
                {planFilter === "all"
                  ? `${sortedPlans.length} plan${sortedPlans.length === 1 ? "" : "es"} en total`
                  : `Mostrando ${plans.length} de ${sortedPlans.length} plan${sortedPlans.length === 1 ? "" : "es"}`}
              </Text>
            </Stack>
          </SectionCard>

          {sortedPlans.length === 0 ? (
            <SectionCard title="Sin planes" description="Creá el primer plan comercial.">
              <Text size="sm" c="dimmed">
                No hay planes configurados en el catálogo.
              </Text>
            </SectionCard>
          ) : plans.length === 0 ? (
            <SectionCard title="Sin coincidencias" description="Probá otro filtro o mostrá todos los planes.">
              <Text size="sm" c="dimmed">
                Ningún plan coincide con «{commercialCatalogPlanFilterLabel(planFilter)}».
              </Text>
            </SectionCard>
          ) : (
            plans.map((plan) => (
              <SectionCard
                key={plan.id}
                title={plan.displayName}
                description={`${plan.planCode} · ${formatPlanKind(plan.planKind)}`}
                action={
                  <Group gap="xs">
            <Button
              size="compact-sm"
              variant="light"
              onClick={() => {
                clearEditPlanError();
                setEditPlan(plan);
              }}
            >
              Editar plan
            </Button>
                    <Button size="compact-sm" onClick={() => setCreateTierPlan(plan)}>
                      Nuevo escalón
                    </Button>
                  </Group>
                }
              >
                <Group gap="xs" mb="sm">
                  <StatusBadge
                    label={plan.isActive ? "Activo" : "Inactivo"}
                    tone={plan.isActive ? "success" : "neutral"}
                  />
                  <StatusBadge
                    label={
                      plan.isPublicForNewSubscription
                        ? "Disponible para nuevas contrataciones"
                        : "No disponible para nuevas contrataciones"
                    }
                    tone={plan.isPublicForNewSubscription ? "success" : "warning"}
                  />
                </Group>
                {plan.description ? (
                  <Text size="sm" mb="md" c="dimmed">
                    {plan.description}
                  </Text>
                ) : null}

                <DataTable
                  rows={[...plan.tiers].sort((a, b) => a.sortOrder - b.sortOrder)}
                  columns={tierColumns}
                  getRowKey={(row) => row.id}
                  emptyTitle="Sin escalones"
                  emptyDescription="Agregá un escalón con capacidades y precios."
                  aria-label={`Escalones de ${plan.displayName}`}
                  mobileView="cards"
                  mobileCard={tierMobileCard}
                />

                {plan.tiers.some((tier) => historyTierId === tier.id) ? (
                  <Accordion mt="md" defaultValue={historyTierId} variant="contained">
                    {plan.tiers
                      .filter((tier) => historyTierId === tier.id)
                      .map((tier) => (
                        <Accordion.Item key={tier.id} value={tier.id}>
                          <Accordion.Control>Detalle de historial</Accordion.Control>
                          <Accordion.Panel>
                            <BillingTierPriceHistoryPanel tier={tier} enabled={historyTierId === tier.id} />
                          </Accordion.Panel>
                        </Accordion.Item>
                      ))}
                  </Accordion>
                ) : null}
              </SectionCard>
            ))
          )}
        </Stack>
      ) : null;

  return (
    <>
      {!embedded ? (
        <PageHeader
          title="Catálogo comercial"
          description="Administrá planes, escalones y versiones de precio para nuevas contrataciones."
          action={
            <Button
              onClick={() => {
                setCreatePlanError(null);
                setCreatePlanOpen(true);
              }}
            >
              Crear plan
            </Button>
          }
        />
      ) : (
        <Group justify="flex-end" mb="md">
          <Button
            onClick={() => {
              setCreatePlanError(null);
              setCreatePlanOpen(true);
            }}
          >
            Crear plan
          </Button>
        </Group>
      )}

      <Alert color="blue" mb="md" title="Alcance de los cambios">
        {CATALOG_CONTRACT_NOTICE}
      </Alert>

      {catalogQuery.isPending ? <LoadingState /> : null}
      {catalogQuery.isError ? <ErrorState message={getApiErrorMessage(catalogQuery.error)} /> : null}

      {catalogBody}

      <CreateBillingPlanDialog
        open={createPlanOpen}
        loading={createPlanMutation.isPending}
        errorMessage={createPlanError}
        onClearError={clearCreatePlanError}
        onClose={() => setCreatePlanOpen(false)}
        onSubmit={handleCreatePlan}
        onRetryBound={(bound) =>
          void retryBound(
            bound,
            setCreatePlanError,
            () => {
              setCreatePlanOpen(false);
              notifications.show({ color: "green", message: "Plan comercial creado." });
            },
            { operation: "CREATE_PLAN", resourceId: CREATE_PLAN_BOUND_RESOURCE_ID },
          )
        }
        intent={catalogMutationIntent}
      />

      <EditBillingPlanDialog
        open={Boolean(editPlan)}
        plan={editPlan}
        loading={updatePlanMutation.isPending}
        errorMessage={editPlanError}
        onClearError={clearEditPlanError}
        onClose={() => setEditPlan(null)}
        onSubmit={async (payload) => {
          if (!editPlan) return;
          const result = await runCatalogMutation(catalogMutationIntent, setEditPlanError, () => {
            const { adminRequestKey, ...patch } = payload;
            return updatePlanMutation.mutateAsync({
              planId: editPlan.id,
              input: {
                ...patch,
                adminRequestKey,
              },
            });
          });
          if (!result.ok) {
            return;
          }
          setEditPlan(null);
          notifications.show({ color: "green", message: "Plan actualizado." });
        }}
        onRetryBound={(bound) => {
          if (!editPlan) return;
          void retryBound(
            bound,
            setEditPlanError,
            () => {
              setEditPlan(null);
              notifications.show({ color: "green", message: "Plan actualizado." });
            },
            { operation: "UPDATE_PLAN", resourceId: editPlan.id },
          );
        }}
        intent={catalogMutationIntent}
      />

      <CreateBillingTierDialog
        open={Boolean(createTierPlan)}
        plan={createTierPlan}
        loading={createTierMutation.isPending}
        errorMessage={createTierError}
        onClearError={clearCreateTierError}
        onClose={() => setCreateTierPlan(null)}
        onSubmit={async (payload) => {
          if (!createTierPlan) return;
          const result = await runCatalogMutation(catalogMutationIntent, setCreateTierError, () =>
            createTierMutation.mutateAsync({
              planId: createTierPlan.id,
              input: {
                tierCode: payload.tierCode.trim(),
                displayName: payload.displayName.trim(),
                seatMin: payload.seatMin,
                seatMax: payload.seatMax,
                sortOrder: payload.sortOrder,
                isActive: payload.isActive,
                adminRequestKey: payload.adminRequestKey,
              },
            }),
          );
          if (!result.ok) {
            return;
          }
          setCreateTierPlan(null);
          notifications.show({ color: "green", message: "Escalón creado." });
        }}
        onRetryBound={(bound) => {
          if (!createTierPlan) return;
          void retryBound(
            bound,
            setCreateTierError,
            () => {
              setCreateTierPlan(null);
              notifications.show({ color: "green", message: "Escalón creado." });
            },
            { operation: "CREATE_TIER", resourceId: createTierPlan.id },
          );
        }}
        intent={catalogMutationIntent}
      />

      <EditBillingTierDialog
        open={Boolean(editTier)}
        tier={editTier}
        loading={updateTierMutation.isPending}
        errorMessage={editTierError}
        onClearError={clearEditTierError}
        onClose={() => setEditTier(null)}
        onSubmit={async (payload) => {
          if (!editTier) return;
          const result = await runCatalogMutation(catalogMutationIntent, setEditTierError, () => {
            const { adminRequestKey, ...patch } = payload;
            return updateTierMutation.mutateAsync({
              tierId: editTier.id,
              input: {
                ...patch,
                adminRequestKey,
              },
            });
          });
          if (!result.ok) {
            return;
          }
          setEditTier(null);
          notifications.show({ color: "green", message: "Escalón actualizado." });
        }}
        onRetryBound={(bound) => {
          if (!editTier) return;
          void retryBound(
            bound,
            setEditTierError,
            () => {
              setEditTier(null);
              notifications.show({ color: "green", message: "Escalón actualizado." });
            },
            { operation: "UPDATE_TIER", resourceId: editTier.id },
          );
        }}
        intent={catalogMutationIntent}
      />

      <PublishBillingPriceDialog
        open={Boolean(publishPriceTier)}
        tier={publishPriceTier}
        loading={publishPriceMutation.isPending}
        errorMessage={publishPriceError}
        onClearError={clearPublishPriceError}
        onClose={() => setPublishPriceTier(null)}
        onSubmit={async (payload) => {
          if (!publishPriceTier) return;
          const result = await runCatalogMutation(catalogMutationIntent, setPublishPriceError, () => {
            const { adminRequestKey, ...body } = payload;
            return publishPriceMutation.mutateAsync({
              tierId: publishPriceTier.id,
              input: {
                ...body,
                adminRequestKey,
              },
            });
          });
          if (!result.ok) {
            return;
          }
          setPublishPriceTier(null);
          notifications.show({ color: "green", message: "Nueva versión de precio publicada." });
        }}
        onRetryBound={(bound) => {
          if (!publishPriceTier) return;
          void retryBound(
            bound,
            setPublishPriceError,
            () => {
              setPublishPriceTier(null);
              notifications.show({ color: "green", message: "Nueva versión de precio publicada." });
            },
            { operation: "PUBLISH_PRICE", resourceId: publishPriceTier.id },
          );
        }}
        intent={catalogMutationIntent}
      />
    </>
  );
}