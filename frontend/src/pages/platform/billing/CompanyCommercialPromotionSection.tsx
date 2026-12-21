import { Alert, Button, Group, Modal, Select, Stack, Text, TextInput, Textarea } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMemo, useState } from "react";
import { useCompanyCommercialContracts } from "../../../hooks/useBillingCompanyCommercial";
import { useAuth } from "../../../hooks/useAuth";
import {
  DataTable,
  ErrorState,
  LoadingState,
  SectionCard,
  StatusBadge,
  type DataTableColumn,
} from "../../../design-system";
import {
  useCommercialPromotions,
  useCompanyPromotionAdhesionDetail,
  useCompanyPromotionAdhesionEvents,
  useCompanyPromotionAdhesions,
  useCreateCompanyPromotionAdhesion,
  useReconcileCompanyPromotionAdhesion,
  useResolveCompanyPromotionCancellation,
} from "../../../hooks/useBillingCommercialPromotion";
import type { BillingCommercialPromotionAdhesionListItem } from "../../../types/billing-commercial-promotion";
import { getApiErrorMessage } from "../../../utils/errors";
import { formatCatalogAmount } from "./commercial-catalog-labels";
import { formatPromotionStageKind, formatPromotionStatus, promotionStatusTone } from "./commercial-promotion-labels";

type Props = {
  companyId: string;
};

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("es-AR");
}

