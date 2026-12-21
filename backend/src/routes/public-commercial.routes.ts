import { Router } from "express";
import { publicCommercialController } from "../controllers/public-commercial.controller";
import { asyncHandler } from "../middleware/async-handler";
import { createRateLimiter } from "../middleware/rate-limit";
import { validate } from "../middleware/validate";
import { publicCommercialCatalogQuerySchema } from "../schemas/public-commercial-catalog.schema";
import {
  completePublicRegistrationAccessSchema,
  publicCompanyRegistrationValidateOfferSchema,
  resendPublicRegistrationVerificationSchema,
  submitPublicCompanyRegistrationCheckoutSchema,
} from "../schemas/public-company-registration.schema";
import {
  resendPublicTrialVerificationSchema,
  submitPublicTrialRegistrationSchema,
  verifyPublicTrialRegistrationSchema,
} from "../schemas/public-company-registration-trial.schema";
import {
  publicPromotionVerificationContextQuerySchema,
  resendPublicPromotionVerificationSchema,
  submitPublicPromotionRegistrationSchema,
  verifyPublicPromotionRegistrationSchema,
} from "../schemas/public-company-registration-promotion.schema";
import { z } from "zod";

export const publicCommercialRouter = Router();

publicCommercialRouter.get(
  "/launch-promotion",
  createRateLimiter({
    scope: "public-launch-promotion-ip",
    windowMs: 60_000,
    max: 120,
  }),
  asyncHandler(publicCommercialController.getLaunchPromotion),
);

publicCommercialRouter.get(
  "/catalog",
  createRateLimiter({
    scope: "public-commercial-catalog-ip",
    windowMs: 60_000,
    max: 120,
  }),
  validate(publicCommercialCatalogQuerySchema, "query"),
  asyncHandler(publicCommercialController.getPublicCatalog),
);

publicCommercialRouter.post(
  "/registration/validate-offer",
  createRateLimiter({
    scope: "public-registration-validate-ip",
    windowMs: 60_000,
    max: 60,
  }),
  validate(publicCompanyRegistrationValidateOfferSchema),
  asyncHandler(publicCommercialController.validateOffer),
);

publicCommercialRouter.get(
  "/checkout-simulation",
  createRateLimiter({
    scope: "public-checkout-simulation-ip",
    windowMs: 60_000,
    max: 120,
  }),
  asyncHandler(publicCommercialController.getCheckoutSimulation),
);

publicCommercialRouter.get(
  "/trial-registration",
  createRateLimiter({
    scope: "public-trial-registration-status-ip",
    windowMs: 60_000,
    max: 120,
  }),
  asyncHandler(publicCommercialController.getTrialRegistration),
);

publicCommercialRouter.get(
  "/trial-registration/offer",
  createRateLimiter({
    scope: "public-trial-registration-offer-ip",
    windowMs: 60_000,
    max: 60,
  }),
  asyncHandler(publicCommercialController.getTrialRegistrationOffer),
);

publicCommercialRouter.post(
  "/trial-registration-requests",
  createRateLimiter({
    scope: "public-trial-registration-submit-ip",
    windowMs: 15 * 60_000,
    max: 20,
  }),
  validate(submitPublicTrialRegistrationSchema),
  asyncHandler(publicCommercialController.submitTrialRegistration),
);

publicCommercialRouter.post(
  "/trial-registration-requests/verify",
  createRateLimiter({
    scope: "public-trial-registration-verify-ip",
    windowMs: 15 * 60_000,
    max: 30,
  }),
  validate(verifyPublicTrialRegistrationSchema),
  asyncHandler(publicCommercialController.verifyTrialRegistration),
);

const promotionRegistrationOfferQuerySchema = z
  .object({
    promotionCode: z.string().trim().min(2).max(64),
  })
  .strict();

publicCommercialRouter.get(
  "/promotion-registration/verify-context",
  createRateLimiter({
    scope: "public-promotion-registration-verify-context-ip",
    windowMs: 60_000,
    max: 60,
  }),
  validate(publicPromotionVerificationContextQuerySchema, "query"),
  asyncHandler(publicCommercialController.getPromotionRegistrationVerificationContext),
);

publicCommercialRouter.get(
  "/promotion-registration/offer",
  createRateLimiter({
    scope: "public-promotion-registration-offer-ip",
    windowMs: 60_000,
    max: 60,
  }),
  validate(promotionRegistrationOfferQuerySchema, "query"),
  asyncHandler(publicCommercialController.getPromotionRegistrationOffer),
);

publicCommercialRouter.post(
  "/promotion-registration-requests",
  createRateLimiter({
    scope: "public-promotion-registration-submit-ip",
    windowMs: 15 * 60_000,
    max: 20,
  }),
  validate(submitPublicPromotionRegistrationSchema),
  asyncHandler(publicCommercialController.submitPromotionRegistration),
);

publicCommercialRouter.post(
  "/promotion-registration-requests/verify",
  createRateLimiter({
    scope: "public-promotion-registration-verify-ip",
    windowMs: 15 * 60_000,
    max: 30,
  }),
  validate(verifyPublicPromotionRegistrationSchema),
  asyncHandler(publicCommercialController.verifyPromotionRegistration),
);

publicCommercialRouter.post(
  "/promotion-registration-requests/resend-verification",
  createRateLimiter({
    scope: "public-promotion-registration-resend-ip",
    windowMs: 15 * 60_000,
    max: 10,
  }),
  validate(resendPublicPromotionVerificationSchema),
  asyncHandler(publicCommercialController.resendPromotionRegistrationVerification),
);

publicCommercialRouter.post(
  "/trial-registration-requests/resend-verification",
  createRateLimiter({
    scope: "public-trial-registration-resend-ip",
    windowMs: 15 * 60_000,
    max: 10,
  }),
  validate(resendPublicTrialVerificationSchema),
  asyncHandler(publicCommercialController.resendTrialRegistrationVerification),
);

publicCommercialRouter.post(
  "/registration-requests",
  createRateLimiter({
    scope: "public-registration-submit-ip",
    windowMs: 15 * 60_000,
    max: 20,
  }),
  validate(submitPublicCompanyRegistrationCheckoutSchema),
  asyncHandler(publicCommercialController.submitRegistrationCheckout),
);

publicCommercialRouter.post(
  "/registration-requests/resend-verification",
  createRateLimiter({
    scope: "public-registration-resend-ip",
    windowMs: 15 * 60_000,
    max: 10,
  }),
  validate(resendPublicRegistrationVerificationSchema),
  asyncHandler(publicCommercialController.resendRegistrationVerification),
);

publicCommercialRouter.post(
  "/registration-requests/complete-access",
  createRateLimiter({
    scope: "public-registration-complete-access-ip",
    windowMs: 15 * 60_000,
    max: 10,
  }),
  validate(completePublicRegistrationAccessSchema),
  asyncHandler(publicCommercialController.completeRegistrationAccess),
);