import type { BillingPeriod, BillingPriceKind } from "../../../types/billing-commercial-catalog";
import type {
  CommercialBenefitKind,
  CreateNegotiatedAgreementInput,
  ModifyContractualTermsInput,
  RegisterCommercialBenefitInput,
} from "../../../types/billing-company-commercial";
import {
  BILLING_PERIODS,
  BILLING_PRICE_KINDS,
  COMMERCIAL_BENEFIT_KINDS,
} from "../../../types/billing-company-commercial";
import {
  assertEffectiveRangeIssue,
  commercialInstantSchemaIssue,
  SQL_INT_MAX,
  validateCurrency,
  validateMonetaryAmount,
  validateSeatMax,
  validateSeatMin,
} from "./commercial-catalog-form";
import { stableCatalogPayloadDigest } from "../../../utils/billing-commercial-admin-request-key";
import { datetimeLocalToIso, getCurrentDatetimeLocal, isoToDatetimeLocal } from "../../../utils/dates";
import type { BillingSubscriptionTerm } from "../../../types/billing-company-commercial";

const PERCENT_PATTERN = /^\d+(\.\d{1,4})?$/;

export type NegotiatedAgreementFormState = {
  billingPlanId: string;
  billingPlanTierId: string;
  subscriptionStatus: "" | "ACTIVE" | "SCHEDULED";
  effectiveFromLocal: string;
  effectiveToLocal: string;
  agreedAmount: string;
  currency: string;
  billingPeriod: BillingPeriod | "";
  priceKind: BillingPriceKind | "";
  seatMin: string;
  seatMax: string;
  commercialReference: string;
};

export type ContractRevisionFormState = {
  agreedAmount: string;
  currency: string;
  billingPeriod: BillingPeriod | "";
  priceKind: BillingPriceKind | "";
  seatMin: string;
  seatMax: string;
  effectiveFromLocal: string;
  effectiveToLocal: string;
  commercialReference: string;
  confirmChanges: boolean;
};

export type CommercialBenefitFormState = {
  benefitKind: CommercialBenefitKind | "";
  baseAmount: string;
  discountPercent: string;
  discountAmount: string;
  finalAgreedAmount: string;
  currency: string;
  billingPeriod: BillingPeriod | "";
  seatMin: string;
  seatMax: string;
  effectiveFromLocal: string;
  effectiveToLocal: string;
  reason: string;
};

export function defaultNegotiatedAgreementForm(): NegotiatedAgreementFormState {
  return {
    billingPlanId: "",
    billingPlanTierId: "",
    subscriptionStatus: "ACTIVE",
    effectiveFromLocal: getCurrentDatetimeLocal(),
    effectiveToLocal: "",
    agreedAmount: "",
    currency: "USD",
    billingPeriod: "MONTHLY",
    priceKind: "REGULAR",
    seatMin: "1",
    seatMax: "",
    commercialReference: "",
  };
}

export function defaultContractRevisionForm(current?: {
  agreedAmount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind: BillingPriceKind;
  seatMin: number;
  seatMax: number | null;
}): ContractRevisionFormState {
  return {
    agreedAmount: current?.agreedAmount ?? "",
    currency: current?.currency ?? "USD",
    billingPeriod: current?.billingPeriod ?? "MONTHLY",
    priceKind: current?.priceKind ?? "REGULAR",
    seatMin: current ? String(current.seatMin) : "1",
    seatMax: current?.seatMax != null ? String(current.seatMax) : "",
    effectiveFromLocal: getCurrentDatetimeLocal(),
    effectiveToLocal: "",
    commercialReference: "",
    confirmChanges: false,
  };
}

export function defaultCommercialBenefitForm(): CommercialBenefitFormState {
  return {
    benefitKind: "",
    baseAmount: "",
    discountPercent: "",
    discountAmount: "",
    finalAgreedAmount: "",
    currency: "USD",
    billingPeriod: "MONTHLY",
    seatMin: "1",
    seatMax: "",
    effectiveFromLocal: getCurrentDatetimeLocal(),
    effectiveToLocal: "",
    reason: "",
  };
}

