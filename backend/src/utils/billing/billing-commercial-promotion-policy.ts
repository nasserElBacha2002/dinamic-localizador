/**
 * DIN-642 phase 1 promotion rules.
 *
 * Reuses the commercial plan catalog, DECIMAL(18,6) amounts, company membership,
 * and `company:settings:update` for contractual consent. Does not create subscriptions,
 * obligations, FX quotes, or penalties, and does not decide when acceptance is required,
 * how a mid-month start is prorated, or what happens after the commitment.
 * Callers pass the effective start and ask for acceptance.
 *
 * A late commercial transition — the reference date is already inside a later stage —
 * stays allowed. Phase 2 decides whether to skip, realign, or block that delay.
 * Time spent in AWAITING_ACCEPTANCE does not move the calendar. Cancellation ignores
 * dates. No job advances statuses.
 */
import { AppError } from "../../errors/app-error";
import {
  BILLING_COMMERCIAL_PROMOTION_MAX_PERIODS_PER_STAGE,
  BILLING_COMMERCIAL_PROMOTION_STATUS_TRANSITIONS,
  BILLING_COMMERCIAL_PROMOTION_STAGE_KINDS,
  BILLING_COMMERCIAL_PROMOTION_CONDITIONS_SCHEMA_VERSION,
  BILLING_COMMERCIAL_PROMOTION_TIMEZONE,
  stageKindToCommercialStatus,
  type BillingCommercialPromotionAdhesionStatus,
  type BillingCommercialPromotionCommercialStatus,
  type BillingCommercialPromotionStageKind,
  type BillingCommercialPromotionStatus,
} from "../../constants/billing-commercial-promotion";
import type {
  BillingCommercialPromotionCalendar,
  BillingCommercialPromotionCalendarStage,
  BillingCommercialPromotionCancellationPolicySnapshot,
  BillingCommercialPromotionConditionsSnapshot,
  BillingCommercialPromotionStageInput,
  CommercialStatusSequence,
} from "../../types/billing-commercial-promotion";
import {
  compareDecimal18_6,
  isCommercialBenefitPercentInRange,
  quantizeToSqlDecimal18_6,
} from "./commercial-benefit-decimal";
import { roleHasPermission } from "../../constants/company-permissions";
import type { CompanyRole } from "../../types/company";
import {
  buildPromotionCalendar,
  calendarDateInTimeZone,
} from "./billing-commercial-promotion-calendar";
import { canonicalJson, serializePromotionSnapshot } from "./billing-commercial-promotion-snapshot";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE_RE = /^[A-Z][A-Z0-9_]{0,63}$/;
const TERMS_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;

export type NormalizedPromotionDraft = {
  promotionCode: string;
  displayName: string;
  description: string | null;
  adhesionOpensAt: Date | null;
  adhesionClosesAt: Date | null;
  billingPlanId: string;
  referenceCurrency: string;
  referenceMonthlyAmount: string;
  termsVersion: string;
  stages: BillingCommercialPromotionStageInput[];
  cancellationPolicyJson: string | null;
};

export type AdhesionIdempotencyRow = {
  promotionId: string;
  billingSubscriptionId: string | null;
  effectiveStartOn: string;
  companyId: string;
  createdByUserId: string;
};

export type AcceptanceIdempotencyRow = {
  adhesionId: string;
  acceptedByUserId: string;
  termsVersion: string;
  conditionsDigest: string;
};

const invalid = (code: string, message: string): AppError => new AppError(400, code, message);

export const normalizeUuid = (value: string, code: string, message: string): string => {
  const normalized = value.trim().toLowerCase();
  if (!UUID_RE.test(normalized)) {
    throw invalid(code, message);
  }
  return normalized;
};

export const assertIdempotencyKey = (value: string): string => {
  const trimmed = value.trim();
  if (trimmed.length < 8 || trimmed.length > 128 || /\s/.test(trimmed)) {
    throw invalid("BILLING_PROMOTION_INVALID_IDEMPOTENCY_KEY", "Clave de idempotencia inválida.");
  }
  return trimmed;
};

const parseOptionalInstant = (value: Date | string | null | undefined, label: string): Date | null => {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const instant = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(instant.getTime())) {
    throw invalid("BILLING_PROMOTION_INVALID_WINDOW", `${label} inválida.`);
  }
  return instant;
};