export function CompanyCommercialPromotionSection({ companyId }: Props) {
  const { user } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const adhesionsQuery = useCompanyPromotionAdhesions(companyId);
  const promotionsQuery = useCommercialPromotions("ACTIVE");
  const contractsQuery = useCompanyCommercialContracts(companyId, isPlatformAdmin);
  const createMutation = useCreateCompanyPromotionAdhesion();
  const reconcileMutation = useReconcileCompanyPromotionAdhesion();
  const resolveCancelMutation = useResolveCompanyPromotionCancellation();

  const [selectedAdhesionId, setSelectedAdhesionId] = useState<string | null>(null);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [promotionId, setPromotionId] = useState<string | null>(null);
  const [billingSubscriptionId, setBillingSubscriptionId] = useState<string | null>(null);

  const [effectiveStartOn, setEffectiveStartOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [reconcilePreviewOpen, setReconcilePreviewOpen] = useState(false);
  const [reconcilePreview, setReconcilePreview] = useState<{
    adhesionId: string;
    calendarDate: string;
    appliedTransitions: Array<{ from: string; to: string }>;
    finalStatus: string;
    errors: string[];
  } | null>(null);
  const [resolveCancelOpen, setResolveCancelOpen] = useState(false);
  const [resolveCancelReason, setResolveCancelReason] = useState("");
  const [resolveCancelError, setResolveCancelError] = useState<string | null>(null);

  const detailQuery = useCompanyPromotionAdhesionDetail(companyId, selectedAdhesionId);
  const eventsQuery = useCompanyPromotionAdhesionEvents(companyId, selectedAdhesionId);
  const detail = detailQuery.data;

  const promotionOptions = useMemo(
    () =>
      (promotionsQuery.data?.items ?? []).map((promotion) => ({
        value: promotion.id,
        label: `${promotion.displayName} (${promotion.promotionCode})`,
        billingPlanId: promotion.billingPlanId,
      })),
    [promotionsQuery.data?.items],
  );

  const selectedPromotionPlanId = promotionOptions.find((row) => row.value === promotionId)?.billingPlanId;

  const subscriptionOptions = useMemo(() => {
    const subscriptions = contractsQuery.data?.subscriptions ?? [];
    return subscriptions
      .filter(
        (subscription) =>
          (subscription.subscriptionStatus === "ACTIVE" ||
            subscription.subscriptionStatus === "SCHEDULED") &&
          (!selectedPromotionPlanId || subscription.billingPlanId === selectedPromotionPlanId),
      )
      .map((subscription) => ({
        value: subscription.id,
        label: `Suscripción ${subscription.id.slice(0, 8)}… · plan ${subscription.billingPlanId.slice(0, 8)}…`,
      }));
  }, [contractsQuery.data?.subscriptions, selectedPromotionPlanId]);

  const adhesionColumns: DataTableColumn<BillingCommercialPromotionAdhesionListItem>[] = useMemo(
    () => [
      {
        key: "promotion",
        header: "Promoción",
        render: (row) => (
          <Stack gap={2}>
            <Text size="sm" fw={600}>
              {row.promotionDisplayName}
            </Text>
            <Text size="xs" c="dimmed">
              {row.promotionCode}
            </Text>
          </Stack>
        ),
      },
      {
        key: "status",
        header: "Estado adhesión",
        render: (row) => (
          <StatusBadge label={formatPromotionStatus(row.status)} tone={promotionStatusTone(row.status)} />
        ),
      },
      {
        key: "start",
        header: "Inicio",
        render: (row) => formatDate(row.effectiveStartOn),
      },
      {
        key: "actions",
        header: "",
        render: (row) => (
          <Button size="compact-sm" variant="light" onClick={() => setSelectedAdhesionId(row.adhesionId)}>
            Ver detalle
          </Button>
        ),
      },
    ],
    [],
  );

  const pendingCancellationRequestEvent = useMemo(() => {
    const events = eventsQuery.data ?? [];
    const latest = [...events]
      .reverse()
      .find((event) => (event as { eventType: string }).eventType === "CANCELLATION_REQUESTED") as
      | { idempotencyKey?: string }
      | undefined;
    return latest;
  }, [eventsQuery.data]);

  const hasPendingCancellationRequest = useMemo(() => {
    return (
      Boolean(pendingCancellationRequestEvent) &&
      detail?.adhesion.status !== "CANCELLED" &&
      detail?.adhesion.status !== "COMPLETED"
    );
  }, [pendingCancellationRequestEvent, detail?.adhesion.status]);

  const historyRows = useMemo(() => {
    return (eventsQuery.data ?? []).map((event) => {
      const row = event as {
        id: string;
        eventType: string;
        occurredAt: string;
        actorUserId: string;
        toStatus: string | null;
        payloadJson: string | null;
      };
      return {
        id: row.id,
        occurredAt: row.occurredAt,
        eventType: row.eventType,
        status: row.toStatus ?? "—",
        actorUserId: row.actorUserId,
      };
    });
  }, [eventsQuery.data]);

  const handleRegister = async () => {
    if (!promotionId) {
      setRegisterError("Elegí una promoción activa.");
      return;
    }
    if (!billingSubscriptionId) {
      setRegisterError("Elegí la suscripción compatible con el plan de la promoción.");
      return;
    }
    setRegisterError(null);
    try {
      const idempotencyKey = `admin-adhesion:${companyId}:${promotionId}:${effectiveStartOn}`;
      await createMutation.mutateAsync({
        companyId,
        body: { promotionId, billingSubscriptionId, effectiveStartOn, idempotencyKey },
      });
      setRegisterOpen(false);
      notifications.show({ color: "green", message: "Adhesión registrada." });
    } catch (error) {
      setRegisterError(getApiErrorMessage(error));
    }
  };

  if (adhesionsQuery.isPending) {
    return <LoadingState />;
  }
  if (adhesionsQuery.isError) {
    return <ErrorState message={getApiErrorMessage(adhesionsQuery.error)} />;
  }

  const adhesions = adhesionsQuery.data?.items ?? [];

  return (
    <Stack gap="md">
      <SectionCard
        title="Adhesión promocional"
        description="Vinculada a la suscripción comercial de la empresa (no crea una segunda suscripción activa)."
        action={
          <Button variant="light" onClick={() => setRegisterOpen(true)}>
            Registrar adhesión
          </Button>
        }
      >
        <DataTable
          columns={adhesionColumns}
          rows={adhesions}
          getRowKey={(row) => row.adhesionId}
          emptyTitle="Sin adhesiones promocionales."
        />
      </SectionCard>

      {selectedAdhesionId && detail ? (
        <SectionCard title="Detalle de adhesión" description={detail.adhesion.id}>
          <Stack gap="xs">
            <Text size="sm">
              Estado:{" "}
              <StatusBadge
                label={formatPromotionStatus(detail.adhesion.status)}
                tone={promotionStatusTone(detail.adhesion.status)}
              />
            </Text>
            <Text size="sm">
              Importe contractual:{" "}
              {formatCatalogAmount(detail.conditions.referenceMonthlyAmount, detail.conditions.referenceCurrency)}
            </Text>
            <Text size="sm">Inicio facturación: {formatDate(detail.conditions.calendar.paidPeriodStartsOn)}</Text>
            <Text size="sm">Fin compromiso: {formatDate(detail.conditions.calendar.commitmentEndsOn)}</Text>
            <Text size="sm">
              Aceptación:{" "}
              {detail.acceptance
                ? `Registrada el ${formatDate(detail.acceptance.acceptedAt)}`
                : "Pendiente (solo el cliente autorizado puede aceptar)"}
            </Text>
            <Text size="sm" fw={600} mt="xs">
              Calendario
            </Text>
            {detail.stages.map((stage) => (
              <Text key={`${stage.stageOrder}-${stage.startsOn}`} size="sm" c="dimmed">
                {formatPromotionStageKind(stage.stageKind)} · {formatDate(stage.startsOn)} – {formatDate(stage.endsOn)}
              </Text>
            ))}
            <Group gap="sm" mt="sm">
              <Button
                size="xs"
                variant="light"
                loading={reconcileMutation.isPending}
                onClick={() =>
                  void reconcileMutation
                    .mutateAsync({ companyId, adhesionId: selectedAdhesionId, dryRun: true })
                    .then((result) => {
                      const preview = result as {
                        calendarDate: string;
                        appliedTransitions: Array<{ from: string; to: string }>;
                        finalStatus: string;
                        errors?: string[];
                      };
                      setReconcilePreview({
                        adhesionId: selectedAdhesionId,
                        calendarDate: preview.calendarDate,
                        appliedTransitions: preview.appliedTransitions ?? [],
                        finalStatus: preview.finalStatus,
                        errors: preview.errors ?? [],
                      });
                      setReconcilePreviewOpen(true);
                    })
                    .catch((error) => {
                      notifications.show({ color: "red", message: getApiErrorMessage(error) });
                    })
                }
              >
                Previsualizar reconciliación
              </Button>
              {hasPendingCancellationRequest ? (
                <Button size="xs" variant="light" color="orange" onClick={() => setResolveCancelOpen(true)}>
                  Resolver solicitud de baja
                </Button>
              ) : null}
            </Group>
          </Stack>
        </SectionCard>
      ) : null}

      {selectedAdhesionId ? (
        <SectionCard title="Historial promocional">
          {eventsQuery.isPending ? (
            <LoadingState />
          ) : (
            <DataTable
              columns={[
                { key: "when", header: "Fecha", render: (row) => formatDate(row.occurredAt) },
                { key: "event", header: "Evento", render: (row) => row.eventType },
                { key: "status", header: "Estado", render: (row) => row.status },
              ]}
              rows={historyRows}
              getRowKey={(row) => row.id}
              emptyTitle="Sin eventos registrados."
            />
          )}
        </SectionCard>
      ) : null}

      {adhesions.length === 0 ? (
        <Alert color="gray">
          Las empresas sin promoción conservan el flujo comercial estándar. No se agregan menús ni portales nuevos.
        </Alert>
      ) : null}

      <Modal
        opened={reconcilePreviewOpen}
        onClose={() => setReconcilePreviewOpen(false)}
        title="Reconciliación promocional (vista previa)"
      >
        <Stack gap="sm">
          {reconcilePreview ? (
            <>
              <Text size="sm">Fecha calendario: {reconcilePreview.calendarDate}</Text>
              <Text size="sm" fw={600}>
                Transiciones previstas
              </Text>
              {reconcilePreview.appliedTransitions.length === 0 ? (
                <Text size="sm" c="dimmed">
                  Sin cambios de estado para esta fecha.
                </Text>
              ) : (
                reconcilePreview.appliedTransitions.map((transition) => (
                  <Text key={`${transition.from}-${transition.to}`} size="sm">
                    {formatPromotionStatus(transition.from)} → {formatPromotionStatus(transition.to)}
                  </Text>
                ))
              )}
              <Text size="sm">
                Estado final simulado: {formatPromotionStatus(reconcilePreview.finalStatus)}
              </Text>
              {reconcilePreview.errors.length > 0 ? (
                <Alert color="red" title="La simulación reportó errores">
                  {reconcilePreview.errors.map((line) => (
                    <Text key={line} size="sm">
                      {line}
                    </Text>
                  ))}
                </Alert>
              ) : null}
            </>
          ) : null}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setReconcilePreviewOpen(false)}>
              Cerrar
            </Button>
            <Button
              disabled={
                !reconcilePreview ||
                reconcilePreview.errors.length > 0 ||
                reconcilePreview.adhesionId !== selectedAdhesionId
              }
              loading={reconcileMutation.isPending}
              onClick={() =>
                void reconcileMutation
                  .mutateAsync({ companyId, adhesionId: selectedAdhesionId!, dryRun: false })
                  .then((result) => {
                    const errors = (result as { errors?: string[] }).errors ?? [];
                    setReconcilePreviewOpen(false);
                    if (errors.length > 0) {
                      notifications.show({
                        color: "red",
                        title: "Reconciliación incompleta",
                        message: errors.join(" "),
                      });
                      return;
                    }
                    notifications.show({ color: "green", message: "Reconciliación ejecutada." });
                  })
                  .catch((error) => {
                    notifications.show({ color: "red", message: getApiErrorMessage(error) });
                  })
              }
            >
              Confirmar ejecución
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal opened={resolveCancelOpen} onClose={() => setResolveCancelOpen(false)} title="Resolver solicitud de baja">
        <Stack gap="sm">
          <Text size="sm">
            Se registrará la baja administrativa conforme a la política vigente. No se emiten penalidades reales desde
            este panel.
          </Text>
          <Textarea
            label="Motivo de resolución"
            value={resolveCancelReason}
            onChange={(e) => setResolveCancelReason(e.currentTarget.value)}
            minRows={2}
          />
          {resolveCancelError ? (
            <Text size="sm" c="red">
              {resolveCancelError}
            </Text>
          ) : null}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setResolveCancelOpen(false)}>
              Cancelar
            </Button>
            <Button
              color="orange"
              loading={resolveCancelMutation.isPending}
              onClick={() => {
                const trimmed = resolveCancelReason.trim();
                if (!trimmed) {
                  setResolveCancelError("Indicá el motivo.");
                  return;
                }
                setResolveCancelError(null);
                void resolveCancelMutation
                  .mutateAsync({
                    companyId,
                    adhesionId: selectedAdhesionId!,
                    idempotencyKey:
                      pendingCancellationRequestEvent?.idempotencyKey ??
                      `resolve-cancel:${selectedAdhesionId}:${trimmed.slice(0, 32)}`,
                    reason: trimmed,
                  })
                  .then(() => {
                    setResolveCancelOpen(false);
                    setResolveCancelReason("");
                    notifications.show({ color: "green", message: "Baja promocional registrada." });
                  })
                  .catch((error) => setResolveCancelError(getApiErrorMessage(error)));
              }}
            >
              Confirmar baja
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal opened={registerOpen} onClose={() => setRegisterOpen(false)} title="Registrar adhesión">
        <Stack gap="sm">
          <Select
            label="Promoción elegible"
            data={promotionOptions}
            value={promotionId}
            onChange={(value) => {
              setPromotionId(value);
              setBillingSubscriptionId(null);
            }}
            searchable
            nothingFoundMessage="No hay promociones activas"
          />
          <Select
            label="Suscripción asociada"
            data={subscriptionOptions}
            value={billingSubscriptionId}
            onChange={(value) => setBillingSubscriptionId(value)}
            searchable
            nothingFoundMessage="No hay suscripciones compatibles"
          />
          <TextInput
            label="Inicio efectivo"
            type="date"
            value={effectiveStartOn}
            onChange={(e) => setEffectiveStartOn(e.currentTarget.value)}
          />
          {registerError ? (
            <Text size="sm" c="red">
              {registerError}
            </Text>
          ) : null}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setRegisterOpen(false)}>
              Cancelar
            </Button>
            <Button loading={createMutation.isPending} onClick={() => void handleRegister()}>
              Confirmar adhesión
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}

