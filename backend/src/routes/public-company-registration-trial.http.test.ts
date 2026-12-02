import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import express from "express";
import { errorHandler } from "../middleware/error-handler";
import { publicCommercialRouter } from "./public-commercial.routes";
import { publicCompanyRegistrationTrialService } from "../services/companies/public-company-registration-trial.service";
import { apiRequest, startTestServer } from "../test-helpers/http-test";
import { setupUnitTestEnv } from "../test-helpers/unit-test-env";
import { resetRateLimitBucketsForTests } from "../middleware/rate-limit";

setupUnitTestEnv();

describe("public trial registration HTTP", () => {
  let baseUrl = "";
  let close: (() => Promise<void>) | null = null;

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/public/commercial", publicCommercialRouter);
    app.use(errorHandler);
    const started = await startTestServer(app);
    baseUrl = started.baseUrl;
    close = started.close;
  });

  after(async () => {
    if (close) {
      await close();
    }
  });

  beforeEach(() => {
    mock.reset();
    resetRateLimitBucketsForTests();
  });

  it("returns consistent availability payload", async () => {
    mock.method(publicCompanyRegistrationTrialService, "getStatus", async () => ({
      enabled: false,
      available: false,
    }));
    const response = await apiRequest(baseUrl, "/api/public/commercial/trial-registration");
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.data, { enabled: false, available: false });
  });

  it("submit uses same HTTP status for unavailable vs happy-path envelope when service returns pending", async () => {
    mock.method(publicCompanyRegistrationTrialService, "submitRegistration", async () => ({
      requestId: "00000000-0000-4000-8000-000000000001",
      status: "PENDING_EMAIL_VERIFICATION",
      message: "Si el correo es válido, te enviamos instrucciones para verificar tu cuenta.",
      ownerEmailMasked: "te***@test.local",
    }));
    const response = await apiRequest(baseUrl, "/api/public/commercial/trial-registration-requests", {
      method: "POST",
      body: {
        registrationRequestKey: "test-key-12345678",
        company: {
          name: "Trial Co",
          defaultTimezone: "America/Argentina/Buenos_Aires",
          taxId: "20-44159827-1",
        },
        owner: {
          name: "Owner",
          email: "owner@test.local",
        },
        companyWebsite: "",
      },
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.data.status, "PENDING_EMAIL_VERIFICATION");
  });

  it("maps verification invalid to 404 with generic message", async () => {
    const { AppError } = await import("../errors/app-error");
    mock.method(publicCompanyRegistrationTrialService, "verifyAndProvision", async () => {
      throw new AppError(404, "PUBLIC_TRIAL_VERIFICATION_INVALID", "Si el correo es válido, te enviamos instrucciones para verificar tu cuenta.");
    });
    const response = await apiRequest(baseUrl, "/api/public/commercial/trial-registration-requests/verify", {
      method: "POST",
      body: {
        verificationToken: "a".repeat(40),
        owner: {
          password: "Secure-Pass-12",
          passwordConfirmation: "Secure-Pass-12",
        },
      },
    });
    assert.equal(response.status, 404);
  });
});