const assertWindow = (opensAt: Date | null, closesAt: Date | null): void => {
  if (opensAt && closesAt && closesAt.getTime() <= opensAt.getTime()) {
    throw invalid(
      "BILLING_PROMOTION_INVALID_WINDOW",
      "El cierre de adhesión debe ser posterior a la apertura.",
    );
  }
};

const assertStageKind = (value: string): BillingCommercialPromotionStageKind => {
  if (!BILLING_COMMERCIAL_PROMOTION_STAGE_KINDS.includes(value as BillingCommercialPromotionStageKind)) {
    throw invalid("BILLING_PROMOTION_INVALID_STAGE", "El tratamiento comercial de la etapa es inválido.");
  }
  return value as BillingCommercialPromotionStageKind;
};

const assertCommitmentFlag = (
  kind: BillingCommercialPromotionStageKind,
  contractualCommitment: boolean,
): void => {
  if (typeof contractualCommitment !== "boolean") {
    throw invalid("BILLING_PROMOTION_INVALID_STAGE", "El compromiso contractual de la etapa es inválido.");
  }
  if (kind === "TRIAL_NO_COMMITMENT" && contractualCommitment) {
    throw invalid(
      "BILLING_PROMOTION_INVALID_STAGE",
      "La prueba sin compromiso no puede marcar permanencia.",
    );
  }
  if (kind === "PAID_COMMITMENT" && !contractualCommitment) {
    throw invalid(
      "BILLING_PROMOTION_INVALID_STAGE",
      "El período pago con permanencia debe marcar compromiso contractual.",
    );
  }
};

export const commercialStatusSequence = (
  stages: readonly BillingCommercialPromotionStageInput[],
): CommercialStatusSequence => {
  const sorted = [...stages].sort((left, right) => left.stageOrder - right.stageOrder);
  const sequence: BillingCommercialPromotionCommercialStatus[] = [];
  for (const stage of sorted) {
    const status = stageKindToCommercialStatus(stage.stageKind);
    if (sequence[sequence.length - 1] !== status) {
      sequence.push(status);
    }
  }
  if (sequence.length === 0 || new Set(sequence).size !== sequence.length) {
    throw invalid(
      "BILLING_PROMOTION_INVALID_STAGES",
      "Cada tratamiento comercial puede aparecer una sola vez, en el orden configurado.",
    );
  }
  return sequence;
};

export const hasValidContractualAcceptance = (input: {
  acceptance: { termsVersion: string; conditionsDigest: string; acceptedAt?: Date } | null;
  adhesionTermsVersion: string;
  adhesionConditionsDigest: string;
  referenceNow?: Date;
}): boolean => {
  if (
    !input.acceptance ||
    input.acceptance.termsVersion.trim() !== input.adhesionTermsVersion.trim() ||
    input.acceptance.conditionsDigest.trim().toLowerCase() !==
      input.adhesionConditionsDigest.trim().toLowerCase()
  ) {
    return false;
  }
  if (input.referenceNow && input.acceptance.acceptedAt) {
    return input.acceptance.acceptedAt.getTime() <= input.referenceNow.getTime();
  }
  return true;
};

export const acceptanceRequiredBeforeCommercialStatus = (
  stages: readonly BillingCommercialPromotionStageInput[],
  target: BillingCommercialPromotionCommercialStatus,
): boolean => {
  const stage = [...stages]
    .sort((left, right) => left.stageOrder - right.stageOrder)
    .find((row) => stageKindToCommercialStatus(row.stageKind) === target);
  if (!stage) {
    return target === "PAID_COMMITMENT";
  }
  return stage.contractualCommitment || stage.stageKind === "PAID_COMMITMENT";
};

export const acceptanceGateResumeStatus = (
  from: BillingCommercialPromotionAdhesionStatus,
): BillingCommercialPromotionAdhesionStatus => from;

const assertContractualAcceptanceForCommercialTarget = (input: {
  stages: readonly BillingCommercialPromotionStageInput[];
  target: BillingCommercialPromotionCommercialStatus;
  acceptance: { termsVersion: string; conditionsDigest: string; acceptedAt?: Date } | null;
  adhesionTermsVersion: string;
  adhesionConditionsDigest: string;
  referenceNow: Date;
}): void => {
  if (!acceptanceRequiredBeforeCommercialStatus(input.stages, input.target)) {
    return;
  }
  if (
    !hasValidContractualAcceptance({
      acceptance: input.acceptance,
      adhesionTermsVersion: input.adhesionTermsVersion,
      adhesionConditionsDigest: input.adhesionConditionsDigest,
      referenceNow: input.referenceNow,
    })
  ) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ACCEPTANCE_REQUIRED",
      "La etapa comprometida requiere una aceptación contractual vigente.",
    );
  }
};