export function defaultCommercialBenefitFormFromTerms(terms: BillingSubscriptionTerm): CommercialBenefitFormState {
  return {
    benefitKind: "",
    baseAmount: terms.agreedAmount,
    discountPercent: "",
    discountAmount: "",
    finalAgreedAmount: terms.agreedAmount,
    currency: terms.currency,
    billingPeriod: terms.billingPeriod,
    seatMin: String(terms.seatMin),
    seatMax: terms.seatMax != null ? String(terms.seatMax) : "",
    effectiveFromLocal: getCurrentDatetimeLocal(),
    effectiveToLocal: "",
    reason: "",
  };
}

function catalogIntentPayloadWithoutAdminKey(payload: object): Record<string, unknown> {
  const copy = { ...(payload as Record<string, unknown>) };
  delete copy.adminRequestKey;
  return copy;
}

export function negotiatedAgreementIntentPayload(
  state: NegotiatedAgreementFormState,
): Record<string, unknown> {
  return catalogIntentPayloadWithoutAdminKey(negotiatedAgreementPayloadFromForm(state, "digest"));
}

export function contractRevisionIntentPayload(state: ContractRevisionFormState): Record<string, unknown> {
  return catalogIntentPayloadWithoutAdminKey(contractRevisionPayloadFromForm(state, "digest"));
}

export function commercialBenefitIntentPayload(state: CommercialBenefitFormState): Record<string, unknown> {
  return catalogIntentPayloadWithoutAdminKey(commercialBenefitPayloadFromForm(state, "digest"));
}

export function contractRevisionConfirmationDigest(state: ContractRevisionFormState): string {
  return stableCatalogPayloadDigest(contractRevisionIntentPayload(state));
}

export function contractRevisionFormChanged(
  baseline: ContractRevisionFormState,
  next: ContractRevisionFormState,
): boolean {
  return contractRevisionConfirmationDigest(baseline) !== contractRevisionConfirmationDigest(next);
}

export function contractRevisionRequiresReconfirmation(
  confirmedDigest: string | null,
  form: ContractRevisionFormState,
): boolean {
  if (!form.confirmChanges) {
    return false;
  }
  if (!confirmedDigest) {
    return true;
  }
  return contractRevisionConfirmationDigest(form) !== confirmedDigest;
}

function parseSeatMax(raw: string): number | null | undefined {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1 || value > SQL_INT_MAX) {
    return undefined;
  }
  return value;
}

function parseSeatMin(raw: string): number | undefined {
  const value = Number(raw.trim());
  if (!Number.isInteger(value) || value < 1 || value > SQL_INT_MAX) {
    return undefined;
  }
  return value;
}

export function validateNegotiatedAgreementForm(
  state: NegotiatedAgreementFormState,
): Record<string, string> {
  const errors = validateCommercialTermsFields(state);
  if (!state.billingPlanId) {
    errors.billingPlanId = "Seleccioná un plan.";
  }
  return errors;
}

export function negotiatedAgreementPayloadFromForm(
  state: NegotiatedAgreementFormState,
  adminRequestKey: string,
): CreateNegotiatedAgreementInput {
  const seatMax = parseSeatMax(state.seatMax);
  return {
    billingPlanId: state.billingPlanId,
    billingPlanTierId: state.billingPlanTierId || null,
    subscriptionStatus: state.subscriptionStatus || "ACTIVE",
    effectiveFrom: datetimeLocalToIso(state.effectiveFromLocal),
    effectiveTo: state.effectiveToLocal.trim()
      ? datetimeLocalToIso(state.effectiveToLocal)
      : null,
    agreedAmount: state.agreedAmount.trim(),
    currency: state.currency.trim().toUpperCase(),
    billingPeriod: state.billingPeriod as BillingPeriod,
    priceKind: state.priceKind ? (state.priceKind as BillingPriceKind) : undefined,
    seatMin: parseSeatMin(state.seatMin)!,
    seatMax,
    commercialReference: state.commercialReference.trim() || null,
    adminRequestKey,
  };
}

