/** Normalize Argentine CUIT/CUIL to 11 digits (no separators). */
export const normalizeArgentinaTaxId = (raw: string): string =>
  raw.replace(/\D/g, "").trim();

const CUIT_MULTIPLIERS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2] as const;

export const isValidArgentinaCuit = (raw: string): boolean => {
  const digits = normalizeArgentinaTaxId(raw);
  if (digits.length !== 11 || !/^\d{11}$/.test(digits)) {
    return false;
  }
  const body = digits.slice(0, 10);
  const check = Number(digits[10]);
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    sum += Number(body[i]) * CUIT_MULTIPLIERS[i];
  }
  const mod = sum % 11;
  const expected = mod === 0 ? 0 : mod === 1 ? 9 : 11 - mod;
  return check === expected;
};

export const formatCuitDisplay = (normalized: string): string => {
  if (normalized.length !== 11) return normalized;
  return `${normalized.slice(0, 2)}-${normalized.slice(2, 10)}-${normalized.slice(10)}`;
};