/* eslint-disable react-hooks/set-state-in-effect -- Modal open sync resets form state. */
import { Alert, Button, Group, Select, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import { DEFAULT_COMPANY_OPERATIONAL_DEFAULTS } from "../../constants/company-operational-defaults";
import { DEFAULT_OPERATION_TIMEZONE, getOperationTimezoneOptions } from "../../constants/operation-timezones";
import { FormGrid, ResponsiveModal } from "../../design-system";
import { useCommercialCatalog } from "../../hooks/useBillingCommercialCatalog";
import type { CommercialOnboardingInput, CommercialOnboardingModality } from "../../types/billing-company-commercial";
import type { CreatePlatformCompanyInput } from "../../types/platform-company";
import { toCompanySettingsFormValues, toCompanySettingsUpdateInput } from "../../utils/company-settings-validation";
import { datetimeLocalToIso } from "../../utils/dates";
import {
  createModalityAdminRequestKey,
  planOptions,
} from "./billing/company-commercial-modality-dialog-helpers";
import { formatOnboardingModality } from "./billing/company-commercial-modality-labels";
import { COMMERCIAL_ONBOARDING_MODALITIES } from "../../types/billing-company-commercial";
import {
  isCreateCompanyValidationValid,
  validateCreatePlatformCompanyForm,
  type CreatePlatformCompanyFormState,
} from "./create-platform-company-form";

const DEFAULT_SETTINGS = toCompanySettingsFormValues(DEFAULT_COMPANY_OPERATIONAL_DEFAULTS);

const MODALITY_OPTIONS = COMMERCIAL_ONBOARDING_MODALITIES.map((value) => ({
  value,
  label: formatOnboardingModality(value),
}));

interface CommercialOnboardingDialogProps {
  open: boolean;
  loading?: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onSubmit: (input: CommercialOnboardingInput) => void | Promise<void>;
}

function buildCompanyInput(state: CreatePlatformCompanyFormState): CreatePlatformCompanyInput {
  return {
    name: state.name.trim(),
    defaultTimezone: state.settings.operationTimezone || DEFAULT_OPERATION_TIMEZONE,
    settings: toCompanySettingsUpdateInput(state.settings),
    modules: state.modules,
    owner: {
      name: state.ownerName.trim(),
      email: state.ownerEmail.trim(),
    },
  };
}

export function CommercialOnboardingDialog({
  open,
  loading = false,
  errorMessage,
  onClose,
  onSubmit,
}: CommercialOnboardingDialogProps) {
  const catalogQuery = useCommercialCatalog(undefined, open);
  const catalog = useMemo(() => catalogQuery.data ?? [], [catalogQuery.data]);

  const [modality, setModality] = useState<CommercialOnboardingModality>("TRIAL");
  const [name, setName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [timezone, setTimezone] = useState(DEFAULT_OPERATION_TIMEZONE);
  const [trialEndsAtLocal, setTrialEndsAtLocal] = useState("");
  const [billingPlanId, setBillingPlanId] = useState("");
  const [agreedAmount, setAgreedAmount] = useState("");
  const [currency, setCurrency] = useState("ARS");
  const [exemptionReason, setExemptionReason] = useState("");
  const [exemptionExpiresLocal, setExemptionExpiresLocal] = useState("");
  const [permanentReason, setPermanentReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setModality("TRIAL");
      setName("");
      setOwnerName("");
      setOwnerEmail("");
      setTimezone(DEFAULT_OPERATION_TIMEZONE);
      setTrialEndsAtLocal("");
      setBillingPlanId("");
      setAgreedAmount("");
      setCurrency("ARS");
      setExemptionReason("");
      setExemptionExpiresLocal("");
      setPermanentReason("");
      setFormError(null);
    }
  }, [open]);

  const needsSubscription = modality === "STANDARD" || modality === "CUSTOM";

  const handleSubmit = () => {
    const state: CreatePlatformCompanyFormState = {
      name,
      settings: { ...DEFAULT_SETTINGS, operationTimezone: timezone },
      modules: ["attendance", "operations", "absences", "payroll_receipts", "reports", "bot_simulator"],
      ownerName,
      ownerEmail,
    };
    const validation = validateCreatePlatformCompanyForm(state);
    if (!isCreateCompanyValidationValid(validation)) {
      setFormError("Revisá los datos de la empresa y del owner.");
      return;
    }
    const input: CommercialOnboardingInput = {
      company: buildCompanyInput(state),
      modality,
      adminRequestKey: createModalityAdminRequestKey(),
    };
    if (modality === "TRIAL" && trialEndsAtLocal.trim()) {
      input.trialEndsAt = datetimeLocalToIso(trialEndsAtLocal);
    }
    if (needsSubscription) {
      if (!billingPlanId || !agreedAmount.trim()) {
        setFormError("Completá plan e importe para la suscripción.");
        return;
      }
      input.subscription = {
        billingPlanId,
        agreedAmount: agreedAmount.trim(),
        currency: currency.trim() || "ARS",
        billingPeriod: "MONTHLY",
        seatMin: 1,
      };
    }
    if (modality === "EXEMPTION_TEMP") {
      if (!exemptionReason.trim() || !exemptionExpiresLocal.trim()) {
        setFormError("Completá motivo y vencimiento de la exención temporal.");
        return;
      }
      input.temporaryExemption = {
        exemptionReason: exemptionReason.trim(),
        expiresAt: datetimeLocalToIso(exemptionExpiresLocal),
      };
    }
    if (modality === "EXEMPTION_PERM") {
      input.permanentExemptionReason = permanentReason.trim() || "Exención comercial permanente.";
    }
    setFormError(null);
    void onSubmit(input);
  };

  return (
    <ResponsiveModal
      opened={open}
      onClose={loading ? () => undefined : onClose}
      title="Alta comercial de empresa"
      size="lg"
      footer={
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button onClick={handleSubmit} loading={loading}>
            Crear empresa
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          Creá la empresa con la modalidad comercial inicial (prueba, suscripción o exención).
        </Text>
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        {formError ? <Alert color="red">{formError}</Alert> : null}
        <FormGrid>
          <Select
            label="Modalidad comercial"
            data={MODALITY_OPTIONS}
            value={modality}
            onChange={(value) => setModality((value as CommercialOnboardingModality) ?? "TRIAL")}
          />
          <TextInput label="Nombre de la empresa" value={name} onChange={(e) => setName(e.currentTarget.value)} required />
          <Select
            label="Zona horaria"
            data={getOperationTimezoneOptions()}
            value={timezone}
            onChange={(value) => setTimezone(value ?? DEFAULT_OPERATION_TIMEZONE)}
            searchable
          />
          <TextInput
            label="Nombre del owner"
            value={ownerName}
            onChange={(e) => setOwnerName(e.currentTarget.value)}
            required
          />
          <TextInput
            label="Email del owner"
            type="email"
            value={ownerEmail}
            onChange={(e) => setOwnerEmail(e.currentTarget.value)}
            required
          />
          {modality === "TRIAL" ? (
            <TextInput
              label="Fin de prueba (opcional)"
              type="datetime-local"
              value={trialEndsAtLocal}
              onChange={(e) => setTrialEndsAtLocal(e.currentTarget.value)}
              description="Vacío = duración por defecto del sistema."
            />
          ) : null}
          {needsSubscription ? (
            <>
              <Select
                label="Plan"
                data={planOptions(catalog)}
                value={billingPlanId || null}
                onChange={(value) => setBillingPlanId(value ?? "")}
                searchable
                required
              />
              <TextInput
                label="Importe acordado"
                value={agreedAmount}
                onChange={(e) => setAgreedAmount(e.currentTarget.value)}
                required
              />
              <TextInput label="Moneda" value={currency} onChange={(e) => setCurrency(e.currentTarget.value)} required />
            </>
          ) : null}
          {modality === "EXEMPTION_TEMP" ? (
            <>
              <Textarea
                label="Motivo de exención"
                value={exemptionReason}
                onChange={(e) => setExemptionReason(e.currentTarget.value)}
                minRows={2}
                required
              />
              <TextInput
                label="Vence"
                type="datetime-local"
                value={exemptionExpiresLocal}
                onChange={(e) => setExemptionExpiresLocal(e.currentTarget.value)}
                required
              />
            </>
          ) : null}
          {modality === "EXEMPTION_PERM" ? (
            <Textarea
              label="Motivo (opcional)"
              value={permanentReason}
              onChange={(e) => setPermanentReason(e.currentTarget.value)}
              minRows={2}
            />
          ) : null}
        </FormGrid>
      </Stack>
    </ResponsiveModal>
  );
}