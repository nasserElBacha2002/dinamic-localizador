import {
  defaultTrialWhatsappCompanyDailyOutbounds,
  defaultTrialWhatsappDailyOutbounds,
  defaultTrialWhatsappDailyTurns,
  defaultTrialWhatsappWeeklyOutbounds,
  defaultTrialWhatsappWeeklyTurns,
} from "../../constants/billing-trial";
import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";
import type { WhatsAppQuotaPolicy } from "../../types/whatsapp-usage-quota";

const capQuota = (current: number, trialCap: number): number =>
  Math.min(current, trialCap);

export const applyActiveTrialWhatsAppQuotaOverlay = (
  policy: WhatsAppQuotaPolicy,
  billingPolicy: CompanyBillingPolicy,
): WhatsAppQuotaPolicy => {
  if (billingPolicy.operationalRestriction !== "TRIAL_LIMITS") {
    return policy;
  }

  return {
    ...policy,
    mode: "ENFORCE",
    trialIndependentEnforce: true,
    dailyTurns: capQuota(policy.dailyTurns, defaultTrialWhatsappDailyTurns()),
    weeklyTurns: capQuota(policy.weeklyTurns, defaultTrialWhatsappWeeklyTurns()),
    dailyOutbounds: capQuota(policy.dailyOutbounds, defaultTrialWhatsappDailyOutbounds()),
    weeklyOutbounds: capQuota(policy.weeklyOutbounds, defaultTrialWhatsappWeeklyOutbounds()),
    companyDailyOutbounds: capQuota(
      policy.companyDailyOutbounds,
      defaultTrialWhatsappCompanyDailyOutbounds(),
    ),
  };
};