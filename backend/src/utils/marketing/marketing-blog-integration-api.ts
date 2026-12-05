import { env } from "../../config/env";
import { AppError } from "../../errors/app-error";

const readIntegrationApiEnabled = (): boolean => {
  const raw = process.env.MARKETING_BLOG_INTEGRATION_API_ENABLED?.trim().toLowerCase();
  if (raw === "true" || raw === "1") {
    return true;
  }
  if (raw === "false" || raw === "0") {
    return false;
  }
  return env.MARKETING_BLOG_INTEGRATION_API_ENABLED;
};

export const isMarketingBlogIntegrationApiEnabled = (): boolean => readIntegrationApiEnabled();

export const assertMarketingBlogIntegrationApiEnabled = (): void => {
  if (!readIntegrationApiEnabled()) {
    throw new AppError(
      403,
      "MARKETING_BLOG_INTEGRATION_API_DISABLED",
      "La API de integración del blog no está habilitada.",
    );
  }
};