import {
  BILLING_PERIODS,
  BILLING_PLAN_KINDS,
  BILLING_PRICE_KINDS,
  type BillingPeriod,
  type BillingPlanKind,
  type BillingPriceKind,
} from "../../../types/billing-commercial-catalog";
import { datetimeLocalToIso, getCurrentDatetimeLocal, isoToDatetimeLocal } from "../../../utils/dates";

const PLAN_CODE_PATTERN = /^\S+$/;
/** DECIMAL(18,6) — up to 12 integer digits and up to 6 fractional digits. */
const MONETARY_AMOUNT_PATTERN = /^\d{1,12}(\.\d{1,6})?$/;
const COMMERCIAL_INSTANT_PATTERN = /(?:Z|[+-]\d{2}:\d{2})$/;
const ISO_DATE_PART = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_LOCAL_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

export const SQL_INT_MAX = 2_147_483_647;

const pad2 = (value: number) => String(value).padStart(2, "0");

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
  );
}

function parseInstantParts(
  trimmed: string,
): { year: number; month: number; day: number; hour: number; minute: number; second: number } | null {
  if (!trimmed.includes("T")) {
    return null;
  }
  const [datePart, timeAndZone] = trimmed.split("T");
  if (!datePart || !timeAndZone) {
    return null;
  }
  const dateMatch = ISO_DATE_PART.exec(datePart);
  if (!dateMatch) {
    return null;
  }
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }

  const timePart = timeAndZone.replace(/(?:Z|[+-]\d{2}:\d{2})$/, "");
  const timeSegments = timePart.split(":");
  if (timeSegments.length < 2) {
    return null;
  }
  const hour = Number(timeSegments[0]);
  const minute = Number(timeSegments[1]);
  const second = timeSegments[2] ? Number(timeSegments[2].split(".")[0]) : 0;
  if (
    !Number.isInteger(hour) ||
    hour < 0 ||
    hour > 23 ||
    !Number.isInteger(minute) ||
    minute < 0 ||
    minute > 59 ||
    !Number.isInteger(second) ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }
  return { year, month, day, hour, minute, second };
}

export function commercialInstantSchemaIssue(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return "La fecha es obligatoria.";
  }
  if (!trimmed.includes("T")) {
    return "Fecha comercial inválida.";
  }
  if (!COMMERCIAL_INSTANT_PATTERN.test(trimmed)) {
    return "La fecha debe incluir zona horaria (Z o desplazamiento ±hh:mm).";
  }
  if (!parseInstantParts(trimmed)) {
    return "Fecha comercial inválida.";
  }
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) {
    return "Fecha comercial inválida.";
  }
  return null;
}

function parseDatetimeLocalParts(
  localValue: string,
): { year: number; month: number; day: number; hour: number; minute: number } | null {
  const match = DATETIME_LOCAL_PATTERN.exec(localValue.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    return null;
  }
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
    return null;
  }
  return { year, month, day, hour, minute };
}

export function localDateTimeInputToCommercialInstant(localValue: string): string | null {
  const trimmed = localValue.trim();
  if (!trimmed) {
    return null;
  }
  if (!parseDatetimeLocalParts(trimmed)) {
    return null;
  }
  try {
    const iso = datetimeLocalToIso(trimmed);
    if (isoToDatetimeLocal(iso) !== trimmed) {
      return null;
    }
    return commercialInstantSchemaIssue(iso) ? null : iso;
  } catch {
    return null;
  }
}

export function commercialInstantToLocalDateTimeInput(iso: string): string {
  const trimmed = iso.trim();
  if (!trimmed) {
    return "";
  }
  if (commercialInstantSchemaIssue(trimmed)) {
    return "";
  }
  return isoToDatetimeLocal(trimmed);
}

export function localCommercialDateTimeSchemaIssue(localValue: string): string | null {
  const trimmed = localValue.trim();
  if (!trimmed) {
    return "La fecha es obligatoria.";
  }
  const iso = localDateTimeInputToCommercialInstant(trimmed);
  if (!iso) {
    return "Fecha comercial inválida.";
  }
  return commercialInstantSchemaIssue(iso);
}

export function formatLocalDateTimeZoneHint(localValue: string): string | null {
  const iso = localDateTimeInputToCommercialInstant(localValue);
  if (!iso) {
    return null;
  }
  const instant = new Date(iso);
  const offsetMinutes = instant.getTimezoneOffset();
  const sign = offsetMinutes <= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return `Se enviará como ${iso} (offset en esa fecha UTC${sign}${pad2(hours)}:${pad2(minutes)})`;
}

