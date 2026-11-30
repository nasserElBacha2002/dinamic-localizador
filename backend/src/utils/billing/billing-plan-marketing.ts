const MAX_FEATURES = 24;
const MAX_FEATURE_LENGTH = 200;

export const normalizeMarketingText = (value: string | null | undefined): string | null => {
  if (value == null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export const parseBillingPlanMarketingFeatures = (raw: unknown): string[] => {
  if (raw == null || raw === "") {
    return [];
  }
  let parsed: unknown;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  } else {
    parsed = raw;
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  const items: string[] = [];
  for (const entry of parsed) {
    if (typeof entry !== "string") {
      continue;
    }
    const trimmed = entry.trim();
    if (!trimmed) {
      continue;
    }
    items.push(trimmed.slice(0, MAX_FEATURE_LENGTH));
    if (items.length >= MAX_FEATURES) {
      break;
    }
  }
  return items;
};

export const serializeBillingPlanMarketingFeatures = (
  features: string[] | null | undefined,
): string | null => {
  if (!features?.length) {
    return null;
  }
  const normalized = features
    .map((row) => row.trim())
    .filter((row) => row.length > 0)
    .slice(0, MAX_FEATURES)
    .map((row) => row.slice(0, MAX_FEATURE_LENGTH));
  return normalized.length > 0 ? JSON.stringify(normalized) : null;
};

export const billingPlanMarketingFeaturesFromMultiline = (text: string): string[] => {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, MAX_FEATURES)
    .map((line) => line.slice(0, MAX_FEATURE_LENGTH));
};

export const billingPlanMarketingFeaturesToMultiline = (features: string[]): string =>
  features.join("\n");