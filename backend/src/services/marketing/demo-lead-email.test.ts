import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { marketingDemoRequestSchema } from "../../schemas/marketing-demo.schema";
import { buildDemoLeadEmail } from "./demo-lead-email";

describe("buildDemoLeadEmail", () => {
  it("builds text and html without leaking script tags", () => {
    const content = buildDemoLeadEmail({
      to: "sales@example.com",
      submittedAt: new Date("2026-03-20T15:00:00.000Z"),
      lead: marketingDemoRequestSchema.parse({
        fullName: "Ana <script>",
        company: "Acme & Co",
        email: "ana@acme.com",
        employeeRange: "26-100",
        phone: "+54 11 5555-0000",
        serviceLocations: "CABA, Zona Norte",
        companyWebsite: "",
        industry: "seguridad_privada",
        attribution: { gclid: "GCLID-123", utm_source: "google", utm_campaign: "verano<script>" },
      }),
    });

    assert.match(content.subject, /Acme & Co/);
    assert.match(content.text, /ana@acme.com/);
    assert.doesNotMatch(content.html, /<script>/i);
    assert.match(content.html, /&amp; Co/);
    assert.match(content.text, /Industria: Seguridad privada/);
    assert.match(content.text, /gclid: GCLID-123/);
    assert.match(content.text, /utm_source: google/);
    assert.match(content.html, /verano&lt;script&gt;/);
  });
});