/** Mantine NumberInput onChange — never substitutes empty input with commercial defaults. */
export function coerceMantineInteger(value: string | number): number | null {
  if (value === "" || value === null || value === undefined) {
    return null;
  }
  if (typeof value === "number") {
    return Number.isInteger(value) ? value : null;
  }
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

export function assertEffectiveRangeIssue(
  effectiveFrom: string,
  effectiveTo: string | null | undefined,
): string | null {
  const fromIssue = commercialInstantSchemaIssue(effectiveFrom);
  if (fromIssue) {
    return fromIssue;
  }
  if (effectiveTo == null || effectiveTo.trim() === "") {
    return null;
  }
  const toIssue = commercialInstantSchemaIssue(effectiveTo);
  if (toIssue) {
    return toIssue;
  }
  if (Date.parse(effectiveTo) <= Date.parse(effectiveFrom)) {
    return "La vigencia hasta debe ser posterior a la vigencia desde.";
  }
  return null;
}

const BENEFIT_PERCENT_PATTERN = /^\d+(\.\d{1,4})?$/;
const MAX_BENEFIT_PERCENT_SCALED = 100 * 10_000;

/** Matches server `commercial-benefit-decimal` percent bounds (0–100, max 4 decimals). */
export function validateBenefitPercent(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 16 || !BENEFIT_PERCENT_PATTERN.test(trimmed)) {
    return "Porcentaje inválido.";
  }
  const [whole, fraction = ""] = trimmed.split(".");
  const wholeDigits = whole.replace(/^0+(?=\d)/, "") || "0";
  const scaled =
    BigInt(wholeDigits) * BigInt(10_000) +
    BigInt(`${fraction}${"0".repeat(4)}`.slice(0, 4));
  if (scaled < 0n || scaled > BigInt(MAX_BENEFIT_PERCENT_SCALED)) {
    return "El porcentaje no puede superar 100.";
  }
  return null;
}

export function validateMonetaryAmount(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return "El importe es obligatorio.";
  }
  if (trimmed.length > 32) {
    return "Monto inválido.";
  }
  if (!MONETARY_AMOUNT_PATTERN.test(trimmed)) {
    return "Monto inválido.";
  }
  return null;
}

export function validatePlanCode(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return "El código de plan es obligatorio.";
  }
  if (trimmed.length > 40) {
    return "Código de plan inválido.";
  }
  if (!PLAN_CODE_PATTERN.test(trimmed)) {
    return "Código de plan inválido.";
  }
  return null;
}

export function validateTierCode(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return "El código de escalón es obligatorio.";
  }
  if (trimmed.length > 40) {
    return "Código de escalón inválido.";
  }
  if (!PLAN_CODE_PATTERN.test(trimmed)) {
    return "Código de escalón inválido.";
  }
  return null;
}

export function validateDisplayName(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return "El nombre es obligatorio.";
  }
  if (trimmed.length > 120) {
    return "El nombre es demasiado largo.";
  }
  return null;
}

export function validateDescription(value: string | null | undefined): string | null {
  if (value == null || value === "") {
    return null;
  }
  if (value.trim().length > 500) {
    return "La descripción es demasiado larga.";
  }
  return null;
}

export function validateSortOrder(value: number | undefined | null): string | null {
  if (value === undefined || value === null) {
    return "Orden inválido.";
  }
  if (!Number.isInteger(value) || value < 0 || value > SQL_INT_MAX) {
    return "Orden inválido.";
  }
  return null;
}

export function validateSeatMin(value: number | undefined | null): string | null {
  if (value === undefined || value === null || !Number.isInteger(value) || value < 1 || value > SQL_INT_MAX) {
    return "Capacidad mínima inválida.";
  }
  return null;
}

export function validateSeatMax(
  seatMax: number | null | undefined,
  seatMin: number,
  unlimited: boolean,
): string | null {
  if (unlimited) {
    return null;
  }
  if (seatMax === undefined || seatMax === null) {
    return "Indicá la capacidad máxima o marcá ilimitada.";
  }
  if (!Number.isInteger(seatMax) || seatMax < 1 || seatMax > SQL_INT_MAX) {
    return "Capacidad máxima inválida.";
  }
  if (seatMax < seatMin) {
    return "La capacidad máxima no puede ser menor que la mínima.";
  }
  return null;
}

