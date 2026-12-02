/* eslint-disable react-hooks/set-state-in-effect -- Modal open/close sync must reset or preserve form state explicitly. */
import {
  Alert,
  Button,
  Checkbox,
  Group,
  NumberInput,
  Select,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormGrid, ResponsiveModal } from "../../../design-system";
import {
  BILLING_PERIODS,
  BILLING_PLAN_KINDS,
  BILLING_PRICE_KINDS,
  type BillingPlanCatalogEntry,
  type BillingPlanTierWithPrices,
} from "../../../types/billing-commercial-catalog";
import {
  SQL_INT_MAX,
  buildCreatePlanMarketingPayload,
  buildUpdateBillingPlanPatch,
  buildUpdateBillingTierPatch,
  coerceMantineInteger,
  describePlanCommercialChanges,
  describeTierCapacityChanges,
  editPlanRequiresCommercialConfirmation,
  editTierRequiresCapacityConfirmation,
  formatLocalDateTimeZoneHint,
  marketingFeaturesToMultiline,
  publishPriceApiPayloadFromForm,
  toLocalCommercialDateTimeNow,
  validateCreatePlanForm,
  validateCreateTierForm,
  validateEditPlanForm,
  validateEditTierForm,
  validatePublishPriceForm,
  type CreatePlanFormState,
  type EditPlanFormState,
  type PublishPriceFormState,
  type TierFormState,
  type UpdateBillingPlanPatch,
  type UpdateBillingTierPatch,
} from "./commercial-catalog-form";
import {
  formatBillingPeriod,
  formatPlanKind,
  formatPriceKind,
} from "./commercial-catalog-labels";
import {
  CatalogMutationIntentLockedError,
  type BillingCatalogAdminOperation,
  type CatalogBoundMutation,
} from "../../../utils/billing-commercial-admin-request-key";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";
import {
  CREATE_PLAN_BOUND_RESOURCE_ID,
  catalogBoundMatchesResource,
  describeCatalogBoundResource,
} from "./catalog-bound-mutation";

type DialogBaseProps = {
  loading?: boolean;
  errorMessage?: string | null;
  onClearError?: () => void;
  onClose: () => void;
  intent: CatalogMutationIntentHandle;
  onRetryBound?: (bound: CatalogBoundMutation) => void | Promise<void>;
};

function useIntentRef(intent: CatalogMutationIntentHandle) {
  const ref = useRef(intent);
  useEffect(() => {
    ref.current = intent;
  });
  return ref;
}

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

