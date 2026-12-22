import {
  Alert,
  Button,
  Checkbox,
  Group,
  Modal,
  NumberInput,
  Pagination,
  Select,
  Stack,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMemo, useState } from "react";
import {
  DataTable,
  ErrorState,
  LoadingState,
  SectionCard,
  StatusBadge,
  type DataTableColumn,
} from "../../../design-system";
import {
  useCommercialPromotionDetail,
  useCommercialPromotions,
  useCreateCommercialPromotion,
  useArchiveCommercialPromotion,
  useExpireCommercialPromotion,
  usePauseCommercialPromotion,
  usePublishCommercialPromotion,
  useResumeCommercialPromotion,
  useSetCommercialPromotionPublicWebsite,
  useUpdateCommercialPromotionDraft,
} from "../../../hooks/useBillingCommercialPromotion";
import { useCommercialCatalog } from "../../../hooks/useBillingCommercialCatalog";
import type {
  BillingCommercialPromotionDetails,
  BillingCommercialPromotionStage,
} from "../../../types/billing-commercial-promotion";
import { getApiErrorMessage } from "../../../utils/errors";
import { formatCatalogAmount } from "./commercial-catalog-labels";
import { formatPromotionStageKind, formatPromotionStatus, promotionStatusTone } from "./commercial-promotion-labels";
import { ARGENTINA_2027_PROMOTION_TEMPLATE } from "./commercial-promotion-argentina-2027-template";

const STAGE_KIND_OPTIONS = [
  { value: "TRIAL_NO_COMMITMENT", label: "Prueba sin compromiso" },
  { value: "BONIFIED", label: "Bonificado" },
  { value: "PAID_COMMITMENT", label: "Pago con compromiso" },
];

const CANCELLATION_OPTIONS = [
  { value: "NONE", label: "Sin penalidad" },
  { value: "RECOVER_BONIFIED", label: "Recuperar bonificados" },
  { value: "FIXED_MONTHS", label: "Meses fijos" },
  { value: "PERCENT_REMAINING", label: "Porcentaje restante" },
];

function readCancellationPolicy(json: string | null) {
  if (!json) return null;
  try {
    const policy = JSON.parse(json) as { kind?: string; months?: number; percent?: string } | null;
    switch (policy?.kind) {
      case "NONE":
      case "RECOVER_BONIFIED":
        return { kind: policy.kind };
      case "FIXED_MONTHS":
        return typeof policy.months === "number" ? { kind: policy.kind, months: policy.months } : null;
      case "PERCENT_REMAINING":
        return typeof policy.percent === "string" ? { kind: policy.kind, percent: policy.percent } : null;
      default:
        return null;
    }
  } catch {
    return null;
  }
}

function toLocalDateTimeInput(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function adhesionInstant(value: string, original: string | null): string | null {
  // The input only displays minutes. Keep the original instant if the displayed value is unchanged.
  if (!value) return null;
  return value === toLocalDateTimeInput(original) ? original : new Date(value).toISOString();
}

function effectivePublicWebsiteState(row: BillingCommercialPromotionDetails): {
  label: string;
  tone: "success" | "warning" | "neutral";
} {
  if (row.status !== "ACTIVE") {
    return { label: "No publicable (estado)", tone: "neutral" };
  }
  if (row.publicWebsiteEnabled) {
    return { label: "Publicada en sitio", tone: "success" };
  }
  return { label: "Oculta en sitio", tone: "warning" };
}

function publicWebsiteBlockers(row: BillingCommercialPromotionDetails): string[] {
  const blockers: string[] = [];
  if (row.status !== "ACTIVE" && row.status !== "PAUSED") {
    blockers.push("La promoción debe estar activa o pausada.");
  }
  if (!row.stages.length) {
    blockers.push("Configurá al menos una etapa comercial.");
  }
  if (!row.cancellationPolicyJson?.trim()) {
    blockers.push("Definí la política de cancelación antes de exponer la oferta públicamente.");
  } else {
    try {
      const parsed = JSON.parse(row.cancellationPolicyJson) as { kind?: string };
      if (!parsed.kind || parsed.kind === "UNDEFINED") {
        blockers.push(
          "La política de cancelación queda pendiente de definición; no alcanza una política aprobada sin penalidad.",
        );
      }
    } catch {
      blockers.push("La política de cancelación no es válida.");
    }
  }
  return blockers;
}

function formatDateTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
}

