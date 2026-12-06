import { env } from "../../config/env";
import { normalizeMarketingWebsitePublicOriginInput } from "./marketing-website-public-origin-validation";

export { normalizeMarketingWebsitePublicOriginInput } from "./marketing-website-public-origin-validation";

export const resolveMarketingWebsitePublicOrigin = (): string => {
  const configured =
    env.MARKETING_WEBSITE_PUBLIC_ORIGIN?.trim() ||
    process.env.MARKETING_WEBSITE_PUBLIC_ORIGIN?.trim();
  if (configured) {
    return normalizeMarketingWebsitePublicOriginInput(configured, env.NODE_ENV);
  }
  if (env.NODE_ENV === "production") {
    return "https://dinamicoperations.com";
  }
  return "http://127.0.0.1:8085";
};

export const buildMarketingBlogPublicAssetUrl = (pathname: string): string => {
  const origin = resolveMarketingWebsitePublicOrigin();
  const path = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${origin}${path}`;
};