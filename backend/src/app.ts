import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env";
import { createAccessLogger } from "./middleware/access-logger";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import { requestIdMiddleware } from "./middleware/request-id";
import { apiRouter } from "./routes";
import { asyncHandler } from "./middleware/async-handler";
import { marketingBlogPublicController } from "./controllers/marketing-blog-public.controller";
import { marketingBlogPublicPagesRouter } from "./routes/marketing-blog-public-pages.routes";

export const app = express();

// Behind Nginx in production. Twilio signature validation uses TWILIO_WEBHOOK_URL from env,
// not the URL reconstructed by Express (protocol/host/port).
app.set("trust proxy", 1);

app.use(
  helmet({
    referrerPolicy: { policy: "no-referrer" },
    contentSecurityPolicy: false,
  }),
);
app.use(
  cors({
    // Explicit allowlist from FRONTEND_URL + CORS_ALLOWED_ORIGINS (see backend/.env.example).
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }

      if (env.corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(null, false);
    },
  }),
);
app.use(createAccessLogger());
app.use(requestIdMiddleware);
app.use(express.urlencoded({ extended: false }));
// Sized for Base64 import payloads (~5MB file → ~6.7MB encoded) plus JSON envelope.
app.use(
  express.json({
    limit: `${Math.ceil((5 * 1024 * 1024 * 4) / 3) + 256 * 1024}b`,
  }),
);

app.use("/blog", marketingBlogPublicPagesRouter);
app.get("/sitemap-blog.xml", asyncHandler(marketingBlogPublicController.renderSitemapXml));
app.use("/api", apiRouter);
app.use(notFoundHandler);
app.use(errorHandler);
