import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  PUBLIC_TRIAL_REGISTRATION_PATH,
  PUBLIC_TRIAL_VERIFICATION_PATH,
  buildPublicTrialVerificationUrl,
} from "./public-trial-registration-routes";

const repoRoot = join(fileURLToPath(new URL(".", import.meta.url)), "../../..");

describe("public trial registration routes", () => {
  it("matches the frontend routes", () => {
    const routes = readFileSync(join(repoRoot, "frontend/src/routes/AppRoutes.tsx"), "utf8");
    assert.match(routes, new RegExp(`path="${PUBLIC_TRIAL_REGISTRATION_PATH}"`));
    assert.match(routes, new RegExp(`path="${PUBLIC_TRIAL_VERIFICATION_PATH}"`));
  });

  it("builds the verification link the registration page reads", () => {
    const url = buildPublicTrialVerificationUrl("https://app.example.com/", "tok en", "req-1");
    assert.equal(
      url,
      "https://app.example.com/registro/verificar-prueba?token=tok+en&requestId=req-1",
    );
  });
});