const emptyStage = (order: number): BillingCommercialPromotionStage => ({
  stageOrder: order,
  stageKind: "PAID_COMMITMENT",
  periodCount: 1,
  contractualCommitment: true,
});

export function CommercialCatalogPromotionsPanel() {
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const promotionsQuery = useCommercialPromotions(statusFilter ?? undefined, page - 1);
  const catalogQuery = useCommercialCatalog();
  const createMutation = useCreateCommercialPromotion();
  const updateMutation = useUpdateCommercialPromotionDraft();
  const publishMutation = usePublishCommercialPromotion();
  const pauseMutation = usePauseCommercialPromotion();
  const resumeMutation = useResumeCommercialPromotion();
  const expireMutation = useExpireCommercialPromotion();
  const archiveMutation = useArchiveCommercialPromotion();
  const publicWebsiteMutation = useSetCommercialPromotionPublicWebsite();

  const [createOpen, setCreateOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<BillingCommercialPromotionDetails | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const detailQuery = useCommercialPromotionDetail(detailId, Boolean(detailId));
  const [promotionCode, setPromotionCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [description, setDescription] = useState("");
  const [billingPlanId, setBillingPlanId] = useState<string | null>(null);
  const [referenceCurrency, setReferenceCurrency] = useState("USD");
  const [referenceAmount, setReferenceAmount] = useState("0");
  const [termsVersion, setTermsVersion] = useState("v1");
  const [adhesionOpensAt, setAdhesionOpensAt] = useState("");
  const [adhesionClosesAt, setAdhesionClosesAt] = useState("");
  const [stages, setStages] = useState<BillingCommercialPromotionStage[]>([emptyStage(1)]);
  const [cancellationKind, setCancellationKind] = useState<string | null>(null);
  const [cancellationMonths, setCancellationMonths] = useState<number>(3);
  const [cancellationPercent, setCancellationPercent] = useState("50");
  const [createError, setCreateError] = useState<string | null>(null);

  const planOptions = useMemo(
    () =>
      (catalogQuery.data ?? []).map((plan) => ({
        value: plan.id.toLowerCase(),
        label: `${plan.displayName} (${plan.planCode})`,
      })),
    [catalogQuery.data],
  );

  const applyTemplate = () => {
    const template = ARGENTINA_2027_PROMOTION_TEMPLATE;
    setPromotionCode(template.promotionCode);
    setDisplayName(template.displayName);
    setDescription(template.description);
    setReferenceCurrency(template.referenceCurrency);
    setReferenceAmount(template.referenceMonthlyAmount);
    setTermsVersion(template.termsVersion);
    setCancellationKind(null);
    setStages(template.stages.map((stage) => ({ ...stage })));
  };

  const openDraftEditor = (promotion: BillingCommercialPromotionDetails) => {
    const policy = readCancellationPolicy(promotion.cancellationPolicyJson);
    setEditingDraft(promotion);
    setCreateError(null);
    setDisplayName(promotion.displayName);
    setDescription(promotion.description ?? "");
    setBillingPlanId(promotion.billingPlanId.toLowerCase());
    setReferenceCurrency(promotion.referenceCurrency);
    setReferenceAmount(promotion.referenceMonthlyAmount);
    setTermsVersion(promotion.termsVersion);
    setStages(promotion.stages.map((stage) => ({ ...stage })));
    setAdhesionOpensAt(toLocalDateTimeInput(promotion.adhesionOpensAt));
    setAdhesionClosesAt(toLocalDateTimeInput(promotion.adhesionClosesAt));
    setCancellationKind(policy?.kind ?? null);
    setCancellationMonths(policy?.months ?? 3);
    setCancellationPercent(policy?.percent ?? "50");
    setCreateOpen(true);
  };

  const buildCancellationPolicy = () => {
    if (!cancellationKind || cancellationKind === "UNDEFINED") {
      return undefined;
    }
    if (cancellationKind === "FIXED_MONTHS") {
      return { kind: "FIXED_MONTHS", months: cancellationMonths };
    }
    if (cancellationKind === "PERCENT_REMAINING") {
      return { kind: "PERCENT_REMAINING", percent: cancellationPercent };
    }
    return { kind: cancellationKind };
  };

  const buildPayload = () => ({
    displayName: displayName.trim(),
    description: description.trim() || null,
    billingPlanId: catalogQuery.data?.find((plan) => plan.id.toLowerCase() === billingPlanId)?.id ?? billingPlanId!,
    referenceCurrency: referenceCurrency.trim().toUpperCase(),
    referenceMonthlyAmount: referenceAmount.trim(),
    termsVersion: termsVersion.trim(),
    adhesionOpensAt: adhesionInstant(adhesionOpensAt, editingDraft?.adhesionOpensAt ?? null),
    adhesionClosesAt: adhesionInstant(adhesionClosesAt, editingDraft?.adhesionClosesAt ?? null),
    stages: stages.map((stage, index) => ({ ...stage, stageOrder: index + 1 })),
    cancellationPolicy: buildCancellationPolicy(),
  });

  const columns: DataTableColumn<BillingCommercialPromotionDetails>[] = useMemo(
    () => [
      {
        key: "name",
        header: "Promoción",
        render: (row) => (
          <Stack gap={2}>
            <Text size="sm" fw={600}>
              {row.displayName}
            </Text>
            <Text size="xs" c="dimmed">
              {row.promotionCode}
            </Text>
          </Stack>
        ),
      },
      {
        key: "status",
        header: "Estado",
        render: (row) => (
          <StatusBadge label={formatPromotionStatus(row.status)} tone={promotionStatusTone(row.status)} />
        ),
      },
      {
        key: "window",
        header: "Adhesión",
        render: (row) => (
          <Text size="sm">
            {formatDateTime(row.adhesionOpensAt)} – {formatDateTime(row.adhesionClosesAt)}
          </Text>
        ),
      },
      {
        key: "terms",
        header: "Precio / términos",
        render: (row) => (
          <Text size="sm">
            {formatCatalogAmount(row.referenceMonthlyAmount, row.referenceCurrency)} · {row.termsVersion}
          </Text>
        ),
      },
      {
        key: "stages",
        header: "Etapas",
        render: (row) => (
          <Text size="sm">
            {row.stages
              .map((stage) => `${formatPromotionStageKind(stage.stageKind)}×${stage.periodCount}`)
              .join(" · ")}
          </Text>
        ),
      },
      {
        key: "adhesions",
        header: "Adhesiones",
        render: (row) => <Text size="sm">{row.adhesionCount ?? 0}</Text>,
      },
      {
        key: "publicWebsite",
        header: "Sitio público",
        render: (row) => {
          const state = effectivePublicWebsiteState(row);
          return <StatusBadge label={state.label} tone={state.tone} />;
        },
      },
      {
        key: "actions",
        header: "Acciones",
        render: (row) => (
          <Group gap="xs" wrap="wrap">
            {row.status === "DRAFT" ? (
              <Button size="compact-sm" variant="subtle" onClick={() => openDraftEditor(row)}>
                Editar
              </Button>
            ) : (
              <Button size="compact-sm" variant="subtle" onClick={() => setDetailId(row.id)}>
                Ver detalle
              </Button>
            )}
            {row.status === "DRAFT" ? (
              <Button
                size="compact-sm"
                variant="light"
                loading={publishMutation.isPending}
                onClick={() => {
                  if (!readCancellationPolicy(row.cancellationPolicyJson)) {
                    notifications.show({
                      color: "red",
                      message: "Definí la política de cancelación antes de publicar la promoción.",
                    });
                    return;
                  }
                  void publishMutation
                    .mutateAsync(row.id)
                    .then(() => notifications.show({ color: "green", message: "Promoción publicada." }));
                }}
              >
                Publicar
              </Button>
            ) : null}
            {row.status === "ACTIVE" ? (
              <Button size="compact-sm" variant="light" onClick={() => void pauseMutation.mutateAsync(row.id)}>
                Pausar
              </Button>
            ) : null}
            {row.status === "PAUSED" ? (
              <Button size="compact-sm" variant="light" onClick={() => void resumeMutation.mutateAsync(row.id)}>
                Reanudar
              </Button>
            ) : null}
            {row.status === "ACTIVE" || row.status === "PAUSED" ? (
              <Button size="compact-sm" variant="subtle" color="orange" onClick={() => void expireMutation.mutateAsync(row.id)}>
                Finalizar
              </Button>
            ) : null}
            {row.status === "EXPIRED" ? (
              <Button size="compact-sm" variant="subtle" onClick={() => void archiveMutation.mutateAsync(row.id)}>
                Archivar
              </Button>
            ) : null}
          </Group>
        ),
      },
    ],
    [archiveMutation, expireMutation, pauseMutation, publishMutation, resumeMutation],
  );

  const handleSaveDraft = async () => {
    if (!billingPlanId) {
      setCreateError("Seleccioná un plan comercial.");
      return;
    }
    setCreateError(null);
    try {
      if (editingDraft) {
        await updateMutation.mutateAsync({ promotionId: editingDraft.id, body: buildPayload() });
        notifications.show({ color: "green", message: "Borrador actualizado." });
      } else {
        await createMutation.mutateAsync({
          promotionCode: promotionCode.trim().toUpperCase(),
          ...buildPayload(),
        });
        notifications.show({ color: "green", message: "Promoción creada en borrador." });
      }
      setCreateOpen(false);
      setEditingDraft(null);
    } catch (error) {
      setCreateError(getApiErrorMessage(error));
    }
  };

  if (promotionsQuery.isPending || catalogQuery.isPending) {
    return <LoadingState />;
  }
  if (promotionsQuery.isError) {
    return <ErrorState message={getApiErrorMessage(promotionsQuery.error)} />;
  }

  const rows = promotionsQuery.data?.items ?? [];
  const total = promotionsQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 25));

  return (
    <>
      <SectionCard
        title="Promociones comerciales"
        description="Gestioná campañas con etapas, adhesiones y condiciones contractuales."
        action={
          <Button
            onClick={() => {
              setCreateError(null);
              setEditingDraft(null);
              setCancellationKind(null);
              setCancellationMonths(3);
              setCancellationPercent("50");
              setPromotionCode("");
              setDisplayName("");
              setDescription("");
              setStages([emptyStage(1)]);
              setCreateOpen(true);
            }}
          >
            Crear promoción
          </Button>
        }
      >
        <Group mb="md" grow>
          <Select
            label="Filtrar por estado"
            data={[
              { value: "DRAFT", label: "Borrador" },
              { value: "ACTIVE", label: "Activa" },
              { value: "PAUSED", label: "Pausada" },
              { value: "EXPIRED", label: "Finalizada" },
              { value: "ARCHIVED", label: "Archivada" },
            ]}
            value={statusFilter}
            onChange={(value) => {
              setStatusFilter(value);
              setPage(1);
            }}
            clearable
          />
        </Group>
        <Alert color="blue" mb="md">
          Las condiciones publicadas o con adhesiones no se editan desde esta pantalla. No activar campañas reales
          sin revisión comercial.
        </Alert>
        <DataTable columns={columns} rows={rows} getRowKey={(row) => row.id} emptyTitle="Sin promociones." />
        <Group justify="center" mt="md">
          <Pagination value={page} onChange={setPage} total={totalPages} />
        </Group>
      </SectionCard>

      <Modal
        opened={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setEditingDraft(null);
        }}
        title={editingDraft ? "Editar borrador" : "Nueva promoción (borrador)"}
        size="lg"
      >
        <Stack gap="sm">
          <Group justify="flex-end">
            <Button size="xs" variant="light" onClick={applyTemplate}>
              Plantilla Argentina 2027 (borrador)
            </Button>
          </Group>
          {!editingDraft ? (
            <TextInput
              label="Código"
              value={promotionCode}
              onChange={(e) => setPromotionCode(e.currentTarget.value.toUpperCase())}
            />
          ) : null}
          <TextInput label="Nombre" value={displayName} onChange={(e) => setDisplayName(e.currentTarget.value)} />
          <Textarea
            label="Descripción"
            value={description}
            onChange={(e) => setDescription(e.currentTarget.value)}
            autosize
            minRows={2}
          />
          <Select
            label="Plan asociado"
            data={planOptions}
            value={billingPlanId}
            onChange={(value) => setBillingPlanId(value)}
            searchable
          />
          <Group grow>
            <TextInput
              label="Moneda"
              value={referenceCurrency}
              onChange={(e) => setReferenceCurrency(e.currentTarget.value.toUpperCase())}
            />
            <TextInput
              label="Precio mensual de referencia"
              value={referenceAmount}
              onChange={(e) => setReferenceAmount(e.currentTarget.value)}
            />
          </Group>
          <TextInput label="Versión de términos" value={termsVersion} onChange={(e) => setTermsVersion(e.currentTarget.value)} />
          <Group grow>
            <TextInput
              label="Adhesión desde"
              type="datetime-local"
              value={adhesionOpensAt}
              onChange={(e) => setAdhesionOpensAt(e.currentTarget.value)}
            />
            <TextInput
              label="Adhesión hasta"
              type="datetime-local"
              value={adhesionClosesAt}
              onChange={(e) => setAdhesionClosesAt(e.currentTarget.value)}
            />
          </Group>
          <Select
            label="Política de cancelación"
            data={CANCELLATION_OPTIONS}
            value={cancellationKind}
            onChange={(value) => setCancellationKind(value)}
          />
          {cancellationKind === "FIXED_MONTHS" ? (
            <NumberInput label="Meses de penalidad" value={cancellationMonths} onChange={(value) => setCancellationMonths(Number(value) || 1)} min={1} />
          ) : null}
          {cancellationKind === "PERCENT_REMAINING" ? (
            <TextInput
              label="Porcentaje del saldo"
              value={cancellationPercent}
              onChange={(e) => setCancellationPercent(e.currentTarget.value)}
            />
          ) : null}
          <Text fw={600} size="sm">
            Etapas ordenadas
          </Text>
          {stages.map((stage, index) => (
            <Group key={`stage-${index}`} align="flex-end" grow>
              <Select
                label={`Etapa ${index + 1}`}
                data={STAGE_KIND_OPTIONS}
                value={stage.stageKind}
                onChange={(value) =>
                  setStages((current) =>
                    current.map((row, rowIndex) =>
                      rowIndex === index
                        ? { ...row, stageKind: (value ?? row.stageKind) as BillingCommercialPromotionStage["stageKind"] }
                        : row,
                    ),
                  )
                }
              />
              <NumberInput
                label="Duración (períodos)"
                value={stage.periodCount}
                min={1}
                onChange={(value) =>
                  setStages((current) =>
                    current.map((row, rowIndex) =>
                      rowIndex === index ? { ...row, periodCount: Number(value) || 1 } : row,
                    ),
                  )
                }
              />
              <Checkbox
                label="Compromiso"
                checked={stage.contractualCommitment}
                onChange={(event) =>
                  setStages((current) =>
                    current.map((row, rowIndex) =>
                      rowIndex === index ? { ...row, contractualCommitment: event.currentTarget.checked } : row,
                    ),
                  )
                }
              />
            </Group>
          ))}
          <Group>
            <Button
              variant="light"
              size="xs"
              onClick={() => setStages((current) => [...current, emptyStage(current.length + 1)])}
            >
              Agregar etapa
            </Button>
            <Button
              variant="subtle"
              size="xs"
              disabled={stages.length <= 1}
              onClick={() => setStages((current) => current.slice(0, -1))}
            >
              Quitar última
            </Button>
          </Group>
          {createError ? (
            <Text size="sm" c="red">
              {createError}
            </Text>
          ) : null}
          <Group justify="flex-end">
            <Button
              variant="default"
              onClick={() => {
                setCreateOpen(false);
                setEditingDraft(null);
              }}
            >
              Cancelar
            </Button>
            <Button loading={createMutation.isPending || updateMutation.isPending} onClick={() => void handleSaveDraft()}>
              Guardar borrador
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={Boolean(detailId) && !createOpen && detailQuery.data?.status !== "DRAFT"}
        onClose={() => setDetailId(null)}
        title="Detalle de promoción"
        size="lg"
      >
        {detailQuery.isPending ? (
          <LoadingState />
        ) : detailQuery.data ? (
          <Stack gap="sm">
            <Text fw={600}>
              {detailQuery.data.displayName} ({detailQuery.data.promotionCode})
            </Text>
            <Text size="sm">{detailQuery.data.description || "Sin descripción."}</Text>
            <Text size="sm">
              {formatCatalogAmount(detailQuery.data.referenceMonthlyAmount, detailQuery.data.referenceCurrency)} ·{" "}
              {detailQuery.data.termsVersion}
            </Text>
            {detailQuery.data.stages.map((stage) => (
              <Text key={stage.stageOrder} size="sm">
                {formatPromotionStageKind(stage.stageKind)} × {stage.periodCount}
              </Text>
            ))}
            <Text size="sm" fw={600}>
              Sitio web público
            </Text>
            <Text size="sm">
              Visibilidad configurada: {detailQuery.data.publicWebsiteEnabled ? "habilitada" : "deshabilitada"}.
            </Text>
            <Text size="sm">
              Estado efectivo: {effectivePublicWebsiteState(detailQuery.data).label}. Requiere promoción activa,
              reglas comerciales aceptables y registro público operativo en el sitio.
            </Text>
            {publicWebsiteBlockers(detailQuery.data).length > 0 ? (
              <Alert color="yellow" title="Requisitos pendientes">
                <Stack gap={4}>
                  {publicWebsiteBlockers(detailQuery.data).map((issue) => (
                    <Text key={issue} size="sm">
                      {issue}
                    </Text>
                  ))}
                </Stack>
              </Alert>
            ) : null}
            {detailQuery.data.status === "ACTIVE" || detailQuery.data.status === "PAUSED" ? (
              <Group>
                {detailQuery.data.publicWebsiteEnabled ? (
                  <Button
                    variant="light"
                    color="orange"
                    loading={publicWebsiteMutation.isPending}
                    onClick={() => {
                      if (
                        !window.confirm(
                          "¿Ocultar esta promoción del sitio web público? La campaña seguirá activa para adhesiones existentes.",
                        )
                      ) {
                        return;
                      }
                      void publicWebsiteMutation
                        .mutateAsync({ promotionId: detailQuery.data.id, enabled: false })
                        .then(() =>
                          notifications.show({
                            color: "green",
                            message: "Publicación web deshabilitada.",
                          }),
                        )
                        .catch((error) =>
                          notifications.show({
                            color: "red",
                            message: getApiErrorMessage(error, "No se pudo actualizar la publicación web."),
                          }),
                        );
                    }}
                  >
                    Ocultar del sitio
                  </Button>
                ) : (
                  <Button
                    variant="light"
                    loading={publicWebsiteMutation.isPending}
                    disabled={publicWebsiteBlockers(detailQuery.data).length > 0}
                    onClick={() => {
                      if (
                        !window.confirm(
                          "¿Habilitar la publicación de esta promoción en el sitio web? No activa la campaña comercial; solo permite mostrar la oferta autorizada.",
                        )
                      ) {
                        return;
                      }
                      void publicWebsiteMutation
                        .mutateAsync({ promotionId: detailQuery.data.id, enabled: true })
                        .then(() =>
                          notifications.show({
                            color: "green",
                            message: "Publicación web habilitada.",
                          }),
                        )
                        .catch((error) =>
                          notifications.show({
                            color: "red",
                            message: getApiErrorMessage(error, "No se pudo actualizar la publicación web."),
                          }),
                        );
                    }}
                  >
                    Publicar en sitio web
                  </Button>
                )}
              </Group>
            ) : null}
          </Stack>
        ) : null}
      </Modal>
    </>
  );
}