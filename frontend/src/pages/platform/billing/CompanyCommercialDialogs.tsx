/* eslint-disable react-hooks/set-state-in-effect -- Modal open/close sync must reset or preserve form state explicitly. */
import { Alert, Button, Checkbox, Group, NumberInput, Select, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormGrid, ResponsiveModal } from "../../../design-system";
import type { BillingPlanCatalogEntry } from "../../../types/billing-commercial-catalog";
import type { BillingSubscriptionTerm } from "../../../types/billing-company-commercial";
import {
  COMMERCIAL_BENEFIT_KINDS,
  type CommercialBenefitKind,
} from "../../../types/billing-company-commercial";
import {
  CatalogMutationIntentLockedError,
  type BillingCatalogAdminOperation,
  type CatalogBoundMutation,
} from "../../../utils/billing-commercial-admin-request-key";
import {
  coerceMantineInteger,
  formatLocalDateTimeZoneHint,
  SQL_INT_MAX,
} from "./commercial-catalog-form";
import { catalogBoundMatchesResource } from "./catalog-bound-mutation";
import { describeBoundCommercialPayloadLines } from "./company-commercial-bound-payload";
import { describeCompanyCommercialBoundResource } from "./company-commercial-bound-mutation";
import { resolveDialogResourceId } from "./company-commercial-dialog-scope";
import { formatBillingPeriod, formatPlanKind, formatPriceKind } from "./commercial-catalog-labels";
import {
  commercialBenefitIntentPayload,
  commercialBenefitPayloadFromForm,
  contractRevisionConfirmationDigest,
  contractRevisionFormChanged,
  contractRevisionIntentPayload,
  contractRevisionPayloadFromForm,
  defaultCommercialBenefitForm,
  defaultCommercialBenefitFormFromTerms,
  defaultContractRevisionForm,
  defaultContractRevisionFormFromTerm,
  defaultNegotiatedAgreementForm,
  describeContractRevisionChanges,
  negotiatedAgreementIntentPayload,
  negotiatedAgreementPayloadFromForm,
  validateCommercialBenefitForm,
  validateContractRevisionForm,
  validateNegotiatedAgreementForm,
  type CommercialBenefitFormState,
  type ContractRevisionFormState,
  type NegotiatedAgreementFormState,
} from "./company-commercial-form";
import { formatBenefitKind } from "./company-commercial-labels";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";

type DialogBaseProps = {
  open: boolean;
  loading?: boolean;
  errorMessage?: string | null;
  onClearError?: () => void;
  onClose: () => void;
  intent: CatalogMutationIntentHandle;
  companyId: string;
  onRetryBound?: (bound: CatalogBoundMutation) => void | Promise<void>;
};

function useDialogOpenRisingEdge(open: boolean): boolean {
  const wasOpenRef = useRef(false);
  const [rising, setRising] = useState(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setRising(true);
      queueMicrotask(() => setRising(false));
    }
    wasOpenRef.current = open;
    if (!open) {
      setRising(false);
    }
  }, [open]);

  return rising;
}

function useIntentRef(intent: CatalogMutationIntentHandle) {
  const ref = useRef(intent);
  useEffect(() => {
    ref.current = intent;
  });
  return ref;
}

function companyDialogPendingBound(
  uncertain: boolean,
  intent: CatalogMutationIntentHandle,
  operation: BillingCatalogAdminOperation,
  resourceId: string,
) {
  const bound = uncertain ? intent.peekBoundMutation() : null;
  const canRetryBound = catalogBoundMatchesResource(bound, operation, resourceId);
  return { bound, canRetryBound };
}

function PendingBoundResourceAlert({
  bound,
  canRetryBound,
}: {
  bound: CatalogBoundMutation | null;
  canRetryBound: boolean;
}) {
  if (!bound || canRetryBound) {
    return null;
  }
  return (
    <Alert color="yellow" title="Solicitud pendiente en otro formulario">
      Hay una solicitud sin resultado confirmado para{" "}
      <Text span fw={600}>
        {describeCompanyCommercialBoundResource(bound)}
      </Text>
      . Abrí ese formulario para reintentar con la misma clave.
    </Alert>
  );
}

