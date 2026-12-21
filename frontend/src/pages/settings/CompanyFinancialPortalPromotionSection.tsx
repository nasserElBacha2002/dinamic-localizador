import { Alert, Button, Group, Modal, Paper, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMemo, useState } from "react";
import { StatusBadge } from "../../design-system";
import {
  useCompanyPromotionPortalContext,
  useRecordCompanyPromotionAcceptance,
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

function stageTone(position: string, calendarDate: string, stage: { startsOn: string; endsOn: string }): string {
  if (position === "IN_STAGE") {
    return "blue";
  }
  if (calendarDate < stage.startsOn) {
    return "gray";
  }
  if (calendarDate > stage.endsOn) {
    return "teal";
  }
  return "gray";
}

export function CompanyFinancialPortalPromotionSection({ companyId }: Props) {
  const contextQuery = useCompanyPromotionPortalContext(companyId);
  const acceptMutation = useRecordCompanyPromotionAcceptance(companyId);
  const [acceptOpen, setAcceptOpen] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  const context = contextQuery.data;
  const adhesion = context?.adhesion;

  const calendarStages = useMemo(() => adhesion?.stages ?? [], [adhesion?.stages]);

  if (contextQuery.isLoading || !adhesion) {
    return null;
  }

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
          Inicio de facturación: {adhesion.conditions.calendar.paidPeriodStartsOn ?? "Pendiente"} · Fin
          compromiso: {adhesion.conditions.calendar.commitmentEndsOn ?? "—"}
        </Text>
        <Text size="sm" fw={600}>
          Calendario promocional
        </Text>
        <Stack gap={4}>
          {calendarStages.map((stage) => (
            <Text
              key={`${stage.stageOrder}-${stage.startsOn}`}
              size="sm"
              c={stageTone(adhesion.stageOnReferenceDate.position, adhesion.calendarDate, stage)}
            >
              {formatPromotionStageKind(stage.stageKind)} · {stage.startsOn} – {stage.endsOn}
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
    </Paper>
  );
}