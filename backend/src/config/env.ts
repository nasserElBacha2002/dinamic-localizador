import { requireContentSidWhenWorkerEnabled } from "./notification-worker-env-rules";
import { config } from "dotenv";
import { z } from "zod";
import { parseCorsOrigins } from "./cors-origins";
import { resolveGoogleApplicationCredentialsPath } from "./resolve-gcp-credentials";
import { DEFAULT_SYSTEM_LOGS_INFO_EVENT_ALLOWLIST_CSV } from "../constants/system-logs";
import { resolvePublicCommercialCheckoutSimulationEnabled } from "./resolve-public-commercial-checkout-simulation";
import { normalizeMarketingWebsitePublicOriginInput } from "../utils/marketing/marketing-website-public-origin-validation";
import { resolveMarketingBlogIntegrationConfig } from "../utils/marketing/marketing-blog-integration-config";

config();

/** DIN-462: dotenv must not rebind habitual DB_* during ephemeral integration runs. */
const reinstallEphemeralDbEnvFromTestCredentials = (): void => {
  if (process.env.RUN_DB_INTEGRATION_TESTS !== "true") {
    return;
  }
  const host = process.env.TEST_DB_HOST?.trim();
  const port = process.env.TEST_DB_PORT?.trim();
  const user = process.env.TEST_DB_USER?.trim();
  const password = process.env.TEST_DB_PASSWORD?.trim();
  if (!host || !port || !user || !password) {
    return;
  }
  process.env.DB_HOST = host;
  process.env.DB_PORT = port;
  process.env.DB_USER = user;
  process.env.DB_PASSWORD = password;
  process.env.DB_NAME = process.env.DINAMIC_INTEGRATION_DATABASE_NAME?.trim() || "master";
  if (process.env.TEST_DB_ENCRYPT !== undefined) {
    process.env.DB_ENCRYPT = process.env.TEST_DB_ENCRYPT;
  }
  if (process.env.TEST_DB_TRUST_SERVER_CERTIFICATE !== undefined) {
    process.env.DB_TRUST_SERVER_CERTIFICATE = process.env.TEST_DB_TRUST_SERVER_CERTIFICATE;
  }
};
reinstallEphemeralDbEnvFromTestCredentials();

resolveGoogleApplicationCredentialsPath();