export function CompanyCommercialPromotionHistoryPanel({ companyId }: Props) {
  const adhesionsQuery = useCompanyPromotionAdhesions(companyId);
  const adhesionId = adhesionsQuery.data?.items[0]?.adhesionId ?? null;
  const eventsQuery = useCompanyPromotionAdhesionEvents(companyId, adhesionId);
  if (adhesionsQuery.isPending || !adhesionId) {
    return null;
  }
  const rows = (eventsQuery.data ?? []).map((event) => {
    const row = event as {
      id: string;
      eventType: string;
      occurredAt: string;
      toStatus: string | null;
    };
    return {
      id: row.id,
      occurredAt: row.occurredAt,
      eventType: row.eventType,
      status: row.toStatus ?? "—",
    };
  });
  return (
    <SectionCard title="Eventos promocionales" description="Auditoría de adhesión y solicitudes de baja.">
      {eventsQuery.isPending ? (
        <LoadingState />
      ) : (
        <DataTable
          columns={[
            { key: "when", header: "Fecha", render: (row) => formatDate(row.occurredAt) },
            { key: "event", header: "Evento", render: (row) => row.eventType },
            { key: "status", header: "Estado", render: (row) => row.status },
          ]}
          rows={rows}
          getRowKey={(row) => row.id}
          emptyTitle="Sin eventos promocionales."
        />
      )}
    </SectionCard>
  );
}

