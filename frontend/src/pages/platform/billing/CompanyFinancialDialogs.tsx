/* eslint-disable react-hooks/set-state-in-effect -- Modal open/close sync must reset or preserve idempotent form state explicitly. */
import { Alert, Button, Group, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { ResponsiveModal } from "../../../design-system";
import {
  CatalogMutationIntentLockedError,
  type CatalogBoundMutation,
} from "../../../utils/billing-commercial-admin-request-key";
import type {
  BillingFinancialMovement,
  BillingFinancialObligationListItem,
} from "../../../types/billing-financial-admin";
import { formatLocalDateTimeZoneHint, toLocalCommercialDateTimeNow } from "./commercial-catalog-form";
import { formatFinancialAmount } from "./billing-financial-labels";
import {
  financialPaymentEffectiveAtIso,
  normalizeFinancialAmountForSubmit,
  validateFinancialPaymentForm,
  validateFinancialReversalForm,
} from "./company-financial-form";
import type { RegisterFinancialPaymentInput, RegisterFinancialReversalInput } from "../../../types/billing-financial-admin";
import {
  financialPaymentResourceId,
  financialReversalResourceId,
} from "./company-financial-bound-mutation";
import {
  boundFinancialPaymentBody,
  boundFinancialReversalBody,
  parseFinancialPaymentResource,
  parseFinancialReversalResource,
} from "./company-financial-bound-retry";
import { financialDialogPendingBound } from "./company-financial-dialog-scope";
import { runFinancialMutation } from "./financial-mutation-run";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";

/* eslint-disable react-hooks/refs -- mirrors catalog/commercial dialog intent helpers. */
function useIntentRef(intent: CatalogMutationIntentHandle) {
  const ref = useRef(intent);
  useEffect(() => {
    ref.current = intent;
  });
  return ref;
}

function useDialogOpenRisingEdge(open: boolean): boolean {
  const previous = useRef(open);
  const rising = open && !previous.current;
  previous.current = open;
  return rising;
}
/* eslint-enable react-hooks/refs */

function paymentIntentPayload(input: {
  amount: string;
  effectiveAtLocal: string;
  bankTransferReference: string;
  notes: string;
  currency: string;
}): Record<string, unknown> {
  const effectiveAtLocal = input.effectiveAtLocal.trim();
  return {
    amount: normalizeFinancialAmountForSubmit(input.amount),
    currency: input.currency.trim().toUpperCase(),
    effectiveAtLocal,
    effectiveAtUtc: financialPaymentEffectiveAtIso(effectiveAtLocal),
    bankTransferReference: input.bankTransferReference.trim() || null,
    notes: input.notes.trim() || null,
  };
}

function restorePaymentFormFromBound(bound: CatalogBoundMutation | null) {
  const payload = bound?.payload ?? {};
  return {
    amount: typeof payload.amount === "string" ? payload.amount : "",
    effectiveAtLocal: typeof payload.effectiveAtLocal === "string" ? payload.effectiveAtLocal : "",
    bankTransferReference:
      typeof payload.bankTransferReference === "string" ? payload.bankTransferReference : "",
    notes: typeof payload.notes === "string" ? payload.notes : "",
  };
}

type PaymentDialogProps = {
  open: boolean;
  item: BillingFinancialObligationListItem | null;
  loading?: boolean;
  intent: CatalogMutationIntentHandle;
  intentSessionKey?: string;
  onClose: () => void;
  onConfirm: (input: {
    companyId: string;
    obligationId: string;
    body: RegisterFinancialPaymentInput;
  }) => Promise<void>;
};

export function RegisterFinancialPaymentDialog({
  open,
  item,
  loading = false,
  intent,
  intentSessionKey = "anonymous",
  onClose,
  onConfirm,
}: PaymentDialogProps) {
  const [amount, setAmount] = useState("");
  const [effectiveAt, setEffectiveAt] = useState("");
  const [bankTransferReference, setBankTransferReference] = useState("");
  const [notes, setNotes] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const intentRef = useIntentRef(intent);
  const openRising = useDialogOpenRisingEdge(open);
  const itemIdRef = useRef<string | null>(null);
  const submitGenerationRef = useRef(0);

  useEffect(() => {
    submitGenerationRef.current += 1;
  }, [open, item?.obligation.id, intentSessionKey]);

  const uncertain = intent.peekOutcome() === "uncertain";
  const inFlight = intent.peekOutcome() === "in_flight";
  const pendingBound = uncertain ? intent.peekBoundMutation() : null;
  const resourceId =
    item != null
      ? financialPaymentResourceId(item.companyId, item.obligation.id)
      : (pendingBound?.resourceId ?? "");
  const { bound: scopedBound, canRetryBound } = financialDialogPendingBound(
    uncertain,
    intent,
    "REGISTER_FINANCIAL_PAYMENT",
    resourceId,
  );
  const formLocked = uncertain && canRetryBound;
  const blocksClose = loading || inFlight;

  useEffect(() => {
    if (uncertain && scopedBound) {
      const restored = restorePaymentFormFromBound(scopedBound);
      setAmount(restored.amount);
      setEffectiveAt(restored.effectiveAtLocal || toLocalCommercialDateTimeNow());
      setBankTransferReference(restored.bankTransferReference);
      setNotes(restored.notes);
      setConfirmOpen(true);
      return;
    }
    if (!open || !item) {
      if (!intentRef.current.isIntentLocked()) {
        setAmount("");
        setEffectiveAt("");
        setBankTransferReference("");
        setNotes("");
        setConfirmOpen(false);
        setFormError(null);
        setConfirmError(null);
        setFieldErrors({});
        intentRef.current.releaseIntent();
        itemIdRef.current = null;
      }
      return;
    }
    if (openRising && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
    }
    if (itemIdRef.current !== item.obligation.id) {
      itemIdRef.current = item.obligation.id;
      if (!intentRef.current.isIntentLocked()) {
        intentRef.current.releaseIntent();
        setAmount(item.pendingBalance);
        setEffectiveAt(toLocalCommercialDateTimeNow());
        setBankTransferReference("");
        setNotes("");
        setConfirmOpen(false);
        setFormError(null);
        setConfirmError(null);
        setFieldErrors({});
      }
    }
  }, [open, openRising, item, uncertain, scopedBound, intentRef]);

  useEffect(() => {
    if (!open && !loading && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
    }
  }, [open, loading, intentRef]);

  const attemptClose = () => {
    if (blocksClose) {
      return;
    }
    if (!uncertain) {
      intent.forceClearIntent();
    }
    onClose();
  };

  const openConfirm = () => {
    if (!item) return;
    const errors = validateFinancialPaymentForm({
      amount,
      pendingBalance: item.pendingBalance,
      effectiveAtLocal: effectiveAt,
      bankTransferReference,
      notes,
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setFormError("Revisá los datos del pago antes de continuar.");
      return;
    }
    try {
      intent.beginIntent({
        operation: "REGISTER_FINANCIAL_PAYMENT",
        resourceId,
        payload: paymentIntentPayload({
          amount,
          effectiveAtLocal: effectiveAt,
          bankTransferReference,
          notes,
          currency: item.currency,
        }),
      });
    } catch (error) {
      if (error instanceof CatalogMutationIntentLockedError) {
        setFormError(error.message);
        return;
      }
      throw error;
    }
    setFormError(null);
    setConfirmError(null);
    setConfirmOpen(true);
  };

  const handleSubmit = async () => {
    const boundRetry = uncertain && canRetryBound;
    const boundMutation = boundRetry ? intent.peekBoundMutation() : null;
    let submitTarget:
      | { companyId: string; obligationId: string; body: RegisterFinancialPaymentInput }
      | null = null;

    if (boundRetry && boundMutation) {
      const resource = parseFinancialPaymentResource(boundMutation.resourceId);
      const retryBody = boundFinancialPaymentBody(boundMutation, boundMutation.adminRequestKey);
      if (!resource || !retryBody) {
        setConfirmError("No se pudo recuperar la solicitud de pago pendiente.");
        return;
      }
      submitTarget = { ...resource, body: retryBody };
    } else {
      if (!item) {
        setConfirmError("Falta la obligación asociada al pago.");
        return;
      }
      let key: string;
      try {
        key = intent.beginIntent({
          operation: "REGISTER_FINANCIAL_PAYMENT",
          resourceId,
          payload: paymentIntentPayload({
            amount,
            effectiveAtLocal: effectiveAt,
            bankTransferReference,
            notes,
            currency: item.currency,
          }),
        });
      } catch (error) {
        if (error instanceof CatalogMutationIntentLockedError) {
          setConfirmError(error.message);
          return;
        }
        throw error;
      }
      submitTarget = {
        companyId: item.companyId,
        obligationId: item.obligation.id,
        body: {
          amount: normalizeFinancialAmountForSubmit(amount),
          currency: item.currency,
          effectiveAt: financialPaymentEffectiveAtIso(effectiveAt),
          bankTransferReference: bankTransferReference.trim() || null,
          notes: notes.trim() || null,
          idempotencyKey: key,
        },
      };
    }

    const submitGeneration = submitGenerationRef.current;
    const result = await runFinancialMutation(
      intent,
      setConfirmError,
      async () => {
        await onConfirm(submitTarget!);
      },
      { boundRetry },
    );
    if (result.ok && submitGeneration === submitGenerationRef.current) {
      setConfirmOpen(false);
      onClose();
    }
  };

  return (
    <>
      <ResponsiveModal
        opened={open && !confirmOpen}
        onClose={attemptClose}
        title="Registrar pago por transferencia"
        size="md"
        closeOnClickOutside={!blocksClose}
        closeOnEscape={!blocksClose}
      >
        <Stack gap="md">
          {formError ? <Alert color="red">{formError}</Alert> : null}
          {uncertain && scopedBound ? (
            <Alert color="yellow">
              El resultado del pago anterior es incierto. Podés reintentar con el mismo importe y clave.
            </Alert>
          ) : null}
          {item ? (
            <>
              <Text size="sm">
                Saldo pendiente:{" "}
                <Text span fw={600}>
                  {formatFinancialAmount(item.pendingBalance, item.currency)}
                </Text>
              </Text>
              <TextInput
                label="Importe a registrar"
                value={amount}
                onChange={(event) => setAmount(event.currentTarget.value)}
                inputMode="decimal"
                error={fieldErrors.amount}
                readOnly={formLocked}
                required
              />
              <TextInput label="Moneda" value={item.currency} readOnly />
              <TextInput
                label="Fecha efectiva"
                type="datetime-local"
                value={effectiveAt}
                onChange={(event) => setEffectiveAt(event.currentTarget.value)}
                error={fieldErrors.effectiveAtLocal}
                description={formatLocalDateTimeZoneHint(effectiveAt) ?? undefined}
                readOnly={formLocked}
                required
              />
              <TextInput
                label="Referencia bancaria"
                value={bankTransferReference}
                onChange={(event) => setBankTransferReference(event.currentTarget.value)}
                error={fieldErrors.bankTransferReference}
                readOnly={formLocked}
              />
              <Textarea
                label="Observaciones"
                value={notes}
                onChange={(event) => setNotes(event.currentTarget.value)}
                error={fieldErrors.notes}
                readOnly={formLocked}
                minRows={2}
              />
            </>
          ) : null}
          <Group justify="flex-end">
            <Button variant="default" onClick={attemptClose} disabled={blocksClose}>
              Cancelar
            </Button>
            <Button onClick={openConfirm} disabled={!item || blocksClose || formLocked}>
              Continuar
            </Button>
          </Group>
        </Stack>
      </ResponsiveModal>

      <ResponsiveModal
        opened={open && confirmOpen}
        onClose={() => {
          if (!blocksClose) {
            setConfirmOpen(false);
          }
        }}
        title="Confirmar registro de pago"
        size="sm"
        closeOnClickOutside={!blocksClose}
        closeOnEscape={!blocksClose}
      >
        <Stack gap="md">
          {confirmError ? <Alert color="red">{confirmError}</Alert> : null}
          <Text size="sm">
            Vas a registrar{" "}
            <Text span fw={600}>
              {item ? formatFinancialAmount(amount.trim(), item.currency) : "—"}
            </Text>{" "}
            para la obligación seleccionada.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirmOpen(false)} disabled={blocksClose}>
              Volver
            </Button>
            <Button
              loading={loading || inFlight}
              disabled={inFlight || (uncertain && !canRetryBound)}
              onClick={() => void handleSubmit()}
            >
              {uncertain ? "Reintentar pago" : "Confirmar pago"}
            </Button>
          </Group>
        </Stack>
      </ResponsiveModal>
    </>
  );
}

type ReversalDialogProps = {
  open: boolean;
  payment: BillingFinancialMovement | null;
  obligationId: string | null;
  companyId: string | null;
  loading?: boolean;
  intent: CatalogMutationIntentHandle;
  intentSessionKey?: string;
  onClose: () => void;
  onConfirm: (input: {
    companyId: string;
    obligationId: string;
    paymentMovementId: string;
    body: RegisterFinancialReversalInput;
  }) => Promise<void>;
};

export function ReverseFinancialPaymentDialog({
  open,
  payment,
  obligationId,
  companyId,
  loading = false,
  intent,
  intentSessionKey = "anonymous",
  onClose,
  onConfirm,
}: ReversalDialogProps) {
  const [reason, setReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const intentRef = useIntentRef(intent);
  const openRising = useDialogOpenRisingEdge(open);
  const paymentIdRef = useRef<string | null>(null);
  const submitGenerationRef = useRef(0);

  useEffect(() => {
    submitGenerationRef.current += 1;
  }, [open, payment?.id, obligationId, companyId, intentSessionKey]);

  const uncertain = intent.peekOutcome() === "uncertain";
  const inFlight = intent.peekOutcome() === "in_flight";
  const pendingBound = uncertain ? intent.peekBoundMutation() : null;
  const resourceId =
    payment && companyId && obligationId
      ? financialReversalResourceId(companyId, obligationId, payment.id)
      : (pendingBound?.resourceId ?? "");
  const { bound: scopedBound, canRetryBound } = financialDialogPendingBound(
    uncertain,
    intent,
    "REGISTER_FINANCIAL_REVERSAL",
    resourceId,
  );
  const formLocked = uncertain && canRetryBound;
  const blocksClose = loading || inFlight;

  useEffect(() => {
    if (uncertain && scopedBound) {
      const payloadReason = scopedBound.payload.reversalReason;
      if (typeof payloadReason === "string") {
        setReason(payloadReason);
      }
      setConfirmOpen(true);
      return;
    }
    if (!open) {
      if (!intentRef.current.isIntentLocked()) {
        setReason("");
        setConfirmOpen(false);
        setFormError(null);
        setConfirmError(null);
        setFieldErrors({});
        intentRef.current.releaseIntent();
        paymentIdRef.current = null;
      }
      return;
    }
    if (openRising && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
    }
    if (payment && paymentIdRef.current !== payment.id) {
      paymentIdRef.current = payment.id;
      if (!intentRef.current.isIntentLocked()) {
        intentRef.current.releaseIntent();
        setReason("");
        setConfirmOpen(false);
        setFormError(null);
        setConfirmError(null);
        setFieldErrors({});
      }
    }
  }, [open, openRising, payment, uncertain, scopedBound, intentRef]);

  useEffect(() => {
    if (!open && !loading && !intentRef.current.isIntentLocked()) {
      intentRef.current.releaseIntent();
    }
  }, [open, loading, intentRef]);

  const attemptClose = () => {
    if (blocksClose) {
      return;
    }
    if (!uncertain) {
      intent.forceClearIntent();
    }
    onClose();
  };

  const openConfirm = () => {
    if (!payment || !companyId || !obligationId) return;
    const errors = validateFinancialReversalForm(reason);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setFormError("El motivo de reversión es obligatorio.");
      return;
    }
    try {
      intent.beginIntent({
        operation: "REGISTER_FINANCIAL_REVERSAL",
        resourceId,
        payload: { reversalReason: reason.trim() },
      });
    } catch (error) {
      if (error instanceof CatalogMutationIntentLockedError) {
        setFormError(error.message);
        return;
      }
      throw error;
    }
    setFormError(null);
    setConfirmError(null);
    setConfirmOpen(true);
  };

  const handleSubmit = async () => {
    const boundRetry = uncertain && canRetryBound;
    const boundMutation = boundRetry ? intent.peekBoundMutation() : null;
    let submitTarget: {
      companyId: string;
      obligationId: string;
      paymentMovementId: string;
      body: RegisterFinancialReversalInput;
    } | null = null;

    if (boundRetry && boundMutation) {
      const resource = parseFinancialReversalResource(boundMutation.resourceId);
      const retryBody = boundFinancialReversalBody(boundMutation, boundMutation.adminRequestKey);
      if (!resource || !retryBody) {
        setConfirmError("No se pudo recuperar la solicitud de reversión pendiente.");
        return;
      }
      submitTarget = { ...resource, body: retryBody };
    } else {
      if (!payment || !companyId || !obligationId) {
        setConfirmError("Faltan datos del pago a revertir.");
        return;
      }
      let key: string;
      try {
        key = intent.beginIntent({
          operation: "REGISTER_FINANCIAL_REVERSAL",
          resourceId,
          payload: { reversalReason: reason.trim() },
        });
      } catch (error) {
        if (error instanceof CatalogMutationIntentLockedError) {
          setConfirmError(error.message);
          return;
        }
        throw error;
      }
      submitTarget = {
        companyId,
        obligationId,
        paymentMovementId: payment.id,
        body: {
          reversalReason: reason.trim(),
          idempotencyKey: key,
        },
      };
    }

    const submitGeneration = submitGenerationRef.current;
    const result = await runFinancialMutation(
      intent,
      setConfirmError,
      async () => {
        await onConfirm(submitTarget!);
      },
      { boundRetry },
    );
    if (result.ok && submitGeneration === submitGenerationRef.current) {
      setConfirmOpen(false);
      onClose();
    }
  };

  return (
    <>
      <ResponsiveModal
        opened={open && !confirmOpen}
        onClose={attemptClose}
        title="Revertir pago"
        size="md"
        closeOnClickOutside={!blocksClose}
        closeOnEscape={!blocksClose}
      >
        <Stack gap="md">
          {formError ? <Alert color="red">{formError}</Alert> : null}
          {uncertain && scopedBound ? (
            <Alert color="yellow">
              La reversión anterior quedó con resultado incierto. Reintentá con el mismo motivo y clave.
            </Alert>
          ) : null}
          {payment ? (
            <>
              <Text size="sm">
                Pago: {formatFinancialAmount(payment.amount, payment.currency)} ·{" "}
                {formatDateTimeLabel(payment.effectiveAt)} ·{" "}
                {payment.bankTransferReference ?? "sin referencia"}
              </Text>
              <Textarea
                label="Motivo de reversión"
                value={reason}
                onChange={(event) => setReason(event.currentTarget.value)}
                error={fieldErrors.reversalReason}
                readOnly={formLocked}
                minRows={3}
                required
              />
            </>
          ) : null}
          <Group justify="flex-end">
            <Button variant="default" onClick={attemptClose} disabled={blocksClose}>
              Cancelar
            </Button>
            <Button onClick={openConfirm} disabled={!payment || !reason.trim() || blocksClose || formLocked}>
              Continuar
            </Button>
          </Group>
        </Stack>
      </ResponsiveModal>

      <ResponsiveModal
        opened={open && confirmOpen}
        onClose={() => {
          if (!blocksClose) {
            setConfirmOpen(false);
          }
        }}
        title="Confirmar reversión"
        size="sm"
        closeOnClickOutside={!blocksClose}
        closeOnEscape={!blocksClose}
      >
        <Stack gap="md">
          {confirmError ? <Alert color="red">{confirmError}</Alert> : null}
          <Text size="sm">
            La reversión compensará el pago completo. El movimiento original no se elimina.
          </Text>
          {payment ? (
            <Text size="xs" c="dimmed">
              Pago {payment.id} · {formatFinancialAmount(payment.amount, payment.currency)}
            </Text>
          ) : null}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirmOpen(false)} disabled={blocksClose}>
              Volver
            </Button>
            <Button
              color="danger"
              loading={loading || inFlight}
              disabled={inFlight || (uncertain && !canRetryBound)}
              onClick={() => void handleSubmit()}
            >
              {uncertain ? "Reintentar reversión" : "Confirmar reversión"}
            </Button>
          </Group>
        </Stack>
      </ResponsiveModal>
    </>
  );
}

function formatDateTimeLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return date.toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
}