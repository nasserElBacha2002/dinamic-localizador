export type MarketingBlogIntegrationConfigInput = {
  integrationApiRequested: boolean;
  credentialPepper: string | undefined;
  nodeEnv: string;
  jwtSecret: string;
};

export type MarketingBlogIntegrationConfig = {
  integrationApiEnabled: boolean;
  credentialPepper: string;
  /** Present when integration was requested in production but pepper was missing. */
  integrationDisabledDueToMissingPepper: boolean;
};

export const resolveMarketingBlogIntegrationConfig = (
  input: MarketingBlogIntegrationConfigInput,
): MarketingBlogIntegrationConfig => {
  const explicitPepper = input.credentialPepper?.trim() || undefined;
  const devFallbackPepper = `dev-marketing-blog-pepper-${input.jwtSecret.slice(0, 24)}`;

  let integrationApiEnabled = input.integrationApiRequested;
  let integrationDisabledDueToMissingPepper = false;

  if (input.integrationApiRequested && !explicitPepper) {
    if (input.nodeEnv === "production") {
      integrationApiEnabled = false;
      integrationDisabledDueToMissingPepper = true;
    }
  }

  return {
    integrationApiEnabled,
    credentialPepper: explicitPepper ?? devFallbackPepper,
    integrationDisabledDueToMissingPepper,
  };
};