export function validateCurrency(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length !== 3 || !/^[A-Za-z]{3}$/.test(trimmed)) {
    return "Moneda inválida.";
  }
  return null;
}

export function assertBillingPlanKind(value: string): value is BillingPlanKind {
  return (BILLING_PLAN_KINDS as readonly string[]).includes(value);
}

export function assertBillingPeriod(value: string): value is BillingPeriod {
  return (BILLING_PERIODS as readonly string[]).includes(value);
}

export function assertBillingPriceKind(value: string): value is BillingPriceKind {
  return (BILLING_PRICE_KINDS as readonly string[]).includes(value);
}

export interface CreatePlanFormState {
  planCode: string;
  displayName: string;
  description: string;
  marketingBadge: string;
  marketingDrive: string;
  marketingDescription: string;
  marketingFeaturesMultiline: string;
  planKind: BillingPlanKind;
  sortOrder: number;
  isActive: boolean;
}

export function buildCreatePlanMarketingPayload(state: Pick<
  CreatePlanFormState,
  "marketingBadge" | "marketingDrive" | "marketingDescription" | "marketingFeaturesMultiline"
>): {
  marketingBadge?: string | null;
  marketingDrive?: string | null;
  marketingDescription?: string | null;
  marketingFeatures?: string[] | null;
} {
  const marketingBadge = state.marketingBadge.trim() || null;
  const marketingDrive = state.marketingDrive.trim() || null;
  const marketingDescription = state.marketingDescription.trim() || null;
  const marketingFeatures = marketingFeaturesFromMultiline(state.marketingFeaturesMultiline);
  return {
    marketingBadge,
    marketingDrive,
    marketingDescription,
    marketingFeatures: marketingFeatures.length > 0 ? marketingFeatures : null,
  };
}

export function validateCreatePlanForm(state: CreatePlanFormState): Record<string, string> {
  const errors: Record<string, string> = {};
  const planCode = validatePlanCode(state.planCode);
  if (planCode) errors.planCode = planCode;
  const displayName = validateDisplayName(state.displayName);
  if (displayName) errors.displayName = displayName;
  const description = validateDescription(state.description);
  if (description) errors.description = description;
  const marketingBadge = validateOptionalMarketingField(state.marketingBadge, 80, "Etiqueta comercial");
  if (marketingBadge) errors.marketingBadge = marketingBadge;
  const marketingDrive = validateOptionalMarketingField(state.marketingDrive, 200, "Drive comercial");
  if (marketingDrive) errors.marketingDrive = marketingDrive;
  const marketingDescription = validateOptionalMarketingField(
    state.marketingDescription,
    500,
    "Descripción comercial",
  );
  if (marketingDescription) errors.marketingDescription = marketingDescription;
  const marketingFeatures = validateMarketingFeaturesMultiline(state.marketingFeaturesMultiline);
  if (marketingFeatures) errors.marketingFeaturesMultiline = marketingFeatures;
  const sortOrder = validateSortOrder(state.sortOrder);
  if (sortOrder) errors.sortOrder = sortOrder;
  return errors;
}

const MARKETING_MAX_FEATURES = 24;
const MARKETING_MAX_FEATURE_LENGTH = 200;

export function marketingFeaturesToMultiline(features: string[]): string {
  return features.join("\n");
}

export function marketingFeaturesFromMultiline(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, MARKETING_MAX_FEATURES)
    .map((line) => line.slice(0, MARKETING_MAX_FEATURE_LENGTH));
}

const validateOptionalMarketingField = (value: string, max: number, label: string): string | undefined => {
  const trimmed = value.trim();
  if (trimmed.length > max) {
    return `${label} no puede superar ${max} caracteres.`;
  }
  return undefined;
};

const validateMarketingFeaturesMultiline = (text: string): string | undefined => {
  const rawLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (rawLines.length > MARKETING_MAX_FEATURES) {
    return `Máximo ${MARKETING_MAX_FEATURES} ítems en la lista pública.`;
  }
  for (const line of rawLines) {
    if (line.length > MARKETING_MAX_FEATURE_LENGTH) {
      return `Cada ítem no puede superar ${MARKETING_MAX_FEATURE_LENGTH} caracteres.`;
    }
  }
  return undefined;
};

