const trimTrailingSlash = (value: string): string => value.replace(/\/+$/, "");

export const normalizeMarketingWebsitePublicOriginInput = (
  raw: string,
  nodeEnv: string,
): string => {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("MARKETING_WEBSITE_PUBLIC_ORIGIN_INVALID");
  }
  if (parsed.username || parsed.password) {
    throw new Error("MARKETING_WEBSITE_PUBLIC_ORIGIN_INVALID");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("MARKETING_WEBSITE_PUBLIC_ORIGIN_INVALID");
  }
  if (parsed.pathname !== "/") {
    throw new Error("MARKETING_WEBSITE_PUBLIC_ORIGIN_INVALID");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("MARKETING_WEBSITE_PUBLIC_ORIGIN_INVALID");
  }
  if (nodeEnv === "production" && parsed.protocol !== "https:") {
    throw new Error("MARKETING_WEBSITE_PUBLIC_ORIGIN_HTTPS_REQUIRED");
  }
  return trimTrailingSlash(parsed.origin);
};