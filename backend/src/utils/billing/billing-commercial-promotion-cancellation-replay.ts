import { AppError } from "../../errors/app-error";
import type { BillingCommercialPromotionAdhesionEventRecord } from "../../types/billing-commercial-promotion";
import type { PromotionCancellationPenaltyAssessment } from "../../types/billing-commercial-promotion-lifecycle";

export type CancellationRequestEventPayload = {
  reason?: string;
  penaltyPreview?: PromotionCancellationPenaltyAssessment;
};

export const parseCancellationRequestEventPayload = (
  payloadJson: string | null,
): CancellationRequestEventPayload | null => {
  if (!payloadJson) {
    return null;
  }
  try {
    return JSON.parse(payloadJson) as CancellationRequestEventPayload;
  } catch {
    return null;
  }
};

export const assertCancellationRequestReplayPayload = (input: {
  event: BillingCommercialPromotionAdhesionEventRecord;
  adhesionId: string;
  actorUserId: string;
  reason: string;
}): PromotionCancellationPenaltyAssessment => {
  if (input.event.adhesionId.toLowerCase() !== input.adhesionId.toLowerCase()) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
      "La clave de idempotencia ya se usó para otra operación.",
    );
  }
  if (input.event.actorUserId.toLowerCase() !== input.actorUserId.toLowerCase()) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
      "La clave de idempotencia ya se usó para otra operación.",
    );
  }
  const payload = parseCancellationRequestEventPayload(input.event.payloadJson);
  const storedReason = payload?.reason?.trim() ?? "";
  if (storedReason !== input.reason.trim()) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
      "La clave de idempotencia ya se usó con otro motivo.",
    );
  }
  if (!payload?.penaltyPreview) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
      "La solicitud de baja original no incluye evaluación contractual.",
    );
  }
  return payload.penaltyPreview;
};