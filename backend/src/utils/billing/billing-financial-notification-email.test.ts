import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";
import {
  buildPaymentCompleteEmail,
  buildSuspensionAppliedEmail,
  buildSuspensionProximityEmail,
  buildSuspensionResolvedEmail,
} from "./billing-financial-notification-email";

setupUnitTestEnv();

describe("billing financial notification emails", () => {
  it("keeps movement snapshots on payment confirmations", () => {
    const email = buildPaymentCompleteEmail({
      companyName: "Acme",
      originalAmount: "100.000000",
      currency: "USD",
      eventMovementAmount: "40.000000",
      eventNetPaidAmount: "100.000000",
      pendingBalance: "0.000000",
    });
    assert.match(email.text, /Importe del movimiento: 40\.000000 USD/);
    assert.match(email.text, /al momento del evento/);
    assert.doesNotMatch(email.text, /Deuda causal del episodio/);
  });

  it("uses live pending balance wording for proximity notices", () => {
    const email = buildSuspensionProximityEmail({
      companyName: "Acme",
      originalAmount: "80.000000",
      currency: "USD",
      pendingBalance: "25.500000",
    });
    assert.match(email.text, /Saldo pendiente: 25\.500000 USD/);
    assert.doesNotMatch(email.text, /al momento del evento/);
  });

  it("renders episode causal totals and never a single obligation as total debt", () => {
    const email = buildSuspensionAppliedEmail({
      companyName: "Acme",
      originalAmount: "10.000000",
      currency: "USD",
      pendingBalance: "10.000000",
      episodeCausalByCurrency: [
        { currency: "USD", pendingBalance: "80.000000", obligationCount: 2 },
        { currency: "ARS", pendingBalance: "15000", obligationCount: 1 },
      ],
    });
    assert.ok(email.text.includes("Deuda causal del episodio (USD): 80.000000 USD (2 obligaciones)"));
    assert.ok(email.text.includes("Deuda causal del episodio (ARS): 15000 ARS (1 obligación)"));
    assert.equal(email.text.includes("Importe: 10.000000 USD"), false);
  });

  it("does not claim full operational access after financial resolution", () => {
    const restored = buildSuspensionResolvedEmail({ companyName: "Acme" });
    assert.doesNotMatch(restored.text, /normalidad/);
    assert.match(restored.text, /sujeto al resto de las condiciones comerciales/);

    const restricted = buildSuspensionResolvedEmail(
      { companyName: "Acme" },
      { otherOperationalRestrictionsRemain: true },
    );
    assert.match(restricted.text, /otras restricciones comerciales o administrativas/);
    assert.doesNotMatch(restricted.text, /normalidad/);
  });
});
