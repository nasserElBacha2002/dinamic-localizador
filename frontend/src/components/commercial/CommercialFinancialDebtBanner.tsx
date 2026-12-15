import { Alert, Button, Group, Text } from "@mantine/core";
import { Link } from "react-router";
import type { CompanyCommercialWorkspace } from "../../types/billing-company-commercial";
import { formatFinancialAmount } from "../../pages/platform/billing/billing-financial-labels";

type CommercialFinancialDebtBannerProps = {
  workspace: CompanyCommercialWorkspace | null;
};

export function CommercialFinancialDebtBanner({ workspace }: CommercialFinancialDebtBannerProps) {
  const alert = workspace?.financialDebtAlert;
  if (!alert) {
    return null;
  }

  const dueLabel = new Date(alert.dueAt).toLocaleString("es-AR", {
    dateStyle: "short",
    timeStyle: "short",
  });

  const title = alert.isOverdue
    ? "Pago vencido"
    : alert.status === "PARTIAL"
      ? "Pago parcial pendiente"
      : "Pago pendiente";
  const color = alert.isOverdue ? "red" : alert.status === "PARTIAL" ? "yellow" : "orange";

  return (
    <Alert color={color} title={title} data-testid="commercial-financial-debt-banner">
      <Group justify="space-between" align="flex-start" wrap="wrap">
        <Text size="sm">
          Tenés un saldo pendiente de {formatFinancialAmount(alert.pendingBalance, alert.currency)} con
          vencimiento {dueLabel}. Podés ver el detalle y las instrucciones de transferencia en el portal
          financiero.
        </Text>
        <Button
          component={Link}
          to="/settings/company/financial"
          size="xs"
          variant="light"
          data-testid="commercial-financial-debt-portal-link"
        >
          Ver portal financiero
        </Button>
      </Group>
    </Alert>
  );
}