export const normalizeCancellationPolicySnapshot = (
  value: unknown,
): BillingCommercialPromotionCancellationPolicySnapshot | undefined => {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value !== "object") {
    throw invalid(
      "BILLING_PROMOTION_CANCELLATION_POLICY_INVALID",
      "La política de cancelación anticipada es inválida.",
    );
  }
  const kind = String((value as { kind?: string }).kind ?? "").toUpperCase();
  switch (kind) {
    case "NONE":
      return { kind: "NONE" };
    case "RECOVER_BONIFIED":
      return { kind: "RECOVER_BONIFIED" };
    case "FIXED_MONTHS": {
      const months = Number((value as { months?: number }).months);
      if (!Number.isInteger(months) || months < 1) {
        throw invalid(
          "BILLING_PROMOTION_CANCELLATION_POLICY_INVALID",
          "La política de penalidad por meses fijos es inválida.",
        );
      }
      return { kind: "FIXED_MONTHS", months };
    }
    case "PERCENT_REMAINING": {
      const percent = quantizeToSqlDecimal18_6(
        String((value as { percent?: string }).percent ?? "").trim(),
      );
      if (
        !isCommercialBenefitPercentInRange(percent) ||
        compareDecimal18_6(percent, "0") <= 0 ||
        compareDecimal18_6(percent, "100") > 0
      ) {
        throw invalid(
          "BILLING_PROMOTION_CANCELLATION_POLICY_INVALID",
          "La política de porcentaje pendiente es inválida.",
        );
      }
      return { kind: "PERCENT_REMAINING", percent };
    }
    default:
      throw invalid(
        "BILLING_PROMOTION_CANCELLATION_POLICY_INVALID",
        "La política de cancelación anticipada es inválida.",
      );
  }
};

export const normalizePromotionStages = (
  stages: readonly BillingCommercialPromotionStageInput[],
): BillingCommercialPromotionStageInput[] => {
  if (!Array.isArray(stages) || stages.length === 0) {
    throw invalid("BILLING_PROMOTION_INVALID_STAGES", "La promoción necesita al menos una etapa.");
  }
  const normalized = stages.map((stage) => {
    const stageKind = assertStageKind(String(stage.stageKind ?? ""));
    assertCommitmentFlag(stageKind, stage.contractualCommitment);
    if (!Number.isInteger(stage.stageOrder) || stage.stageOrder < 1) {
      throw invalid("BILLING_PROMOTION_INVALID_STAGES", "El orden de las etapas debe empezar en 1.");
    }
    if (
      !Number.isInteger(stage.periodCount) ||
      stage.periodCount < 1 ||
      stage.periodCount > BILLING_COMMERCIAL_PROMOTION_MAX_PERIODS_PER_STAGE
    ) {
      throw invalid(
        "BILLING_PROMOTION_INVALID_STAGES",
        "La duración de la etapa está fuera del rango permitido.",
      );
    }
    return {
      stageOrder: stage.stageOrder,
      stageKind,
      periodCount: stage.periodCount,
      contractualCommitment: stage.contractualCommitment,
    };
  });
  normalized.sort((left, right) => left.stageOrder - right.stageOrder);
  const orders = new Set<number>();
  for (let index = 0; index < normalized.length; index += 1) {
    const order = normalized[index].stageOrder;
    if (orders.has(order) || order !== index + 1) {
      throw invalid(
        "BILLING_PROMOTION_INVALID_STAGES",
        "El orden de las etapas debe ser correlativo desde 1, sin huecos ni duplicados.",
      );
    }
    orders.add(order);
  }
  commercialStatusSequence(normalized);
  return normalized;
};

export const normalizePromotionCode = (promotionCode: string): string => {
  const normalized = promotionCode.trim().toUpperCase();
  if (!CODE_RE.test(normalized)) {
    throw invalid(
      "BILLING_PROMOTION_INVALID_CODE",
      "El código de promoción debe usar mayúsculas, números o guion bajo.",
    );
  }
  return normalized;
};