function validateCommercialTermsFields(input: {
  agreedAmount: string;
  currency: string;
  billingPeriod: string;
  priceKind: string;
  seatMin: string;
  seatMax: string;
  effectiveFromLocal: string;
  effectiveToLocal: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  const agreedAmountIssue = validateMonetaryAmount(input.agreedAmount);
  if (agreedAmountIssue) {
    errors.agreedAmount = agreedAmountIssue;
  }
  const currencyIssue = validateCurrency(input.currency);
  if (currencyIssue) {
    errors.currency = currencyIssue;
  }
  if (!BILLING_PERIODS.includes(input.billingPeriod as BillingPeriod)) {
    errors.billingPeriod = "Periodicidad inválida.";
  }
  if (input.priceKind && !BILLING_PRICE_KINDS.includes(input.priceKind as BillingPriceKind)) {
    errors.priceKind = "Tipo de precio inválido.";
  }
  const seatMin = parseSeatMin(input.seatMin);
  const seatMinIssue = validateSeatMin(seatMin ?? null);
  if (seatMinIssue) {
    errors.seatMin = seatMinIssue;
  }
  const seatMax = parseSeatMax(input.seatMax);
  const unlimitedSeatMax = input.seatMax.trim() === "";
  const seatMaxIssue = validateSeatMax(seatMax, seatMin ?? 1, unlimitedSeatMax);
  if (seatMaxIssue && unlimitedSeatMax === false) {
    errors.seatMax = seatMaxIssue;
  }
  const effectiveFromIso = datetimeLocalToIso(input.effectiveFromLocal);
  const effectiveFromIssue = commercialInstantSchemaIssue(effectiveFromIso);
  if (effectiveFromIssue) {
    errors.effectiveFromLocal = effectiveFromIssue;
  }
  const effectiveToIso = input.effectiveToLocal.trim()
    ? datetimeLocalToIso(input.effectiveToLocal)
    : null;
  if (input.effectiveToLocal.trim()) {
    const effectiveToIssue = commercialInstantSchemaIssue(effectiveToIso!);
    if (effectiveToIssue) {
      errors.effectiveToLocal = effectiveToIssue;
    }
  }
  if (!errors.effectiveFromLocal && !errors.effectiveToLocal) {
    const rangeIssue = assertEffectiveRangeIssue(effectiveFromIso, effectiveToIso ?? "");
    if (rangeIssue) {
      errors.effectiveToLocal = rangeIssue;
    }
  }
  return errors;
}

export function validateContractRevisionForm(
  state: ContractRevisionFormState,
  confirmedDigest: string | null,
): Record<string, string> {
  const errors = validateCommercialTermsFields(state);
  if (!state.confirmChanges) {
    errors.confirmChanges = "Confirmá la revisión contractual.";
  } else if (!confirmedDigest) {
    errors.confirmChanges = "Confirmá la revisión contractual antes de enviar.";
  } else if (contractRevisionConfirmationDigest(state) !== confirmedDigest) {
    errors.confirmChanges = "Las condiciones cambiaron. Volvé a confirmar la revisión.";
  }
  return errors;
}

export function contractRevisionPayloadFromForm(
  state: ContractRevisionFormState,
  adminRequestKey: string,
): ModifyContractualTermsInput {
  const seatMax = parseSeatMax(state.seatMax);
  return {
    agreedAmount: state.agreedAmount.trim(),
    currency: state.currency.trim().toUpperCase(),
    billingPeriod: state.billingPeriod as BillingPeriod,
    priceKind: state.priceKind ? (state.priceKind as BillingPriceKind) : undefined,
    seatMin: parseSeatMin(state.seatMin)!,
    seatMax,
    effectiveFrom: datetimeLocalToIso(state.effectiveFromLocal),
    effectiveTo: state.effectiveToLocal.trim()
      ? datetimeLocalToIso(state.effectiveToLocal)
      : null,
    commercialReference: state.commercialReference.trim() || null,
    adminRequestKey,
  };
}

export function validateCommercialBenefitForm(state: CommercialBenefitFormState): Record<string, string> {
  const errors: Record<string, string> = {};
  const kind = state.benefitKind as CommercialBenefitKind;
  if (!COMMERCIAL_BENEFIT_KINDS.includes(kind)) {
    errors.benefitKind = "Seleccioná un tipo de beneficio.";
  }
  const finalAmountIssue = validateMonetaryAmount(state.finalAgreedAmount);
  if (finalAmountIssue) {
    errors.finalAgreedAmount = "Importe final inválido.";
  }
  if (state.baseAmount.trim()) {
    const baseAmountIssue = validateMonetaryAmount(state.baseAmount);
    if (baseAmountIssue) {
      errors.baseAmount = "Importe base inválido.";
    }
  }
  const currencyIssue = validateCurrency(state.currency);
  if (currencyIssue) {
    errors.currency = currencyIssue;
  }
  if (kind === "PERCENT_DISCOUNT") {
    const trimmed = state.discountPercent.trim();
    if (!trimmed || trimmed.length > 16 || !PERCENT_PATTERN.test(trimmed)) {
      errors.discountPercent = "Indicá un porcentaje válido.";
    }
  }
  if (kind === "FIXED_AMOUNT_DISCOUNT") {
    const discountIssue = validateMonetaryAmount(state.discountAmount);
    if (discountIssue) {
      errors.discountAmount = "Indicá un descuento fijo válido.";
    }
  }
  if (!state.reason.trim()) {
    errors.reason = "El motivo es obligatorio.";
  }
  if (!BILLING_PERIODS.includes(state.billingPeriod as BillingPeriod)) {
    errors.billingPeriod = "Periodicidad inválida.";
  }
  const seatMin = parseSeatMin(state.seatMin);
  const seatMinIssue = validateSeatMin(seatMin ?? null);
  if (seatMinIssue) {
    errors.seatMin = seatMinIssue;
  }
  const seatMax = parseSeatMax(state.seatMax);
  const unlimitedSeatMax = state.seatMax.trim() === "";
  const seatMaxIssue = validateSeatMax(seatMax, seatMin ?? 1, unlimitedSeatMax);
  if (seatMaxIssue && unlimitedSeatMax === false) {
    errors.seatMax = seatMaxIssue;
  }
  const effectiveFromIso = datetimeLocalToIso(state.effectiveFromLocal);
  const effectiveFromIssue = commercialInstantSchemaIssue(effectiveFromIso);
  if (effectiveFromIssue) {
    errors.effectiveFromLocal = effectiveFromIssue;
  }
  const effectiveToIso = state.effectiveToLocal.trim() ? datetimeLocalToIso(state.effectiveToLocal) : null;
  if (state.effectiveToLocal.trim()) {
    const effectiveToIssue = commercialInstantSchemaIssue(effectiveToIso!);
    if (effectiveToIssue) {
      errors.effectiveToLocal = effectiveToIssue;
    }
  }
  if (!errors.effectiveFromLocal && !errors.effectiveToLocal) {
    const rangeIssue = assertEffectiveRangeIssue(effectiveFromIso, effectiveToIso ?? "");
    if (rangeIssue) {
      errors.effectiveToLocal = rangeIssue;
    }
  }
  return errors;
}

export function commercialBenefitPayloadFromForm(
  state: CommercialBenefitFormState,
  adminRequestKey: string,
): RegisterCommercialBenefitInput {
  const seatMax = parseSeatMax(state.seatMax);
  const kind = state.benefitKind as CommercialBenefitKind;
  return {
    benefitKind: kind,
    baseAmount: state.baseAmount.trim() || null,
    discountPercent: kind === "PERCENT_DISCOUNT" ? state.discountPercent.trim() || null : null,
    discountAmount: kind === "FIXED_AMOUNT_DISCOUNT" ? state.discountAmount.trim() || null : null,
    finalAgreedAmount: state.finalAgreedAmount.trim(),
    currency: state.currency.trim().toUpperCase(),
    billingPeriod: state.billingPeriod as BillingPeriod,
    seatMin: parseSeatMin(state.seatMin)!,
    seatMax,
    effectiveFrom: datetimeLocalToIso(state.effectiveFromLocal),
    effectiveTo: state.effectiveToLocal.trim()
      ? datetimeLocalToIso(state.effectiveToLocal)
      : null,
    reason: state.reason.trim(),
    adminRequestKey,
  };
}

export function defaultContractRevisionFormFromTerm(term: BillingSubscriptionTerm): ContractRevisionFormState {
  return {
    agreedAmount: term.agreedAmount,
    currency: term.currency,
    billingPeriod: term.billingPeriod,
    priceKind: term.priceKind,
    seatMin: String(term.seatMin),
    seatMax: term.seatMax != null ? String(term.seatMax) : "",
    effectiveFromLocal: getCurrentDatetimeLocal(),
    effectiveToLocal: term.effectiveTo ? (isoToDatetimeLocal(term.effectiveTo) ?? "") : "",
    commercialReference: term.commercialReference ?? "",
    confirmChanges: false,
  };
}

export function describeContractRevisionChanges(
  current: {
    agreedAmount: string;
    currency: string;
    billingPeriod: BillingPeriod;
    priceKind: BillingPriceKind;
    seatMin: number;
    seatMax: number | null;
    effectiveFrom?: string;
    effectiveTo?: string | null;
    commercialReference?: string | null;
  },
  next: ContractRevisionFormState,
): string[] {
  const lines: string[] = [];
  if (current.agreedAmount !== next.agreedAmount.trim()) {
    lines.push(`Importe: ${current.agreedAmount} → ${next.agreedAmount.trim()}`);
  }
  if (current.currency !== next.currency.trim().toUpperCase()) {
    lines.push(`Moneda: ${current.currency} → ${next.currency.trim().toUpperCase()}`);
  }
  if (current.billingPeriod !== next.billingPeriod) {
    lines.push(`Periodicidad: ${current.billingPeriod} → ${next.billingPeriod}`);
  }
  if (current.priceKind !== next.priceKind) {
    lines.push(`Tipo de precio: ${current.priceKind} → ${next.priceKind}`);
  }
  if (String(current.seatMin) !== next.seatMin.trim()) {
    lines.push(`Capacidad mín.: ${current.seatMin} → ${next.seatMin.trim()}`);
  }
  const nextSeatMax = next.seatMax.trim() || "ilimitado";
  const currentSeatMax = current.seatMax == null ? "ilimitado" : String(current.seatMax);
  if (currentSeatMax !== nextSeatMax) {
    lines.push(`Capacidad máx.: ${currentSeatMax} → ${nextSeatMax}`);
  }
  if (current.effectiveFrom) {
    const nextFrom = datetimeLocalToIso(next.effectiveFromLocal);
    if (current.effectiveFrom !== nextFrom) {
      lines.push(`Vigencia desde: ${current.effectiveFrom} → ${nextFrom}`);
    }
  }
  const currentTo = current.effectiveTo ?? "sin fin";
  const nextTo = next.effectiveToLocal.trim() ? datetimeLocalToIso(next.effectiveToLocal) : "sin fin";
  if (currentTo !== nextTo) {
    lines.push(`Vigencia hasta: ${currentTo} → ${nextTo}`);
  }
  const currentRef = (current.commercialReference ?? "").trim() || "—";
  const nextRef = next.commercialReference.trim() || "—";
  if (currentRef !== nextRef) {
    lines.push(`Referencia comercial: ${currentRef} → ${nextRef}`);
  }
  return lines;
}