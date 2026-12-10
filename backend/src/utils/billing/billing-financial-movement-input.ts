import { AppError } from "../../errors/app-error";

const MAX_BANK_REFERENCE_LENGTH = 200;
const MAX_NOTES_LENGTH = 500;
const MAX_REVERSAL_REASON_LENGTH = 500;

export const normalizeOptionalFinancialText = (value: string | null | undefined): string | null => {
  if (value == null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
};

export const assertFinancialBankReference = (value: string | null | undefined): string | null => {
  const normalized = normalizeOptionalFinancialText(value);
  if (normalized != null && normalized.length > MAX_BANK_REFERENCE_LENGTH) {
    throw new AppError(
      400,
      "BILLING_FINANCIAL_BANK_REFERENCE_TOO_LONG",
      "La referencia de transferencia supera el largo máximo permitido.",
    );
  }
  return normalized;
};

export const assertFinancialNotes = (value: string | null | undefined): string | null => {
  const normalized = normalizeOptionalFinancialText(value);
  if (normalized != null && normalized.length > MAX_NOTES_LENGTH) {
    throw new AppError(
      400,
      "BILLING_FINANCIAL_NOTES_TOO_LONG",
      "Las observaciones superan el largo máximo permitido.",
    );
  }
  return normalized;
};

export const assertFinancialReversalReason = (value: string): string => {
  const normalized = value.trim();
  if (normalized.length < 1) {
    throw new AppError(400, "BILLING_FINANCIAL_REVERSAL_REASON_REQUIRED", "Falta el motivo de reversión.");
  }
  if (normalized.length > MAX_REVERSAL_REASON_LENGTH) {
    throw new AppError(
      400,
      "BILLING_FINANCIAL_REVERSAL_REASON_TOO_LONG",
      "El motivo de reversión supera el largo máximo permitido.",
    );
  }
  return normalized;
};

export const assertPaymentEffectiveAtNotInFuture = (effectiveAt: Date): void => {
  const serverNowMs = Date.now();
  if (effectiveAt.getTime() > serverNowMs) {
    throw new AppError(
      400,
      "BILLING_FINANCIAL_EFFECTIVE_AT_FUTURE",
      "La fecha efectiva del pago no puede ser futura.",
    );
  }
};

export const assertReversalEffectiveAtNotBeforePayment = (input: {
  reversalEffectiveAt: Date;
  paymentEffectiveAt: Date;
}): void => {
  if (input.reversalEffectiveAt.getTime() < input.paymentEffectiveAt.getTime()) {
    throw new AppError(
      400,
      "BILLING_FINANCIAL_REVERSAL_BEFORE_PAYMENT",
      "La reversión no puede ser anterior al pago original.",
    );
  }
};

export const assertMovementEffectiveAtNotInFuture = (effectiveAt: Date): void => {
  if (effectiveAt.getTime() > Date.now()) {
    throw new AppError(
      400,
      "BILLING_FINANCIAL_EFFECTIVE_AT_FUTURE",
      "La fecha efectiva no puede ser futura.",
    );
  }
};