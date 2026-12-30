import sql from "mssql";
import { randomUUID } from "node:crypto";
import type { BillingPeriod, BillingPriceKind } from "../../constants/billing-catalog";
import type { SimulatedCheckoutOutcome } from "../../constants/public-commercial-checkout";
import { getPool } from "../../database/connection";
import type {
  CompanyRegistrationFlow,
  CompanyRegistrationRequest,
  CompanyRegistrationRequestStatus,
  CompanyRegistrationRequestWithSecrets,
} from "../../types/company-registration-request";
import {
  parseSqlServerDecimal18_6,
  quantizeToSqlDecimal18_6,
} from "../../utils/billing/commercial-benefit-decimal";

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const REGISTRATION_REQUEST_ROW_SQL = `
  id,
  status,
  registration_flow,
  company_name,
  default_timezone,
  owner_name,
  owner_email_normalized,
  billing_plan_id,
  billing_plan_tier_id,
  billing_plan_price_id,
  CONVERT(VARCHAR(40), agreed_amount) AS agreed_amount,
  currency,
  billing_period,
  price_kind,
  seat_min,
  seat_max,
  commercial_snapshot,
  idempotency_key,
  request_digest,
  simulation_outcome,
  company_id,
  billing_subscription_id,
  tax_id_normalized,
  email_verified_at,
  trial_provisioned_at,
  offer_validated_at,
  created_at,
  updated_at
`;

const REGISTRATION_REQUEST_ROW_WITH_SECRETS_SQL = `
  ${REGISTRATION_REQUEST_ROW_SQL},
  owner_password_hash,
  email_verification_token_hash,
  email_verification_token_expires_at
`;

const INSERTED_REGISTRATION_REQUEST_OUTPUT = `
  INSERTED.id,
  INSERTED.status,
  INSERTED.registration_flow,
  INSERTED.company_name,
  INSERTED.default_timezone,
  INSERTED.owner_name,
  INSERTED.owner_email_normalized,
  INSERTED.billing_plan_id,
  INSERTED.billing_plan_tier_id,
  INSERTED.billing_plan_price_id,
  CONVERT(VARCHAR(40), INSERTED.agreed_amount) AS agreed_amount,
  INSERTED.currency,
  INSERTED.billing_period,
  INSERTED.price_kind,
  INSERTED.seat_min,
  INSERTED.seat_max,
  INSERTED.commercial_snapshot,
  INSERTED.idempotency_key,
  INSERTED.request_digest,
  INSERTED.simulation_outcome,
  INSERTED.company_id,
  INSERTED.billing_subscription_id,
  INSERTED.offer_validated_at,
  INSERTED.created_at,
  INSERTED.updated_at
`;

const mapRow = (row: Record<string, unknown>): CompanyRegistrationRequest => ({
  id: String(row.id),
  status: String(row.status) as CompanyRegistrationRequestStatus,
  registrationFlow: (row.registration_flow
    ? String(row.registration_flow)
    : "CHECKOUT_SIMULATION") as CompanyRegistrationFlow,
  companyName: String(row.company_name),
  defaultTimezone: String(row.default_timezone),
  ownerName: String(row.owner_name),
  ownerEmailNormalized: String(row.owner_email_normalized),
  billingPlanId: String(row.billing_plan_id),
  billingPlanTierId: String(row.billing_plan_tier_id),
  billingPlanPriceId: String(row.billing_plan_price_id),
  agreedAmount: parseSqlServerDecimal18_6(row.agreed_amount),
  currency: String(row.currency),
  billingPeriod: String(row.billing_period) as BillingPeriod,
  priceKind: String(row.price_kind) as BillingPriceKind,
  seatMin: Number(row.seat_min),
  seatMax: row.seat_max === null || row.seat_max === undefined ? null : Number(row.seat_max),
  commercialSnapshot: String(row.commercial_snapshot),
  idempotencyKey: String(row.idempotency_key),
  requestDigest: String(row.request_digest ?? ""),
  simulationOutcome: row.simulation_outcome
    ? (String(row.simulation_outcome) as SimulatedCheckoutOutcome)
    : null,
  companyId: row.company_id ? String(row.company_id) : null,
  billingSubscriptionId: row.billing_subscription_id ? String(row.billing_subscription_id) : null,
  taxIdNormalized: row.tax_id_normalized ? String(row.tax_id_normalized) : null,
  emailVerifiedAt: row.email_verified_at
    ? toIso(row.email_verified_at as Date | string)
    : null,
  trialProvisionedAt: row.trial_provisioned_at
    ? toIso(row.trial_provisioned_at as Date | string)
    : null,
  offerValidatedAt: toIso(row.offer_validated_at as Date | string),
  createdAt: toIso(row.created_at as Date | string),
  updatedAt: toIso(row.updated_at as Date | string),
});