export const normalizePromotionDraft = (input: {
  promotionCode: string;
  displayName: string;
  description?: string | null;
  adhesionOpensAt?: Date | string | null;
  adhesionClosesAt?: Date | string | null;
  billingPlanId: string;
  referenceCurrency: string;
  referenceMonthlyAmount: string;
  termsVersion: string;
  stages: readonly BillingCommercialPromotionStageInput[];
  cancellationPolicy?: unknown;
}): NormalizedPromotionDraft => {
  const promotionCode = normalizePromotionCode(input.promotionCode);
  const displayName = input.displayName.trim();
  if (displayName.length < 1 || displayName.length > 160) {
    throw invalid("BILLING_PROMOTION_INVALID_NAME", "El nombre de la promoción es inválido.");
  }
  const description = input.description?.trim() || null;
  if (description && description.length > 1000) {
    throw invalid("BILLING_PROMOTION_INVALID_NAME", "La descripción de la promoción es demasiado larga.");
  }
  const termsVersion = input.termsVersion.trim();
  if (!TERMS_RE.test(termsVersion)) {
    throw invalid("BILLING_PROMOTION_INVALID_TERMS_VERSION", "La versión de términos es inválida.");
  }
  const referenceCurrency = input.referenceCurrency.trim().toUpperCase();
  if (!CURRENCY_RE.test(referenceCurrency)) {
    throw invalid("BILLING_PROMOTION_INVALID_CURRENCY", "Moneda inválida.");
  }
  let referenceMonthlyAmount: string;
  try {
    referenceMonthlyAmount = quantizeToSqlDecimal18_6(input.referenceMonthlyAmount.trim());
  } catch (error) {
    if (error instanceof AppError) {
      throw invalid("BILLING_PROMOTION_INVALID_AMOUNT", "El precio contractual de referencia es inválido.");
    }
    throw error;
  }
  if (referenceMonthlyAmount.startsWith("-")) {
    throw invalid("BILLING_PROMOTION_INVALID_AMOUNT", "El precio contractual de referencia es inválido.");
  }
  const adhesionOpensAt = parseOptionalInstant(input.adhesionOpensAt, "La apertura de adhesión");
  const adhesionClosesAt = parseOptionalInstant(input.adhesionClosesAt, "El cierre de adhesión");
  assertWindow(adhesionOpensAt, adhesionClosesAt);
  return {
    promotionCode,
    displayName,
    description,
    adhesionOpensAt,
    adhesionClosesAt,
    billingPlanId: normalizeUuid(
      input.billingPlanId,
      "BILLING_PROMOTION_INVALID_ID",
      "El plan comercial es inválido.",
    ),
    referenceCurrency,
    referenceMonthlyAmount,
    termsVersion,
    stages: normalizePromotionStages(input.stages),
    cancellationPolicyJson: (() => {
      const policy = normalizeCancellationPolicySnapshot(input.cancellationPolicy);
      return policy ? canonicalJson(policy) : null;
    })(),
  };
};

export const assertPromotionMutableDraft = (status: BillingCommercialPromotionStatus, adhesionCount: number): void => {
  if (status !== "DRAFT" || adhesionCount > 0) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_NOT_DRAFT",
      "Las condiciones económicas solo pueden editarse en un borrador sin adhesiones.",
    );
  }
};

const windowClosed = (closesAt: Date | null, referenceNow: Date): boolean =>
  closesAt !== null && referenceNow.getTime() >= closesAt.getTime();

export const assertPromotionTransition = (input: {
  operation?: "publish" | "pause" | "resume" | "expire" | "archive";
  current: BillingCommercialPromotionStatus;
  target: BillingCommercialPromotionStatus;
  adhesionClosesAt: Date | null;
  referenceNow: Date;
  stageCount: number;
}): { changed: boolean } => {
  if (input.operation === "publish" && input.current !== "DRAFT" && input.current !== "ACTIVE") {
    throw new AppError(
      409,
      "BILLING_PROMOTION_INVALID_TRANSITION",
      "Solo un borrador puede publicarse.",
    );
  }
  if (input.operation === "resume" && input.current !== "PAUSED" && input.current !== "ACTIVE") {
    throw new AppError(
      409,
      "BILLING_PROMOTION_INVALID_TRANSITION",
      "Solo una promoción en pausa puede reanudarse.",
    );
  }
  if (input.current === input.target) {
    return { changed: false };
  }
  const allowed = BILLING_COMMERCIAL_PROMOTION_STATUS_TRANSITIONS[input.current];
  if (!allowed.includes(input.target)) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_INVALID_TRANSITION",
      "La transición de estado de la promoción no está permitida.",
    );
  }
  if (input.target === "ACTIVE") {
    if (input.stageCount < 1) {
      throw invalid("BILLING_PROMOTION_INVALID_STAGES", "No se puede publicar una promoción sin etapas.");
    }
    if (windowClosed(input.adhesionClosesAt, input.referenceNow)) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_PUBLISH_WINDOW_CLOSED",
        "La ventana de adhesión ya cerró.",
      );
    }
  }
  return { changed: true };
};