const marketingFeaturesEqual = (left: string[], right: string[]): boolean =>
  left.length === right.length && left.every((value, index) => value === right[index]);

export interface EditPlanFormState {
  displayName: string;
  description: string;
  marketingBadge: string;
  marketingDrive: string;
  marketingDescription: string;
  marketingFeaturesMultiline: string;
  sortOrder: number;
  isActive: boolean;
  isPublicForNewSubscription: boolean;
}

export function validateEditPlanForm(state: EditPlanFormState): Record<string, string> {
  const errors: Record<string, string> = {};
  const displayName = validateDisplayName(state.displayName);
  if (displayName) errors.displayName = displayName;
  const description = validateDescription(state.description);
  if (description) errors.description = description;
  const sortOrder = validateSortOrder(state.sortOrder);
  if (sortOrder) errors.sortOrder = sortOrder;
  const marketingBadge = validateOptionalMarketingField(state.marketingBadge, 80, "Etiqueta comercial");
  if (marketingBadge) errors.marketingBadge = marketingBadge;
  const marketingDrive = validateOptionalMarketingField(state.marketingDrive, 200, "Drive comercial");
  if (marketingDrive) errors.marketingDrive = marketingDrive;
  const marketingDescription = validateOptionalMarketingField(
    state.marketingDescription,
    500,
    "Descripción comercial",
  );
  if (marketingDescription) errors.marketingDescription = marketingDescription;
  const marketingFeatures = validateMarketingFeaturesMultiline(state.marketingFeaturesMultiline);
  if (marketingFeatures) errors.marketingFeaturesMultiline = marketingFeatures;
  return errors;
}

export function editPlanRequiresCommercialConfirmation(
  initial: EditPlanFormState,
  next: EditPlanFormState,
): boolean {
  return (
    initial.isActive !== next.isActive ||
    initial.isPublicForNewSubscription !== next.isPublicForNewSubscription
  );
}

export type CommercialFieldChange = {
  field: string;
  label: string;
  before: string;
  after: string;
};

export function describePlanCommercialChanges(
  initial: EditPlanFormState,
  next: EditPlanFormState,
): CommercialFieldChange[] {
  const changes: CommercialFieldChange[] = [];
  if (initial.isActive !== next.isActive) {
    changes.push({
      field: "isActive",
      label: "Plan activo",
      before: initial.isActive ? "Sí" : "No",
      after: next.isActive ? "Sí" : "No",
    });
  }
  if (initial.isPublicForNewSubscription !== next.isPublicForNewSubscription) {
    changes.push({
      field: "isPublicForNewSubscription",
      label: "Disponible para nuevas contrataciones",
      before: initial.isPublicForNewSubscription ? "Sí" : "No",
      after: next.isPublicForNewSubscription ? "Sí" : "No",
    });
  }
  return changes;
}

export function describeTierCapacityChanges(
  initial: Pick<TierFormState, "seatMin" | "seatMax" | "unlimitedSeatMax" | "isActive">,
  next: Pick<TierFormState, "seatMin" | "seatMax" | "unlimitedSeatMax" | "isActive">,
): CommercialFieldChange[] {
  const changes: CommercialFieldChange[] = [];
  const initialMax = initial.unlimitedSeatMax ? null : initial.seatMax;
  const nextMax = next.unlimitedSeatMax ? null : next.seatMax;
  const formatMax = (max: number | null, unlimited: boolean) =>
    unlimited || max === null ? "Ilimitada" : String(max);

  if (initial.seatMin !== next.seatMin) {
    changes.push({
      field: "seatMin",
      label: "Capacidad mínima",
      before: String(initial.seatMin),
      after: String(next.seatMin),
    });
  }
  if (initialMax !== nextMax || initial.unlimitedSeatMax !== next.unlimitedSeatMax) {
    changes.push({
      field: "seatMax",
      label: "Capacidad máxima",
      before: formatMax(initialMax, initial.unlimitedSeatMax),
      after: formatMax(nextMax, next.unlimitedSeatMax),
    });
  }
  if (initial.isActive !== next.isActive) {
    changes.push({
      field: "isActive",
      label: "Escalón activo",
      before: initial.isActive ? "Sí" : "No",
      after: next.isActive ? "Sí" : "No",
    });
  }
  return changes;
}

