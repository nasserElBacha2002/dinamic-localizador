import { Router } from "express";
import { billingCommercialController } from "../controllers/billing-commercial.controller";
import { asyncHandler } from "../middleware/async-handler";
import { requirePlatformAdmin } from "../middleware/require-platform-admin";
import { validate } from "../middleware/validate";
import {
  companyIdParamsSchema,
  createNegotiatedAgreementSchema,
  modifyContractualTermsSchema,
  subscriptionIdParamsSchema,
} from "../schemas/billing-negotiated-contract.schema";
import {
  createBillingPlanSchema,
  createBillingPlanTierSchema,
  listCommercialCatalogQuerySchema,
  planIdParamsSchema,
  publishBillingCatalogPriceSchema,
  tierIdParamsSchema,
  updateBillingPlanSchema,
  updateBillingPlanTierSchema,
} from "../schemas/billing-commercial-catalog.schema";
import { registerCommercialBenefitSchema } from "../schemas/billing-commercial-benefit.schema";
import { updateCommercialSeatQuotaSettingsSchema } from "../schemas/commercial-seat-quota-settings.schema";

export const billingCommercialRouter = Router();

billingCommercialRouter.use(asyncHandler(requirePlatformAdmin));

billingCommercialRouter.get(
  "/catalog",
  validate(listCommercialCatalogQuerySchema, "query"),
  asyncHandler(billingCommercialController.listCommercialCatalog),
);

billingCommercialRouter.post(
  "/catalog/plans",
  validate(createBillingPlanSchema),
  asyncHandler(billingCommercialController.createBillingPlan),
);

billingCommercialRouter.patch(
  "/catalog/plans/:planId",
  validate(planIdParamsSchema, "params"),
  validate(updateBillingPlanSchema),
  asyncHandler(billingCommercialController.updateBillingPlan),
);

billingCommercialRouter.post(
  "/catalog/plans/:planId/tiers",
  validate(planIdParamsSchema, "params"),
  validate(createBillingPlanTierSchema),
  asyncHandler(billingCommercialController.createBillingPlanTier),
);

billingCommercialRouter.patch(
  "/catalog/tiers/:tierId",
  validate(tierIdParamsSchema, "params"),
  validate(updateBillingPlanTierSchema),
  asyncHandler(billingCommercialController.updateBillingPlanTier),
);

billingCommercialRouter.get(
  "/catalog/tiers/:tierId/prices",
  validate(tierIdParamsSchema, "params"),
  asyncHandler(billingCommercialController.listBillingTierPriceHistory),
);

billingCommercialRouter.post(
  "/catalog/tiers/:tierId/prices",
  validate(tierIdParamsSchema, "params"),
  validate(publishBillingCatalogPriceSchema),
  asyncHandler(billingCommercialController.publishBillingCatalogPrice),
);

billingCommercialRouter.get(
  "/companies/:companyId/contracts",
  validate(companyIdParamsSchema, "params"),
  asyncHandler(billingCommercialController.getCompanyCommercialContracts),
);

billingCommercialRouter.post(
  "/companies/:companyId/negotiated-agreements",
  validate(companyIdParamsSchema, "params"),
  validate(createNegotiatedAgreementSchema),
  asyncHandler(billingCommercialController.createNegotiatedAgreement),
);

billingCommercialRouter.post(
  "/companies/:companyId/subscriptions/:subscriptionId/contractual-terms",
  validate(subscriptionIdParamsSchema, "params"),
  validate(modifyContractualTermsSchema),
  asyncHandler(billingCommercialController.modifyContractualTerms),
);

billingCommercialRouter.get(
  "/companies/:companyId/commercial-benefits",
  validate(companyIdParamsSchema, "params"),
  asyncHandler(billingCommercialController.listCompanyCommercialBenefits),
);

billingCommercialRouter.post(
  "/companies/:companyId/subscriptions/:subscriptionId/commercial-benefits",
  validate(subscriptionIdParamsSchema, "params"),
  validate(registerCommercialBenefitSchema),
  asyncHandler(billingCommercialController.registerCommercialBenefit),
);

billingCommercialRouter.get(
  "/companies/:companyId/commercial-seat-quota-settings",
  validate(companyIdParamsSchema, "params"),
  asyncHandler(billingCommercialController.getCommercialSeatQuotaSettings),
);

billingCommercialRouter.patch(
  "/companies/:companyId/commercial-seat-quota-settings",
  validate(companyIdParamsSchema, "params"),
  validate(updateCommercialSeatQuotaSettingsSchema),
  asyncHandler(billingCommercialController.updateCommercialSeatQuotaSettings),
);