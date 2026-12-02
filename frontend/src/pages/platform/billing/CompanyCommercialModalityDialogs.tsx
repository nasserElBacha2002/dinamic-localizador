/* eslint-disable react-hooks/set-state-in-effect -- Modal open sync resets form state. */
import { Alert, Button, Group, Select, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import { FormGrid, ResponsiveModal } from "../../../design-system";
import type { BillingPlanCatalogEntry } from "../../../types/billing-commercial-catalog";
import {
  CONVERT_TRIAL_TARGETS,
  type ConvertTrialInput,
  type ConvertTrialTarget,
  type ExtendTrialInput,
  type GrantPermanentExemptionInput,
  type GrantTemporaryExemptionInput,
  type RevokePermanentExemptionInput,
} from "../../../types/billing-company-commercial";
import {
  CatalogMutationIntentLockedError,
  createBillingAdminRequestKey,
} from "../../../utils/billing-commercial-admin-request-key";
import { datetimeLocalToIso } from "../../../utils/dates";
import { formatLocalDateTimeZoneHint } from "./commercial-catalog-form";
import { formatOnboardingModality } from "./company-commercial-modality-labels";
import { planOptions } from "./company-commercial-modality-dialog-helpers";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";

type DialogProps = {
  open: boolean;
  loading?: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  companyId: string;
};

export function ExtendTrialDialog({
  open,
  loading,
  errorMessage,
  onClose,
  companyId,
  intent,
  onSubmit,
}: DialogProps & {
  intent: CatalogMutationIntentHandle;
  onSubmit: (input: ExtendTrialInput) => void | Promise<void>;
}) {
  const [trialEndsAtLocal, setTrialEndsAtLocal] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTrialEndsAtLocal("");
      setFieldError(null);
    }
  }, [open]);

  const submit = () => {
    if (!trialEndsAtLocal.trim()) {
      setFieldError("Indicá la nueva fecha de fin de la prueba.");
      return;
    }
    let adminRequestKey: string;
    try {
      adminRequestKey = intent.beginIntent({
        operation: "EXTEND_COMPANY_TRIAL",
        resourceId: companyId,
        payload: { newTrialEndsAt: datetimeLocalToIso(trialEndsAtLocal) },
      });
    } catch (error) {
      if (error instanceof CatalogMutationIntentLockedError) {
        setFieldError(error.message);
        return;
      }
      throw error;
    }
    void onSubmit({
      newTrialEndsAt: datetimeLocalToIso(trialEndsAtLocal),
      adminRequestKey,
    });
  };

  return (
    <ResponsiveModal
      opened={open}
      onClose={loading ? () => undefined : onClose}
      title="Extender prueba gratuita"
      footer={
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={loading}>
            Extender prueba
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          Empresa {companyId}
        </Text>
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        <TextInput
          label="Nuevo fin de prueba"
          type="datetime-local"
          value={trialEndsAtLocal}
          onChange={(event) => {
            setTrialEndsAtLocal(event.currentTarget.value);
            setFieldError(null);
          }}
          error={fieldError}
          description={formatLocalDateTimeZoneHint(trialEndsAtLocal) ?? undefined}
          required
        />
      </Stack>
    </ResponsiveModal>
  );
}

