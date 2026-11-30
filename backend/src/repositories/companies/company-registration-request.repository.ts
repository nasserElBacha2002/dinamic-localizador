import sql from "mssql";
import { randomUUID } from "node:crypto";
import type { BillingPeriod, BillingPriceKind } from "../../constants/billing-catalog";
import type { SimulatedCheckoutOutcome } from "../../constants/public-commercial-checkout";
import { getPool } from "../../database/connection";
import type {
  CompanyRegistrationRequest,
  CompanyRegistrationRequestStatus,
} from "../../types/company-registration-request";
import { normalizeDecimalString } from "../../utils/money-decimal";

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const mapRow = (row: Record<string, unknown>): CompanyRegistrationRequest => ({
  id: String(row.id),
  status: String(row.status) as CompanyRegistrationRequestStatus,
  companyName: String(row.company_name),
  defaultTimezone: String(row.default_timezone),
  ownerName: String(row.owner_name),
  ownerEmailNormalized: String(row.owner_email_normalized),
  billingPlanId: String(row.billing_plan_id),
  billingPlanTierId: String(row.billing_plan_tier_id),
  billingPlanPriceId: String(row.billing_plan_price_id),
  agreedAmount: normalizeDecimalString(String(row.agreed_amount)) ?? "0",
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
  offerValidatedAt: toIso(row.offer_validated_at as Date | string),
  createdAt: toIso(row.created_at as Date | string),
  updatedAt: toIso(row.updated_at as Date | string),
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
  simulationOutcome: SimulatedCheckoutOutcome;
  offerValidatedAt: Date;
  status: CompanyRegistrationRequestStatus;
  companyId?: string | null;
  billingSubscriptionId?: string | null;
};

const insertSql = `
  INSERT INTO dbo.company_registration_requests (
    id,
    status,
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
  OUTPUT INSERTED.*
  VALUES (
    @id,
    @status,
    @companyName,
    @defaultTimezone,
    @ownerName,
    @ownerEmail,
    @billingPlanId,
    @billingPlanTierId,
    @billingPlanPriceId,
    @agreedAmount,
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
    .input("companyName", sql.NVarChar(200), input.companyName)
    .input("defaultTimezone", sql.NVarChar(80), input.defaultTimezone)
    .input("ownerName", sql.NVarChar(150), input.ownerName)
    .input("ownerEmail", sql.NVarChar(255), input.ownerEmailNormalized)
    .input("billingPlanId", sql.UniqueIdentifier, input.billingPlanId)
    .input("billingPlanTierId", sql.UniqueIdentifier, input.billingPlanTierId)
    .input("billingPlanPriceId", sql.UniqueIdentifier, input.billingPlanPriceId)
    .input("agreedAmount", sql.Decimal(18, 6), input.agreedAmount)
    .input("currency", sql.Char(3), input.currency)
    .input("billingPeriod", sql.NVarChar(20), input.billingPeriod)
    .input("priceKind", sql.NVarChar(20), input.priceKind)
    .input("seatMin", sql.Int, input.seatMin)
    .input("seatMax", sql.Int, input.seatMax)
    .input("commercialSnapshot", sql.NVarChar(sql.MAX), input.commercialSnapshot)
    .input("idempotencyKey", sql.NVarChar(128), input.idempotencyKey)
    .input("requestDigest", sql.Char(64), input.requestDigest)
    .input("simulationOutcome", sql.NVarChar(20), input.simulationOutcome)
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
        SELECT TOP 1 *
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
        SELECT TOP 1 *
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
        SELECT TOP 1 *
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
};