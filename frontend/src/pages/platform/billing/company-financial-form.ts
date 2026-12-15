import {
  localCommercialDateTimeSchemaIssue,
  localDateTimeInputToCommercialInstant,
  normalizeCatalogAmountInput,
  validateMonetaryAmount,
} from "./commercial-catalog-form";

const MAX_BANK_REFERENCE_LENGTH = 200;
const MAX_NOTES_LENGTH = 500;
const MAX_REVERSAL_REASON_LENGTH = 500;

export function normalizeFinancialAmountForSubmit(value: string): string {
  const trimmed = value.trim();
  const issue = validateMonetaryAmount(trimmed);
  if (issue) {
    throw new Error(issue);
  }
  return normalizeCatalogAmountInput(trimmed);
}

export function commercialEffectiveAtNotInFutureIssue(
  localValue: string,
  referenceMs = Date.now(),
): string | null {
  const iso = localDateTimeInputToCommercialInstant(localValue.trim());
  if (!iso) {
    return "Fecha comercial inválida.";
  }
  if (Date.parse(iso) > referenceMs) {
    return "La fecha efectiva no puede ser futura.";
  }
  return null;
}

const toScaled6 = (value: string): bigint => {
  const normalized = normalizeCatalogAmountInput(value);
  const [wholePart, fractionPart = ""] = normalized.split(".");
  const whole = wholePart.replace(/^0+(?=\d)/, "") || "0";
  const fraction = `${fractionPart}000000`.slice(0, 6);
  return BigInt(whole) * 1_000_000n + BigInt(fraction);
};

export function isPositiveMonetaryAmount(value: string): boolean {
  try {
    return toScaled6(value) > 0n;
  } catch {
    return false;
  }
}

export function monetaryAmountExceedsPendingBalance(amount: string, pendingBalance: string): boolean {
  try {
    return toScaled6(amount) > toScaled6(pendingBalance);
  } catch {
    return true;
  }
}

export function validateFinancialPaymentForm(input: {
  amount: string;
  pendingBalance: string;
  effectiveAtLocal: string;
  bankTransferReference: string;
  notes: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  const amountIssue = validateMonetaryAmount(input.amount);
  if (amountIssue) {
    errors.amount = amountIssue;
  } else if (!isPositiveMonetaryAmount(input.amount)) {
    errors.amount = "El importe debe ser mayor a cero.";
  } else if (monetaryAmountExceedsPendingBalance(input.amount, input.pendingBalance)) {
    errors.amount = "El importe supera el saldo pendiente.";
  }

  const effectiveIssue = localCommercialDateTimeSchemaIssue(input.effectiveAtLocal);
  if (effectiveIssue) {
    errors.effectiveAtLocal = effectiveIssue;
  } else {
    const futureIssue = commercialEffectiveAtNotInFutureIssue(input.effectiveAtLocal);
    if (futureIssue) {
      errors.effectiveAtLocal = futureIssue;
    }
  }

  const reference = input.bankTransferReference.trim();
  if (reference.length > MAX_BANK_REFERENCE_LENGTH) {
    errors.bankTransferReference = "La referencia supera el largo máximo.";
  }

  const notes = input.notes.trim();
  if (notes.length > MAX_NOTES_LENGTH) {
    errors.notes = "Las observaciones superan el largo máximo.";
  }

  return errors;
}

export function financialPaymentEffectiveAtIso(effectiveAtLocal: string): string {
  const iso = localDateTimeInputToCommercialInstant(effectiveAtLocal.trim());
  if (!iso) {
    throw new Error("Fecha efectiva inválida.");
  }
  return iso;
}

export function validateFinancialReversalForm(reason: string): Record<string, string> {
  const errors: Record<string, string> = {};
  const trimmed = reason.trim();
  if (!trimmed) {
    errors.reversalReason = "El motivo de reversión es obligatorio.";
  } else if (trimmed.length > MAX_REVERSAL_REASON_LENGTH) {
    errors.reversalReason = "El motivo supera el largo máximo.";
  }
  return errors;
}