const mapRowWithSecrets = (row: Record<string, unknown>): CompanyRegistrationRequestWithSecrets => ({
  ...mapRow(row),
  ownerPasswordHash: row.owner_password_hash ? String(row.owner_password_hash) : null,
  emailVerificationTokenHash: row.email_verification_token_hash
    ? String(row.email_verification_token_hash)
    : null,
  emailVerificationTokenExpiresAt: row.email_verification_token_expires_at
    ? toIso(row.email_verification_token_expires_at as Date | string)
    : null,
});

export type CreateCompanyRegistrationRequestInput = {
  companyName: string;
  defaultTimezone: string;
  ownerName: string;
  ownerEmailNormalized: string;
  billingPlanId: string;
  billingPlanTierId: string;
  billingPlanPriceId: string;
  agreedAmount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind: BillingPriceKind;
  seatMin: number;
  seatMax: number | null;
  commercialSnapshot: string;
  idempotencyKey: string;
  requestDigest: string;
  simulationOutcome: SimulatedCheckoutOutcome | null;
  offerValidatedAt: Date;
  status: CompanyRegistrationRequestStatus;
  registrationFlow?: CompanyRegistrationFlow;
  companyId?: string | null;
  billingSubscriptionId?: string | null;
};

const insertSql = `
  INSERT INTO dbo.company_registration_requests (
    id,
    status,
    registration_flow,
    company_name,
    default_timezone,
    owner_name,
    owner_email_normalized,
    billing_plan_id,
    billing_plan_tier_id,
    billing_plan_price_id,
    agreed_amount,
    currency,
    billing_period,
    price_kind,
    seat_min,
    seat_max,
    commercial_snapshot,
    idempotency_key,
    request_digest,
    simulation_outcome,
    company_id,
    billing_subscription_id,
    offer_validated_at
  )
  OUTPUT
    ${INSERTED_REGISTRATION_REQUEST_OUTPUT}
  VALUES (
    @id,
    @status,
    @registrationFlow,
    @companyName,
    @defaultTimezone,
    @ownerName,
    @ownerEmail,
    @billingPlanId,
    @billingPlanTierId,
    @billingPlanPriceId,
    CAST(@agreedAmountText AS DECIMAL(18, 6)),
    @currency,
    @billingPeriod,
    @priceKind,
    @seatMin,
    @seatMax,
    @commercialSnapshot,
    @idempotencyKey,
    @requestDigest,
    @simulationOutcome,
    @companyId,
    @billingSubscriptionId,
    @offerValidatedAt
  )
`;

const bindInsert = (
  request: sql.Request,
  input: CreateCompanyRegistrationRequestInput & { id: string },
): void => {
  request
    .input("id", sql.UniqueIdentifier, input.id)
    .input("status", sql.NVarChar(40), input.status)
    .input(
      "registrationFlow",
      sql.NVarChar(30),
      input.registrationFlow ?? "CHECKOUT_SIMULATION",
    )
    .input("companyName", sql.NVarChar(200), input.companyName)
    .input("defaultTimezone", sql.NVarChar(80), input.defaultTimezone)
    .input("ownerName", sql.NVarChar(150), input.ownerName)
    .input("ownerEmail", sql.NVarChar(255), input.ownerEmailNormalized)
    .input("billingPlanId", sql.UniqueIdentifier, input.billingPlanId)
    .input("billingPlanTierId", sql.UniqueIdentifier, input.billingPlanTierId)
    .input("billingPlanPriceId", sql.UniqueIdentifier, input.billingPlanPriceId)
    .input("agreedAmountText", sql.NVarChar(40), quantizeToSqlDecimal18_6(input.agreedAmount))
    .input("currency", sql.Char(3), input.currency)
    .input("billingPeriod", sql.NVarChar(20), input.billingPeriod)
    .input("priceKind", sql.NVarChar(20), input.priceKind)
    .input("seatMin", sql.Int, input.seatMin)
    .input("seatMax", sql.Int, input.seatMax)
    .input("commercialSnapshot", sql.NVarChar(sql.MAX), input.commercialSnapshot)
    .input("idempotencyKey", sql.NVarChar(128), input.idempotencyKey)
    .input("requestDigest", sql.Char(64), input.requestDigest)
    .input("simulationOutcome", sql.NVarChar(20), input.simulationOutcome ?? null)
    .input("companyId", sql.UniqueIdentifier, input.companyId ?? null)
    .input("billingSubscriptionId", sql.UniqueIdentifier, input.billingSubscriptionId ?? null)
    .input("offerValidatedAt", sql.DateTime2, input.offerValidatedAt);
};

