/** Must stay aligned with frontend/src/routes/AppRoutes.tsx. */
export const PUBLIC_PROMOTION_REGISTRATION_PATH = "/registro/promocion";
export const PUBLIC_PROMOTION_VERIFICATION_PATH = "/registro/promocion/verificar";

export const buildPublicPromotionVerificationUrl = (
  baseUrl: string,
  verificationToken: string,
  requestId: string,
  promotionCode?: string,
): string => {
  const params = new URLSearchParams({
    token: verificationToken,
    requestId,
  });
  if (promotionCode?.trim()) {
    params.set("promotionCode", promotionCode.trim().toUpperCase());
  }
  return `${baseUrl.replace(/\/$/, "")}${PUBLIC_PROMOTION_VERIFICATION_PATH}?${params.toString()}`;
};