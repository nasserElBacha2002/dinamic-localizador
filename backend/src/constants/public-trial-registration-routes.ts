/** Must stay aligned with frontend/src/routes/AppRoutes.tsx. */
export const PUBLIC_TRIAL_REGISTRATION_PATH = "/registro/prueba-gratis";
export const PUBLIC_TRIAL_VERIFICATION_PATH = "/registro/verificar-prueba";

export const buildPublicTrialVerificationUrl = (
  baseUrl: string,
  verificationToken: string,
  requestId: string,
): string => {
  const params = new URLSearchParams({
    token: verificationToken,
    requestId,
  });
  return `${baseUrl.replace(/\/$/, "")}${PUBLIC_TRIAL_VERIFICATION_PATH}?${params.toString()}`;
};