function catalogDialogPendingBound(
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
        {describeCatalogBoundResource(bound)}
      </Text>
      . Abrí ese formulario para reintentar con la misma clave.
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

const CREATE_PLAN_DEFAULT: CreatePlanFormState = {
  planCode: "",
  displayName: "",
  description: "",
  marketingBadge: "",
  marketingDrive: "",
  marketingDescription: "",
  marketingFeaturesMultiline: "",
  planKind: "STANDARD",
  sortOrder: 0,
  isActive: true,
};

export function CreateBillingPlanDialog({
  open,
  loading,
  errorMessage,
  onClearError,
  onClose,
  onSubmit,
  intent,
  onRetryBound,
}: DialogBaseProps & {
  open: boolean;
  onSubmit: (payload: CreatePlanFormState & { adminRequestKey: string }) => void | Promise<void>;
}) {
  const openRising = useDialogOpenRisingEdge(open);
  const intentRef = useIntentRef(intent);
  const uncertain = intent.peekOutcome() === "uncertain";
  const { bound: pendingBound, canRetryBound } = catalogDialogPendingBound(
    uncertain,
    intent,
    "CREATE_PLAN",
    CREATE_PLAN_BOUND_RESOURCE_ID,
  );
  const [state, setState] = useState<CreatePlanFormState>(CREATE_PLAN_DEFAULT);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const clearServerErrorOnEdit = useClearServerErrorOnEdit(errorMessage, onClearError);

  useEffect(() => {
    if (openRising && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
      setState(CREATE_PLAN_DEFAULT);
      setFieldErrors({});
    }
  }, [openRising, intentRef]);

  useEffect(() => {
    if (!open && !loading && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
      setState(CREATE_PLAN_DEFAULT);
      setFieldErrors({});
    }
  }, [open, loading, intentRef]);

  const updateState = (update: (prev: CreatePlanFormState) => CreatePlanFormState) => {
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
    const errors = validateCreatePlanForm(state);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    const marketing = buildCreatePlanMarketingPayload(state);
    const payload = {
      planCode: state.planCode.trim(),
      displayName: state.displayName.trim(),
      description: state.description.trim() || null,
      ...marketing,
      planKind: state.planKind,
      sortOrder: state.sortOrder,
      isActive: state.isActive,
    };
    let adminRequestKey: string;
    try {
      adminRequestKey = intent.beginIntent({
        operation: "CREATE_PLAN",
        resourceId: CREATE_PLAN_BOUND_RESOURCE_ID,
        payload,
      });
    } catch (error) {
      if (error instanceof CatalogMutationIntentLockedError) {
        setFieldErrors({ form: error.message });
        return;
      }
      throw error;
    }
    void onSubmit({
      ...state,
      description: state.description.trim(),
      adminRequestKey,
    });
  };

  return (
    <ResponsiveModal
      opened={open}
      title="Crear plan comercial"
      onClose={loading ? () => undefined : onClose}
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
            {uncertain ? "Reintentar solicitud" : "Crear plan"}
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        <PendingBoundResourceAlert bound={pendingBound} canRetryBound={canRetryBound} />
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        {fieldErrors.form ? <Alert color="red">{fieldErrors.form}</Alert> : null}
        <TextInput
          label="Código"
          description="Identificador estable sin espacios."
          value={state.planCode}
          disabled={loading}
          error={fieldErrors.planCode}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, planCode: value }));
          }}
        />
        <TextInput
          label="Nombre"
          value={state.displayName}
          disabled={loading}
          error={fieldErrors.displayName}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, displayName: value }));
          }}
        />
        <Textarea
          label="Descripción"
          description="Notas internas del catálogo comercial."
          value={state.description}
          disabled={loading}
          error={fieldErrors.description}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, description: value }));
          }}
        />
        <TextInput
          label="Etiqueta comercial (landing)"
          value={state.marketingBadge}
          disabled={loading}
          error={fieldErrors.marketingBadge}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, marketingBadge: value }));
          }}
        />
        <TextInput
          label="Drive comercial (landing)"
          value={state.marketingDrive}
          disabled={loading}
          error={fieldErrors.marketingDrive}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, marketingDrive: value }));
          }}
        />
        <Textarea
          label="Descripción comercial (landing)"
          value={state.marketingDescription}
          disabled={loading}
          error={fieldErrors.marketingDescription}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, marketingDescription: value }));
          }}
        />
        <Textarea
          label="Incluye (landing)"
          description="Un ítem por línea. Se muestra como lista en la landing pública."
          value={state.marketingFeaturesMultiline}
          disabled={loading}
          error={fieldErrors.marketingFeaturesMultiline}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, marketingFeaturesMultiline: value }));
          }}
        />
        <Select
          label="Tipo"
          value={state.planKind}
          disabled={loading}
          data={BILLING_PLAN_KINDS.map((kind) => ({ value: kind, label: formatPlanKind(kind) }))}
          onChange={(value) =>
            updateState((prev) => ({
              ...prev,
              planKind: value === "CUSTOM" ? "CUSTOM" : "STANDARD",
            }))
          }
        />
        <NumberInput
          label="Orden"
          value={state.sortOrder}
          min={0}
          max={SQL_INT_MAX}
          disabled={loading}
          error={fieldErrors.sortOrder}
          onChange={(value) => {
            const next = coerceMantineInteger(value);
            updateState((prev) => ({
              ...prev,
              sortOrder: next === null ? (undefined as unknown as typeof prev.sortOrder) : next,
            }));
          }}
        />
        <Switch
          label="Plan activo"
          checked={state.isActive}
          disabled={loading}
          onChange={(event) => {
            const checked = event.currentTarget.checked;
            updateState((prev) => ({ ...prev, isActive: checked }));
          }}
        />
      </Stack>
    </ResponsiveModal>
  );
}