export const companyRegistrationRequestRepository = {
  async findById(id: string): Promise<CompanyRegistrationRequest | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("id", sql.UniqueIdentifier, id)
      .query(`
        SELECT TOP 1 ${REGISTRATION_REQUEST_ROW_SQL}
        FROM dbo.company_registration_requests
        WHERE id = @id
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findByIdempotencyKey(
    idempotencyKey: string,
    transaction?: sql.Transaction,
  ): Promise<CompanyRegistrationRequest | null> {
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    const result = await request
      .input("idempotencyKey", sql.NVarChar(128), idempotencyKey)
      .query(`
        SELECT TOP 1 ${REGISTRATION_REQUEST_ROW_SQL}
        FROM dbo.company_registration_requests
        WHERE idempotency_key = @idempotencyKey
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findInFlightActivationByOwnerEmail(emailNormalized: string): Promise<CompanyRegistrationRequest | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("email", sql.NVarChar(255), emailNormalized)
      .query(`
        SELECT TOP 1 ${REGISTRATION_REQUEST_ROW_SQL}
        FROM dbo.company_registration_requests
        WHERE owner_email_normalized = @email
          AND status = N'ACTIVATED'
        ORDER BY created_at DESC
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async create(
    input: CreateCompanyRegistrationRequestInput,
    transaction?: sql.Transaction,
  ): Promise<CompanyRegistrationRequest> {
    const id = randomUUID();
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    bindInsert(request, { ...input, id });
    const result = await request.query(insertSql);
    const row = result.recordset[0] as Record<string, unknown>;
    return mapRow(row);
  },

  async createCommercialPromotionPending(
    input: Omit<CreateCompanyRegistrationRequestInput, "simulationOutcome" | "status"> & {
      taxIdNormalized: string | null;
      ownerPasswordHash: string | null;
      emailVerificationTokenHash: string;
      verificationTokenExpiresAt: Date;
    },
    transaction?: sql.Transaction,
  ): Promise<CompanyRegistrationRequest> {
    const id = randomUUID();
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    const result = await request
      .input("id", sql.UniqueIdentifier, id)
      .input("status", sql.NVarChar(40), "PENDING_EMAIL_VERIFICATION")
      .input("registrationFlow", sql.NVarChar(30), "COMMERCIAL_PROMOTION")
      .input("companyName", sql.NVarChar(200), input.companyName)
      .input("defaultTimezone", sql.NVarChar(80), input.defaultTimezone)
      .input("ownerName", sql.NVarChar(150), input.ownerName)
      .input("ownerEmail", sql.NVarChar(255), input.ownerEmailNormalized)
      .input("billingPlanId", sql.UniqueIdentifier, input.billingPlanId)
      .input("billingPlanTierId", sql.UniqueIdentifier, input.billingPlanTierId)
      .input("billingPlanPriceId", sql.UniqueIdentifier, input.billingPlanPriceId)
      .input("agreedAmountText", sql.NVarChar(40), quantizeToSqlDecimal18_6(input.agreedAmount))
      .input("currency", sql.Char(3), input.currency)
      .input("billingPeriod", sql.NVarChar(20), input.billingPeriod)
      .input("priceKind", sql.NVarChar(20), input.priceKind)
      .input("seatMin", sql.Int, input.seatMin)
      .input("seatMax", sql.Int, input.seatMax)
      .input("commercialSnapshot", sql.NVarChar(sql.MAX), input.commercialSnapshot)
      .input("idempotencyKey", sql.NVarChar(128), input.idempotencyKey)
      .input("requestDigest", sql.Char(64), input.requestDigest)
      .input("taxId", sql.Char(11), input.taxIdNormalized)
      .input("ownerPasswordHash", sql.NVarChar(255), input.ownerPasswordHash)
      .input("tokenHash", sql.Char(64), input.emailVerificationTokenHash)
      .input("tokenExpiresAt", sql.DateTime2, input.verificationTokenExpiresAt)
      .input("offerValidatedAt", sql.DateTime2, input.offerValidatedAt)
      .query(`
        INSERT INTO dbo.company_registration_requests (
          id, status, registration_flow, company_name, default_timezone, owner_name,
          owner_email_normalized, billing_plan_id, billing_plan_tier_id, billing_plan_price_id,
          agreed_amount, currency, billing_period, price_kind, seat_min, seat_max,
          commercial_snapshot, idempotency_key, request_digest, simulation_outcome,
          tax_id_normalized, owner_password_hash, email_verification_token_hash,
          email_verification_token_expires_at, offer_validated_at
        )
        OUTPUT
          ${INSERTED_REGISTRATION_REQUEST_OUTPUT},
          INSERTED.tax_id_normalized,
          INSERTED.owner_password_hash,
          INSERTED.email_verification_token_hash,
          INSERTED.email_verification_token_expires_at
        VALUES (
          @id, @status, @registrationFlow, @companyName, @defaultTimezone, @ownerName,
          @ownerEmail, @billingPlanId, @billingPlanTierId, @billingPlanPriceId,
          CAST(@agreedAmountText AS DECIMAL(18, 6)), @currency, @billingPeriod, @priceKind, @seatMin, @seatMax,
          @commercialSnapshot, @idempotencyKey, @requestDigest, NULL,
          @taxId, @ownerPasswordHash, @tokenHash, @tokenExpiresAt, @offerValidatedAt
        )
      `);
    return mapRow(result.recordset[0] as Record<string, unknown>);
  },

  async setMarketingAttributionIfEmpty(
    requestId: string,
    marketingAttributionJson: string,
  ): Promise<boolean> {
    const result = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, requestId)
      .input("json", sql.NVarChar(2000), marketingAttributionJson)
      .query(`
        UPDATE dbo.company_registration_requests
        SET marketing_attribution_json = @json,
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND marketing_attribution_json IS NULL
      `);
    return (result.rowsAffected[0] ?? 0) > 0;
  },

  async readMarketingAttributionJson(requestId: string): Promise<string | null> {
    const result = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, requestId)
      .query(`
        SELECT marketing_attribution_json
        FROM dbo.company_registration_requests
        WHERE id = @id
      `);
    const value = result.recordset[0]?.marketing_attribution_json;
    return value === null || value === undefined ? null : String(value);
  },

  async createTrialPending(
    input: Omit<CreateCompanyRegistrationRequestInput, "simulationOutcome" | "status"> & {
      taxIdNormalized: string | null;
      ownerPasswordHash: string | null;
      emailVerificationTokenHash: string;
      verificationTokenExpiresAt: Date;
    },
    transaction?: sql.Transaction,
  ): Promise<CompanyRegistrationRequest> {
    const id = randomUUID();
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    const result = await request
      .input("id", sql.UniqueIdentifier, id)
      .input("status", sql.NVarChar(40), "PENDING_EMAIL_VERIFICATION")
      .input("registrationFlow", sql.NVarChar(30), "FREE_TRIAL")
      .input("companyName", sql.NVarChar(200), input.companyName)
      .input("defaultTimezone", sql.NVarChar(80), input.defaultTimezone)
      .input("ownerName", sql.NVarChar(150), input.ownerName)
      .input("ownerEmail", sql.NVarChar(255), input.ownerEmailNormalized)
      .input("billingPlanId", sql.UniqueIdentifier, input.billingPlanId)
      .input("billingPlanTierId", sql.UniqueIdentifier, input.billingPlanTierId)
      .input("billingPlanPriceId", sql.UniqueIdentifier, input.billingPlanPriceId)
      .input("agreedAmountText", sql.NVarChar(40), quantizeToSqlDecimal18_6(input.agreedAmount))
      .input("currency", sql.Char(3), input.currency)
      .input("billingPeriod", sql.NVarChar(20), input.billingPeriod)
      .input("priceKind", sql.NVarChar(20), input.priceKind)
      .input("seatMin", sql.Int, input.seatMin)
      .input("seatMax", sql.Int, input.seatMax)
      .input("commercialSnapshot", sql.NVarChar(sql.MAX), input.commercialSnapshot)
      .input("idempotencyKey", sql.NVarChar(128), input.idempotencyKey)
      .input("requestDigest", sql.Char(64), input.requestDigest)
      .input("taxId", sql.Char(11), input.taxIdNormalized)
      .input("ownerPasswordHash", sql.NVarChar(255), input.ownerPasswordHash)
      .input("tokenHash", sql.Char(64), input.emailVerificationTokenHash)
      .input("tokenExpiresAt", sql.DateTime2, input.verificationTokenExpiresAt)
      .input("offerValidatedAt", sql.DateTime2, input.offerValidatedAt)
      .query(`
        INSERT INTO dbo.company_registration_requests (
          id, status, registration_flow, company_name, default_timezone, owner_name,
          owner_email_normalized, billing_plan_id, billing_plan_tier_id, billing_plan_price_id,
          agreed_amount, currency, billing_period, price_kind, seat_min, seat_max,
          commercial_snapshot, idempotency_key, request_digest, simulation_outcome,
          tax_id_normalized, owner_password_hash, email_verification_token_hash,
          email_verification_token_expires_at, offer_validated_at
        )
        OUTPUT
          ${INSERTED_REGISTRATION_REQUEST_OUTPUT},
          INSERTED.tax_id_normalized,
          INSERTED.owner_password_hash,
          INSERTED.email_verification_token_hash,
          INSERTED.email_verification_token_expires_at
        VALUES (
          @id, @status, @registrationFlow, @companyName, @defaultTimezone, @ownerName,
          @ownerEmail, @billingPlanId, @billingPlanTierId, @billingPlanPriceId,
          CAST(@agreedAmountText AS DECIMAL(18, 6)), @currency, @billingPeriod, @priceKind, @seatMin, @seatMax,
          @commercialSnapshot, @idempotencyKey, @requestDigest, NULL,
          @taxId, @ownerPasswordHash, @tokenHash, @tokenExpiresAt, @offerValidatedAt
        )
      `);
    return mapRow(result.recordset[0] as Record<string, unknown>);
  },

  async findProvisionedTrialById(
    requestId: string,
  ): Promise<CompanyRegistrationRequest | null> {
    const result = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, requestId)
      .query(`
        SELECT TOP 1 ${REGISTRATION_REQUEST_ROW_SQL}
        FROM dbo.company_registration_requests
        WHERE id = @id
          AND registration_flow = N'FREE_TRIAL'
          AND trial_provisioned_at IS NOT NULL
          AND company_id IS NOT NULL
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findProvisionedTrialByIdAndTokenHash(
    requestId: string,
    tokenHash: string,
  ): Promise<CompanyRegistrationRequest | null> {
    const result = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, requestId)
      .input("tokenHash", sql.Char(64), tokenHash)
      .query(`
        SELECT TOP 1 ${REGISTRATION_REQUEST_ROW_SQL}
        FROM dbo.company_registration_requests
        WHERE id = @id
          AND registration_flow = N'FREE_TRIAL'
          AND trial_provisioned_at IS NOT NULL
          AND company_id IS NOT NULL
          AND email_verification_token_hash = @tokenHash
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findPendingPromotionByVerificationTokenHash(
    tokenHash: string,
    registrationRequestId?: string,
  ): Promise<CompanyRegistrationRequestWithSecrets | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("tokenHash", sql.Char(64), tokenHash)
      .input("requestId", sql.UniqueIdentifier, registrationRequestId ?? null)
      .query(`
        SELECT TOP 1 ${REGISTRATION_REQUEST_ROW_WITH_SECRETS_SQL}
        FROM dbo.company_registration_requests
        WHERE email_verification_token_hash = @tokenHash
          AND registration_flow = N'COMMERCIAL_PROMOTION'
          AND status = N'PENDING_EMAIL_VERIFICATION'
          AND trial_provisioned_at IS NULL
          AND company_id IS NULL
          AND (@requestId IS NULL OR id = @requestId)
        ORDER BY created_at DESC
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRowWithSecrets(row) : null;
  },

  async findPendingByVerificationTokenHash(
    tokenHash: string,
    registrationRequestId?: string,
  ): Promise<CompanyRegistrationRequestWithSecrets | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("tokenHash", sql.Char(64), tokenHash)
      .input("requestId", sql.UniqueIdentifier, registrationRequestId ?? null)
      .query(`
        SELECT TOP 1 ${REGISTRATION_REQUEST_ROW_WITH_SECRETS_SQL}
        FROM dbo.company_registration_requests
        WHERE email_verification_token_hash = @tokenHash
          AND registration_flow = N'FREE_TRIAL'
          AND (@requestId IS NULL OR id = @requestId)
        ORDER BY created_at DESC
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRowWithSecrets(row) : null;
  },

  async findByIdForUpdate(
    id: string,
    transaction: sql.Transaction,
  ): Promise<CompanyRegistrationRequestWithSecrets | null> {
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .query(`
        SELECT ${REGISTRATION_REQUEST_ROW_WITH_SECRETS_SQL}
        FROM dbo.company_registration_requests WITH (UPDLOCK, ROWLOCK)
        WHERE id = @id
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRowWithSecrets(row) : null;
  },

  async findProvisionedTrialByTaxId(taxIdNormalized: string) {
    const result = await getPool()
      .request()
      .input("taxId", sql.Char(11), taxIdNormalized)
      .query(`
        SELECT TOP 1 ${REGISTRATION_REQUEST_ROW_SQL}
        FROM dbo.company_registration_requests
        WHERE tax_id_normalized = @taxId
          AND registration_flow = N'FREE_TRIAL'
          AND trial_provisioned_at IS NOT NULL
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findProvisionedTrialByTaxIdInTransaction(
    transaction: sql.Transaction,
    taxIdNormalized: string,
    excludeRequestId: string,
  ) {
    const result = await new sql.Request(transaction)
      .input("taxId", sql.Char(11), taxIdNormalized)
      .input("excludeId", sql.UniqueIdentifier, excludeRequestId)
      .query(`
        SELECT TOP 1 ${REGISTRATION_REQUEST_ROW_SQL}
        FROM dbo.company_registration_requests
        WHERE tax_id_normalized = @taxId
          AND registration_flow = N'FREE_TRIAL'
          AND trial_provisioned_at IS NOT NULL
          AND id <> @excludeId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findPendingPromotionByOwnerEmail(
    emailNormalized: string,
    registrationRequestId?: string,
  ): Promise<CompanyRegistrationRequestWithSecrets | null> {
    const result = await getPool()
      .request()
      .input("email", sql.NVarChar(255), emailNormalized)
      .input("requestId", sql.UniqueIdentifier, registrationRequestId ?? null)
      .query(`
        SELECT TOP 1 ${REGISTRATION_REQUEST_ROW_WITH_SECRETS_SQL}
        FROM dbo.company_registration_requests
        WHERE owner_email_normalized = @email
          AND registration_flow = N'COMMERCIAL_PROMOTION'
          AND status = N'PENDING_EMAIL_VERIFICATION'
          AND trial_provisioned_at IS NULL
          AND (@requestId IS NULL OR id = @requestId)
        ORDER BY created_at DESC
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRowWithSecrets(row) : null;
  },

  async findPendingTrialByOwnerEmail(
    emailNormalized: string,
    registrationRequestId?: string,
  ): Promise<CompanyRegistrationRequestWithSecrets | null> {
    const result = await getPool()
      .request()
      .input("email", sql.NVarChar(255), emailNormalized)
      .input("requestId", sql.UniqueIdentifier, registrationRequestId ?? null)
      .query(`
        SELECT TOP 1 ${REGISTRATION_REQUEST_ROW_WITH_SECRETS_SQL}
        FROM dbo.company_registration_requests
        WHERE owner_email_normalized = @email
          AND registration_flow = N'FREE_TRIAL'
          AND status = N'PENDING_EMAIL_VERIFICATION'
          AND trial_provisioned_at IS NULL
          AND (@requestId IS NULL OR id = @requestId)
        ORDER BY created_at DESC
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRowWithSecrets(row) : null;
  },

  async rotateTrialVerificationToken(
    requestId: string,
    input: {
      emailVerificationTokenHash: string;
      verificationTokenExpiresAt: Date;
    },
  ): Promise<void> {
    await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, requestId)
      .input("tokenHash", sql.Char(64), input.emailVerificationTokenHash)
      .input("expiresAt", sql.DateTime2, input.verificationTokenExpiresAt)
      .query(`
        UPDATE dbo.company_registration_requests
        SET email_verification_token_hash = @tokenHash,
            email_verification_token_expires_at = @expiresAt,
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND registration_flow = N'FREE_TRIAL'
          AND status = N'PENDING_EMAIL_VERIFICATION'
          AND trial_provisioned_at IS NULL
      `);
  },

  async rotatePromotionVerificationToken(
    requestId: string,
    input: {
      emailVerificationTokenHash: string;
      verificationTokenExpiresAt: Date;
    },
  ): Promise<boolean> {
    const result = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, requestId)
      .input("tokenHash", sql.Char(64), input.emailVerificationTokenHash)
      .input("expiresAt", sql.DateTime2, input.verificationTokenExpiresAt)
      .query(`
        UPDATE dbo.company_registration_requests
        SET email_verification_token_hash = @tokenHash,
            email_verification_token_expires_at = @expiresAt,
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND registration_flow = N'COMMERCIAL_PROMOTION'
          AND status = N'PENDING_EMAIL_VERIFICATION'
          AND trial_provisioned_at IS NULL
      `);
    return (result.rowsAffected[0] ?? 0) > 0;
  },

  async findProvisionedPromotionByIdAndTokenHash(
    requestId: string,
    tokenHash: string,
  ): Promise<CompanyRegistrationRequest | null> {
    const result = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, requestId)
      .input("tokenHash", sql.Char(64), tokenHash)
      .query(`
        SELECT TOP 1 ${REGISTRATION_REQUEST_ROW_SQL}
        FROM dbo.company_registration_requests
        WHERE id = @id
          AND registration_flow = N'COMMERCIAL_PROMOTION'
          AND trial_provisioned_at IS NOT NULL
          AND company_id IS NOT NULL
          AND email_verification_token_hash = @tokenHash
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findProvisionedPromotionByTaxIdInTransaction(
    transaction: sql.Transaction,
    taxIdNormalized: string,
    excludeRequestId: string,
  ) {
    const result = await new sql.Request(transaction)
      .input("taxId", sql.Char(11), taxIdNormalized)
      .input("excludeId", sql.UniqueIdentifier, excludeRequestId)
      .query(`
        SELECT TOP 1 ${REGISTRATION_REQUEST_ROW_SQL}
        FROM dbo.company_registration_requests
        WHERE tax_id_normalized = @taxId
          AND registration_flow = N'COMMERCIAL_PROMOTION'
          AND trial_provisioned_at IS NOT NULL
          AND id <> @excludeId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findProvisionedPromotionByTaxId(taxIdNormalized: string) {
    const result = await getPool()
      .request()
      .input("taxId", sql.Char(11), taxIdNormalized)
      .query(`
        SELECT TOP 1 ${REGISTRATION_REQUEST_ROW_SQL}
        FROM dbo.company_registration_requests
        WHERE tax_id_normalized = @taxId
          AND registration_flow = N'COMMERCIAL_PROMOTION'
          AND trial_provisioned_at IS NOT NULL
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async markTrialProvisioned(
    transaction: sql.Transaction,
    input: {
      requestId: string;
      companyId: string;
      billingSubscriptionId: string;
      emailVerifiedAt: Date;
      trialProvisionedAt: Date;
    },
  ): Promise<void> {
    await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, input.requestId)
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("billingSubscriptionId", sql.UniqueIdentifier, input.billingSubscriptionId)
      .input("emailVerifiedAt", sql.DateTime2, input.emailVerifiedAt)
      .input("trialProvisionedAt", sql.DateTime2, input.trialProvisionedAt)
      .query(`
        UPDATE dbo.company_registration_requests
        SET status = N'ACTIVATED',
            company_id = @companyId,
            billing_subscription_id = @billingSubscriptionId,
            email_verified_at = @emailVerifiedAt,
            trial_provisioned_at = @trialProvisionedAt,
            owner_password_hash = NULL,
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
      `);
  },
};