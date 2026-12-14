let integrationPhoneSequence = 0;

/** E.164-style numeric phones; unique across rapid successive calls in one process. */
export const uniqueIntegrationPhone = (): string => {
  integrationPhoneSequence += 1;
  const entropy = `${Date.now()}${String(integrationPhoneSequence).padStart(5, "0")}${process.pid}`;
  const digits = entropy.replace(/\D/g, "").slice(-8).padStart(8, "0");
  return `+54911${digits}`;
};