export const promotionEventTypeFor = (
  from: BillingCommercialPromotionStatus,
  to: BillingCommercialPromotionStatus,
): "PUBLISHED" | "PAUSED" | "RESUMED" | "EXPIRED" | "ARCHIVED" => {
  if (from === "DRAFT" && to === "ACTIVE") {
    return "PUBLISHED";
  }
  if (from === "PAUSED" && to === "ACTIVE") {
    return "RESUMED";
  }
  if (to === "PAUSED") {
    return "PAUSED";
  }
  if (to === "EXPIRED") {
    return "EXPIRED";
  }
  return "ARCHIVED";
};

export const assertPromotionAdhesionEligible = (input: {
  status: BillingCommercialPromotionStatus;
  adhesionOpensAt: Date | null;
  adhesionClosesAt: Date | null;
  referenceNow: Date;
}): void => {
  if (input.status !== "ACTIVE") {
    throw new AppError(
      409,
      "BILLING_PROMOTION_NOT_ACTIVE",
      "La promoción no admite adhesiones en su estado actual.",
    );
  }
  if (input.adhesionOpensAt && input.referenceNow.getTime() < input.adhesionOpensAt.getTime()) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_OUTSIDE_ADHESION_WINDOW",
      "La promoción todavía no admite adhesiones.",
    );
  }
  if (windowClosed(input.adhesionClosesAt, input.referenceNow)) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_OUTSIDE_ADHESION_WINDOW",
      "La ventana de adhesión de la promoción ya cerró.",
    );
  }
};

export const assertPersistedCalendarMatches = (
  snapshot: BillingCommercialPromotionConditionsSnapshot,
  stages: readonly BillingCommercialPromotionCalendarStage[],
): void => {
  if (canonicalJson(snapshot.calendar.stages) !== canonicalJson(stages)) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_SNAPSHOT_INTEGRITY",
      "El calendario persistido no coincide con las condiciones aceptadas.",
    );
  }
};

export const assertSameCompany = (resourceCompanyId: string, requestedCompanyId: string): void => {
  if (resourceCompanyId.trim().toLowerCase() !== requestedCompanyId.trim().toLowerCase()) {
    throw new AppError(404, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "Adhesión no encontrada.");
  }
};

export const resolveAdhesionCreate = (input: {
  existingByKey: AdhesionIdempotencyRow | null;
  existingForPromotion: { id: string } | null;
  companyId: string;
  promotionId: string;
  billingSubscriptionId: string;
  effectiveStartOn: string;
  actorUserId: string;
}): "replay" | "create" => {
  const subscriptionId = input.billingSubscriptionId.trim().toLowerCase();
  if (input.existingByKey) {
    const existingSubscription = input.existingByKey.billingSubscriptionId?.trim().toLowerCase() ?? null;
    if (
      input.existingByKey.companyId.trim().toLowerCase() !== input.companyId ||
      input.existingByKey.promotionId.trim().toLowerCase() !== input.promotionId ||
      input.existingByKey.effectiveStartOn !== input.effectiveStartOn ||
      input.existingByKey.createdByUserId.trim().toLowerCase() !== input.actorUserId ||
      existingSubscription !== subscriptionId
    ) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
        "La clave de idempotencia ya se usó con otras condiciones.",
      );
    }
    return "replay";
  }
  if (input.existingForPromotion) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ADHESION_EXISTS",
      "La empresa ya tiene una adhesión a esta promoción.",
    );
  }
  return "create";
};

