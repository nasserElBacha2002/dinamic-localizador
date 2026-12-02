import {
  BILLING_PERIODS,
  BILLING_PRICE_KINDS,
  type BillingPeriod,
  type BillingPriceKind,
} from "../../constants/billing-catalog";
import { AppError } from "../../errors/app-error";
import { billingSubscriptionRepository } from "../../repositories/billing/billing-subscription.repository";
import { billingSubscriptionTermRepository } from "../../repositories/billing/billing-subscription-term.repository";
import { isDecimalString, normalizeDecimalString } from "../money-decimal";
import {
  assertExistingTermMatchesSnapshot,
  type AdminContractualTermSnapshot,
} from "./billing-admin-request-idempotency";

type PaidTrialConversionTerms = {
  billingPlanId: string;
  billingPlanTierId?: string | null;
  agreedAmount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind?: BillingPriceKind;
  seatMin: number;
  seatMax?: number | null;
  billingPlanPriceId?: string | null;
  effectiveFrom?: Date;
  effectiveTo?: Date | null;
};

const normalizeAdminRequestKey = (value: string | null | undefined): string | null => {
  if (value == null) {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 128) {
    return null;
  }
  return trimmed;
};

const parseAgreedAmount = (amount: string): string => {
  const normalized = normalizeDecimalString(amount);
  if (!normalized || !isDecimalString(normalized)) {
    throw new AppError(400, "BILLING_INVALID_AMOUNT", "Monto acordado inválido.");
  }
  return normalized;
};

const normalizeCurrency = (currency: string): string => {
  const normalized = currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new AppError(400, "BILLING_INVALID_CURRENCY", "Moneda inválida.");
  }
  return normalized;
};

const buildTermSnapshot = (input: {
  subscriptionId: string;
  paidTerms: PaidTrialConversionTerms;
  contractKind: "STANDARD_PAID" | "CUSTOM_NEGOTIATED";
}): AdminContractualTermSnapshot => {
  const priceKind = input.paidTerms.priceKind ?? "REGULAR";
  const agreedAmount = parseAgreedAmount(input.paidTerms.agreedAmount);
  const currency = normalizeCurrency(input.paidTerms.currency);
  const seatMax =
    input.paidTerms.seatMax === undefined ? null : input.paidTerms.seatMax;
  const effectiveFrom = input.paidTerms.effectiveFrom ?? new Date();

  return {
    operation: "REGISTER_TERMS",
    subscriptionId: input.subscriptionId,
    agreedAmount,
    currency,
    billingPeriod: input.paidTerms.billingPeriod,
    priceKind,
    seatMin: input.paidTerms.seatMin,
    seatMax,
    effectiveFrom,
    effectiveTo: input.paidTerms.effectiveTo ?? null,
    billingPlanPriceId: input.paidTerms.billingPlanPriceId ?? null,
    commercialReference: null,
    commercialBenefit: null,
    contractKind: input.contractKind,
  };
};

/**
 * Returns true when an identical paid trial conversion was already applied (safe replay).
 * Throws BILLING_ADMIN_REQUEST_PAYLOAD_MISMATCH when the key exists with a different payload.
 */
export const tryReplayPaidTrialConversion = async (input: {
  companyId: string;
  adminRequestKey?: string | null;
  paidTerms: PaidTrialConversionTerms;
  contractKind: "STANDARD_PAID" | "CUSTOM_NEGOTIATED";
  trialBillingPlanId: string | null;
}): Promise<boolean> => {
  const adminRequestKey = normalizeAdminRequestKey(input.adminRequestKey);
  if (!adminRequestKey) {
    return false;
  }

  const term = await billingSubscriptionTermRepository.findLatestByCompanyAdminRequestKey(
    input.companyId,
    adminRequestKey,
  );
  if (!term) {
    const existingSubscription = await billingSubscriptionRepository.findByCompanyAdminRequestKey(
      input.companyId,
      adminRequestKey,
    );
    if (existingSubscription) {
      return false;
    }
    return false;
  }

  const subscription = await billingSubscriptionRepository.findById(term.billingSubscriptionId);
  if (!subscription) {
    return false;
  }
  if (
    subscription.billingPlanId.toUpperCase() !== input.paidTerms.billingPlanId.toUpperCase()
  ) {
    throw new AppError(
      409,
      "BILLING_ADMIN_REQUEST_PAYLOAD_MISMATCH",
      "La clave de idempotencia administrativa ya existe con condiciones distintas.",
    );
  }
  const planTierId = input.paidTerms.billingPlanTierId ?? null;
  const subscriptionTierId = subscription.billingPlanTierId ?? null;
  if ((subscriptionTierId ?? "").toUpperCase() !== (planTierId ?? "").toUpperCase()) {
    throw new AppError(
      409,
      "BILLING_ADMIN_REQUEST_PAYLOAD_MISMATCH",
      "La clave de idempotencia administrativa ya existe con condiciones distintas.",
    );
  }

  const termSnapshot = buildTermSnapshot({
    subscriptionId: term.billingSubscriptionId,
    paidTerms: input.paidTerms,
    contractKind: input.contractKind,
  });
  assertExistingTermMatchesSnapshot(term, termSnapshot);
  return true;
};