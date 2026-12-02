import { Alert, Button, Group, Text } from "@mantine/core";
import { useState } from "react";
import { useCompany } from "../../hooks/useCompany";
import type { CompanyBillingPolicy } from "../../types/billing-company-commercial";
import type { CompanyCommercialWorkspace } from "../../types/billing-company-commercial";
import { CommercialContractRequestDialog } from "./CommercialContractRequestDialog";

type CommercialTrialBannerProps = {
  workspace: CompanyCommercialWorkspace | null;
  policy: CompanyBillingPolicy | null | undefined;
};

function resolveDaysRemaining(workspace: CompanyCommercialWorkspace | null, policy: CompanyBillingPolicy | null | undefined): number | null {
  if (workspace?.trialDaysRemaining != null) {
    return workspace.trialDaysRemaining;
  }
  const endsAt = workspace?.trialEndsAt ?? policy?.trialEndsAt;
  if (!endsAt) return null;
  const ms = new Date(endsAt).getTime() - Date.now();
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000)));
}

export function CommercialTrialBanner({ workspace, policy }: CommercialTrialBannerProps) {
  const { activeCompany } = useCompany();
  const [contractOpen, setContractOpen] = useState(false);
  const modality = workspace?.billingPolicy.commercialModality ?? policy?.commercialModality;
  if (modality !== "TRIAL" && modality !== "TRIAL_EXPIRED_READ_ONLY") {
    return null;
  }

  const daysLeft = resolveDaysRemaining(workspace, policy);
  const seatMax = workspace?.seatMax;
  const seatsUsed = workspace?.seatsUsed;
  const locationLimit = workspace?.locationLimit;
  const locationsUsed = workspace?.locationsUsed;
  const companyId = workspace?.companyId ?? activeCompany?.companyId ?? policy?.companyId ?? null;
  const contractButton = (
    <Button size="xs" variant="light" onClick={() => setContractOpen(true)} data-testid="commercial-contract-request">
      Solicitar contratación
    </Button>
  );
  const dialog = (
    <CommercialContractRequestDialog
      opened={contractOpen}
      companyId={companyId}
      onClose={() => setContractOpen(false)}
    />
  );

  if (modality === "TRIAL_EXPIRED_READ_ONLY") {
    return (
      <>
        <Alert color="red" title="Prueba gratuita finalizada" data-testid="commercial-trial-banner">
          <Text size="sm">
            Tu período de prueba terminó. La operación está en modo solo lectura hasta contratar un plan. Las consultas,
            exportaciones y el cierre de asistencias ya iniciadas siguen disponibles.
          </Text>
          {contractButton}
        </Alert>
        {dialog}
      </>
    );
  }

  return (
    <>
    <Alert color="blue" title="Prueba gratuita activa" data-testid="commercial-trial-banner">
      <Group gap="md" wrap="wrap">
        <Text size="sm">
          {daysLeft != null ? `Quedan ${daysLeft} día${daysLeft === 1 ? "" : "s"} de prueba.` : "Prueba gratuita en curso."}
        </Text>
        {policy?.trialEndsAt ? (
          <Text size="sm" c="dimmed">
            Vence {new Date(policy.trialEndsAt).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}
          </Text>
        ) : null}
        {seatMax != null ? (
          <Text size="sm" c="dimmed">
            Usuarios: {seatsUsed ?? 0}/{seatMax}
          </Text>
        ) : null}
        {locationLimit != null ? (
          <Text size="sm" c="dimmed">
            Ubicaciones: {locationsUsed ?? 0}/{locationLimit}
          </Text>
        ) : null}
        {contractButton}
      </Group>
    </Alert>
    {dialog}
    </>
  );
}