import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import { env } from "../config/env";

export const MARKETING_BLOG_CSP_NONCE_LOCAL = "marketingBlogCspNonce";

const nonceDirective = (res: Response): string =>
  `'nonce-${String(res.locals[MARKETING_BLOG_CSP_NONCE_LOCAL] ?? "")}'`;

export const assignMarketingBlogCspNonce = (
  _req: Request,
  res: Response,
  next: NextFunction,
): void => {
  res.locals[MARKETING_BLOG_CSP_NONCE_LOCAL] = crypto.randomBytes(16).toString("base64");
  next();
};

export const marketingBlogPublicCsp = (req: Request, res: Response, next: NextFunction): void => {
  const ga4MeasurementId =
    process.env.MARKETING_GA4_MEASUREMENT_ID?.trim() || env.MARKETING_GA4_MEASUREMENT_ID?.trim();
  const ga4Enabled = Boolean(ga4MeasurementId);
  const directives = {
    defaultSrc: ["'self'"],
    baseUri: ["'self'"],
    fontSrc: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'self'"],
    imgSrc: ga4Enabled
      ? [
          "'self'",
          "https://www.google-analytics.com",
          "https://www.googletagmanager.com",
          "https://googleads.g.doubleclick.net",
          "https://www.google.com",
          "https://px.ads.linkedin.com",
          "data:",
        ]
      : ["'self'", "data:"],
    objectSrc: ["'none'"],
    scriptSrc: ga4Enabled
      ? [
          "'self'",
          (_req: IncomingMessage, response: ServerResponse) =>
            nonceDirective(response as unknown as Response),
          "https://www.googletagmanager.com",
          "https://snap.licdn.com",
        ]
      : [
          "'self'",
          (_req: IncomingMessage, response: ServerResponse) =>
            nonceDirective(response as unknown as Response),
        ],
    scriptSrcAttr: ["'none'"],
    styleSrc: ["'self'"],
    connectSrc: ga4Enabled
      ? [
          "'self'",
          "https://www.google-analytics.com",
          "https://analytics.google.com",
          "https://region1.google-analytics.com",
          "https://stats.g.doubleclick.net",
          "https://www.googleadservices.com",
          "https://googleads.g.doubleclick.net",
          "https://www.google.com",
          "https://px.ads.linkedin.com",
        ]
      : ["'self'"],
  };

  helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives,
    },
    crossOriginEmbedderPolicy: false,
  })(req, res, next);
};