export type UpdateBillingPlanPatch = {
  displayName?: string;
  description?: string | null;
  marketingBadge?: string | null;
  marketingDrive?: string | null;
  marketingDescription?: string | null;
  marketingFeatures?: string[] | null;
  sortOrder?: number;
  isActive?: boolean;
  isPublicForNewSubscription?: boolean;
};

export function buildUpdateBillingPlanPatch(
  initial: EditPlanFormState,
  next: EditPlanFormState,
): { patch: UpdateBillingPlanPatch; hasChanges: boolean } {
  const patch: UpdateBillingPlanPatch = {};
  const nextDisplayName = next.displayName.trim();
  const initialDisplayName = initial.displayName.trim();
  if (nextDisplayName !== initialDisplayName) {
    patch.displayName = nextDisplayName;
  }

  const nextDescription = next.description.trim() || null;
  const initialDescription = initial.description.trim() || null;
  if (nextDescription !== initialDescription) {
    patch.description = nextDescription;
  }

  if (next.sortOrder !== initial.sortOrder) {
    patch.sortOrder = next.sortOrder;
  }
  if (next.isActive !== initial.isActive) {
    patch.isActive = next.isActive;
  }
  if (next.isPublicForNewSubscription !== initial.isPublicForNewSubscription) {
    patch.isPublicForNewSubscription = next.isPublicForNewSubscription;
  }

  const nextMarketingBadge = next.marketingBadge.trim() || null;
  const initialMarketingBadge = initial.marketingBadge.trim() || null;
  if (nextMarketingBadge !== initialMarketingBadge) {
    patch.marketingBadge = nextMarketingBadge;
  }

  const nextMarketingDrive = next.marketingDrive.trim() || null;
  const initialMarketingDrive = initial.marketingDrive.trim() || null;
  if (nextMarketingDrive !== initialMarketingDrive) {
    patch.marketingDrive = nextMarketingDrive;
  }

  const nextMarketingDescription = next.marketingDescription.trim() || null;
  const initialMarketingDescription = initial.marketingDescription.trim() || null;
  if (nextMarketingDescription !== initialMarketingDescription) {
    patch.marketingDescription = nextMarketingDescription;
  }

  const nextMarketingFeatures = marketingFeaturesFromMultiline(next.marketingFeaturesMultiline);
  const initialMarketingFeatures = marketingFeaturesFromMultiline(initial.marketingFeaturesMultiline);
  if (!marketingFeaturesEqual(nextMarketingFeatures, initialMarketingFeatures)) {
    patch.marketingFeatures = nextMarketingFeatures.length > 0 ? nextMarketingFeatures : null;
  }

  return { patch, hasChanges: Object.keys(patch).length > 0 };
}

export type UpdateBillingTierPatch = {
  displayName?: string;
  seatMin?: number;
  seatMax?: number | null;
  sortOrder?: number;
  isActive?: boolean;
};

export function buildUpdateBillingTierPatch(
  initial: TierFormState,
  next: TierFormState,
): { patch: UpdateBillingTierPatch; hasChanges: boolean } {
  const patch: UpdateBillingTierPatch = {};
  const nextDisplayName = next.displayName.trim();
  const initialDisplayName = initial.displayName.trim();
  if (nextDisplayName !== initialDisplayName) {
    patch.displayName = nextDisplayName;
  }

  if (next.seatMin !== initial.seatMin) {
    patch.seatMin = next.seatMin;
  }

  const initialMax = initial.unlimitedSeatMax ? null : initial.seatMax;
  const nextMax = next.unlimitedSeatMax ? null : next.seatMax;
  if (initialMax !== nextMax) {
    patch.seatMax = nextMax;
  }

  if (next.sortOrder !== initial.sortOrder) {
    patch.sortOrder = next.sortOrder;
  }
  if (next.isActive !== initial.isActive) {
    patch.isActive = next.isActive;
  }

  return { patch, hasChanges: Object.keys(patch).length > 0 };
}

export interface TierFormState {
  tierCode: string;
  displayName: string;
  seatMin: number;
  seatMax: number | null;
  unlimitedSeatMax: boolean;
  sortOrder: number;
  isActive: boolean;
}