export function EditBillingPlanDialog({
  open,
  plan,
  loading,
  errorMessage,
  onClearError,
  onClose,
  onSubmit,
  intent,
  onRetryBound,
}: DialogBaseProps & {
  open: boolean;
  plan: BillingPlanCatalogEntry | null;
  onSubmit: (payload: UpdateBillingPlanPatch & { adminRequestKey: string }) => void | Promise<void>;
}) {
  const openRising = useDialogOpenRisingEdge(open);
  const intentRef = useIntentRef(intent);
  const uncertain = intent.peekOutcome() === "uncertain";
  const planResourceId = plan?.id ?? "";
  const { bound: pendingBound, canRetryBound } = catalogDialogPendingBound(
    uncertain,
    intent,
    "UPDATE_PLAN",
    planResourceId,
  );
  const boundPlanId = useRef<string | null>(null);
  const clearServerErrorOnEdit = useClearServerErrorOnEdit(errorMessage, onClearError);
  const initial = useMemo<EditPlanFormState | null>(() => {
    if (!plan) return null;
    return {
      displayName: plan.displayName,
      description: plan.description ?? "",
      marketingBadge: plan.marketingBadge ?? "",
      marketingDrive: plan.marketingDrive ?? "",
      marketingDescription: plan.marketingDescription ?? "",
      marketingFeaturesMultiline: marketingFeaturesToMultiline(plan.marketingFeatures ?? []),
      sortOrder: plan.sortOrder,
      isActive: plan.isActive,
      isPublicForNewSubscription: plan.isPublicForNewSubscription,
    };
  }, [plan]);

  const [state, setState] = useState<EditPlanFormState | null>(initial);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [confirmStep, setConfirmStep] = useState(false);
  const [confirmSnapshot, setConfirmSnapshot] = useState<EditPlanFormState | null>(null);

  useEffect(() => {
    const planId = plan?.id ?? null;
    const entityChanged = planId !== boundPlanId.current;
    if (open && initial && (openRising || entityChanged) && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
      setState(initial);
      setFieldErrors({});
      setConfirmStep(false);
      setConfirmSnapshot(null);
    }
    boundPlanId.current = planId;
  }, [open, openRising, initial, plan?.id, intentRef]);

  useEffect(() => {
    if (!open && !loading && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
    }
  }, [open, loading, intentRef]);

  useEffect(() => {
    if (!confirmStep || !confirmSnapshot || !state) {
      return;
    }
    const unchanged =
      confirmSnapshot.displayName === state.displayName &&
      confirmSnapshot.description === state.description &&
      confirmSnapshot.marketingBadge === state.marketingBadge &&
      confirmSnapshot.marketingDrive === state.marketingDrive &&
      confirmSnapshot.marketingDescription === state.marketingDescription &&
      confirmSnapshot.marketingFeaturesMultiline === state.marketingFeaturesMultiline &&
      confirmSnapshot.sortOrder === state.sortOrder &&
      confirmSnapshot.isActive === state.isActive &&
      confirmSnapshot.isPublicForNewSubscription === state.isPublicForNewSubscription;
    if (!unchanged) {
      setConfirmStep(false);
      setConfirmSnapshot(null);
    }
  }, [confirmStep, confirmSnapshot, state]);

  const updateState = (update: (prev: EditPlanFormState) => EditPlanFormState) => {
    clearServerErrorOnEdit();
    setState((prev) => (prev ? update(prev) : prev));
  };

  if (!plan || !state || !initial) {
    return null;
  }

  const needsConfirmation = editPlanRequiresCommercialConfirmation(initial, state);
  const commercialChanges = describePlanCommercialChanges(initial, state);

  const handlePrimary = () => {
    if (uncertain) {
      if (canRetryBound && pendingBound && onRetryBound) {
        void onRetryBound(pendingBound);
      }
      return;
    }
    const errors = validateEditPlanForm(state);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    const { patch, hasChanges } = buildUpdateBillingPlanPatch(initial, state);
    if (!hasChanges) {
      setFieldErrors({ form: "No hay cambios para guardar." });
      return;
    }
    if (needsConfirmation && !confirmStep) {
      setConfirmSnapshot({ ...state });
      setConfirmStep(true);
      return;
    }
    let adminRequestKey: string;
    try {
      adminRequestKey = intent.beginIntent({
        operation: "UPDATE_PLAN",
        resourceId: plan.id,
        payload: patch,
      });
    } catch (error) {
      if (error instanceof CatalogMutationIntentLockedError) {
        setFieldErrors({ form: error.message });
        return;
      }
      throw error;
    }
    void onSubmit({
      ...patch,
      adminRequestKey,
    });
  };

  return (
    <ResponsiveModal
      opened={open}
      title={`Editar plan — ${plan.displayName}`}
      onClose={loading ? () => undefined : onClose}
      footer={
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button
            onClick={handlePrimary}
            loading={loading}
            disabled={intent.peekOutcome() === "in_flight" || (uncertain && !canRetryBound)}
          >
            {uncertain ? "Reintentar solicitud" : confirmStep ? "Confirmar cambios" : "Guardar"}
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        <PendingBoundResourceAlert bound={pendingBound} canRetryBound={canRetryBound} />
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        {fieldErrors.form ? <Alert color="red">{fieldErrors.form}</Alert> : null}
        {confirmStep ? (
          <Alert color="yellow" title="Confirmar disponibilidad comercial">
            Vas a modificar el estado del plan o su disponibilidad para nuevas contrataciones. Los contratos
            vigentes no se alteran.
            <Stack gap={4} mt="sm">
              {commercialChanges.map((change) => (
                <Text key={change.field} size="sm">
                  {change.label}: {change.before} → {change.after}
                </Text>
              ))}
            </Stack>
          </Alert>
        ) : null}
        <TextInput
          label="Nombre"
          value={state.displayName}
          disabled={loading}
          error={fieldErrors.displayName}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, displayName: value }));
          }}
        />
        <Textarea
          label="Descripción"
          description="Notas internas del catálogo comercial."
          value={state.description}
          disabled={loading}
          error={fieldErrors.description}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, description: value }));
          }}
        />
        <TextInput
          label="Etiqueta comercial (landing)"
          value={state.marketingBadge}
          disabled={loading}
          error={fieldErrors.marketingBadge}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, marketingBadge: value }));
          }}
        />
        <TextInput
          label="Drive comercial (landing)"
          value={state.marketingDrive}
          disabled={loading}
          error={fieldErrors.marketingDrive}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, marketingDrive: value }));
          }}
        />
        <Textarea
          label="Descripción comercial (landing)"
          value={state.marketingDescription}
          disabled={loading}
          error={fieldErrors.marketingDescription}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, marketingDescription: value }));
          }}
        />
        <Textarea
          label="Incluye (landing)"
          description="Un ítem por línea. Se muestra como lista en la landing pública."
          value={state.marketingFeaturesMultiline}
          disabled={loading}
          error={fieldErrors.marketingFeaturesMultiline}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, marketingFeaturesMultiline: value }));
          }}
        />
        <NumberInput
          label="Orden"
          value={state.sortOrder}
          min={0}
          max={SQL_INT_MAX}
          disabled={loading}
          error={fieldErrors.sortOrder}
          onChange={(value) => {
            const next = coerceMantineInteger(value);
            updateState((prev) => ({
              ...prev,
              sortOrder: next === null ? (undefined as unknown as typeof prev.sortOrder) : next,
            }));
          }}
        />
        <Switch
          label="Plan activo"
          checked={state.isActive}
          disabled={loading}
          onChange={(event) => {
            const checked = event.currentTarget.checked;
            updateState((prev) => ({ ...prev, isActive: checked }));
          }}
        />
        <Switch
          label="Disponible para nuevas contrataciones"
          checked={state.isPublicForNewSubscription}
          disabled={loading}
          onChange={(event) => {
            const checked = event.currentTarget.checked;
            updateState((prev) => ({ ...prev, isPublicForNewSubscription: checked }));
          }}
        />
      </Stack>
    </ResponsiveModal>
  );
}