export function ConvertTrialDialog({
  open,
  loading,
  errorMessage,
  onClose,
  companyId,
  catalog,
  intent,
  onSubmit,
}: DialogProps & {
  catalog: BillingPlanCatalogEntry[];
  intent: CatalogMutationIntentHandle;
  onSubmit: (input: ConvertTrialInput) => void | Promise<void>;
}) {
  const [target, setTarget] = useState<ConvertTrialTarget>("STANDARD");
  const [exemptionReason, setExemptionReason] = useState("");
  const [expiresAtLocal, setExpiresAtLocal] = useState("");
  const [permanentReason, setPermanentReason] = useState("");
  const [billingPlanId, setBillingPlanId] = useState("");
  const [agreedAmount, setAgreedAmount] = useState("");
  const [currency, setCurrency] = useState("ARS");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTarget("STANDARD");
      setExemptionReason("");
      setExpiresAtLocal("");
      setPermanentReason("");
      setBillingPlanId("");
      setAgreedAmount("");
      setCurrency("ARS");
      setFormError(null);
    }
  }, [open]);

  const needsPaid = target === "STANDARD" || target === "CUSTOM";

  const submit = () => {
    const payload: ConvertTrialInput = { target };
    if (target === "EXEMPTION_TEMP") {
      if (!exemptionReason.trim() || !expiresAtLocal.trim()) {
        setFormError("Completá motivo y vigencia de la exención temporal.");
        return;
      }
      payload.temporaryExemption = {
        exemptionReason: exemptionReason.trim(),
        expiresAt: datetimeLocalToIso(expiresAtLocal),
      };
    }
    if (target === "EXEMPTION_PERM") {
      if (!permanentReason.trim()) {
        setFormError("Indicá el motivo de la exención permanente.");
        return;
      }
      payload.permanentExemptionReason = permanentReason.trim();
    }
    if (needsPaid) {
      if (!billingPlanId || !agreedAmount.trim()) {
        setFormError("Indicá plan e importe acordado.");
        return;
      }
      payload.paidTerms = {
        billingPlanId,
        agreedAmount: agreedAmount.trim(),
        currency: currency.trim() || "ARS",
        billingPeriod: "MONTHLY",
        seatMin: 1,
      };
    }
    let adminRequestKey: string;
    try {
      adminRequestKey = intent.beginIntent({
        operation: "CONVERT_COMPANY_TRIAL",
        resourceId: companyId,
        payload: { ...payload },
      });
    } catch (error) {
      if (error instanceof CatalogMutationIntentLockedError) {
        setFormError(error.message);
        return;
      }
      throw error;
    }
    payload.adminRequestKey = adminRequestKey;
    void onSubmit(payload);
  };

  const targetOptions = useMemo(
    () =>
      CONVERT_TRIAL_TARGETS.map((value) => ({
        value,
        label: formatOnboardingModality(value),
      })),
    [],
  );

  return (
    <ResponsiveModal
      opened={open}
      onClose={loading ? () => undefined : onClose}
      title="Convertir prueba"
      footer={
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={loading}>
            Confirmar conversión
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        {formError ? <Alert color="red">{formError}</Alert> : null}
        <Select
          label="Destino"
          data={targetOptions}
          value={target}
          onChange={(value) => setTarget((value as ConvertTrialTarget) ?? "STANDARD")}
        />
        {needsPaid ? (
          <FormGrid>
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
              onChange={(event) => setAgreedAmount(event.currentTarget.value)}
              required
            />
            <TextInput
              label="Moneda"
              value={currency}
              onChange={(event) => setCurrency(event.currentTarget.value)}
              required
            />
          </FormGrid>
        ) : null}
        {target === "EXEMPTION_TEMP" ? (
          <FormGrid>
            <Textarea
              label="Motivo"
              value={exemptionReason}
              onChange={(event) => setExemptionReason(event.currentTarget.value)}
              minRows={2}
              required
            />
            <TextInput
              label="Vence"
              type="datetime-local"
              value={expiresAtLocal}
              onChange={(event) => setExpiresAtLocal(event.currentTarget.value)}
              required
            />
          </FormGrid>
        ) : null}
        {target === "EXEMPTION_PERM" ? (
          <Textarea
            label="Motivo de exención permanente"
            value={permanentReason}
            onChange={(event) => setPermanentReason(event.currentTarget.value)}
            minRows={2}
            required
          />
        ) : null}
      </Stack>
    </ResponsiveModal>
  );
}

export function GrantPermanentExemptionDialog({
  open,
  loading,
  errorMessage,
  onClose,
  onSubmit,
}: Omit<DialogProps, "companyId"> & {
  onSubmit: (input: GrantPermanentExemptionInput) => void | Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason("");
      setFieldError(null);
    }
  }, [open]);

  return (
    <ResponsiveModal
      opened={open}
      onClose={loading ? () => undefined : onClose}
      title="Otorgar exención permanente"
      footer={
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button
            loading={loading}
            onClick={() => {
              if (reason.trim().length < 3) {
                setFieldError("El motivo debe tener al menos 3 caracteres.");
                return;
              }
              void onSubmit({ exemptionReason: reason.trim() });
            }}
          >
            Otorgar
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        <Textarea
          label="Motivo"
          value={reason}
          onChange={(event) => {
            setReason(event.currentTarget.value);
            setFieldError(null);
          }}
          error={fieldError}
          minRows={2}
          required
        />
      </Stack>
    </ResponsiveModal>
  );
}

