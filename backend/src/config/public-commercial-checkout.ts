import { env } from "./env";
import { resolvePublicCommercialCheckoutSimulationEnabled } from "./resolve-public-commercial-checkout-simulation";

export { resolvePublicCommercialCheckoutSimulationEnabled };

/**
 * Simulation checkout is forcibly disabled in production regardless of env flags.
 */
export const publicCommercialCheckoutConfig = {
  isSimulationEnabled(): boolean {
    return resolvePublicCommercialCheckoutSimulationEnabled({
      nodeEnv: env.NODE_ENV,
      parsedFlag: env.PUBLIC_COMMERCIAL_CHECKOUT_SIMULATION_ENABLED,
      rawEnvValue: process.env.PUBLIC_COMMERCIAL_CHECKOUT_SIMULATION_ENABLED,
    });
  },
};

export const isPublicCommercialCheckoutSimulationEnabled = (): boolean =>
  publicCommercialCheckoutConfig.isSimulationEnabled();