export const buildAdhesionConditions = (input: {
  promotionId: string;
  promotionCode: string;
  termsVersion: string;
  billingPlanId: string;
  billingPlanCode: string;
  referenceCurrency: string;
  referenceMonthlyAmount: string;
  stages: readonly BillingCommercialPromotionStageInput[];
  effectiveStartOn: string;
  timeZone?: string;
  cancellationPolicy?: unknown;
}): {
  snapshot: BillingCommercialPromotionConditionsSnapshot;
  calendar: BillingCommercialPromotionCalendar;
  json: string;
  digest: string;
} => {
  const stages = normalizePromotionStages(input.stages);
  const calendar = buildPromotionCalendar({
    effectiveStartOn: input.effectiveStartOn,
    stages,
    timeZone: input.timeZone,
  });
  const cancellationPolicy = normalizeCancellationPolicySnapshot(input.cancellationPolicy);
  const snapshot: BillingCommercialPromotionConditionsSnapshot = {
    schemaVersion: BILLING_COMMERCIAL_PROMOTION_CONDITIONS_SCHEMA_VERSION,
    promotionId: input.promotionId.trim().toLowerCase(),
    promotionCode: input.promotionCode,
    termsVersion: input.termsVersion,
    billingPlanId: input.billingPlanId.trim().toLowerCase(),
    billingPlanCode: input.billingPlanCode.trim().toUpperCase(),
    referenceCurrency: input.referenceCurrency.trim().toUpperCase(),
    referenceMonthlyAmount: quantizeToSqlDecimal18_6(input.referenceMonthlyAmount),
    stages,
    calendar,
    ...(cancellationPolicy ? { cancellationPolicy } : {}),
  };
  const stored = serializePromotionSnapshot(snapshot);
  return { snapshot, calendar, json: stored.json, digest: stored.digest };
};

const nextCommercialStatus = (
  sequence: CommercialStatusSequence,
  current: BillingCommercialPromotionCommercialStatus,
): BillingCommercialPromotionCommercialStatus | null => {
  const index = sequence.indexOf(current);
  if (index < 0) {
    return null;
  }
  return sequence[index + 1] ?? null;
};

export const assertPlanActiveForNewAdhesion = (isActive: boolean): void => {
  if (!isActive) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_PLAN_INACTIVE",
      "El plan comercial no está activo para nuevas adhesiones.",
    );
  }
};

export const assertPromotionCompanyOperatorAuthority = (input: {
  companyId: string;
  companyStatus: string | null;
  membership: { companyId: string; status: string; role: string } | null;
}): void => {
  const membershipCompanyId = input.membership?.companyId.trim().toLowerCase() ?? "";
  if (
    !input.membership ||
    input.membership.status !== "ACTIVE" ||
    membershipCompanyId !== input.companyId ||
    input.companyStatus !== "ACTIVE"
  ) {
    throw new AppError(
      403,
      "BILLING_PROMOTION_ACCEPTANCE_FORBIDDEN",
      "El usuario no puede aceptar condiciones por esta empresa.",
    );
  }
  if (!roleHasPermission(input.membership.role as CompanyRole, "company:settings:update")) {
    throw new AppError(
      403,
      "BILLING_PROMOTION_ACCEPTANCE_FORBIDDEN",
      "El rol no puede prestar conformidad contractual.",
    );
  }
};

export const assertContractualAcceptanceAuthority = assertPromotionCompanyOperatorAuthority;

export const assertAdhesionEventReplay = (input: {
  event: {
    adhesionId: string;
    eventType: string;
    toStatus: string | null;
    actorUserId: string;
  } | null;
  adhesionId: string;
  actorUserId: string;
  eventType: string;
  toStatus: string;
}): "replay" | "absent" => {
  if (!input.event) {
    return "absent";
  }
  const same =
    input.event.adhesionId.trim().toLowerCase() === input.adhesionId &&
    input.event.eventType === input.eventType &&
    input.event.toStatus === input.toStatus &&
    input.event.actorUserId.trim().toLowerCase() === input.actorUserId;
  if (!same) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
      "La clave de idempotencia ya se usó para otra operación.",
    );
  }
  return "replay";
};

const stageStartsOn = (
  stages: readonly (BillingCommercialPromotionStageInput & { startsOn?: string })[],
  status: BillingCommercialPromotionCommercialStatus,
): string => {
  const match = [...stages]
    .filter((stage) => stageKindToCommercialStatus(stage.stageKind) === status)
    .sort((left, right) => left.stageOrder - right.stageOrder)[0];
  if (!match?.startsOn) {
    throw new AppError(
      500,
      "BILLING_PROMOTION_CALENDAR_GAP",
      "La etapa comercial no tiene fecha de inicio.",
    );
  }
  return match.startsOn;
};

