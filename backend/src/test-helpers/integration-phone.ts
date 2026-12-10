/** E.164-style numeric phones for integration fixtures (unique per call). */
export const uniqueIntegrationPhone = (seed = Date.now()): string => {
  const digits = String(Math.abs(seed)).replace(/\D/g, "").slice(-10).padStart(10, "0");
  return `+54911${digits.slice(0, 8)}`;
};