import { billingFinancialBankTransferConfig } from "./billing-financial-bank-transfer";
import { env } from "./env";
import { resolvePublicCommercialCheckoutSimulationEnabled } from "./resolve-public-commercial-checkout-simulation";

export { resolvePublicCommercialCheckoutSimulationEnabled };

export type PublicCheckoutPaymentModality = "SIMULATION" | "BANK_TRANSFER" | "DISABLED";

/**
 * Simulation checkout is forcibly disabled in production regardless of env flags.
 * Bank transfer requires PUBLIC_COMMERCIAL_BANK_TRANSFER_ENABLED and valid bank JSON.
 */
export const publicCommercialCheckoutConfig = {
  isSimulationEnabled(): boolean {
    return resolvePublicCommercialCheckoutSimulationEnabled({
      nodeEnv: env.NODE_ENV,
      parsedFlag: env.PUBLIC_COMMERCIAL_CHECKOUT_SIMULATION_ENABLED,
      rawEnvValue: process.env.PUBLIC_COMMERCIAL_CHECKOUT_SIMULATION_ENABLED,
    });
  },

  isBankTransferEnabled(): boolean {
    return Boolean(env.PUBLIC_COMMERCIAL_BANK_TRANSFER_ENABLED);
  },

  resolvePaymentModality(): PublicCheckoutPaymentModality {
    if (this.isSimulationEnabled()) {
      return "SIMULATION";
    }
    if (this.isBankTransferEnabled() && billingFinancialBankTransferConfig.isBankAccountsConfigured()) {
      return "BANK_TRANSFER";
    }
    return "DISABLED";
  },

  isCheckoutEnabled(): boolean {
    return this.resolvePaymentModality() !== "DISABLED";
  },
};

export const isPublicCommercialCheckoutSimulationEnabled = (): boolean =>
  publicCommercialCheckoutConfig.isSimulationEnabled();