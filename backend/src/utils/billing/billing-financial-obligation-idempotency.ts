import type { BillingFinancialObligation } from "../../types/billing-financial-obligation";
import { decimal18_6Equal } from "./commercial-benefit-decimal";
import { fxRateEqual } from "./billing-fx-decimal";

const toInstantMs = (value: Date | string): number =>
  new Date(value instanceof Date ? value.toISOString() : value).getTime();

const normalizeUuid = (value: string): string => value.trim().toUpperCase();

export type FinancialObligationReplayIdentity = {
  companyId: string;
  billingSubscriptionId: string;
  billingSubscriptionTermId: string;
  contractPeriodStart: Date | string;
  contractPeriodEnd: Date | string;
  dueAt: Date | string;
};

export type FinancialObligationGenerationFingerprint = FinancialObligationReplayIdentity & {
  snapshotAgreedAmount: string;
  snapshotCurrency: string;
  settlementAgreedAmount: string;
  settlementCurrency: string;
  fxQuoteId: string | null;
};

export const obligationMatchesReplayIdentity = (
  obligation: BillingFinancialObligation,
  identity: FinancialObligationReplayIdentity,
): boolean => {
  if (normalizeUuid(obligation.companyId) !== normalizeUuid(identity.companyId)) {
    return false;
  }
  if (
    normalizeUuid(obligation.billingSubscriptionId) !==
    normalizeUuid(identity.billingSubscriptionId)
  ) {
    return false;
  }
  if (
    normalizeUuid(obligation.billingSubscriptionTermId) !==
    normalizeUuid(identity.billingSubscriptionTermId)
  ) {
    return false;
  }
  if (toInstantMs(obligation.contractPeriodStart) !== toInstantMs(identity.contractPeriodStart)) {
    return false;
  }
  if (toInstantMs(obligation.contractPeriodEnd) !== toInstantMs(identity.contractPeriodEnd)) {
    return false;
  }
  if (toInstantMs(obligation.dueAt) !== toInstantMs(identity.dueAt)) {
    return false;
  }
  return true;
};

export const obligationMatchesFingerprint = (
  obligation: BillingFinancialObligation,
  fingerprint: FinancialObligationGenerationFingerprint,
): boolean => {
  if (!obligationMatchesReplayIdentity(obligation, fingerprint)) {
    return false;
  }
  if (!decimal18_6Equal(obligation.snapshotAgreedAmount, fingerprint.snapshotAgreedAmount)) {
    return false;
  }
  if (
    obligation.snapshotCurrency.trim().toUpperCase() !==
    fingerprint.snapshotCurrency.trim().toUpperCase()
  ) {
    return false;
  }
  if (!decimal18_6Equal(obligation.settlementAgreedAmount, fingerprint.settlementAgreedAmount)) {
    return false;
  }
  if (
    obligation.settlementCurrency.trim().toUpperCase() !==
    fingerprint.settlementCurrency.trim().toUpperCase()
  ) {
    return false;
  }
  const obligationFxId = obligation.fxQuoteId?.trim().toUpperCase() ?? null;
  const fingerprintFxId = fingerprint.fxQuoteId?.trim().toUpperCase() ?? null;
  if (obligationFxId !== fingerprintFxId) {
    return false;
  }
  return true;
};

export const resolveRequestedSettlementCurrencyForReplay = (
  inputSettlementCurrency: string | undefined,
  existing: BillingFinancialObligation,
): string => {
  const trimmed = inputSettlementCurrency?.trim();
  if (trimmed) {
    return trimmed.toUpperCase();
  }
  return existing.settlementCurrency.trim().toUpperCase();
};

export const settlementCurrencyMatchesReplayRequest = (
  existing: BillingFinancialObligation,
  requestedSettlementCurrency: string,
): boolean =>
  existing.settlementCurrency.trim().toUpperCase() === requestedSettlementCurrency.trim().toUpperCase();

export const obligationFxQuoteRateMatches = (
  obligation: BillingFinancialObligation,
  fingerprintRate: string | null,
): boolean => {
  if (fingerprintRate == null) {
    return obligation.fxQuoteRate == null;
  }
  if (obligation.fxQuoteRate == null) {
    return false;
  }
  return fxRateEqual(obligation.fxQuoteRate, fingerprintRate);
};