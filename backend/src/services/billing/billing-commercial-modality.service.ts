import sql from "mssql";
import { getPool } from "../../database/connection";
import { billingCompanyExemptionRepository } from "../../repositories/billing/billing-company-exemption.repository";
import { billingCommercialModalityRepository } from "../../repositories/billing/billing-commercial-modality.repository";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";
import type { CommercialModality } from "../../constants/commercial-modality";
import {
  findProtectedStrategicExemptionByCompanyId,
  normalizeCompanyId,
} from "../../utils/billing/protected-company-exemption";

const isPermanentExemptionRevoked = async (
  exemptionId: string,
  transaction: sql.Transaction | null,
): Promise<boolean> => {
  if (transaction) {
    const revoked = await billingCompanyExemptionRepository.findPermanentRevocationByExemptionIdInTransaction(
      transaction,
      exemptionId,
    );
    return revoked != null;
  }
  const result = await getPool()
    .request()
    .input("exemptionId", sql.UniqueIdentifier, exemptionId)
    .query(`
      SELECT TOP 1 1 AS found
      FROM dbo.billing_company_permanent_exemption_revocations
      WHERE exemption_id = @exemptionId
    `);
  return Boolean(result.recordset[0]);
};

const resolveModality = async (
  companyId: string,
  at: Date,
  transaction: sql.Transaction | null,
): Promise<CompanyBillingPolicy> => {
  const normalizedId = normalizeCompanyId(companyId);
  const strategic = findProtectedStrategicExemptionByCompanyId(normalizedId);
  const permanent = transaction
    ? await billingCompanyExemptionRepository.findOpenPermanentByCompanyIdInTransaction(
        transaction,
        normalizedId,
      )
    : await billingCompanyExemptionRepository.findOpenPermanentByCompanyId(normalizedId);

  const basePaid = (): Omit<
    CompanyBillingPolicy,
    | "commercialModality"
    | "operationalRestriction"
    | "trialEndsAt"
    | "trialStartedAt"
    | "financialSuspensionActive"
    | "financialSuspensionStartedAt"
  > => ({
    companyId: normalizedId,
    isExempt: false,
    exemptionReason: null,
    requiresPayment: true,
    enforceSeatLimit: true,
    allowCommercialSuspension: false,
  });

  const withFinancialSuspensionDefaults = (
    policy: Omit<
      CompanyBillingPolicy,
      "financialSuspensionActive" | "financialSuspensionStartedAt"
    >,
  ): CompanyBillingPolicy => ({
    ...policy,
    financialSuspensionActive: false,
    financialSuspensionStartedAt: null,
  });

  if (strategic) {
    const exemptionReason = permanent?.exemptionReason ?? strategic.exemptionReason;
    return withFinancialSuspensionDefaults({
      companyId: normalizedId,
      isExempt: true,
      exemptionReason,
      requiresPayment: false,
      enforceSeatLimit: false,
      allowCommercialSuspension: false,
      commercialModality: "EXEMPTION_PERM",
      operationalRestriction: "NONE",
      trialEndsAt: null,
      trialStartedAt: null,
    });
  }

  if (permanent && !(await isPermanentExemptionRevoked(permanent.id, transaction))) {
    return withFinancialSuspensionDefaults({
      companyId: normalizedId,
      isExempt: true,
      exemptionReason: permanent.exemptionReason,
      requiresPayment: false,
      enforceSeatLimit: false,
      allowCommercialSuspension: false,
      commercialModality: "EXEMPTION_PERM",
      operationalRestriction: "NONE",
      trialEndsAt: null,
      trialStartedAt: null,
    });
  }

  const temporary = await billingCommercialModalityRepository.findVigentTemporaryExemption(
    normalizedId,
    at,
    transaction,
  );
  if (temporary) {
    return withFinancialSuspensionDefaults({
      companyId: normalizedId,
      isExempt: true,
      exemptionReason: temporary.exemptionReason,
      requiresPayment: false,
      enforceSeatLimit: false,
      allowCommercialSuspension: false,
      commercialModality: "EXEMPTION_TEMP",
      operationalRestriction: "NONE",
      trialEndsAt: temporary.expiresAt,
      trialStartedAt: temporary.createdAt,
    });
  }

  const paid = await billingCommercialModalityRepository.findPaidActiveSubscriptionAt(
    normalizedId,
    at,
    transaction,
  );
  if (paid) {
    const plan = await billingPlanRepository.findByIdInTransaction(
      transaction,
      paid.subscription.billingPlanId,
    );
    const modality: CommercialModality = plan?.planKind === "CUSTOM" ? "CUSTOM" : "STANDARD";
    return withFinancialSuspensionDefaults({
      ...basePaid(),
      commercialModality: modality,
      operationalRestriction: "NONE",
      trialEndsAt: null,
      trialStartedAt: null,
    });
  }

  const activeTrial = await billingCommercialModalityRepository.findActiveTrialTerm(
    normalizedId,
    at,
    transaction,
  );
  if (activeTrial?.term.effectiveTo) {
    return withFinancialSuspensionDefaults({
      ...basePaid(),
      requiresPayment: false,
      enforceSeatLimit: true,
      commercialModality: "TRIAL",
      operationalRestriction: "TRIAL_LIMITS",
      trialEndsAt: activeTrial.term.effectiveTo,
      trialStartedAt: activeTrial.term.effectiveFrom,
    });
  }

  const expiredTrial = await billingCommercialModalityRepository.findMostRecentExpiredTrialTerm(
    normalizedId,
    at,
    transaction,
  );
  if (expiredTrial?.effectiveTo) {
    return withFinancialSuspensionDefaults({
      ...basePaid(),
      requiresPayment: true,
      enforceSeatLimit: true,
      commercialModality: "TRIAL_EXPIRED_READ_ONLY",
      operationalRestriction: "TRIAL_EXPIRED_READ_ONLY",
      trialEndsAt: expiredTrial.effectiveTo,
      trialStartedAt: expiredTrial.effectiveFrom,
    });
  }

  const hadTrialHistory = await billingCommercialModalityRepository.hasTrialContractHistory(
    normalizedId,
    transaction,
  );
  if (hadTrialHistory) {
    return withFinancialSuspensionDefaults({
      ...basePaid(),
      requiresPayment: true,
      enforceSeatLimit: true,
      commercialModality: "TRIAL_EXPIRED_READ_ONLY",
      operationalRestriction: "TRIAL_EXPIRED_READ_ONLY",
      trialEndsAt: null,
      trialStartedAt: null,
    });
  }

  return withFinancialSuspensionDefaults({
    ...basePaid(),
    commercialModality: "LEGACY_UNMARKED",
    operationalRestriction: "NONE",
    trialEndsAt: null,
    trialStartedAt: null,
  });
};

export const billingCommercialModalityService = {
  async resolveCompanyBillingPolicy(
    companyId: string,
    at: Date = new Date(),
  ): Promise<CompanyBillingPolicy> {
    return resolveModality(companyId, at, null);
  },

  async resolveCompanyBillingPolicyInTransaction(
    transaction: sql.Transaction,
    companyId: string,
    at: Date = new Date(),
  ): Promise<CompanyBillingPolicy> {
    return resolveModality(companyId, at, transaction);
  },
};