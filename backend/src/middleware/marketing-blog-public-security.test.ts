import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request, Response } from "express";
import { buildMarketingBlogPublicHeadExtras } from "../utils/marketing/marketing-blog-public-analytics";
import {
  MARKETING_BLOG_CSP_NONCE_LOCAL,
  assignMarketingBlogCspNonce,
  marketingBlogPublicCsp,
} from "./marketing-blog-public-security";

describe("marketing blog public security", () => {
  it("includes nonce on inline gtag bootstrap when provided", () => {
    const html = buildMarketingBlogPublicHeadExtras({
      ga4MeasurementId: "G-UNITTEST01",
      cspNonce: "test-nonce-value",
    });
    assert.match(html, /nonce="test-nonce-value"/);
    assert.match(html, /googletagmanager\.com/);
  });

  it("asigna nonce de CSP en res.locals", () => {
    const locals: Record<string, string> = {};
    const res = { locals } as Response;
    assignMarketingBlogCspNonce({} as Request, res, () => undefined);
    assert.match(locals[MARKETING_BLOG_CSP_NONCE_LOCAL] ?? "", /^[A-Za-z0-9+/]+=*$/);
  });

  it("incluye orígenes de Google Ads en CSP cuando GA4 está configurado", (t) => {
    const previous = process.env.MARKETING_GA4_MEASUREMENT_ID;
    process.env.MARKETING_GA4_MEASUREMENT_ID = "G-CSPTEST01";
    t.after(() => {
      if (previous === undefined) {
        delete process.env.MARKETING_GA4_MEASUREMENT_ID;
      } else {
        process.env.MARKETING_GA4_MEASUREMENT_ID = previous;
      }
    });

    const headers: Record<string, string> = {};
    const res = {
      locals: { [MARKETING_BLOG_CSP_NONCE_LOCAL]: "nonce-for-test" },
      setHeader(name: string, value: string) {
        headers[name.toLowerCase()] = value;
      },
      getHeader(name: string) {
        return headers[name.toLowerCase()];
      },
      removeHeader(name: string) {
        delete headers[name.toLowerCase()];
      },
    } as unknown as Response;

    let nextCalled = false;
    marketingBlogPublicCsp({} as Request, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);

    const csp = headers["content-security-policy"] ?? "";
    assert.match(csp, /www\.googleadservices\.com/);
    assert.match(csp, /googleads\.g\.doubleclick\.net/);
    assert.match(csp, /region1\.google-analytics\.com/);
    assert.match(csp, /snap\.licdn\.com/);
    assert.match(csp, /px\.ads\.linkedin\.com/);
    assert.doesNotMatch(csp, /unsafe-inline/);
  });
});