const assertTransitionTiming = (input: {
  to: BillingCommercialPromotionAdhesionStatus;
  stages: readonly (BillingCommercialPromotionStageInput & { startsOn?: string })[];
  referenceNow: Date;
  timeZone?: string;
  calendarEndsOn: string;
}): void => {
  const today = calendarDateInTimeZone(
    input.referenceNow,
    input.timeZone ?? BILLING_COMMERCIAL_PROMOTION_TIMEZONE,
  );
  if (input.to === "COMPLETED") {
    if (today < input.calendarEndsOn) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_CALENDAR_OPEN",
        "La adhesión no puede completarse antes de que termine su calendario.",
      );
    }
    return;
  }
  if (input.to !== "TRIAL" && input.to !== "BONIFIED" && input.to !== "PAID_COMMITMENT") {
    return;
  }
  if (today < stageStartsOn(input.stages, input.to)) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_STAGE_NOT_STARTED",
      "La etapa comercial todavía no está vigente.",
    );
  }
};

export const assertAdhesionTransition = (input: {
  from: BillingCommercialPromotionAdhesionStatus;
  to: BillingCommercialPromotionAdhesionStatus;
  acceptanceResumeStatus: BillingCommercialPromotionAdhesionStatus | null;
  stages: readonly (BillingCommercialPromotionStageInput & { startsOn?: string })[];
  referenceNow: Date;
  timeZone?: string;
  calendarEndsOn: string;
  acceptance: { termsVersion: string; conditionsDigest: string; acceptedAt?: Date } | null;
  adhesionTermsVersion: string;
  adhesionConditionsDigest: string;
}): { acceptanceResumeStatus: BillingCommercialPromotionAdhesionStatus | null } => {
  if (input.from === "COMPLETED" || input.from === "CANCELLED") {
    throw new AppError(409, "BILLING_PROMOTION_ADHESION_TERMINAL", "La adhesión ya está cerrada.");
  }
  if (input.to === input.from) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
      "La adhesión ya está en ese estado.",
    );
  }
  if (input.to === "CANCELLED") {
    throw new AppError(
      409,
      "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
      "La cancelación se registra con la operación de cancelación.",
    );
  }
  const sequence = commercialStatusSequence(input.stages);
  const first = sequence[0];
  const last = sequence[sequence.length - 1];

  if (input.to === "AWAITING_ACCEPTANCE") {
    if (
      input.from !== "PENDING" &&
      input.from !== "TRIAL" &&
      input.from !== "BONIFIED" &&
      input.from !== "PAID_COMMITMENT"
    ) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
        "No se puede pedir aceptación desde este estado.",
      );
    }
    return { acceptanceResumeStatus: input.from };
  }

  if (input.from === "AWAITING_ACCEPTANCE") {
    const proof = input.acceptance;
    if (
      !proof ||
      proof.termsVersion !== input.adhesionTermsVersion ||
      proof.conditionsDigest !== input.adhesionConditionsDigest
    ) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_ACCEPTANCE_REQUIRED",
        "No se puede salir de la aceptación sin una conformidad vigente.",
      );
    }
    const resume = input.acceptanceResumeStatus;
    const allowed =
      resume === "PENDING"
        ? input.to === first
        : resume === "TRIAL" || resume === "BONIFIED" || resume === "PAID_COMMITMENT"
          ? input.to === resume
          : false;
    if (!allowed) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
        "La salida de la aceptación no vuelve a la etapa suspendida.",
      );
    }
    assertTransitionTiming(input);
    return { acceptanceResumeStatus: null };
  }

  if (input.to === "COMPLETED") {
    if (input.from !== last) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
        "Solo se puede completar la adhesión al final de sus etapas.",
      );
    }
    assertTransitionTiming(input);
    return { acceptanceResumeStatus: null };
  }

  if (input.from === "PENDING") {
    if (input.to !== first) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
        "La adhesión debe entrar por la primera etapa configurada.",
      );
    }
    assertContractualAcceptanceForCommercialTarget({
      stages: input.stages,
      target: input.to as BillingCommercialPromotionCommercialStatus,
      acceptance: input.acceptance,
      adhesionTermsVersion: input.adhesionTermsVersion,
      adhesionConditionsDigest: input.adhesionConditionsDigest,
      referenceNow: input.referenceNow,
    });
    assertTransitionTiming(input);
    return { acceptanceResumeStatus: null };
  }

  if (input.from !== "TRIAL" && input.from !== "BONIFIED" && input.from !== "PAID_COMMITMENT") {
    throw new AppError(
      409,
      "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
      "La transición de estado de la adhesión no está permitida.",
    );
  }
  const next = nextCommercialStatus(sequence, input.from);
  if (input.to !== next) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
      "La transición saltea una etapa configurada.",
    );
  }
  assertContractualAcceptanceForCommercialTarget({
    stages: input.stages,
    target: input.to,
    acceptance: input.acceptance,
    adhesionTermsVersion: input.adhesionTermsVersion,
    adhesionConditionsDigest: input.adhesionConditionsDigest,
    referenceNow: input.referenceNow,
  });
  assertTransitionTiming(input);
  return { acceptanceResumeStatus: null };
};