export function validateCreateTierForm(state: TierFormState): Record<string, string> {
  const errors: Record<string, string> = {};
  const tierCode = validateTierCode(state.tierCode);
  if (tierCode) errors.tierCode = tierCode;
  const displayName = validateDisplayName(state.displayName);
  if (displayName) errors.displayName = displayName;
  const seatMin = validateSeatMin(state.seatMin);
  if (seatMin) errors.seatMin = seatMin;
  const seatMax = validateSeatMax(state.seatMax, state.seatMin, state.unlimitedSeatMax);
  if (seatMax) errors.seatMax = seatMax;
  const sortOrder = validateSortOrder(state.sortOrder);
  if (sortOrder) errors.sortOrder = sortOrder;
  return errors;
}

export function validateEditTierForm(state: TierFormState): Record<string, string> {
  const errors: Record<string, string> = {};
  const displayName = validateDisplayName(state.displayName);
  if (displayName) errors.displayName = displayName;
  const seatMin = validateSeatMin(state.seatMin);
  if (seatMin) errors.seatMin = seatMin;
  const seatMax = validateSeatMax(state.seatMax, state.seatMin, state.unlimitedSeatMax);
  if (seatMax) errors.seatMax = seatMax;
  const sortOrder = validateSortOrder(state.sortOrder);
  if (sortOrder) errors.sortOrder = sortOrder;
  return errors;
}

export function editTierRequiresCapacityConfirmation(
  initial: Pick<TierFormState, "seatMin" | "seatMax" | "unlimitedSeatMax" | "isActive">,
  next: Pick<TierFormState, "seatMin" | "seatMax" | "unlimitedSeatMax" | "isActive">,
): boolean {
  const initialMax = initial.unlimitedSeatMax ? null : initial.seatMax;
  const nextMax = next.unlimitedSeatMax ? null : next.seatMax;
  return initial.seatMin !== next.seatMin || initialMax !== nextMax || initial.isActive !== next.isActive;
}

export interface PublishPriceFormState {
  amount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind: BillingPriceKind;
  /** datetime-local (local wall clock). */
  effectiveFromLocal: string;
  effectiveToLocal: string;
}

export function validatePublishPriceForm(state: PublishPriceFormState): Record<string, string> {
  const errors: Record<string, string> = {};
  const amount = validateMonetaryAmount(state.amount);
  if (amount) errors.amount = amount;
  const currency = validateCurrency(state.currency);
  if (currency) errors.currency = currency;

  const effectiveFromLocal = localCommercialDateTimeSchemaIssue(state.effectiveFromLocal);
  if (effectiveFromLocal) {
    errors.effectiveFromLocal = effectiveFromLocal;
  }

  let effectiveToIso: string | null = null;
  if (state.effectiveToLocal.trim()) {
    const effectiveToLocal = localCommercialDateTimeSchemaIssue(state.effectiveToLocal);
    if (effectiveToLocal) {
      errors.effectiveToLocal = effectiveToLocal;
    } else {
      effectiveToIso = localDateTimeInputToCommercialInstant(state.effectiveToLocal.trim());
    }
  }

  if (!errors.effectiveFromLocal) {
    const effectiveFromIso = localDateTimeInputToCommercialInstant(state.effectiveFromLocal.trim());
    if (effectiveFromIso) {
      const rangeIssue = assertEffectiveRangeIssue(effectiveFromIso, effectiveToIso ?? "");
      if (rangeIssue) {
        errors.effectiveToLocal = errors.effectiveToLocal ?? rangeIssue;
      }
    }
  }

  return errors;
}

export function publishPriceApiPayloadFromForm(state: PublishPriceFormState): {
  amount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind: BillingPriceKind;
  effectiveFrom: string;
  effectiveTo: string | null;
} {
  const effectiveFrom = localDateTimeInputToCommercialInstant(state.effectiveFromLocal.trim());
  if (!effectiveFrom) {
    throw new Error("effectiveFrom inválido");
  }
  const effectiveTo = state.effectiveToLocal.trim()
    ? localDateTimeInputToCommercialInstant(state.effectiveToLocal.trim())
    : null;
  return {
    amount: normalizeCatalogAmountInput(state.amount),
    currency: state.currency.trim().toUpperCase(),
    billingPeriod: state.billingPeriod,
    priceKind: state.priceKind,
    effectiveFrom,
    effectiveTo,
  };
}

/** Preserves decimal string shape for API (no float conversion). */
export function normalizeCatalogAmountInput(value: string): string {
  return value.trim();
}

export function toLocalCommercialDateTimeNow(): string {
  return getCurrentDatetimeLocal();
}