function CommercialContextSummary({
  companyId,
  subscriptionId,
}: {
  companyId: string;
  subscriptionId?: string | null;
}) {
  return (
    <Text size="sm" c="dimmed">
      Empresa {companyId}
      {subscriptionId ? ` · Suscripción ${subscriptionId}` : null}
    </Text>
  );
}

function BoundCommercialPayloadAlert({ bound }: { bound: CatalogBoundMutation }) {
  const lines = describeBoundCommercialPayloadLines(bound);
  return (
    <Alert color="blue" title="Payload original de la solicitud incierta">
      <Stack gap={4}>
        {lines.map((line) => (
          <Text key={line} size="sm">
            {line}
          </Text>
        ))}
      </Stack>
    </Alert>
  );
}

function useClearServerErrorOnEdit(
  errorMessage: string | null | undefined,
  onClearError: (() => void) | undefined,
) {
  const onClearErrorRef = useRef(onClearError);
  useEffect(() => {
    onClearErrorRef.current = onClearError;
  }, [onClearError]);
  return useCallback(() => {
    if (errorMessage) {
      onClearErrorRef.current?.();
    }
  }, [errorMessage]);
}

function planOptions(catalog: BillingPlanCatalogEntry[]) {
  return catalog
    .filter((plan) => plan.isActive)
    .map((plan) => ({
      value: plan.id,
      label: `${plan.displayName} (${formatPlanKind(plan.planKind)})`,
    }));
}

