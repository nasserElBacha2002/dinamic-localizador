export const resolvePublicCommercialCheckoutSimulationEnabled = (input: {
  nodeEnv: string;
  parsedFlag: boolean;
  rawEnvValue: string | undefined;
}): boolean => {
  if (input.nodeEnv === "production") {
    return false;
  }
  if (input.nodeEnv === "development") {
    const raw = input.rawEnvValue?.trim().toLowerCase();
    if (raw === "false" || raw === "0") {
      return false;
    }
    if (raw === "true" || raw === "1") {
      return true;
    }
    return true;
  }
  return input.parsedFlag;
};