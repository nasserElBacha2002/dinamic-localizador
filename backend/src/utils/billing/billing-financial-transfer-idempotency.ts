import type { BillingFinancialTransferMovement } from "../../types/billing-financial-transfer-movement";
import { decimal18_6Equal } from "./commercial-benefit-decimal";

const toInstantMs = (value: Date | string): number =>
  new Date(value instanceof Date ? value.toISOString() : value).getTime();

const normalizeUuid = (value: string): string => value.trim().toUpperCase();

export type FinancialPaymentFingerprint = {
  companyId: string;
  billingFinancialObligationId: string;
  movementKind: "PAYMENT";
  amount: string;
  currency: string;
  effectiveAt: Date | string;
  bankTransferReference: string | null;
  notes: string | null;
  recordedByUserId: string;
};

export type FinancialReversalFingerprint = {
  companyId: string;
  billingFinancialObligationId: string;
  movementKind: "REVERSAL";
  reversedMovementId: string;
  reversalReason: string;
  recordedByUserId: string;
};

export const paymentMatchesFingerprint = (
  movement: BillingFinancialTransferMovement,
  fingerprint: FinancialPaymentFingerprint,
): boolean => {
  if (movement.movementKind !== "PAYMENT") {
    return false;
  }
  if (normalizeUuid(movement.companyId) !== normalizeUuid(fingerprint.companyId)) {
    return false;
  }
  if (
    normalizeUuid(movement.billingFinancialObligationId) !==
    normalizeUuid(fingerprint.billingFinancialObligationId)
  ) {
    return false;
  }
  if (!decimal18_6Equal(movement.amount, fingerprint.amount)) {
    return false;
  }
  if (movement.currency.trim().toUpperCase() !== fingerprint.currency.trim().toUpperCase()) {
    return false;
  }
  if (toInstantMs(movement.effectiveAt) !== toInstantMs(fingerprint.effectiveAt)) {
    return false;
  }
  const bankRef = movement.bankTransferReference?.trim() ?? null;
  const expectedBank = fingerprint.bankTransferReference?.trim() ?? null;
  if (bankRef !== expectedBank) {
    return false;
  }
  const notes = movement.notes?.trim() ?? null;
  const expectedNotes = fingerprint.notes?.trim() ?? null;
  if (notes !== expectedNotes) {
    return false;
  }
  return normalizeUuid(movement.recordedByUserId) === normalizeUuid(fingerprint.recordedByUserId);
};

export const reversalMatchesFingerprint = (
  movement: BillingFinancialTransferMovement,
  fingerprint: FinancialReversalFingerprint,
): boolean => {
  if (movement.movementKind !== "REVERSAL") {
    return false;
  }
  if (normalizeUuid(movement.companyId) !== normalizeUuid(fingerprint.companyId)) {
    return false;
  }
  if (
    normalizeUuid(movement.billingFinancialObligationId) !==
    normalizeUuid(fingerprint.billingFinancialObligationId)
  ) {
    return false;
  }
  if (
    movement.reversedMovementId == null ||
    normalizeUuid(movement.reversedMovementId) !== normalizeUuid(fingerprint.reversedMovementId)
  ) {
    return false;
  }
  if (movement.reversalReason?.trim() !== fingerprint.reversalReason.trim()) {
    return false;
  }
  return normalizeUuid(movement.recordedByUserId) === normalizeUuid(fingerprint.recordedByUserId);
};