function tierFormFromRow(tier: BillingPlanTierWithPrices): TierFormState {
  return {
    tierCode: tier.tierCode,
    displayName: tier.displayName,
    seatMin: tier.seatMin,
    seatMax: tier.seatMax,
    unlimitedSeatMax: tier.seatMax === null,
    sortOrder: tier.sortOrder,
    isActive: tier.isActive,
  };
}

const CREATE_TIER_DEFAULT: TierFormState = {
  tierCode: "",
  displayName: "",
  seatMin: 1,
  seatMax: 10,
  unlimitedSeatMax: false,
  sortOrder: 0,
  isActive: true,
};

export function CreateBillingTierDialog({
  open,
  plan,
  loading,
  errorMessage,
  onClearError,
  onClose,
  onSubmit,
  intent,
  onRetryBound,
}: DialogBaseProps & {
  open: boolean;
  plan: BillingPlanCatalogEntry | null;
  onSubmit: (payload: Omit<TierFormState, "unlimitedSeatMax"> & { adminRequestKey: string }) => void | Promise<void>;
}) {
  const openRising = useDialogOpenRisingEdge(open);
  const intentRef = useIntentRef(intent);
  const uncertain = intent.peekOutcome() === "uncertain";
  const tierPlanResourceId = plan?.id ?? "new-tier";
  const { bound: pendingBound, canRetryBound } = catalogDialogPendingBound(
    uncertain,
    intent,
    "CREATE_TIER",
    tierPlanResourceId,
  );
  const clearServerErrorOnEdit = useClearServerErrorOnEdit(errorMessage, onClearError);
  const [state, setState] = useState<TierFormState>(CREATE_TIER_DEFAULT);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (openRising && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
      setState(CREATE_TIER_DEFAULT);
      setFieldErrors({});
    }
  }, [openRising, intentRef]);

  useEffect(() => {
    if (!open && !loading && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
      setState(CREATE_TIER_DEFAULT);
      setFieldErrors({});
    }
  }, [open, loading, intentRef]);

  const updateState = (update: (prev: TierFormState) => TierFormState) => {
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
    const errors = validateCreateTierForm(state);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    const { unlimitedSeatMax, seatMax, tierCode, displayName, seatMin, sortOrder, isActive } = state;
    const payload = {
      tierCode: tierCode.trim(),
      displayName: displayName.trim(),
      seatMin,
      seatMax: unlimitedSeatMax ? null : seatMax,
      sortOrder,
      isActive,
    };
    let adminRequestKey: string;
    try {
      adminRequestKey = intent.beginIntent({
        operation: "CREATE_TIER",
        resourceId: plan?.id ?? "new-tier",
        payload,
      });
    } catch (error) {
      if (error instanceof CatalogMutationIntentLockedError) {
        setFieldErrors({ form: error.message });
        return;
      }
      throw error;
    }
    void onSubmit({
      tierCode: payload.tierCode,
      displayName: payload.displayName,
      seatMin: payload.seatMin,
      seatMax: payload.seatMax,
      sortOrder: payload.sortOrder,
      isActive: payload.isActive,
      adminRequestKey,
    });
  };

  return (
    <ResponsiveModal
      opened={open}
      title={plan ? `Nuevo escalón — ${plan.displayName}` : "Nuevo escalón"}
      onClose={loading ? () => undefined : onClose}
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
            {uncertain ? "Reintentar solicitud" : "Crear escalón"}
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        <PendingBoundResourceAlert bound={pendingBound} canRetryBound={canRetryBound} />
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        {fieldErrors.form ? <Alert color="red">{fieldErrors.form}</Alert> : null}
        <TextInput
          label="Código"
          value={state.tierCode}
          disabled={loading}
          error={fieldErrors.tierCode}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, tierCode: value }));
          }}
        />
        <TextInput
          label="Nombre"
          value={state.displayName}
          disabled={loading}
          error={fieldErrors.displayName}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, displayName: value }));
          }}
        />
        <FormGrid>
          <NumberInput
            label="Capacidad mínima"
            value={state.seatMin}
            min={1}
            max={SQL_INT_MAX}
            disabled={loading}
            error={fieldErrors.seatMin}
            onChange={(value) => {
              const next = coerceMantineInteger(value);
              updateState((prev) => ({
                ...prev,
                seatMin: next === null ? (undefined as unknown as typeof prev.seatMin) : next,
              }));
            }}
          />
          <NumberInput
            label="Capacidad máxima"
            value={state.unlimitedSeatMax ? "" : (state.seatMax ?? "")}
            min={state.seatMin}
            max={SQL_INT_MAX}
            disabled={loading || state.unlimitedSeatMax}
            error={fieldErrors.seatMax}
            onChange={(value) => {
              if (value === "" || value === null) {
                updateState((prev) => ({ ...prev, seatMax: null }));
                return;
              }
              const next = coerceMantineInteger(value);
              if (next !== null) {
                updateState((prev) => ({ ...prev, seatMax: next }));
              }
            }}
          />
        </FormGrid>
        <Checkbox
          label="Capacidad máxima ilimitada"
          checked={state.unlimitedSeatMax}
          disabled={loading}
          onChange={(event) => {
            const checked = event.currentTarget.checked;
            updateState((prev) => ({
              ...prev,
              unlimitedSeatMax: checked,
              seatMax: checked ? null : prev.seatMax ?? prev.seatMin,
            }));
          }}
        />
        <NumberInput
          label="Orden"
          value={state.sortOrder}
          min={0}
          max={SQL_INT_MAX}
          disabled={loading}
          error={fieldErrors.sortOrder}
          onChange={(value) => {
            const next = coerceMantineInteger(value);
            updateState((prev) => ({
              ...prev,
              sortOrder: next === null ? (undefined as unknown as typeof prev.sortOrder) : next,
            }));
          }}
        />
        <Switch
          label="Escalón activo"
          checked={state.isActive}
          disabled={loading}
          onChange={(event) => {
            const checked = event.currentTarget.checked;
            updateState((prev) => ({ ...prev, isActive: checked }));
          }}
        />
      </Stack>
    </ResponsiveModal>
  );
}