export function GrantTemporaryExemptionDialog({
  open,
  loading,
  errorMessage,
  onClose,
  onSubmit,
  title = "Otorgar exención temporal",
}: Omit<DialogProps, "companyId"> & {
  title?: string;
  onSubmit: (input: GrantTemporaryExemptionInput) => void | Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [expiresAtLocal, setExpiresAtLocal] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason("");
      setExpiresAtLocal("");
      setFormError(null);
    }
  }, [open]);

  return (
    <ResponsiveModal
      opened={open}
      onClose={loading ? () => undefined : onClose}
      title={title}
      footer={
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button
            loading={loading}
            onClick={() => {
              if (reason.trim().length < 3 || !expiresAtLocal.trim()) {
                setFormError("Completá motivo y fecha de vencimiento.");
                return;
              }
              void onSubmit({
                exemptionReason: reason.trim(),
                expiresAt: datetimeLocalToIso(expiresAtLocal),
              });
            }}
          >
            Confirmar
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        {formError ? <Alert color="red">{formError}</Alert> : null}
        <Textarea
          label="Motivo"
          value={reason}
          onChange={(event) => setReason(event.currentTarget.value)}
          minRows={2}
          required
        />
        <TextInput
          label="Vence"
          type="datetime-local"
          value={expiresAtLocal}
          onChange={(event) => setExpiresAtLocal(event.currentTarget.value)}
          required
        />
      </Stack>
    </ResponsiveModal>
  );
}

export function RevokeTemporaryExemptionDialog({
  open,
  loading,
  errorMessage,
  onClose,
  onConfirm,
}: Omit<DialogProps, "companyId"> & { onConfirm: () => void | Promise<void> }) {
  return (
    <ResponsiveModal
      opened={open}
      onClose={loading ? () => undefined : onClose}
      title="Revocar exención temporal"
      footer={
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button color="red" loading={loading} onClick={() => void onConfirm()}>
            Revocar
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        <Text size="sm">
          La empresa volverá a requerir condiciones comerciales vigentes. ¿Confirmás la revocación?
        </Text>
      </Stack>
    </ResponsiveModal>
  );
}

export function RevokePermanentExemptionDialog({
  open,
  loading,
  errorMessage,
  onClose,
  companyId,
  intent,
  onSubmit,
}: DialogProps & {
  intent: CatalogMutationIntentHandle;
  onSubmit: (input: RevokePermanentExemptionInput) => void | Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason("");
      setFieldError(null);
    }
  }, [open]);

  const submit = () => {
    if (reason.trim().length < 3) {
      setFieldError("Indicá el motivo de revocación.");
      return;
    }
    let adminRequestKey: string;
    try {
      adminRequestKey = intent.beginIntent({
        operation: "REVOKE_PERMANENT_EXEMPTION",
        resourceId: companyId,
        payload: { revocationReason: reason.trim() },
      });
    } catch (error) {
      if (error instanceof CatalogMutationIntentLockedError) {
        setFieldError(error.message);
        return;
      }
      throw error;
    }
    void onSubmit({ revocationReason: reason.trim(), adminRequestKey });
  };

  return (
    <ResponsiveModal
      opened={open}
      onClose={loading ? () => undefined : onClose}
      title="Revocar exención permanente"
      footer={
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button color="red" onClick={submit} loading={loading}>
            Revocar exención
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        <Textarea
          label="Motivo de revocación"
          value={reason}
          onChange={(event) => {
            setReason(event.currentTarget.value);
            setFieldError(null);
          }}
          error={fieldError}
          minRows={2}
          required
        />
      </Stack>
    </ResponsiveModal>
  );
}

export function createModalityAdminRequestKey(): string {
  return createBillingAdminRequestKey("commercial-modality");
}