export const assertAdhesionCancellation = (input: {
  from: BillingCommercialPromotionAdhesionStatus;
  reason: string;
  idempotencyKey: string;
  adhesionIdempotencyKey: string;
}): { reason: string; idempotencyKey: string } => {
  if (input.from === "COMPLETED" || input.from === "CANCELLED") {
    throw new AppError(409, "BILLING_PROMOTION_ADHESION_TERMINAL", "La adhesión ya está cerrada.");
  }
  const reason = input.reason.trim();
  if (reason.length < 1 || reason.length > 400) {
    throw invalid("BILLING_PROMOTION_CANCEL_REASON_REQUIRED", "La cancelación requiere un motivo.");
  }
  const idempotencyKey = assertIdempotencyKey(input.idempotencyKey);
  if (idempotencyKey === input.adhesionIdempotencyKey) {
    throw invalid(
      "BILLING_PROMOTION_INVALID_IDEMPOTENCY_KEY",
      "La cancelación necesita una clave distinta de la adhesión.",
    );
  }
  return { reason, idempotencyKey };
};

export const resolveAcceptance = (input: {
  adhesionId: string;
  adhesionStatus: BillingCommercialPromotionAdhesionStatus;
  adhesionTermsVersion: string;
  adhesionDigest: string;
  adhesionSnapshotJson: string;
  acceptedByUserId: string;
  termsVersion?: string | null;
  conditionsDigest?: string | null;
  existingByKey: AcceptanceIdempotencyRow | null;
  existingForAdhesion: AcceptanceIdempotencyRow | null;
}): "replay" | "create" => {
  const matches = (row: AcceptanceIdempotencyRow): boolean =>
    row.adhesionId.trim().toLowerCase() === input.adhesionId &&
    row.acceptedByUserId.trim().toLowerCase() === input.acceptedByUserId &&
    row.termsVersion === input.adhesionTermsVersion &&
    row.conditionsDigest === input.adhesionDigest;

  if (!input.termsVersion || !input.conditionsDigest) {
    throw invalid(
      "BILLING_PROMOTION_ACCEPTANCE_PROOF_REQUIRED",
      "La aceptación debe incluir la versión de términos y la huella de las condiciones.",
    );
  }
  if (input.termsVersion && input.termsVersion !== input.adhesionTermsVersion) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ACCEPTANCE_IMMUTABLE",
      "La versión de términos no coincide con la adhesión.",
    );
  }
  if (input.conditionsDigest && input.conditionsDigest !== input.adhesionDigest) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ACCEPTANCE_IMMUTABLE",
      "Las condiciones aceptadas no coinciden con el snapshot de la adhesión.",
    );
  }

  if (input.existingByKey) {
    if (!matches(input.existingByKey)) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
        "La clave de idempotencia ya se usó para otra aceptación.",
      );
    }
    return "replay";
  }

  if (input.existingForAdhesion) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ACCEPTANCE_CONFLICT",
      "La adhesión ya tiene una aceptación contractual.",
    );
  }

  if (input.adhesionStatus === "CANCELLED" || input.adhesionStatus === "COMPLETED") {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ACCEPTANCE_NOT_ALLOWED",
      "No se puede registrar una aceptación sobre una adhesión cerrada.",
    );
  }

  if (input.adhesionSnapshotJson.trim().length === 0) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_SNAPSHOT_INTEGRITY",
      "La adhesión no tiene condiciones para aceptar.",
    );
  }
  return "create";
};
