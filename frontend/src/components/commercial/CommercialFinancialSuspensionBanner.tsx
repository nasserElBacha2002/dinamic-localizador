import { Alert, Button, Group, Text } from "@mantine/core";
import { Link } from "react-router";
import type { CompanyCommercialWorkspace } from "../../types/billing-company-commercial";
import { formatFinancialAmount } from "../../pages/platform/billing/billing-financial-labels";

type CommercialFinancialSuspensionBannerProps = {
  workspace: CompanyCommercialWorkspace | null;
  canViewAmounts: boolean;
};

export function CommercialFinancialSuspensionBanner({
  workspace,
  canViewAmounts,
}: CommercialFinancialSuspensionBannerProps) {
  const active =
    workspace?.billingPolicy.operationalRestriction === "FINANCIAL_PAYMENT_SUSPENDED" ||
    workspace?.financialSuspensionPublic?.active;
  if (!active) {
    return null;
  }

  const detailed = canViewAmounts ? workspace?.financialSuspensionView : null;
  const primaryObligation = detailed?.obligations[0];

  return (
    <Alert color="red" title="Servicio suspendido por mora" data-testid="commercial-financial-suspension-banner">
      <Group justify="space-between" align="flex-start" wrap="wrap">
        <Text size="sm">
          {primaryObligation && canViewAmounts
            ? `Regularizá el saldo pendiente de ${formatFinancialAmount(
                primaryObligation.pendingBalance,
                primaryObligation.currency,
              )} para reactivar el acceso operativo.`
            : "Regularizá el pago pendiente para reactivar el acceso operativo."}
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
    </Alert>
  );
}