export function EditBillingTierDialog({
  open,
  tier,
  loading,
  errorMessage,
  onClearError,
  onClose,
  onSubmit,
  intent,
  onRetryBound,
}: DialogBaseProps & {
  open: boolean;
  tier: BillingPlanTierWithPrices | null;
  onSubmit: (payload: UpdateBillingTierPatch & { adminRequestKey: string }) => void | Promise<void>;
}) {
  const openRising = useDialogOpenRisingEdge(open);
  const intentRef = useIntentRef(intent);
  const uncertain = intent.peekOutcome() === "uncertain";
  const tierResourceId = tier?.id ?? "";
  const { bound: pendingBound, canRetryBound } = catalogDialogPendingBound(
    uncertain,
    intent,
    "UPDATE_TIER",
    tierResourceId,
  );
  const boundTierId = useRef<string | null>(null);
  const clearServerErrorOnEdit = useClearServerErrorOnEdit(errorMessage, onClearError);
  const initial = useMemo(() => (tier ? tierFormFromRow(tier) : null), [tier]);
  const [state, setState] = useState<TierFormState | null>(initial);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [confirmStep, setConfirmStep] = useState(false);
  const [confirmSnapshot, setConfirmSnapshot] = useState<TierFormState | null>(null);

  useEffect(() => {
    const tierId = tier?.id ?? null;
    const entityChanged = tierId !== boundTierId.current;
    if (open && initial && (openRising || entityChanged) && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
      setState(initial);
      setFieldErrors({});
      setConfirmStep(false);
      setConfirmSnapshot(null);
    }
    boundTierId.current = tierId;
  }, [open, openRising, initial, tier?.id, intentRef]);

  useEffect(() => {
    if (!open && !loading && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
    }
  }, [open, loading, intentRef]);

  useEffect(() => {
    if (!confirmStep || !confirmSnapshot || !state) {
      return;
    }
    const initialMax = confirmSnapshot.unlimitedSeatMax ? null : confirmSnapshot.seatMax;
    const nextMax = state.unlimitedSeatMax ? null : state.seatMax;
    const unchanged =
      confirmSnapshot.displayName === state.displayName &&
      confirmSnapshot.seatMin === state.seatMin &&
      initialMax === nextMax &&
      confirmSnapshot.unlimitedSeatMax === state.unlimitedSeatMax &&
      confirmSnapshot.sortOrder === state.sortOrder &&
      confirmSnapshot.isActive === state.isActive;
    if (!unchanged) {
      setConfirmStep(false);
      setConfirmSnapshot(null);
    }
  }, [confirmStep, confirmSnapshot, state]);

  const updateState = (update: (prev: TierFormState) => TierFormState) => {
    clearServerErrorOnEdit();
    setState((prev) => (prev ? update(prev) : prev));
  };

  if (!tier || !state || !initial) {
    return null;
  }

  const needsConfirmation = editTierRequiresCapacityConfirmation(initial, state);
  const capacityChanges = describeTierCapacityChanges(initial, state);

  const handlePrimary = () => {
    if (uncertain) {
      if (canRetryBound && pendingBound && onRetryBound) {
        void onRetryBound(pendingBound);
      }
      return;
    }
    const errors = validateEditTierForm(state);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    const { patch, hasChanges } = buildUpdateBillingTierPatch(initial, state);
    if (!hasChanges) {
      setFieldErrors({ form: "No hay cambios para guardar." });
      return;
    }
    if (needsConfirmation && !confirmStep) {
      setConfirmSnapshot({ ...state });
      setConfirmStep(true);
      return;
    }
    let adminRequestKey: string;
    try {
      adminRequestKey = intent.beginIntent({
        operation: "UPDATE_TIER",
        resourceId: tier.id,
        payload: patch,
      });
    } catch (error) {
      if (error instanceof CatalogMutationIntentLockedError) {
        setFieldErrors({ form: error.message });
        return;
      }
      throw error;
    }
    void onSubmit({
      ...patch,
      adminRequestKey,
    });
  };

  return (
    <ResponsiveModal
      opened={open}
      title={`Editar escalón — ${tier.displayName}`}
      onClose={loading ? () => undefined : onClose}
      footer={
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button
            onClick={handlePrimary}
            loading={loading}
            disabled={intent.peekOutcome() === "in_flight" || (uncertain && !canRetryBound)}
          >
            {uncertain ? "Reintentar solicitud" : confirmStep ? "Confirmar cambios" : "Guardar"}
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        <PendingBoundResourceAlert bound={pendingBound} canRetryBound={canRetryBound} />
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        {fieldErrors.form ? <Alert color="red">{fieldErrors.form}</Alert> : null}
        {confirmStep ? (
          <Alert color="yellow" title="Confirmar capacidades">
            Vas a modificar los límites de asientos o el estado del escalón. No afecta condiciones ya acordadas
            en contratos existentes.
            <Stack gap={4} mt="sm">
              {capacityChanges.map((change) => (
                <Text key={change.field} size="sm">
                  {change.label}: {change.before} → {change.after}
                </Text>
              ))}
            </Stack>
          </Alert>
        ) : null}
        <Text size="sm" c="dimmed">
          Código: {tier.tierCode}
        </Text>
        <TextInput
          label="Nombre"
          value={state.displayName}
          disabled={loading}
          error={fieldErrors.displayName}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, displayName: value }));
          }}
        />
        <FormGrid>
          <NumberInput
            label="Capacidad mínima"
            value={state.seatMin}
            min={1}
            max={SQL_INT_MAX}
            disabled={loading}
            error={fieldErrors.seatMin}
            onChange={(value) => {
              const next = coerceMantineInteger(value);
              updateState((prev) => ({
                ...prev,
                seatMin: next === null ? (undefined as unknown as typeof prev.seatMin) : next,
              }));
            }}
          />
          <NumberInput
            label="Capacidad máxima"
            value={state.unlimitedSeatMax ? "" : (state.seatMax ?? "")}
            min={state.seatMin}
            max={SQL_INT_MAX}
            disabled={loading || state.unlimitedSeatMax}
            error={fieldErrors.seatMax}
            onChange={(value) => {
              if (value === "" || value === null) {
                updateState((prev) => ({ ...prev, seatMax: null }));
                return;
              }
              const next = coerceMantineInteger(value);
              if (next !== null) {
                updateState((prev) => ({ ...prev, seatMax: next }));
              }
            }}
          />
        </FormGrid>
        <Checkbox
          label="Capacidad máxima ilimitada"
          checked={state.unlimitedSeatMax}
          disabled={loading}
          onChange={(event) => {
            const checked = event.currentTarget.checked;
            updateState((prev) => ({
              ...prev,
              unlimitedSeatMax: checked,
              seatMax: checked ? null : prev.seatMax ?? prev.seatMin,
            }));
          }}
        />
        <NumberInput
          label="Orden"
          value={state.sortOrder}
          min={0}
          max={SQL_INT_MAX}
          disabled={loading}
          error={fieldErrors.sortOrder}
          onChange={(value) => {
            const next = coerceMantineInteger(value);
            updateState((prev) => ({
              ...prev,
              sortOrder: next === null ? (undefined as unknown as typeof prev.sortOrder) : next,
            }));
          }}
        />
        <Switch
          label="Escalón activo"
          checked={state.isActive}
          disabled={loading}
          onChange={(event) => {
            const checked = event.currentTarget.checked;
            updateState((prev) => ({ ...prev, isActive: checked }));
          }}
        />
      </Stack>
    </ResponsiveModal>
  );
}