export function CompanyCommercialPromotionBenefitsHint({ companyId }: Props) {
  const adhesionsQuery = useCompanyPromotionAdhesions(companyId);
  const adhesionId = adhesionsQuery.data?.items[0]?.adhesionId ?? null;
  const detailQuery = useCompanyPromotionAdhesionDetail(companyId, adhesionId);
  if (adhesionsQuery.isPending || !adhesionId || detailQuery.isPending) {
    return null;
  }
  const bonifiedStages =
    detailQuery.data?.stages.filter(
      (stage) => stage.stageKind === "BONIFIED" || stage.stageKind === "TRIAL_NO_COMMITMENT",
    ) ?? [];
  return (
    <Alert color="blue" title="Bonificaciones promocionales">
      Esta empresa tiene adhesión promocional. No dupliques beneficios DIN-406 en las mismas vigencias.
      {bonifiedStages.length > 0 ? (
        <Stack gap={2} mt="xs">
          {bonifiedStages.map((stage) => (
            <Text key={`${stage.stageOrder}-${stage.startsOn}`} size="sm">
              {formatPromotionStageKind(stage.stageKind)} · {formatDate(stage.startsOn)} – {formatDate(stage.endsOn)}
            </Text>
          ))}
        </Stack>
      ) : null}
    </Alert>
  );
}