export function CreateNegotiatedAgreementDialog({
  open,
  loading,
  errorMessage,
  onClearError,
  onClose,
  intent,
  companyId,
  catalog,
  onSubmit,
  onRetryBound,
}: DialogBaseProps & {
  catalog: BillingPlanCatalogEntry[];
  onSubmit: (payload: ReturnType<typeof negotiatedAgreementPayloadFromForm>) => void | Promise<void>;
}) {
  const openRising = useDialogOpenRisingEdge(open);
  const intentRef = useIntentRef(intent);
  const uncertain = intent.peekOutcome() === "uncertain";
  const pendingBound = uncertain ? intent.peekBoundMutation() : null;
  const resourceId = resolveDialogResourceId(
    companyId,
    null,
    uncertain,
    pendingBound,
    "CREATE_NEGOTIATED_AGREEMENT",
  );
  const { bound: scopedBound, canRetryBound } = companyDialogPendingBound(
    uncertain,
    intent,
    "CREATE_NEGOTIATED_AGREEMENT",
    resourceId,
  );
  const formLocked = uncertain && canRetryBound;

  const [state, setState] = useState(defaultNegotiatedAgreementForm);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const clearServerErrorOnEdit = useClearServerErrorOnEdit(errorMessage, onClearError);

  useEffect(() => {
    if (openRising && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
      setState(defaultNegotiatedAgreementForm());
      setFieldErrors({});
    }
  }, [openRising, intentRef]);

  useEffect(() => {
    if (!open && !loading && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
      setState(defaultNegotiatedAgreementForm());
      setFieldErrors({});
    }
  }, [open, loading, intentRef]);

  const updateState = (update: (prev: NegotiatedAgreementFormState) => NegotiatedAgreementFormState) => {
    clearServerErrorOnEdit();
    setState(update);
  };

  const selectedPlan = useMemo(
    () => catalog.find((plan) => plan.id === state.billingPlanId) ?? null,
    [catalog, state.billingPlanId],
  );

  const tierOptions = useMemo(() => {
    if (!selectedPlan) {
      return [];
    }
    return selectedPlan.tiers
      .filter((tier) => tier.isActive)
      .map((tier) => ({ value: tier.id, label: `${tier.displayName} (${tier.tierCode})` }));
  }, [selectedPlan]);

  const handleSubmit = () => {
    if (uncertain) {
      if (canRetryBound && scopedBound && onRetryBound) {
        void onRetryBound(scopedBound);
      }
      return;
    }
    const errors = validateNegotiatedAgreementForm(state);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    let adminRequestKey: string;
    try {
      adminRequestKey = intent.beginIntent({
        operation: "CREATE_NEGOTIATED_AGREEMENT",
        resourceId,
        payload: negotiatedAgreementIntentPayload(state),
      });
    } catch (error) {
      if (error instanceof CatalogMutationIntentLockedError) {
        setFieldErrors({ form: error.message });
        return;
      }
      throw error;
    }
    void onSubmit(negotiatedAgreementPayloadFromForm(state, adminRequestKey));
  };

  return (
    <ResponsiveModal
      opened={open}
      onClose={loading ? () => undefined : onClose}
      title="Registrar acuerdo comercial"
      footer={
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button
            onClick={handleSubmit}
            loading={loading}
            disabled={intent.peekOutcome() === "in_flight" || (uncertain && !canRetryBound)}
          >
            {uncertain ? "Reintentar solicitud" : "Registrar acuerdo"}
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        <CommercialContextSummary companyId={companyId} />
        <PendingBoundResourceAlert bound={scopedBound} canRetryBound={canRetryBound} />
        {formLocked && scopedBound ? <BoundCommercialPayloadAlert bound={scopedBound} /> : null}
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        {fieldErrors.form ? <Alert color="red">{fieldErrors.form}</Alert> : null}
        <fieldset disabled={formLocked} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <FormGrid>
          <Select
            label="Plan"
            data={planOptions(catalog)}
            value={state.billingPlanId || null}
            onChange={(value) => updateState((prev) => ({ ...prev, billingPlanId: value ?? "", billingPlanTierId: "" }))}
            error={fieldErrors.billingPlanId}
            searchable
            required
          />
          <Select
            label="Escalón"
            data={tierOptions}
            value={state.billingPlanTierId || null}
            onChange={(value) => updateState((prev) => ({ ...prev, billingPlanTierId: value ?? "" }))}
            disabled={!selectedPlan}
            clearable
          />
          <Select
            label="Estado inicial de la suscripción"
            data={[
              { value: "ACTIVE", label: "Activa" },
              { value: "SCHEDULED", label: "Programada" },
            ]}
            value={state.subscriptionStatus || "ACTIVE"}
            onChange={(value) =>
              updateState((prev) => ({
                ...prev,
                subscriptionStatus: (value as NegotiatedAgreementFormState["subscriptionStatus"]) || "ACTIVE",
              }))
            }
          />
          <TextInput
            label="Importe acordado"
            value={state.agreedAmount}
            onChange={(event) => {
              const value = event.currentTarget.value;
              updateState((prev) => ({ ...prev, agreedAmount: value }));
            }}
            error={fieldErrors.agreedAmount}
            required
          />
          <TextInput
            label="Moneda"
            value={state.currency}
            onChange={(event) => {
              const value = event.currentTarget.value;
              updateState((prev) => ({ ...prev, currency: value }));
            }}
            error={fieldErrors.currency}
            required
          />
          <Select
            label="Periodicidad"
            data={[
              { value: "MONTHLY", label: formatBillingPeriod("MONTHLY") },
              { value: "YEARLY", label: formatBillingPeriod("YEARLY") },
            ]}
            value={state.billingPeriod || null}
            onChange={(value) =>
              updateState((prev) => ({ ...prev, billingPeriod: (value as typeof prev.billingPeriod) ?? "" }))
            }
            error={fieldErrors.billingPeriod}
            required
          />
          <Select
            label="Tipo de precio"
            data={[
              { value: "REGULAR", label: formatPriceKind("REGULAR") },
              { value: "PROMOTIONAL", label: formatPriceKind("PROMOTIONAL") },
            ]}
            value={state.priceKind || null}
            onChange={(value) => updateState((prev) => ({ ...prev, priceKind: (value as typeof prev.priceKind) ?? "" }))}
          />
          <NumberInput
            label="Capacidad mínima"
            value={state.seatMin}
            onChange={(value) => updateState((prev) => ({ ...prev, seatMin: String(coerceMantineInteger(value)) }))}
            min={1}
            max={SQL_INT_MAX}
            error={fieldErrors.seatMin}
            required
          />
          <NumberInput
            label="Capacidad máxima"
            value={state.seatMax}
            onChange={(value) =>
              updateState((prev) => ({
                ...prev,
                seatMax: value === "" || value == null ? "" : String(coerceMantineInteger(value)),
              }))
            }
            min={1}
            max={SQL_INT_MAX}
            error={fieldErrors.seatMax}
            description="Vacío = ilimitado"
          />
          <TextInput
            label="Vigencia desde"
            type="datetime-local"
            value={state.effectiveFromLocal}
            onChange={(event) => {
              const value = event.currentTarget.value;
              updateState((prev) => ({ ...prev, effectiveFromLocal: value }));
            }}
            error={fieldErrors.effectiveFromLocal}
            description={formatLocalDateTimeZoneHint(state.effectiveFromLocal) ?? undefined}
            required
          />
          <TextInput
            label="Vigencia hasta"
            type="datetime-local"
            value={state.effectiveToLocal}
            onChange={(event) => {
              const value = event.currentTarget.value;
              updateState((prev) => ({ ...prev, effectiveToLocal: value }));
            }}
            error={fieldErrors.effectiveToLocal}
          />
          <Textarea
            label="Referencia comercial"
            value={state.commercialReference}
            onChange={(event) => {
              const value = event.currentTarget.value;
              updateState((prev) => ({ ...prev, commercialReference: value }));
            }}
            minRows={2}
          />
        </FormGrid>
        </fieldset>
      </Stack>
    </ResponsiveModal>
  );
}

export function ModifyContractualTermsDialog({
  open,
  loading,
  errorMessage,
  onClearError,
  onClose,
  intent,
  companyId,
  currentTerms,
  subscriptionId,
  onSubmit,
  onRetryBound,
}: Omit<DialogBaseProps, "onRetryBound"> & {
  currentTerms: BillingSubscriptionTerm | null;
  subscriptionId: string;
  onSubmit: (payload: ReturnType<typeof contractRevisionPayloadFromForm>) => void | Promise<void>;
  onRetryBound?: (bound: CatalogBoundMutation) => void | Promise<void>;
}) {
  const openRising = useDialogOpenRisingEdge(open);
  const intentRef = useIntentRef(intent);
  const uncertain = intent.peekOutcome() === "uncertain";
  const scopedBound = uncertain ? intent.peekBoundMutation() : null;
  const resourceId = resolveDialogResourceId(
    companyId,
    subscriptionId,
    uncertain,
    scopedBound,
    "MODIFY_CONTRACTUAL_TERMS",
  );
  const { bound: pendingBound, canRetryBound } = companyDialogPendingBound(
    uncertain,
    intent,
    "MODIFY_CONTRACTUAL_TERMS",
    resourceId,
  );
  const formLocked = uncertain && canRetryBound;

  const baselineTermIdRef = useRef<string | null>(null);
  const currentTermsRef = useRef(currentTerms);
  useEffect(() => {
    currentTermsRef.current = currentTerms;
  }, [currentTerms]);
  const [termsConflict, setTermsConflict] = useState(false);
  const [state, setState] = useState(() =>
    currentTerms ? defaultContractRevisionFormFromTerm(currentTerms) : defaultContractRevisionForm(),
  );
  const [confirmedDigest, setConfirmedDigest] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const clearServerErrorOnEdit = useClearServerErrorOnEdit(errorMessage, onClearError);

  useEffect(() => {
    if (openRising && !intentRef.current.isIntentLocked()) {
      const terms = currentTermsRef.current;
      intentRef.current.releaseIntent();
      setState(terms ? defaultContractRevisionFormFromTerm(terms) : defaultContractRevisionForm());
      baselineTermIdRef.current = terms?.id ?? null;
      setTermsConflict(false);
      setConfirmedDigest(null);
      setFieldErrors({});
    }
  }, [openRising, intentRef]);

  useEffect(() => {
    if (!open || baselineTermIdRef.current == null || !currentTerms) {
      return;
    }
    if (currentTerms.id !== baselineTermIdRef.current) {
      setTermsConflict(true);
    }
  }, [open, currentTerms]);

  useEffect(() => {
    if (!open && !loading && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
      setConfirmedDigest(null);
      setFieldErrors({});
      setTermsConflict(false);
    }
  }, [open, loading, intentRef]);

  const updateState = (update: (prev: ContractRevisionFormState) => ContractRevisionFormState) => {
    clearServerErrorOnEdit();
    setState((prev) => {
      const next = update(prev);
      if (prev.confirmChanges && contractRevisionFormChanged(prev, next)) {
        setConfirmedDigest(null);
        return { ...next, confirmChanges: false };
      }
      return next;
    });
  };

  const changes = useMemo(() => {
    if (!currentTerms) {
      return [];
    }
    return describeContractRevisionChanges(
      {
        agreedAmount: currentTerms.agreedAmount,
        currency: currentTerms.currency,
        billingPeriod: currentTerms.billingPeriod,
        priceKind: currentTerms.priceKind,
        seatMin: currentTerms.seatMin,
        seatMax: currentTerms.seatMax,
        effectiveFrom: currentTerms.effectiveFrom,
        effectiveTo: currentTerms.effectiveTo,
        commercialReference: currentTerms.commercialReference,
      },
      state,
    );
  }, [currentTerms, state]);

  const handleSubmit = () => {
    if (uncertain) {
      if (canRetryBound && pendingBound && onRetryBound) {
        void onRetryBound(pendingBound);
      }
      return;
    }
    if (termsConflict) {
      setFieldErrors({ form: "Las condiciones vigentes cambiaron en el servidor. Revisá los datos antes de confirmar." });
      return;
    }
    const errors = validateContractRevisionForm(state, confirmedDigest);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    let adminRequestKey: string;
    try {
      adminRequestKey = intent.beginIntent({
        operation: "MODIFY_CONTRACTUAL_TERMS",
        resourceId,
        payload: contractRevisionIntentPayload(state),
      });
    } catch (error) {
      if (error instanceof CatalogMutationIntentLockedError) {
        setFieldErrors({ form: error.message });
        return;
      }
      throw error;
    }
    void onSubmit(contractRevisionPayloadFromForm(state, adminRequestKey));
  };

  return (
    <ResponsiveModal
      opened={open}
      onClose={loading ? () => undefined : onClose}
      title="Revisión contractual"
      footer={
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button
            onClick={handleSubmit}
            loading={loading}
            disabled={intent.peekOutcome() === "in_flight" || (uncertain && !canRetryBound)}
          >
            {uncertain ? "Reintentar solicitud" : "Confirmar revisión"}
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        <CommercialContextSummary companyId={companyId} subscriptionId={subscriptionId} />
        <PendingBoundResourceAlert bound={pendingBound} canRetryBound={canRetryBound} />
        {formLocked && pendingBound ? <BoundCommercialPayloadAlert bound={pendingBound} /> : null}
        {termsConflict ? (
          <Alert color="yellow" title="Condiciones actualizadas" data-testid="terms-conflict-alert">
            El servidor reportó condiciones vigentes distintas. Comprobá el resumen antes de confirmar.
          </Alert>
        ) : null}
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        {fieldErrors.form ? <Alert color="red">{fieldErrors.form}</Alert> : null}
        {changes.length > 0 ? (
          <Alert title="Cambios respecto de las condiciones actuales">
            <Stack gap={4}>
              {changes.map((line) => (
                <Text key={line} size="sm">
                  {line}
                </Text>
              ))}
            </Stack>
          </Alert>
        ) : currentTerms ? (
          <Alert color="yellow">No hay cambios respecto de las condiciones vigentes.</Alert>
        ) : (
          <Alert color="yellow">
            No hay condiciones contractuales de referencia en pantalla. Revisá el payload original antes de reintentar.
          </Alert>
        )}
        <FormGrid>
          <ContractTermsFields
            form={state}
            updateForm={updateState}
            fieldErrors={fieldErrors}
            disabled={loading || formLocked}
          />
          <Checkbox
            label="Confirmo la revisión contractual con las condiciones indicadas"
            checked={state.confirmChanges}
            disabled={loading || formLocked}
            onChange={(event) => {
              const checked = event.currentTarget.checked;
              setState((prev) => {
                const next = { ...prev, confirmChanges: checked };
                setConfirmedDigest(checked ? contractRevisionConfirmationDigest(next) : null);
                return next;
              });
            }}
            error={fieldErrors.confirmChanges}
          />
        </FormGrid>
      </Stack>
    </ResponsiveModal>
  );
}

function ContractTermsFields({
  form,
  updateForm,
  fieldErrors,
  disabled,
}: {
  form: ContractRevisionFormState;
  updateForm: (update: (prev: ContractRevisionFormState) => ContractRevisionFormState) => void;
  fieldErrors: Record<string, string>;
  disabled?: boolean;
}) {
  return (
    <>
      <TextInput
        label="Importe acordado"
        value={form.agreedAmount}
        disabled={disabled}
        onChange={(event) => {
          const value = event.currentTarget.value;
          updateForm((prev) => ({ ...prev, agreedAmount: value }));
        }}
        error={fieldErrors.agreedAmount}
        required
      />
      <TextInput
        label="Moneda"
        value={form.currency}
        disabled={disabled}
        onChange={(event) => {
          const value = event.currentTarget.value;
          updateForm((prev) => ({ ...prev, currency: value }));
        }}
        error={fieldErrors.currency}
        required
      />
      <Select
        label="Periodicidad"
        data={[
          { value: "MONTHLY", label: formatBillingPeriod("MONTHLY") },
          { value: "YEARLY", label: formatBillingPeriod("YEARLY") },
        ]}
        value={form.billingPeriod || null}
        onChange={(value) =>
          updateForm((prev) => ({ ...prev, billingPeriod: (value as ContractRevisionFormState["billingPeriod"]) ?? "" }))
        }
        error={fieldErrors.billingPeriod}
        required
        disabled={disabled}
      />
      <Select
        label="Tipo de precio"
        data={[
          { value: "REGULAR", label: formatPriceKind("REGULAR") },
          { value: "PROMOTIONAL", label: formatPriceKind("PROMOTIONAL") },
        ]}
        value={form.priceKind || null}
        onChange={(value) =>
          updateForm((prev) => ({ ...prev, priceKind: (value as ContractRevisionFormState["priceKind"]) ?? "" }))
        }
        disabled={disabled}
      />
      <NumberInput
        label="Capacidad mínima"
        value={form.seatMin}
        disabled={disabled}
        onChange={(value) => updateForm((prev) => ({ ...prev, seatMin: String(coerceMantineInteger(value)) }))}
        min={1}
        max={SQL_INT_MAX}
        error={fieldErrors.seatMin}
        required
      />
      <NumberInput
        label="Capacidad máxima"
        value={form.seatMax}
        disabled={disabled}
        onChange={(value) =>
          updateForm((prev) => ({
            ...prev,
            seatMax: value === "" || value == null ? "" : String(coerceMantineInteger(value)),
          }))
        }
        min={1}
        max={SQL_INT_MAX}
        error={fieldErrors.seatMax}
      />
      <TextInput
        label="Vigencia desde"
        type="datetime-local"
        value={form.effectiveFromLocal}
        disabled={disabled}
        onChange={(event) => {
          const value = event.currentTarget.value;
          updateForm((prev) => ({ ...prev, effectiveFromLocal: value }));
        }}
        error={fieldErrors.effectiveFromLocal}
        description={formatLocalDateTimeZoneHint(form.effectiveFromLocal) ?? undefined}
        required
      />
      <TextInput
        label="Vigencia hasta"
        type="datetime-local"
        value={form.effectiveToLocal}
        disabled={disabled}
        onChange={(event) => {
          const value = event.currentTarget.value;
          updateForm((prev) => ({ ...prev, effectiveToLocal: value }));
        }}
        error={fieldErrors.effectiveToLocal}
      />
      <Textarea
        label="Referencia comercial"
        value={form.commercialReference}
        disabled={disabled}
        onChange={(event) => {
          const value = event.currentTarget.value;
          updateForm((prev) => ({ ...prev, commercialReference: value }));
        }}
        minRows={2}
      />
    </>
  );
}

export function RegisterCommercialBenefitDialog({
  open,
  loading,
  errorMessage,
  onClearError,
  onClose,
  intent,
  companyId,
  subscriptionId,
  currentTerms,
  onSubmit,
  onRetryBound,
}: DialogBaseProps & {
  subscriptionId: string;
  currentTerms: BillingSubscriptionTerm | null;
  onSubmit: (payload: ReturnType<typeof commercialBenefitPayloadFromForm>) => void | Promise<void>;
}) {
  const openRising = useDialogOpenRisingEdge(open);
  const intentRef = useIntentRef(intent);
  const uncertain = intent.peekOutcome() === "uncertain";
  const scopedBound = uncertain ? intent.peekBoundMutation() : null;
  const resourceId = resolveDialogResourceId(
    companyId,
    subscriptionId,
    uncertain,
    scopedBound,
    "REGISTER_COMMERCIAL_BENEFIT",
  );
  const { bound: pendingBound, canRetryBound } = companyDialogPendingBound(
    uncertain,
    intent,
    "REGISTER_COMMERCIAL_BENEFIT",
    resourceId,
  );
  const formLocked = uncertain && canRetryBound;

  const baselineTermIdRef = useRef<string | null>(null);
  const currentTermsRef = useRef(currentTerms);
  useEffect(() => {
    currentTermsRef.current = currentTerms;
  }, [currentTerms]);
  const [termsConflict, setTermsConflict] = useState(false);
  const [state, setState] = useState(() =>
    currentTerms ? defaultCommercialBenefitFormFromTerms(currentTerms) : defaultCommercialBenefitForm(),
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const clearServerErrorOnEdit = useClearServerErrorOnEdit(errorMessage, onClearError);

  useEffect(() => {
    if (openRising && !intentRef.current.isIntentLocked()) {
      const terms = currentTermsRef.current;
      intentRef.current.releaseIntent();
      setState(terms ? defaultCommercialBenefitFormFromTerms(terms) : defaultCommercialBenefitForm());
      baselineTermIdRef.current = terms?.id ?? null;
      setTermsConflict(false);
      setFieldErrors({});
    }
  }, [openRising, intentRef]);

  useEffect(() => {
    if (!open || baselineTermIdRef.current == null || !currentTerms) {
      return;
    }
    if (currentTerms.id !== baselineTermIdRef.current) {
      setTermsConflict(true);
    }
  }, [open, currentTerms]);

  useEffect(() => {
    if (!open && !loading && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
      setFieldErrors({});
      setTermsConflict(false);
    }
  }, [open, loading, intentRef]);

  const updateState = (update: (prev: CommercialBenefitFormState) => CommercialBenefitFormState) => {
    clearServerErrorOnEdit();
    setState(update);
  };

  const handleSubmit = () => {
    if (uncertain) {
      if (canRetryBound && pendingBound && onRetryBound) {
        void onRetryBound(pendingBound);
      }
      return;
    }
    if (termsConflict) {
      setFieldErrors({ form: "Las condiciones vigentes cambiaron en el servidor. Revisá los datos antes de registrar." });
      return;
    }
    const errors = validateCommercialBenefitForm(state);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    let adminRequestKey: string;
    try {
      adminRequestKey = intent.beginIntent({
        operation: "REGISTER_COMMERCIAL_BENEFIT",
        resourceId,
        payload: commercialBenefitIntentPayload(state),
      });
    } catch (error) {
      if (error instanceof CatalogMutationIntentLockedError) {
        setFieldErrors({ form: error.message });
        return;
      }
      throw error;
    }
    void onSubmit(commercialBenefitPayloadFromForm(state, adminRequestKey));
  };

  return (
    <ResponsiveModal
      opened={open}
      onClose={loading ? () => undefined : onClose}
      title="Registrar beneficio comercial"
      footer={
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button
            onClick={handleSubmit}
            loading={loading}
            disabled={intent.peekOutcome() === "in_flight" || (uncertain && !canRetryBound)}
          >
            {uncertain ? "Reintentar solicitud" : "Registrar beneficio"}
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        <CommercialContextSummary companyId={companyId} subscriptionId={subscriptionId} />
        <PendingBoundResourceAlert bound={pendingBound} canRetryBound={canRetryBound} />
        {formLocked && pendingBound ? <BoundCommercialPayloadAlert bound={pendingBound} /> : null}
        {termsConflict ? (
          <Alert color="yellow" title="Condiciones actualizadas">
            Las condiciones contractuales vigentes cambiaron. Revisá importes y capacidad antes de continuar.
          </Alert>
        ) : null}
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        {fieldErrors.form ? <Alert color="red">{fieldErrors.form}</Alert> : null}
        <fieldset disabled={formLocked} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <FormGrid>
          <Select
            label="Tipo de beneficio"
            data={COMMERCIAL_BENEFIT_KINDS.map((kind) => ({
              value: kind,
              label: formatBenefitKind(kind),
            }))}
            value={state.benefitKind || null}
            onChange={(value) => {
              const kind = (value as CommercialBenefitKind) ?? "";
              updateState((prev) => ({
                ...prev,
                benefitKind: kind,
                discountPercent: kind === "PERCENT_DISCOUNT" ? prev.discountPercent : "",
                discountAmount: kind === "FIXED_AMOUNT_DISCOUNT" ? prev.discountAmount : "",
              }));
            }}
            error={fieldErrors.benefitKind}
            required
          />
          <TextInput
            label="Importe base (opcional)"
            value={state.baseAmount}
            onChange={(event) => {
              const value = event.currentTarget.value;
              updateState((prev) => ({ ...prev, baseAmount: value }));
            }}
            error={fieldErrors.baseAmount}
          />
          <TextInput
            label="Descuento %"
            value={state.discountPercent}
            onChange={(event) => {
              const value = event.currentTarget.value;
              updateState((prev) => ({ ...prev, discountPercent: value }));
            }}
            error={fieldErrors.discountPercent}
            disabled={state.benefitKind !== "PERCENT_DISCOUNT"}
          />
          <TextInput
            label="Descuento fijo"
            value={state.discountAmount}
            onChange={(event) => {
              const value = event.currentTarget.value;
              updateState((prev) => ({ ...prev, discountAmount: value }));
            }}
            error={fieldErrors.discountAmount}
            disabled={state.benefitKind !== "FIXED_AMOUNT_DISCOUNT"}
          />
          <TextInput
            label="Importe final acordado"
            value={state.finalAgreedAmount}
            onChange={(event) => {
              const value = event.currentTarget.value;
              updateState((prev) => ({ ...prev, finalAgreedAmount: value }));
            }}
            error={fieldErrors.finalAgreedAmount}
            required
          />
          <TextInput
            label="Moneda"
            value={state.currency}
            onChange={(event) => {
              const value = event.currentTarget.value;
              updateState((prev) => ({ ...prev, currency: value }));
            }}
            error={fieldErrors.currency}
            required
          />
          <Select
            label="Periodicidad"
            data={[
              { value: "MONTHLY", label: formatBillingPeriod("MONTHLY") },
              { value: "YEARLY", label: formatBillingPeriod("YEARLY") },
            ]}
            value={state.billingPeriod || null}
            onChange={(value) =>
              updateState((prev) => ({
                ...prev,
                billingPeriod: (value as CommercialBenefitFormState["billingPeriod"]) ?? "",
              }))
            }
            error={fieldErrors.billingPeriod}
            required
          />
          <NumberInput
            label="Capacidad mínima"
            value={state.seatMin}
            onChange={(value) => updateState((prev) => ({ ...prev, seatMin: String(coerceMantineInteger(value)) }))}
            min={1}
            max={SQL_INT_MAX}
            error={fieldErrors.seatMin}
            required
          />
          <NumberInput
            label="Capacidad máxima"
            value={state.seatMax}
            onChange={(value) =>
              updateState((prev) => ({
                ...prev,
                seatMax: value === "" || value == null ? "" : String(coerceMantineInteger(value)),
              }))
            }
            min={1}
            max={SQL_INT_MAX}
            error={fieldErrors.seatMax}
          />
          <TextInput
            label="Vigencia desde"
            type="datetime-local"
            value={state.effectiveFromLocal}
            onChange={(event) => {
              const value = event.currentTarget.value;
              updateState((prev) => ({ ...prev, effectiveFromLocal: value }));
            }}
            error={fieldErrors.effectiveFromLocal}
            description={formatLocalDateTimeZoneHint(state.effectiveFromLocal) ?? undefined}
            required
          />
          <TextInput
            label="Vigencia hasta"
            type="datetime-local"
            value={state.effectiveToLocal}
            onChange={(event) => {
              const value = event.currentTarget.value;
              updateState((prev) => ({ ...prev, effectiveToLocal: value }));
            }}
            error={fieldErrors.effectiveToLocal}
          />
          <Textarea
            label="Motivo"
            value={state.reason}
            onChange={(event) => {
              const value = event.currentTarget.value;
              updateState((prev) => ({ ...prev, reason: value }));
            }}
            error={fieldErrors.reason}
            minRows={2}
            required
          />
        </FormGrid>
        </fieldset>
      </Stack>
    </ResponsiveModal>
  );
}