/** Blank Compose defaults (`${VAR:-}`) stay unset instead of failing UUID validation. */
export const publicRegistrationActorUserIdSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().uuid().optional(),
);

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(3000),
    FRONTEND_URL: z.string().url(),
    APP_BASE_URL: z.string().url().optional(),
    CORS_ALLOWED_ORIGINS: z.string().optional(),
    TZ: z.string().min(1),
    DB_HOST: z.string().min(1),
    DB_PORT: z.coerce.number().int().positive().default(1433),
    DB_NAME: z.string().min(1),
    DB_USER: z.string().min(1),
    DB_PASSWORD: z.string().min(1),
    DB_ENCRYPT: z.stringbool().default(false),
    DB_TRUST_SERVER_CERTIFICATE: z.stringbool().default(true),
    TWILIO_ACCOUNT_SID: z.string().optional(),
    TWILIO_AUTH_TOKEN: z.string().optional(),
    TWILIO_WHATSAPP_NUMBER: z.string().optional(),
    TWILIO_WEBHOOK_URL: z.string().url().optional(),
    TWILIO_VALIDATE_SIGNATURE: z.stringbool().optional(),
    TWILIO_ARRIVAL_REMINDER_CONTENT_SID: z.string().optional(),
    TWILIO_EXIT_REMINDER_CONTENT_SID: z.string().optional(),
    TWILIO_ATTENDANCE_CONFIRMATION_CONTENT_SID: z.string().optional(),
    TWILIO_TEMPLATE_NO_CHECKIN_SID: z.string().optional(),
    TWILIO_PAYROLL_RECEIPT_AVAILABLE_CONTENT_SID: z.string().optional(),
    ATTENDANCE_REMINDER_JOB_ENABLED: z.stringbool().default(true),
    RECURRING_WORKDAY_HORIZON_DAYS: z.coerce.number().int().positive().default(60),
    RECURRING_WORKDAY_MATERIALIZATION_JOB_ENABLED: z.stringbool().default(true),
    BOT_SESSION_TTL_MINUTES: z.coerce.number().int().positive().default(15),
    CONVERSATION_MAX_FAILED_ATTEMPTS: z.coerce.number().int().positive().max(20).default(3),
    BOT_OPERATION_TIMEZONE: z.string().default("America/Argentina/Buenos_Aires"),
    BOT_DEFAULT_RADIUS_METERS: z.coerce.number().int().positive().default(150),
    BOT_GEOFENCE_REVIEW_MARGIN_METERS: z.coerce.number().int().nonnegative().default(30),
    BOT_DEFAULT_COMPANY_ID: z.string().uuid().optional(),
    BOT_DEFAULT_COMPANY_NAME: z.string().min(1).optional(),
    JWT_SECRET: z.string().min(16),
    JWT_EXPIRES_IN: z.string().default("8h"),
    TWO_FACTOR_ISSUER: z.string().min(1).default("Dinamic Attendance"),
    TWO_FACTOR_ENCRYPTION_KEY: z.string().optional(),
    TWO_FACTOR_CHALLENGE_SECRET: z.string().min(16).optional(),
    TWO_FACTOR_CHALLENGE_TTL_MINUTES: z.coerce.number().int().positive().default(5),
    TWO_FACTOR_SETUP_TTL_MINUTES: z.coerce.number().int().positive().default(10),
    /** Shared SQL buckets by default (RATE_LIMIT_BACKEND=sql). memory = process-local/tests. Also applied to 2FA confirm / disable / recovery regenerate. */
    TWO_FACTOR_LOGIN_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().positive().default(15),
    TWO_FACTOR_LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(8),
    INVITATION_TTL_HOURS: z.coerce.number().int().positive().default(72),
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().positive().default(60),
    AUTH_LOGIN_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().positive().default(15),
    AUTH_LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
    PASSWORD_RESET_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().positive().default(15),
    PASSWORD_RESET_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
    /** sql = shared across replicas; memory = process-local (tests / single-instance only). */
    RATE_LIMIT_BACKEND: z.enum(["sql", "memory"]).optional(),
    /**
     * Explicit override to allow RATE_LIMIT_BACKEND=memory in production (single-instance only).
     * Without this, production + memory fails config validation (prevents silent LOC-P1-001 relapse).
     */
    RATE_LIMIT_ALLOW_MEMORY_IN_PRODUCTION: z.stringbool().default(false),
    RATE_LIMIT_CLEANUP_JOB_ENABLED: z.stringbool().default(true),
    RATE_LIMIT_CLEANUP_JOB_INTERVAL_MS: z.coerce.number().int().positive().default(300_000),
    RATE_LIMIT_CLEANUP_BATCH_SIZE: z.coerce.number().int().positive().max(5000).default(500),
    /** Floor for forgot-password duration (timing mitigation, not constant-time). */
    PASSWORD_RESET_MIN_DURATION_MS: z.coerce.number().int().nonnegative().default(300),
    PASSWORD_RESET_DURATION_JITTER_MS: z.coerce.number().int().nonnegative().default(150),
    /**
     * Explicit email transport. When omitted:
     * - smtp if SMTP_HOST is set
     * - console in development/test
     * - smtp required in production (validated below)
     */
    EMAIL_TRANSPORT: z.enum(["smtp", "console", "disabled"]).optional(),
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_SECURE: z.stringbool().default(false),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    SMTP_FROM: z.string().optional(),
    SMTP_CONNECTION_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
    SMTP_SOCKET_TIMEOUT_MS: z.coerce.number().int().positive().default(20_000),
    /** Inbox for landing demo/commercial leads (server-side only; not accepted from clients). */
    MARKETING_DEMO_LEAD_TO: z.string().email().optional(),
    MARKETING_DEMO_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().positive().default(15),
    MARKETING_DEMO_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(12),
    MARKETING_DEMO_RATE_LIMIT_MAX_PER_EMAIL: z.coerce.number().int().positive().default(3),
    /** Window to reject duplicate lead fingerprints (same person/company payload). */
    MARKETING_DEMO_DEDUP_WINDOW_MINUTES: z.coerce.number().int().positive().default(30),
    /** Human user id allowed to approve/publish marketing blog revisions (DIN-590). */
    MARKETING_BLOG_PUBLISHER_USER_ID: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().uuid().optional(),
    ),
    /** When true, bot API key auth is active and pepper is required in production. */
    MARKETING_BLOG_INTEGRATION_API_ENABLED: z.stringbool().default(false),
    /** Pepper for hashing marketing blog integration API keys (independent secret when bot API enabled). */
    MARKETING_BLOG_CREDENTIAL_PEPPER: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().min(16).optional(),
    ),
    /** Canonical public origin for marketing website (blog SEO, OG, media URLs). */
    MARKETING_WEBSITE_PUBLIC_ORIGIN: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().url().optional(),
    ),
    /** GA4 measurement id for backend-rendered marketing blog HTML (optional). */
    MARKETING_GA4_MEASUREMENT_ID: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().regex(/^G-[A-Z0-9]+$/i).optional(),
    ),
    /** Google Search Console HTML meta verification token (optional). */
    MARKETING_GOOGLE_SITE_VERIFICATION: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().min(8).max(128).optional(),
    ),
    /** Enables simulated checkout for public company registration (never active in production). */
    PUBLIC_COMMERCIAL_CHECKOUT_SIMULATION_ENABLED: z.stringbool().default(false),
    /**
     * Enables real public registration checkout by bank transfer (independent of simulation flag).
     * Requires BILLING_FINANCIAL_BANK_ACCOUNTS_JSON with an account per contracted currency.
     */
    PUBLIC_COMMERCIAL_BANK_TRANSFER_ENABLED: z.stringbool().default(false),
    /** Calendar days after contract period start for the first financial obligation due date (bank transfer). */
    BILLING_FINANCIAL_INITIAL_OBLIGATION_DUE_CALENDAR_DAYS: z.coerce
      .number()
      .int()
      .positive()
      .max(90)
      .default(7),
    /** JSON array of bank accounts by currency; see backend/.env.example */
    BILLING_FINANCIAL_BANK_ACCOUNTS_JSON: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().min(2).optional(),
    ),
    PUBLIC_COMMERCIAL_REGISTRATION_TERMS_TEXT: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z
        .string()
        .trim()
        .min(1)
        .optional(),
    ),
    /** DIN-642 Fase 2 — maximum calendar age of an FX quote used for obligation settlement. */
    BILLING_FX_QUOTE_MAX_AGE_CALENDAR_DAYS: z.coerce.number().int().positive().max(366).default(30),
    BILLING_FX_MIN_RATE: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().min(1).optional(),
    ),
    BILLING_FX_MAX_RATE: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().min(1).optional(),
    ),
    BILLING_FX_ALLOWED_ADMIN_SOURCES: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().min(1).optional(),
    ),
    /**
     * Optional actor for public registration provisioning (otherwise first active platform admin).
     * Blank compose defaults stay unset.
     */
    PUBLIC_REGISTRATION_ACTOR_USER_ID: publicRegistrationActorUserIdSchema,
    /** Enables autonomous 15-day trial registration on the public API (independent of checkout simulation). */
    PUBLIC_TRIAL_REGISTRATION_ENABLED: z.stringbool().default(false),
    PUBLIC_TRIAL_DURATION_DAYS: z.coerce.number().int().positive().max(90).default(15),
    PUBLIC_TRIAL_SEAT_MAX: z.coerce.number().int().positive().max(500).default(12),
    PUBLIC_TRIAL_LOCATION_MAX: z.coerce.number().int().positive().max(100).default(4),
    /** Base URL for email verification links (e.g. frontend origin). Blank compose defaults stay unset. */
    PUBLIC_TRIAL_VERIFICATION_BASE_URL: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().url().optional(),
    ),
    PUBLIC_TRIAL_EMAIL_VERIFICATION_TTL_HOURS: z.coerce.number().int().positive().max(168).default(48),
    PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES: z.coerce.number().int().nonnegative().max(1440).default(15),
    PUBLIC_TRIAL_WHATSAPP_DAILY_TURNS: z.coerce.number().int().positive().max(10_000).default(15),
    PUBLIC_TRIAL_WHATSAPP_WEEKLY_TURNS: z.coerce.number().int().positive().max(50_000).default(45),
    PUBLIC_TRIAL_WHATSAPP_DAILY_OUTBOUNDS: z.coerce.number().int().positive().max(20_000).default(25),
    PUBLIC_TRIAL_WHATSAPP_WEEKLY_OUTBOUNDS: z.coerce.number().int().positive().max(100_000).default(75),
    PUBLIC_TRIAL_WHATSAPP_COMPANY_DAILY_OUTBOUNDS: z.coerce
      .number()
      .int()
      .positive()
      .max(500_000)
      .default(120),
    /** Scheduled email reminders before/on trial expiry (DIN-584). */
    BILLING_TRIAL_REMINDER_WORKER_ENABLED: z.stringbool().default(false),
    BILLING_TRIAL_REMINDER_WORKER_INTERVAL_MS: z.coerce.number().int().positive().default(3_600_000),
    BILLING_TRIAL_REMINDER_LEAD_DAYS: z.coerce.number().int().positive().max(14).default(3),
    /** When true, records delivery ledger without SMTP (safe for tests). */
    BILLING_TRIAL_REMINDER_DRY_RUN: z.stringbool().default(true),
    /** DIN-634 Fase 4 — recurring financial obligations worker (default OFF). */
    BILLING_FINANCIAL_RECURRING_OBLIGATION_WORKER_ENABLED: z.stringbool().default(false),
    BILLING_FINANCIAL_RECURRING_OBLIGATION_WORKER_INTERVAL_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(3_600_000),
    BILLING_FINANCIAL_RECURRING_OBLIGATION_BATCH_SIZE: z.coerce.number().int().positive().max(200).default(25),
    BILLING_FINANCIAL_RECURRING_OBLIGATION_MAX_PERIODS_PER_RUN: z.coerce
      .number()
      .int()
      .positive()
      .max(12)
      .default(3),
    BILLING_FINANCIAL_RECURRING_OBLIGATION_DRY_RUN: z.stringbool().default(true),
    BILLING_FINANCIAL_RECURRING_OBLIGATION_RECOVERY_AUTHORIZED_FROM: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().min(10).max(40).optional(),
    ),
    /** DIN-634 Fase 4 — financial email notification worker (default OFF). */
    BILLING_FINANCIAL_NOTIFICATION_WORKER_ENABLED: z.stringbool().default(false),
    BILLING_FINANCIAL_NOTIFICATION_WORKER_INTERVAL_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(300_000),
    BILLING_FINANCIAL_NOTIFICATION_BATCH_SIZE: z.coerce.number().int().positive().max(200).default(20),
    BILLING_FINANCIAL_NOTIFICATION_LEASE_MS: z.coerce.number().int().positive().default(120_000),
    BILLING_FINANCIAL_NOTIFICATION_MAX_ATTEMPTS: z.coerce.number().int().positive().max(20).default(5),
    BILLING_FINANCIAL_NOTIFICATION_RETRY_BASE_MS: z.coerce.number().int().positive().default(30_000),
    BILLING_FINANCIAL_NOTIFICATION_DRY_RUN: z.stringbool().default(true),
    BILLING_FINANCIAL_DUE_REMINDER_LEAD_DAYS: z.coerce.number().int().positive().max(30).default(3),
    /** DIN-634 Fase 5 — financial delinquency suspension worker (default OFF). */
    BILLING_FINANCIAL_SUSPENSION_WORKER_ENABLED: z.stringbool().default(false),
    BILLING_FINANCIAL_SUSPENSION_WORKER_INTERVAL_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(3_600_000),
    BILLING_FINANCIAL_SUSPENSION_BATCH_SIZE: z.coerce.number().int().positive().max(200).default(25),
    BILLING_FINANCIAL_SUSPENSION_DRY_RUN: z.stringbool().default(true),
    BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED: z.stringbool().default(false),
    BILLING_FINANCIAL_SUSPENSION_GRACE_DAYS: z.coerce.number().int().nonnegative().max(60).default(5),
    BILLING_FINANCIAL_SUSPENSION_PROXIMITY_LEAD_DAYS: z.coerce
      .number()
      .int()
      .nonnegative()
      .max(30)
      .default(1),
    /** Google Cloud Storage — absence attachments (optional until feature enabled). */
    GCS_PROJECT_ID: z.string().min(1).optional(),
    GCS_BUCKET_NAME: z.string().min(1).optional(),
    GCS_STORAGE_PREFIX: z.string().min(1).default("absence-attachments"),
    GCS_SIGNED_URL_EXPIRATION_SECONDS: z.coerce.number().int().positive().default(300),
    GCS_MAX_FILE_SIZE_BYTES: z.coerce.number().int().positive().default(5_242_880),
    GCS_MAX_FILES_PER_REQUEST: z.coerce.number().int().positive().default(5),
    GCS_MAX_TOTAL_SIZE_BYTES: z.coerce.number().int().positive().default(15_728_640),
    GCS_UPLOAD_MODE: z.enum(["BACKEND_STREAM"]).default("BACKEND_STREAM"),
    /** When true, missing/unavailable GCS makes platform diagnostics overall status non-ok. */
    GCS_REQUIRED: z.stringbool().default(false),
    PLATFORM_SERVER_STATUS_CHECK_TIMEOUT_MS: z.coerce.number().int().positive().default(3000),
    API_SERVICE_NAME: z.string().min(1).default("dinamic-attendance-api"),
    ABSENCE_ATTACHMENT_CLEANUP_JOB_ENABLED: z.stringbool().default(true),
    ABSENCE_ATTACHMENT_PENDING_TTL_MINUTES: z.coerce.number().int().positive().default(60),
    /** Google Cloud Storage prefix for payroll receipts (same bucket as absences). */
    PAYROLL_RECEIPTS_STORAGE_PREFIX: z.string().min(1).default("payroll-receipts"),
    PAYROLL_RECEIPTS_MAX_FILES_PER_BATCH: z.coerce.number().int().positive().default(50),
    PAYROLL_RECEIPT_NOTIFICATION_WORKER_ENABLED: z.stringbool().default(true),
    PAYROLL_RECEIPT_NOTIFICATION_WORKER_INTERVAL_MS: z.coerce.number().int().positive().default(60_000),
    PAYROLL_RECEIPT_NOTIFICATION_LEASE_MS: z.coerce.number().int().positive().default(120_000),
    PAYROLL_RECEIPT_QUERY_DELIVERY_LEASE_MS: z.coerce.number().int().positive().default(120_000),
    PAYROLL_RECEIPT_NOTIFICATION_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
    PAYROLL_RECEIPT_NOTIFICATION_RETRY_BASE_MS: z.coerce.number().int().positive().default(30_000),
    TWILIO_ADMIN_OPERATIONAL_ALERT_CONTENT_SID: z.string().optional(),
    TWILIO_ADMIN_REQUEST_ALERT_CONTENT_SID: z.string().optional(),
    TWILIO_ADMIN_REPLACEMENT_REQUEST_CONTENT_SID: z.string().optional(),
    ADMIN_ALERT_WORKER_ENABLED: z.stringbool().default(false),
    ADMIN_ALERT_WORKER_INTERVAL_MS: z.coerce.number().int().positive().default(60_000),
    ADMIN_ALERT_LEASE_MS: z.coerce.number().int().positive().default(120_000),
    ADMIN_ALERT_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
    ADMIN_ALERT_RETRY_BASE_MS: z.coerce.number().int().positive().default(30_000),
    /** Outbox delivery batch size per tick (dynamic + legacy admin alerts). */
    ADMIN_ALERT_DELIVERY_BATCH_SIZE: z.coerce.number().int().positive().max(50).default(24),
    /** Candidate batch per dynamic attendance alert type. */
    ADMIN_ALERT_DYNAMIC_CANDIDATE_BATCH_SIZE: z.coerce
      .number()
      .int()
      .positive()
      .max(100)
      .default(25),
    /** Phase 1: daily attendance email report worker (default OFF). */
    DAILY_ATTENDANCE_REPORT_WORKER_ENABLED: z.stringbool().default(false),
    DAILY_ATTENDANCE_REPORT_WORKER_INTERVAL_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(60_000),
    DAILY_ATTENDANCE_REPORT_LEASE_MS: z.coerce.number().int().positive().default(120_000),
    DAILY_ATTENDANCE_REPORT_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
    DAILY_ATTENDANCE_REPORT_RETRY_BASE_MS: z.coerce.number().int().positive().default(30_000),
    DAILY_ATTENDANCE_REPORT_BATCH_SIZE: z.coerce.number().int().positive().max(50).default(10),
    /** Soft upper bound for SMTP send; lease duration must stay above this. */
    DAILY_ATTENDANCE_REPORT_SMTP_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(60_000),
    MONTHLY_ATTENDANCE_REPORT_WORKER_ENABLED: z.stringbool().default(false),
    MONTHLY_ATTENDANCE_REPORT_WORKER_INTERVAL_MS: z.coerce.number().int().positive().default(60_000),
    PAYROLL_RECEIPT_MEDIA_URL_EXPIRATION_SECONDS: z.coerce.number().int().positive().default(900),
    /** Grace days between company deactivation and scheduled hard delete. */
    COMPANY_DELETION_GRACE_PERIOD_DAYS: z.coerce.number().int().positive().default(30),
    COMPANY_DELETION_JOB_ENABLED: z.stringbool().default(true),
    /** Interval for the company deletion worker (ms). Default: 1 hour. */
    COMPANY_DELETION_JOB_INTERVAL_MS: z.coerce.number().int().positive().default(3_600_000),
    /** ONE_TIME clock status promotions (SCHEDULED/IN_PROGRESS → COMPLETED). */
    OPERATION_LIFECYCLE_JOB_ENABLED: z.stringbool().default(true),
    OPERATION_LIFECYCLE_JOB_INTERVAL_MS: z.coerce.number().int().positive().default(60_000),
    OPERATION_LIFECYCLE_JOB_BATCH_SIZE: z.coerce.number().int().positive().max(500).default(100),
    OPERATION_LIFECYCLE_JOB_MAX_BATCHES_PER_TICK: z.coerce.number().int().positive().max(100).default(20),
    /** Lease duration for a deletion claim (ms). Default: 30 minutes. */
    COMPANY_DELETION_LEASE_MS: z.coerce.number().int().positive().default(1_800_000),
    /** Max deletion attempts before requiring manual intervention (still DELETION_FAILED). */
    COMPANY_DELETION_MAX_ATTEMPTS: z.coerce.number().int().positive().default(10),
    /** Base backoff for deletion retries (ms). */
    COMPANY_DELETION_RETRY_BASE_MS: z.coerce.number().int().positive().default(60_000),
    /**
     * Comma-separated company UUIDs that cannot be deactivated/deleted (preferred).
     * Empty = no ID-based protection (names may still apply as legacy fallback).
     */
    COMPANY_PROTECTED_IDS: z.string().default(""),
    /**
     * @deprecated Prefer COMPANY_PROTECTED_IDS. Comma-separated names (mutable).
     */
    COMPANY_PROTECTED_NAMES: z.string().default("Dinamic Systems"),
    WHATSAPP_OBSERVABILITY_ENABLED: z.stringbool().default(true),
    WHATSAPP_OBSERVABILITY_UI_ENABLED: z.stringbool().default(true),
    WHATSAPP_TWILIO_STATUS_CALLBACK_ENABLED: z.stringbool().default(true),
    TWILIO_STATUS_CALLBACK_URL: z.string().url().optional(),
    /** Async worker that fetches Twilio Message.price into the cost ledger. */
    WHATSAPP_MESSAGE_COST_SYNC_WORKER_ENABLED: z.stringbool().default(false),
    WHATSAPP_MESSAGE_COST_SYNC_WORKER_INTERVAL_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(60_000),
    WHATSAPP_MESSAGE_COST_SYNC_LEASE_MS: z.coerce.number().int().positive().default(120_000),
    WHATSAPP_MESSAGE_COST_SYNC_MAX_ATTEMPTS: z.coerce.number().int().positive().default(8),
    WHATSAPP_MESSAGE_COST_SYNC_RETRY_BASE_MS: z.coerce.number().int().positive().default(60_000),
    WHATSAPP_MESSAGE_COST_SYNC_BATCH_SIZE: z.coerce.number().int().positive().max(50).default(10),
    WHATSAPP_MESSAGE_COST_EXPORT_MAX_ROWS: z.coerce.number().int().positive().max(50_000).default(10_000),
    WHATSAPP_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
    WHATSAPP_RETENTION_DRY_RUN: z.stringbool().default(false),
    WHATSAPP_RETENTION_BATCH_SIZE: z.coerce.number().int().min(1).max(5000).default(500),
    WHATSAPP_RETENTION_MAX_BATCHES_PER_TABLE: z.coerce.number().int().min(1).max(10_000).default(100),
    WHATSAPP_RETENTION_CLEANUP_JOB_ENABLED: z.stringbool().default(true),
    WHATSAPP_RETENTION_CLEANUP_INTERVAL_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(6 * 60 * 60 * 1000),
    /**
     * Close ACTIVE WhatsApp conversations idle past this window (last_activity_at).
     * Default 24h — longer than CONVERSATION_IDLE_WINDOW_HOURS (12) reuse window.
     */
    WHATSAPP_CONVERSATION_IDLE_TIMEOUT_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(24),
    /** STARTED flow executions older than this become FAILED (retention terminal). */
    WHATSAPP_FLOW_STARTED_TIMEOUT_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(24),
    WHATSAPP_LIFECYCLE_JOB_ENABLED: z.stringbool().default(true),
    WHATSAPP_LIFECYCLE_DRY_RUN: z.stringbool().default(false),
    WHATSAPP_LIFECYCLE_JOB_INTERVAL_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(60 * 60 * 1000),
    WHATSAPP_LIFECYCLE_BATCH_SIZE: z.coerce.number().int().min(1).max(5000).default(200),
    WHATSAPP_LIFECYCLE_MAX_BATCHES: z.coerce.number().int().min(1).max(10_000).default(50),
    /**
     * Cost ledger retention is independent of message TTL.
     * Default OFF — enable only after an explicit cost/audit decision.
     */
    WHATSAPP_COST_LEDGER_RETENTION_ENABLED: z.stringbool().default(false),
    WHATSAPP_COST_LEDGER_RETENTION_DAYS: z.coerce.number().int().min(30).max(3650).default(365),
    WHATSAPP_OBSERVABILITY_PHONE_HASH_SECRET: z.string().min(16).optional(),
    /**
     * Phase 1 WhatsApp turn classification (shadow only).
     * Never blocks messages; SHADOW_ONLY must stay true until a later phase.
     */
    WHATSAPP_TURN_CLASSIFICATION_ENABLED: z.stringbool().default(true),
    WHATSAPP_TURN_CLASSIFICATION_SHADOW_ONLY: z.stringbool().default(true),
    WHATSAPP_SYSTEM_CONTEXT_ENABLED: z.stringbool().default(true),
    /**
     * Phase 2 global quota mode. Default OFF — never auto-ENFORCE in production from deploy.
     * Effective mode = OFF if global or company is OFF; ENFORCE only if both ENFORCE; else SHADOW.
     */
    WHATSAPP_QUOTA_GLOBAL_MODE: z.enum(["OFF", "SHADOW", "ENFORCE"]).default("OFF"),
    /**
     * DIN-463 global commercial seat quota mode. Default DISABLED — never ENFORCE from deploy alone.
     */
    COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE: z
      .enum(["DISABLED", "OBSERVE", "ENFORCE"])
      .default("DISABLED"),
    /** Platform Admin technical system logs (stdout JSON + SQL sink). */
    SYSTEM_LOGS_ENABLED: z.stringbool().default(true),
    SYSTEM_LOGS_UI_ENABLED: z.stringbool().default(true),
    SYSTEM_LOGS_PERSIST_LEVELS: z
      .string()
      .default("error,warn")
      .transform((raw) =>
        raw
          .split(",")
          .map((part) => part.trim().toLowerCase())
          .filter((part): part is "error" | "warn" | "info" =>
            part === "error" || part === "warn" || part === "info",
          ),
      ),
    SYSTEM_LOGS_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    SYSTEM_LOGS_MAX_METADATA_BYTES: z.coerce.number().int().positive().max(64_000).default(8_000),
    SYSTEM_LOGS_MAX_STACK_BYTES: z.coerce.number().int().positive().max(64_000).default(8_000),
    SYSTEM_LOGS_QUERY_MAX_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    SYSTEM_LOGS_RETENTION_BATCH_SIZE: z.coerce.number().int().min(1).max(5_000).default(500),
    SYSTEM_LOGS_RETENTION_JOB_ENABLED: z.stringbool().default(true),
    SYSTEM_LOGS_RETENTION_JOB_INTERVAL_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(6 * 60 * 60 * 1000),
    SYSTEM_LOGS_INFO_EVENT_ALLOWLIST: z
      .string()
      .default(DEFAULT_SYSTEM_LOGS_INFO_EVENT_ALLOWLIST_CSV),
    SYSTEM_LOGS_SERVICE_INSTANCE_ID: z.string().default(""),
  })
  .superRefine((data, ctx) => {
    const validateSignature = data.TWILIO_VALIDATE_SIGNATURE ?? data.NODE_ENV === "production";

    if (data.NODE_ENV === "production" && !validateSignature) {
      ctx.addIssue({
        code: "custom",
        message: "TWILIO_VALIDATE_SIGNATURE must be true in production",
        path: ["TWILIO_VALIDATE_SIGNATURE"],
      });
    }

    if (validateSignature && !data.TWILIO_AUTH_TOKEN) {
      ctx.addIssue({
        code: "custom",
        message: "TWILIO_AUTH_TOKEN is required when signature validation is enabled",
        path: ["TWILIO_AUTH_TOKEN"],
      });
    }

    if (validateSignature && !data.TWILIO_WEBHOOK_URL) {
      ctx.addIssue({
        code: "custom",
        message: "TWILIO_WEBHOOK_URL is required when signature validation is enabled",
        path: ["TWILIO_WEBHOOK_URL"],
      });
    }

    if (
      data.NODE_ENV === "production" &&
      data.WHATSAPP_TWILIO_STATUS_CALLBACK_ENABLED &&
      !data.TWILIO_STATUS_CALLBACK_URL
    ) {
      ctx.addIssue({
        code: "custom",
        message:
          "TWILIO_STATUS_CALLBACK_URL is required in production when WhatsApp status callbacks are enabled",
        path: ["TWILIO_STATUS_CALLBACK_URL"],
      });
    }

    if (data.TWILIO_STATUS_CALLBACK_URL) {
      if (data.TWILIO_STATUS_CALLBACK_URL.endsWith("/")) {
        ctx.addIssue({
          code: "custom",
          message: "TWILIO_STATUS_CALLBACK_URL must not end with a trailing slash",
          path: ["TWILIO_STATUS_CALLBACK_URL"],
        });
      }
      if (data.NODE_ENV === "production" && !data.TWILIO_STATUS_CALLBACK_URL.startsWith("https://")) {
        ctx.addIssue({
          code: "custom",
          message: "TWILIO_STATUS_CALLBACK_URL must use HTTPS in production",
          path: ["TWILIO_STATUS_CALLBACK_URL"],
        });
      }
    }

    if (data.NODE_ENV === "production" && data.WHATSAPP_OBSERVABILITY_ENABLED) {
      if (!data.WHATSAPP_OBSERVABILITY_PHONE_HASH_SECRET) {
        ctx.addIssue({
          code: "custom",
          message:
            "WHATSAPP_OBSERVABILITY_PHONE_HASH_SECRET is required in production when observability is enabled",
          path: ["WHATSAPP_OBSERVABILITY_PHONE_HASH_SECRET"],
        });
      }
    }

    // Phase 2: SHADOW_ONLY=false is allowed (quotas use WHATSAPP_QUOTA_GLOBAL_MODE).
    // Classification remains available whenever WHATSAPP_TURN_CLASSIFICATION_ENABLED=true.

    if (data.TWILIO_WEBHOOK_URL) {
      if (data.TWILIO_WEBHOOK_URL.endsWith("/")) {
        ctx.addIssue({
          code: "custom",
          message: "TWILIO_WEBHOOK_URL must not end with a trailing slash",
          path: ["TWILIO_WEBHOOK_URL"],
        });
      }

      if (data.NODE_ENV === "production") {
        if (!data.TWILIO_WEBHOOK_URL.startsWith("https://")) {
          ctx.addIssue({
            code: "custom",
            message: "TWILIO_WEBHOOK_URL must use HTTPS in production",
            path: ["TWILIO_WEBHOOK_URL"],
          });
        }

        if (/localhost|127\.0\.0\.1/i.test(data.TWILIO_WEBHOOK_URL)) {
          ctx.addIssue({
            code: "custom",
            message: "TWILIO_WEBHOOK_URL cannot use localhost in production",
            path: ["TWILIO_WEBHOOK_URL"],
          });
        }
      }
    }

    if (data.NODE_ENV === "production" && !data.TWILIO_WHATSAPP_NUMBER) {
      ctx.addIssue({
        code: "custom",
        message: "TWILIO_WHATSAPP_NUMBER is required in production",
        path: ["TWILIO_WHATSAPP_NUMBER"],
      });
    }

    if (data.NODE_ENV === "production" && !data.TWILIO_ACCOUNT_SID) {
      ctx.addIssue({
        code: "custom",
        message: "TWILIO_ACCOUNT_SID is required in production",
        path: ["TWILIO_ACCOUNT_SID"],
      });
    }

    if (data.NODE_ENV === "production" && data.ATTENDANCE_REMINDER_JOB_ENABLED) {
      if (!data.TWILIO_ARRIVAL_REMINDER_CONTENT_SID) {
        ctx.addIssue({
          code: "custom",
          message:
            "TWILIO_ARRIVAL_REMINDER_CONTENT_SID is required in production when attendance reminders are enabled",
          path: ["TWILIO_ARRIVAL_REMINDER_CONTENT_SID"],
        });
      }

      if (!data.TWILIO_EXIT_REMINDER_CONTENT_SID) {
        ctx.addIssue({
          code: "custom",
          message:
            "TWILIO_EXIT_REMINDER_CONTENT_SID is required in production when attendance reminders are enabled",
          path: ["TWILIO_EXIT_REMINDER_CONTENT_SID"],
        });
      }

      if (!data.TWILIO_TEMPLATE_NO_CHECKIN_SID) {
        ctx.addIssue({
          code: "custom",
          message:
            "TWILIO_TEMPLATE_NO_CHECKIN_SID is required in production when attendance reminders are enabled",
          path: ["TWILIO_TEMPLATE_NO_CHECKIN_SID"],
        });
      }
    }

    const payrollSidGate = requireContentSidWhenWorkerEnabled(
      {
        workerEnabled: data.PAYROLL_RECEIPT_NOTIFICATION_WORKER_ENABLED,
        contentSid: data.TWILIO_PAYROLL_RECEIPT_AVAILABLE_CONTENT_SID,
      },
      "TWILIO_PAYROLL_RECEIPT_AVAILABLE_CONTENT_SID",
      "PAYROLL_RECEIPT_NOTIFICATION_WORKER_ENABLED",
    );
    if (!payrollSidGate.ok) {
      ctx.addIssue({
        code: "custom",
        message: payrollSidGate.message,
        path: ["TWILIO_PAYROLL_RECEIPT_AVAILABLE_CONTENT_SID"],
      });
    }

    const adminAlertSidGate = requireContentSidWhenWorkerEnabled(
      {
        workerEnabled: data.ADMIN_ALERT_WORKER_ENABLED,
        contentSid: data.TWILIO_ADMIN_OPERATIONAL_ALERT_CONTENT_SID,
      },
      "TWILIO_ADMIN_OPERATIONAL_ALERT_CONTENT_SID",
      "ADMIN_ALERT_WORKER_ENABLED",
    );
    if (!adminAlertSidGate.ok) {
      ctx.addIssue({
        code: "custom",
        message: adminAlertSidGate.message,
        path: ["TWILIO_ADMIN_OPERATIONAL_ALERT_CONTENT_SID"],
      });
    }

    const adminAlertRequestSidGate = requireContentSidWhenWorkerEnabled(
      {
        workerEnabled: data.ADMIN_ALERT_WORKER_ENABLED,
        contentSid: data.TWILIO_ADMIN_REQUEST_ALERT_CONTENT_SID,
      },
      "TWILIO_ADMIN_REQUEST_ALERT_CONTENT_SID",
      "ADMIN_ALERT_WORKER_ENABLED",
    );
    if (!adminAlertRequestSidGate.ok) {
      ctx.addIssue({
        code: "custom",
        message: adminAlertRequestSidGate.message,
        path: ["TWILIO_ADMIN_REQUEST_ALERT_CONTENT_SID"],
      });
    }

    const emailTransport =
      data.EMAIL_TRANSPORT ??
      (data.SMTP_HOST ? "smtp" : data.NODE_ENV === "production" ? "smtp" : "console");

    if (emailTransport === "console" && data.NODE_ENV === "production") {
      ctx.addIssue({
        code: "custom",
        message: "EMAIL_TRANSPORT=console is not allowed in production",
        path: ["EMAIL_TRANSPORT"],
      });
    }

    if (emailTransport === "smtp") {
      if (!data.SMTP_HOST) {
        ctx.addIssue({
          code: "custom",
          message: "SMTP_HOST is required when EMAIL_TRANSPORT=smtp",
          path: ["SMTP_HOST"],
        });
      }

      if (!data.SMTP_FROM && !data.SMTP_USER) {
        ctx.addIssue({
          code: "custom",
          message: "SMTP_FROM (or SMTP_USER) is required when EMAIL_TRANSPORT=smtp",
          path: ["SMTP_FROM"],
        });
      }

      const hasUser = Boolean(data.SMTP_USER);
      const hasPassword = Boolean(data.SMTP_PASSWORD);
      if (hasUser !== hasPassword) {
        ctx.addIssue({
          code: "custom",
          message: "SMTP_USER and SMTP_PASSWORD must be set together",
          path: hasUser ? ["SMTP_PASSWORD"] : ["SMTP_USER"],
        });
      }
    }

    if (data.NODE_ENV === "production" && !data.TWO_FACTOR_ENCRYPTION_KEY?.trim()) {
      ctx.addIssue({
        code: "custom",
        message: "TWO_FACTOR_ENCRYPTION_KEY is required in production (32-byte key, base64 or hex)",
        path: ["TWO_FACTOR_ENCRYPTION_KEY"],
      });
    }

    if (data.NODE_ENV === "production" && !data.TWO_FACTOR_CHALLENGE_SECRET?.trim()) {
      ctx.addIssue({
        code: "custom",
        message: "TWO_FACTOR_CHALLENGE_SECRET is required in production (min 16 chars, distinct from JWT_SECRET)",
        path: ["TWO_FACTOR_CHALLENGE_SECRET"],
      });
    }

    if (
      data.TWO_FACTOR_CHALLENGE_SECRET &&
      data.TWO_FACTOR_CHALLENGE_SECRET === data.JWT_SECRET
    ) {
      ctx.addIssue({
        code: "custom",
        message: "TWO_FACTOR_CHALLENGE_SECRET must not equal JWT_SECRET",
        path: ["TWO_FACTOR_CHALLENGE_SECRET"],
      });
    }

    const rateLimitBackend = data.RATE_LIMIT_BACKEND ?? "sql";
    if (
      data.NODE_ENV === "production" &&
      rateLimitBackend === "memory" &&
      !data.RATE_LIMIT_ALLOW_MEMORY_IN_PRODUCTION
    ) {
      ctx.addIssue({
        code: "custom",
        message:
          "RATE_LIMIT_BACKEND=memory is blocked in production (multi-replica unsafe). Set RATE_LIMIT_ALLOW_MEMORY_IN_PRODUCTION=true only for documented single-instance deployments.",
        path: ["RATE_LIMIT_BACKEND"],
      });
    }

    if (data.MARKETING_WEBSITE_PUBLIC_ORIGIN?.trim()) {
      try {
        normalizeMarketingWebsitePublicOriginInput(
          data.MARKETING_WEBSITE_PUBLIC_ORIGIN,
          data.NODE_ENV,
        );
      } catch (error) {
        const message =
          error instanceof Error &&
          error.message === "MARKETING_WEBSITE_PUBLIC_ORIGIN_HTTPS_REQUIRED"
            ? "MARKETING_WEBSITE_PUBLIC_ORIGIN must use HTTPS in production"
            : "MARKETING_WEBSITE_PUBLIC_ORIGIN must be an http(s) origin without path, credentials, query or fragment";
        ctx.addIssue({
          code: "custom",
          message,
          path: ["MARKETING_WEBSITE_PUBLIC_ORIGIN"],
        });
      }
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:");
  console.error(parsed.error.format());
  process.exit(1);
}

const DEV_TWO_FACTOR_AES_KEY = Buffer.alloc(32, 7);

const parseTwoFactorEncryptionKey = (raw: string | undefined, nodeEnv: string): Buffer => {
  if (!raw?.trim()) {
    if (nodeEnv === "production") {
      throw new Error("TWO_FACTOR_ENCRYPTION_KEY is required in production");
    }
    return DEV_TWO_FACTOR_AES_KEY;
  }
  const trimmed = raw.trim();
  const asBase64 = Buffer.from(trimmed, "base64");
  if (asBase64.length === 32) {
    return asBase64;
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  console.error("TWO_FACTOR_ENCRYPTION_KEY must be 32 bytes (base64) or 64 hex characters");
  process.exit(1);
};

const resolvedEmailTransport =
  parsed.data.EMAIL_TRANSPORT ??
  (parsed.data.SMTP_HOST
    ? "smtp"
    : parsed.data.NODE_ENV === "production"
      ? "smtp"
      : "console");

const resolvedPublicCommercialCheckoutSimulationEnabled =
  resolvePublicCommercialCheckoutSimulationEnabled({
    nodeEnv: parsed.data.NODE_ENV,
    parsedFlag: parsed.data.PUBLIC_COMMERCIAL_CHECKOUT_SIMULATION_ENABLED,
    rawEnvValue: process.env.PUBLIC_COMMERCIAL_CHECKOUT_SIMULATION_ENABLED,
  });

export const env = {
  ...parsed.data,
  PUBLIC_COMMERCIAL_CHECKOUT_SIMULATION_ENABLED: resolvedPublicCommercialCheckoutSimulationEnabled,
  EMAIL_TRANSPORT: resolvedEmailTransport as "smtp" | "console" | "disabled",
  TWO_FACTOR_ENCRYPTION_KEY: parseTwoFactorEncryptionKey(
    parsed.data.TWO_FACTOR_ENCRYPTION_KEY,
    parsed.data.NODE_ENV,
  ),
  TWO_FACTOR_CHALLENGE_SECRET:
    parsed.data.TWO_FACTOR_CHALLENGE_SECRET ??
    (parsed.data.NODE_ENV === "production"
      ? parsed.data.JWT_SECRET
      : "dev-only-2fa-challenge-secret"),
  ...(() => {
    const marketingBlogIntegration = resolveMarketingBlogIntegrationConfig({
      integrationApiRequested: parsed.data.MARKETING_BLOG_INTEGRATION_API_ENABLED,
      credentialPepper: parsed.data.MARKETING_BLOG_CREDENTIAL_PEPPER,
      nodeEnv: parsed.data.NODE_ENV,
      jwtSecret: parsed.data.JWT_SECRET,
    });
    if (marketingBlogIntegration.integrationDisabledDueToMissingPepper) {
      console.error(
        "[config] MARKETING_BLOG_INTEGRATION_API_ENABLED is true but MARKETING_BLOG_CREDENTIAL_PEPPER is missing or empty; disabling the marketing blog integration API until a pepper is configured.",
      );
    }
    return {
      MARKETING_BLOG_INTEGRATION_API_ENABLED: marketingBlogIntegration.integrationApiEnabled,
      MARKETING_BLOG_CREDENTIAL_PEPPER: marketingBlogIntegration.credentialPepper,
    };
  })(),
  corsOrigins: parseCorsOrigins(
    parsed.data.NODE_ENV,
    parsed.data.FRONTEND_URL,
    parsed.data.CORS_ALLOWED_ORIGINS,
  ),
  TWILIO_VALIDATE_SIGNATURE:
    parsed.data.TWILIO_VALIDATE_SIGNATURE ?? parsed.data.NODE_ENV === "production",
  WHATSAPP_OBSERVABILITY_PHONE_HASH_SECRET:
    parsed.data.WHATSAPP_OBSERVABILITY_PHONE_HASH_SECRET ??
    // Non-production fallback keeps local/dev working; production requires explicit secret.
    `dev-only-${parsed.data.JWT_SECRET.slice(0, 24)}`,
};
