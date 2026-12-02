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

export const publicCommercialRouter = Router();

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