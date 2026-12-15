import { Alert, Button, Group, Stack, Text } from "@mantine/core";
import { Link } from "react-router";
import type { CompanyCommercialWorkspace } from "../../types/billing-company-commercial";
import { formatFinancialAmount } from "../../pages/platform/billing/billing-financial-labels";

const CAUSAL_DUE_TIMEZONE = "America/Argentina/Buenos_Aires";

type CommercialFinancialSuspensionBannerProps = {
  workspace: CompanyCommercialWorkspace | null;
  canViewAmounts: boolean;
};

const formatDueLabel = (dueAt: string): string => {
  const date = new Date(dueAt);
  if (Number.isNaN(date.getTime())) {
    return dueAt;
  }
  return date.toLocaleDateString("es-AR", {
    dateStyle: "medium",
    timeZone: CAUSAL_DUE_TIMEZONE,
  });
};

export function CommercialFinancialSuspensionBanner({
  workspace,
  canViewAmounts,
}: CommercialFinancialSuspensionBannerProps) {
  const effectivelySuspended =
    workspace?.billingPolicy.operationalRestriction === "FINANCIAL_PAYMENT_SUSPENDED";
  if (!effectivelySuspended) {
    return null;
  }

  const detailed = canViewAmounts ? workspace?.financialSuspensionView : null;
  const recordOpen = workspace?.financialSuspensionRecord?.active === true;

  return (
    <Alert color="red" title="Servicio suspendido por mora" data-testid="commercial-financial-suspension-banner">
      <Stack gap="xs">
        <Group justify="space-between" align="flex-start" wrap="wrap">
          <Text size="sm">
            {canViewAmounts
              ? "El acceso operativo está restringido por mora. Regularizá el saldo pendiente para reactivar las altas y operaciones."
              : "El acceso operativo está restringido. Contactá al administrador de tu empresa para regularizar el pago."}
          </Text>
          {canViewAmounts ? (
            <Button
              component={Link}
              to="/settings/company/financial"
              size="xs"
              variant="light"
              data-testid="commercial-financial-suspension-portal-link"
            >
              Ver portal financiero
            </Button>
          ) : null}
        </Group>
        {recordOpen && !workspace?.financialSuspensionPublic?.active ? (
          <Text size="xs" c="dimmed" data-testid="commercial-financial-suspension-record-only">
            Hay un registro administrativo de suspensión sin restricción operativa efectiva (beneficio o
            exención comercial).
          </Text>
        ) : null}
        {detailed && detailed.causalDebtByCurrency.length > 0 ? (
          <Stack gap={4} data-testid="commercial-financial-suspension-causal-debt">
            {detailed.causalDebtByCurrency.map((row) => (
              <Text key={row.currency} size="sm">
                Deuda causal vigente ({row.currency}):{" "}
                {formatFinancialAmount(row.pendingBalance, row.currency)}
                {row.obligationCount > 1 ? ` — ${row.obligationCount} obligaciones` : ""}
              </Text>
            ))}
          </Stack>
        ) : null}
        {detailed && detailed.causalObligations.length > 0 ? (
          <Stack gap={2} data-testid="commercial-financial-suspension-causal-dues">
            {detailed.causalObligations.slice(0, 5).map((row) => (
              <Text key={row.obligationId} size="xs" c="dimmed">
                Vencimiento causal ({row.currency}): {formatDueLabel(row.dueAt)}
              </Text>
            ))}
            {detailed.causalObligations.length > 5 ? (
              <Text size="xs" c="dimmed">
                Y {detailed.causalObligations.length - 5} obligación(es) causal(es) más.
              </Text>
            ) : null}
          </Stack>
        ) : null}
        {detailed?.otherRestrictionsRemain ? (
          <Text size="xs" c="dimmed">
            Podés seguir con otras restricciones comerciales vigentes aun cuando regularices la mora.
          </Text>
        ) : null}
      </Stack>
    </Alert>
  );
}