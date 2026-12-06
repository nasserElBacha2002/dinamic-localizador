import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env";

const KEY_PREFIX = "mblog_";

export const generateMarketingBlogIntegrationApiKey = (): {
  keyPrefix: string;
  rawKey: string;
  keyHash: string;
} => {
  const keyPrefix = randomBytes(4).toString("hex").slice(0, 8);
  const secret = randomBytes(24).toString("base64url");
  const rawKey = `${KEY_PREFIX}${keyPrefix}_${secret}`;
  return {
    keyPrefix,
    rawKey,
    keyHash: hashMarketingBlogIntegrationApiKey(rawKey),
  };
};

export const hashMarketingBlogIntegrationApiKey = (rawKey: string): string =>
  createHash("sha256")
    .update(`${env.MARKETING_BLOG_CREDENTIAL_PEPPER}:`)
    .update(rawKey.trim())
    .digest("hex");

export const parseMarketingBlogIntegrationApiKey = (
  rawKey: string,
): { keyPrefix: string } | null => {
  const trimmed = rawKey.trim();
  if (!trimmed.startsWith(KEY_PREFIX)) {
    return null;
  }
  const rest = trimmed.slice(KEY_PREFIX.length);
  const separator = rest.indexOf("_");
  if (separator <= 0) {
    return null;
  }
  const keyPrefix = rest.slice(0, separator);
  if (!/^[a-f0-9]{6,16}$/i.test(keyPrefix)) {
    return null;
  }
  return { keyPrefix: keyPrefix.toLowerCase() };
};

export const verifyMarketingBlogIntegrationApiKey = (
  rawKey: string,
  expectedHash: string,
): boolean => {
  const computed = hashMarketingBlogIntegrationApiKey(rawKey);
  const left = Buffer.from(computed, "hex");
  const right = Buffer.from(expectedHash.trim().toLowerCase(), "hex");
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
};