import {
  BILLING_LAUNCH_FIXED_MONTHLY_USD,
  BILLING_LAUNCH_PLAN_CODE,
} from "../../constants/billing-launch-plan";
import type { BillingCommercialPromotionStageInput } from "../../types/billing-commercial-promotion";

/**
 * Argentina 2027 campaign as an inactive test fixture.
 * Do not seed or activate this promotion from a migration.
 *
 * Phase 2 still has to decide ARS conversion, quote source, price freeze, penalties,
 * delinquency suspension, automatic stage changes, eligibility, plan capabilities,
 * adhesion deadline, and renewal after the commitment. This fixture does not decide them.
 */
export const ARGENTINA_LAUNCH_2027_FIXTURE = {
  promotionCode: "ARGENTINA_LAUNCH_2027",
  displayName: "Lanzamiento Argentina 2027",
  description: "Fixture de prueba inactivo. No activar en producción.",
  status: "DRAFT" as const,
  activation: "INACTIVE_FIXTURE_ONLY" as const,
  billingPlanCode: BILLING_LAUNCH_PLAN_CODE,
  referenceCurrency: "USD" as const,
  referenceMonthlyAmount: BILLING_LAUNCH_FIXED_MONTHLY_USD,
  termsVersion: "AR-2027-v1",
  /**
   * Contractual calendar (15 months from effective start):
   * - Month 1: trial without commitment.
   * - Months 2–3: bonified after contractual acceptance (commitment, not billing).
   * - Months 4–15: twelve paid billing periods (facturación).
   */
  stages: [
    {
      stageOrder: 1,
      stageKind: "TRIAL_NO_COMMITMENT",
      periodCount: 1,
      contractualCommitment: false,
    },
    {
      stageOrder: 2,
      stageKind: "BONIFIED",
      periodCount: 2,
      contractualCommitment: true,
    },
    {
      stageOrder: 3,
      stageKind: "PAID_COMMITMENT",
      periodCount: 12,
      contractualCommitment: true,
    },
  ] satisfies readonly BillingCommercialPromotionStageInput[],
};
