import { Alert, Button, Group, Modal, Paper, Stack, Text, Textarea } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMemo, useState } from "react";
import { StatusBadge } from "../../design-system";
import {
  useCompanyPromotionPortalContext,
  usePreviewClientPromotionCancellation,
  useRecordCompanyPromotionAcceptance,
  useRequestCompanyPromotionCancellation,
} from "../../hooks/useCompanyPromotionPortal";
import { formatCatalogAmount } from "../platform/billing/commercial-catalog-labels";
import {
  formatPromotionStageKind,
  formatPromotionStatus,
  promotionStatusTone,
} from "../platform/billing/commercial-promotion-labels";
import { getApiErrorMessage } from "../../utils/errors";

type Props = {
  companyId: string;
};

function formatCivilDateLabel(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return value;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function stageTone(calendarDate: string, stage: { startsOn: string; endsOn: string }): string {
  if (calendarDate >= stage.startsOn && calendarDate <= stage.endsOn) {
    return "blue";
  }
  if (calendarDate < stage.startsOn) {
    return "dimmed";
  }
  return "teal";
}

export function CompanyFinancialPortalPromotionSection({ companyId }: Props) {
  const contextQuery = useCompanyPromotionPortalContext(companyId);
  const acceptMutation = useRecordCompanyPromotionAcceptance(companyId);
  const cancelPreviewMutation = usePreviewClientPromotionCancellation(companyId);
  const cancelRequestMutation = useRequestCompanyPromotionCancellation(companyId);
  const [acceptOpen, setAcceptOpen] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelPreviewLabel, setCancelPreviewLabel] = useState<string | null>(null);

  const context = contextQuery.data;
  const adhesion = context?.adhesion;

  const calendarStages = useMemo(() => adhesion?.stages ?? [], [adhesion?.stages]);

  if (contextQuery.isLoading) {
    return null;
  }
  if (contextQuery.isError) {
    return (
      <Alert color="red" title="No se pudo cargar el plan promocional">
        {getApiErrorMessage(contextQuery.error)}. El resumen financiero sigue disponible; reintentá o contactá a
        soporte si persiste.
      </Alert>
    );
  }
  if (!adhesion) {
    return null;
  }

  const openCancelModal = async () => {
    setCancelError(null);
    setCancelPreviewLabel(null);
  try {
      const preview = (await cancelPreviewMutation.mutateAsync(adhesion.adhesion.id)) as {
        phase?: string;
        totalPenaltyAmount?: string | null;
      };
      const penalty =
        preview.totalPenaltyAmount && Number(preview.totalPenaltyAmount) > 0
          ? ` Penalidad estimada: ${preview.totalPenaltyAmount}.`
          : " Sin penalidad automática en esta etapa.";
      setCancelPreviewLabel(`Etapa: ${preview.phase ?? "—"}.${penalty} No se emitirán cargos reales desde este flujo.`);
      setCancelOpen(true);
    } catch (error) {
      setCancelError(getApiErrorMessage(error));
    }
  };

  const handleCancelRequest = async () => {
    setCancelError(null);
    const trimmed = cancelReason.trim();
    if (!trimmed) {
      setCancelError("Indicá el motivo de la solicitud.");
      return;
    }
    try {
      const idempotencyKey = `cancel-request:${adhesion.adhesion.id}:${adhesion.adhesion.conditionsDigest}`;
      const result = (await cancelRequestMutation.mutateAsync({
        adhesionId: adhesion.adhesion.id,
        idempotencyKey,
        reason: trimmed,
      })) as { outcome?: string };
      setCancelOpen(false);
      setCancelReason("");
      notifications.show({
        color: result.outcome === "CANCELLED" ? "green" : "blue",
        message:
          result.outcome === "CANCELLED"
            ? "Baja registrada sin penalidad."
            : "Solicitud de baja enviada. Un operador la evaluará.",
      });
    } catch (error) {
      setCancelError(getApiErrorMessage(error));
    }
  };

  const handleAccept = async () => {
    setAcceptError(null);
    try {
      const idempotencyKey = `accept:${adhesion.adhesion.id}:${adhesion.adhesion.conditionsDigest}`;
      await acceptMutation.mutateAsync({
        adhesionId: adhesion.adhesion.id,
        body: {
          idempotencyKey,
          termsVersion: adhesion.adhesion.termsVersion,
          conditionsDigest: adhesion.adhesion.conditionsDigest,
        },
      });
      setAcceptOpen(false);
      notifications.show({ color: "green", message: "Aceptación contractual registrada." });
    } catch (error) {
      setAcceptError(getApiErrorMessage(error));
    }
  };

  return (
    <Paper withBorder p="md" radius="md" data-testid="financial-portal-promotion">
      <Stack gap="sm">
        <Text fw={600}>Plan y condiciones promocionales</Text>
        <Text size="sm">
          {context.promotionDisplayName ?? "Promoción"} ({context.promotionCode ?? "—"})
        </Text>
        <Group gap="sm">
          <StatusBadge
            label={formatPromotionStatus(adhesion.adhesion.status)}
            tone={promotionStatusTone(adhesion.adhesion.status)}
          />
          {context.acceptanceBlockers.length > 0 ? (
            <StatusBadge label="Condiciones incompletas" tone="danger" />
          ) : context.acceptanceRequired ? (
            <StatusBadge label="Aceptación pendiente" tone="warning" />
          ) : null}
        </Group>
        <Text size="sm">
          Importe contractual de referencia:{" "}
          {formatCatalogAmount(
            adhesion.conditions.referenceMonthlyAmount,
            adhesion.conditions.referenceCurrency,
          )}
        </Text>
        <Text size="sm" c="dimmed">
          Inicio de facturación:{" "}
          {adhesion.conditions.calendar.paidPeriodStartsOn
            ? formatCivilDateLabel(adhesion.conditions.calendar.paidPeriodStartsOn)
            : "Pendiente"}{" "}
          · Fin compromiso:{" "}
          {adhesion.conditions.calendar.commitmentEndsOn
            ? formatCivilDateLabel(adhesion.conditions.calendar.commitmentEndsOn)
            : "—"}
        </Text>
        {context.pendingCancellationRequest ? (
          <Alert color="blue" title="Solicitud de baja pendiente">
            Registrada el {formatCivilDateLabel(context.pendingCancellationRequest.occurredAt.slice(0, 10))}. No
            equivale a una baja efectiva hasta resolución administrativa.
            {context.pendingCancellationRequest.reason ? (
              <Text size="sm" mt={4}>
                Motivo: {context.pendingCancellationRequest.reason}
              </Text>
            ) : null}
          </Alert>
        ) : null}
        <Text size="sm" fw={600}>
          Calendario promocional
        </Text>
        <Stack gap={4}>
          {calendarStages.map((stage) => (
            <Text
              key={`${stage.stageOrder}-${stage.startsOn}`}
              size="sm"
              c={stageTone(adhesion.calendarDate, stage)}
            >
              {formatPromotionStageKind(stage.stageKind)} · {formatCivilDateLabel(stage.startsOn)} –{" "}
              {formatCivilDateLabel(stage.endsOn)}
            </Text>
          ))}
        </Stack>
        <Text size="sm" c="dimmed">
          Cancelación: {context.cancellationPolicyLabel}
        </Text>
        {context.acceptanceBlockers.length > 0 ? (
          <Alert color="red" title="No se puede aceptar todavía">
            {context.acceptanceBlockers.map((line) => (
              <Text key={line} size="sm">
                {line}
              </Text>
            ))}
          </Alert>
        ) : context.acceptanceRequired ? (
          <>
            <Alert color="yellow" title="Se requiere aceptación explícita">
              Revisá las condiciones completas y confirmá sin casillas premarcadas. El acceso al sistema no
              constituye aceptación.
            </Alert>
            <Button size="sm" onClick={() => setAcceptOpen(true)}>
              Revisar y aceptar condiciones
            </Button>
          </>
        ) : null}
        {!context.pendingCancellationRequest &&
        adhesion.adhesion.status !== "CANCELLED" &&
        adhesion.adhesion.status !== "COMPLETED" ? (
          <Button size="sm" variant="light" color="red" onClick={() => void openCancelModal()}>
            Solicitar baja promocional
          </Button>
        ) : null}
        {cancelError && !cancelOpen ? (
          <Text size="sm" c="red">
            {cancelError}
          </Text>
        ) : null}
      </Stack>

      <Modal opened={acceptOpen} onClose={() => setAcceptOpen(false)} title="Aceptación contractual">
        <Stack gap="sm">
          <Text size="sm" fw={600}>
            Plan {adhesion.conditions.billingPlanCode ?? context.promotionCode ?? "—"}
          </Text>
          <Text size="sm">Versión de términos: {adhesion.adhesion.termsVersion}</Text>
          <Text size="sm">
            Compromiso hasta {adhesion.conditions.calendar.commitmentEndsOn ?? "—"} · Inicio de pagos{" "}
            {adhesion.conditions.calendar.paidPeriodStartsOn ?? "—"}
          </Text>
          <Text size="sm">
            Precio contractual mensual:{" "}
            {formatCatalogAmount(
              adhesion.conditions.referenceMonthlyAmount,
              adhesion.conditions.referenceCurrency,
            )}
          </Text>
          <Stack gap={4}>
            <Text size="sm" fw={600}>
              Etapas
            </Text>
            {calendarStages.map((stage) => (
              <Text key={`${stage.stageOrder}-${stage.startsOn}`} size="sm">
                {formatPromotionStageKind(stage.stageKind)} · {stage.startsOn} – {stage.endsOn} ·{" "}
                {stage.contractualCommitment ? "Con compromiso" : "Sin compromiso"}
              </Text>
            ))}
          </Stack>
          <Text size="sm">Política de cancelación: {context.cancellationPolicyLabel}</Text>
          <Text size="xs" c="dimmed">
            Esta aceptación queda vinculada al snapshot mostrado (integridad {adhesion.adhesion.conditionsDigest}
            ).
          </Text>
          {acceptError ? (
            <Text size="sm" c="red">
              {acceptError}
            </Text>
          ) : null}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setAcceptOpen(false)}>
              Cancelar
            </Button>
            <Button loading={acceptMutation.isPending} onClick={() => void handleAccept()}>
              Confirmo la aceptación
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal opened={cancelOpen} onClose={() => setCancelOpen(false)} title="Solicitud de baja">
        <Stack gap="sm">
          {cancelPreviewLabel ? (
            <Text size="sm" c="dimmed">
              {cancelPreviewLabel}
            </Text>
          ) : null}
          <Text size="sm">
            La solicitud queda registrada para evaluación. Solo se confirma la baja cuando un operador la resuelve,
            salvo etapas sin compromiso y sin penalidad.
          </Text>
          <Textarea
            label="Motivo"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.currentTarget.value)}
            minRows={3}
          />
          {cancelError ? (
            <Text size="sm" c="red">
              {cancelError}
            </Text>
          ) : null}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setCancelOpen(false)}>
              Volver
            </Button>
            <Button color="red" loading={cancelRequestMutation.isPending} onClick={() => void handleCancelRequest()}>
              Confirmar solicitud
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Paper>
  );
}