const PUBLISH_PRICE_DEFAULT: PublishPriceFormState = {
  amount: "",
  currency: "USD",
  billingPeriod: "MONTHLY",
  priceKind: "REGULAR",
  effectiveFromLocal: "",
  effectiveToLocal: "",
};

export function PublishBillingPriceDialog({
  open,
  tier,
  loading,
  errorMessage,
  onClearError,
  onClose,
  onSubmit,
  intent,
  onRetryBound,
}: DialogBaseProps & {
  open: boolean;
  tier: BillingPlanTierWithPrices | null;
  onSubmit: (
    payload: ReturnType<typeof publishPriceApiPayloadFromForm> & { adminRequestKey: string },
  ) => void | Promise<void>;
}) {
  const openRising = useDialogOpenRisingEdge(open);
  const intentRef = useIntentRef(intent);
  const uncertain = intent.peekOutcome() === "uncertain";
  const priceTierResourceId = tier?.id ?? "publish-price";
  const { bound: pendingBound, canRetryBound } = catalogDialogPendingBound(
    uncertain,
    intent,
    "PUBLISH_PRICE",
    priceTierResourceId,
  );
  const clearServerErrorOnEdit = useClearServerErrorOnEdit(errorMessage, onClearError);
  const [state, setState] = useState<PublishPriceFormState>(PUBLISH_PRICE_DEFAULT);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [confirmStep, setConfirmStep] = useState(false);
  const [confirmSnapshot, setConfirmSnapshot] = useState<PublishPriceFormState | null>(null);

  useEffect(() => {
    if (openRising && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
      setState(PUBLISH_PRICE_DEFAULT);
      setFieldErrors({});
      setConfirmStep(false);
      setConfirmSnapshot(null);
    }
  }, [openRising, intentRef]);

  useEffect(() => {
    if (!open && !loading && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
      setState(PUBLISH_PRICE_DEFAULT);
      setFieldErrors({});
      setConfirmStep(false);
      setConfirmSnapshot(null);
    }
  }, [open, loading, intentRef]);

  useEffect(() => {
    if (!confirmStep || !confirmSnapshot) {
      return;
    }
    const unchanged = JSON.stringify(confirmSnapshot) === JSON.stringify(state);
    if (!unchanged) {
      setConfirmStep(false);
      setConfirmSnapshot(null);
    }
  }, [confirmStep, confirmSnapshot, state]);

  const updateState = (update: (prev: PublishPriceFormState) => PublishPriceFormState) => {
    clearServerErrorOnEdit();
    setState(update);
  };

  const effectiveFromHint = formatLocalDateTimeZoneHint(state.effectiveFromLocal);
  const effectiveToHint = state.effectiveToLocal.trim()
    ? formatLocalDateTimeZoneHint(state.effectiveToLocal)
    : null;

  const handlePrimary = () => {
    if (uncertain) {
      if (canRetryBound && pendingBound && onRetryBound) {
        void onRetryBound(pendingBound);
      }
      return;
    }
    const errors = validatePublishPriceForm(state);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    if (!confirmStep) {
      setConfirmSnapshot({ ...state });
      setConfirmStep(true);
      return;
    }
    const apiPayload = publishPriceApiPayloadFromForm(state);
    let adminRequestKey: string;
    try {
      adminRequestKey = intent.beginIntent({
        operation: "PUBLISH_PRICE",
        resourceId: tier?.id ?? "publish-price",
        payload: apiPayload,
      });
    } catch (error) {
      if (error instanceof CatalogMutationIntentLockedError) {
        setFieldErrors({ form: error.message });
        return;
      }
      throw error;
    }
    void onSubmit({
      ...apiPayload,
      adminRequestKey,
    });
  };

  return (
    <ResponsiveModal
      opened={open}
      title={tier ? `Publicar precio — ${tier.displayName}` : "Publicar precio"}
      onClose={loading ? () => undefined : onClose}
      footer={
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button
            onClick={handlePrimary}
            loading={loading}
            disabled={intent.peekOutcome() === "in_flight" || (uncertain && !canRetryBound)}
          >
            {uncertain ? "Reintentar solicitud" : confirmStep ? "Confirmar publicación" : "Continuar"}
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        <PendingBoundResourceAlert bound={pendingBound} canRetryBound={canRetryBound} />
        {errorMessage ? <Alert color="red">{errorMessage}</Alert> : null}
        {fieldErrors.form ? <Alert color="red">{fieldErrors.form}</Alert> : null}
        {confirmStep ? (
          <Alert color="yellow" title="Confirmar nueva versión de precio">
            Se publicará una nueva versión con vigencia indicada. Los precios históricos no se editan; los
            contratos existentes conservan sus condiciones.
            <Stack gap={4} mt="sm">
              <Text size="sm">
                Importe: {state.amount.trim()} {state.currency.trim().toUpperCase()} ·{" "}
                {formatBillingPeriod(state.billingPeriod)} · {formatPriceKind(state.priceKind)}
              </Text>
              {effectiveFromHint ? <Text size="sm">Desde: {effectiveFromHint}</Text> : null}
              {effectiveToHint ? <Text size="sm">Hasta: {effectiveToHint}</Text> : null}
            </Stack>
          </Alert>
        ) : (
          <Text size="sm" c="dimmed">
            El importe se envía como texto decimal para evitar pérdida de precisión.
          </Text>
        )}
        <TextInput
          label="Importe"
          value={state.amount}
          disabled={loading}
          error={fieldErrors.amount}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, amount: value }));
          }}
        />
        <TextInput
          label="Moneda (ISO 4217)"
          value={state.currency}
          disabled={loading}
          error={fieldErrors.currency}
          maxLength={3}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, currency: value }));
          }}
        />
        <Select
          label="Período"
          value={state.billingPeriod}
          disabled={loading}
          data={BILLING_PERIODS.map((p) => ({ value: p, label: formatBillingPeriod(p) }))}
          onChange={(value) =>
            updateState((prev) => ({
              ...prev,
              billingPeriod: value === "YEARLY" ? "YEARLY" : "MONTHLY",
            }))
          }
        />
        <Select
          label="Tipo de precio"
          value={state.priceKind}
          disabled={loading}
          data={BILLING_PRICE_KINDS.map((kind) => ({ value: kind, label: formatPriceKind(kind) }))}
          onChange={(value) =>
            updateState((prev) => ({
              ...prev,
              priceKind: BILLING_PRICE_KINDS.includes(value as (typeof BILLING_PRICE_KINDS)[number])
                ? (value as (typeof BILLING_PRICE_KINDS)[number])
                : "REGULAR",
            }))
          }
        />
        <TextInput
          type="datetime-local"
          label="Vigente desde"
          description={effectiveFromHint ?? "Seleccioná fecha y hora en tu zona local."}
          value={state.effectiveFromLocal}
          disabled={loading}
          error={fieldErrors.effectiveFromLocal}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, effectiveFromLocal: value }));
          }}
          rightSection={
            <Button
              variant="subtle"
              size="compact-xs"
              disabled={loading}
              onClick={() => updateState((prev) => ({ ...prev, effectiveFromLocal: toLocalCommercialDateTimeNow() }))}
            >
              Ahora
            </Button>
          }
        />
        <TextInput
          type="datetime-local"
          label="Vigente hasta (opcional)"
          description={effectiveToHint ?? undefined}
          value={state.effectiveToLocal}
          disabled={loading}
          error={fieldErrors.effectiveToLocal}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateState((prev) => ({ ...prev, effectiveToLocal: value }));
          }}
        />
      </Stack>
    </ResponsiveModal>
  );
}