import type { Request, Response } from "express";
import type { PublicCompanyRegistrationCheckoutInput } from "../schemas/public-company-registration.schema";
import { billingFinancialBankTransferConfig } from "../config/billing-financial-bank-transfer";
import { publicCommercialCheckoutConfig } from "../config/public-commercial-checkout";
import { publicCommercialCatalogService } from "../services/billing/public-commercial-catalog.service";
import { publicCompanyRegistrationAccessService } from "../services/companies/public-company-registration-access.service";
import { publicCompanyRegistrationCheckoutService } from "../services/companies/public-company-registration-checkout.service";
import { publicCompanyRegistrationTrialService } from "../services/companies/public-company-registration-trial.service";
import type {
  SubmitPublicTrialRegistrationInput,
  VerifyPublicTrialRegistrationInput,
} from "../schemas/public-company-registration-trial.schema";
import { publicCommercialOfferValidator } from "../utils/billing/public-commercial-offer";

export const publicCommercialController = {
  async getPublicCatalog(_req: Request, res: Response) {
    const data = await publicCommercialCatalogService.getPublicCatalog();
    res.status(200).json({ data });
  },

  async getTrialRegistration(_req: Request, res: Response) {
    const data = await publicCompanyRegistrationTrialService.getStatus();
    res.status(200).json({ data });
  },

  async getTrialRegistrationOffer(_req: Request, res: Response) {
    const data = await publicCompanyRegistrationTrialService.getPublicOffer();
    res.status(200).json({ data });
  },

  async submitTrialRegistration(req: Request, res: Response) {
    const body = req.body as SubmitPublicTrialRegistrationInput;
    const data = await publicCompanyRegistrationTrialService.submitRegistration(body);
    const httpStatus = data.status === "ACTIVATED" ? 201 : 200;
    res.status(httpStatus).json({ data });
  },

  async verifyTrialRegistration(req: Request, res: Response) {
    const body = req.body as VerifyPublicTrialRegistrationInput;
    const data = await publicCompanyRegistrationTrialService.verifyAndProvision(body);
    res.status(data.status === "ACTIVATED" ? 201 : 200).json({ data });
  },

  async resendTrialRegistrationVerification(req: Request, res: Response) {
    const body = req.body as { email: string; registrationRequestId?: string };
    const data = await publicCompanyRegistrationTrialService.resendVerification(body);
    res.status(200).json({ data });
  },

  async getCheckoutSimulation(_req: Request, res: Response) {
    const simulationEnabled = publicCommercialCheckoutConfig.isSimulationEnabled();
    const bankTransferEnabled = publicCommercialCheckoutConfig.isBankTransferEnabled();
    const paymentModality = publicCommercialCheckoutConfig.resolvePaymentModality();
    const checkoutEnabled = publicCommercialCheckoutConfig.isCheckoutEnabled();
    const termsFingerprint = billingFinancialBankTransferConfig.computeConfigurationFingerprint();

    res.status(200).json({
      data: {
        enabled: checkoutEnabled,
        checkoutEnabled,
        simulationEnabled,
        bankTransferEnabled,
        paymentModality,
        bankInstructions:
          paymentModality === "BANK_TRANSFER"
            ? billingFinancialBankTransferConfig.listBankInstructions()
            : null,
        registrationTermsText: billingFinancialBankTransferConfig.getRegistrationTermsText(),
        registrationTermsFingerprint: termsFingerprint,
        initialObligationDueCalendarDays:
          billingFinancialBankTransferConfig.getInitialObligationDueCalendarDays(),
      },
    });
  },

  async validateOffer(req: Request, res: Response) {
    const body = req.body as {
      billingPlanId: string;
      billingPlanTierId: string;
      billingPlanPriceId: string;
    };
    const data = await publicCommercialOfferValidator.validatePublicCommercialOfferSelection(body);
    res.status(200).json({
      data: {
        planDisplayName: data.planDisplayName,
        tierDisplayName: data.tierDisplayName,
        amount: data.agreedAmount,
        currency: data.currency,
        billingPeriod: data.billingPeriod,
        priceKind: data.priceKind,
        promotional: data.priceKind === "PROMOTIONAL",
        seatMin: data.seatMin,
        seatMax: data.seatMax,
        validatedAt: data.validatedAt.toISOString(),
        billingPlanId: data.billingPlanId,
        billingPlanTierId: data.billingPlanTierId,
        billingPlanPriceId: data.billingPlanPriceId,
      },
    });
  },

  async submitRegistrationCheckout(req: Request, res: Response) {
    const body = req.body as PublicCompanyRegistrationCheckoutInput;
    const data = await publicCompanyRegistrationCheckoutService.checkout(body);
    const httpStatus = data.status === "ACTIVATED" ? 201 : 200;
    res.status(httpStatus).json({ data });
  },

  async resendRegistrationVerification(req: Request, res: Response) {
    const body = req.body as { email: string; registrationRequestId?: string };
    const data = await publicCompanyRegistrationAccessService.resendOwnerVerification(body);
    res.status(200).json({ data });
  },

  async completeRegistrationAccess(req: Request, res: Response) {
    const body = req.body as {
      email: string;
      password: string;
      passwordConfirmation: string;
      registrationRequestId?: string;
    };
    const data = await publicCompanyRegistrationAccessService.completeAccessSetup(body);
    res.status(200).json({ data });
  },
};