import { randomUUID } from "node:crypto";
import sql from "mssql";
import type { BillingExemptionCreatedSource } from "../../constants/billing-company-exemption";
import { getPool } from "../../database/connection";
import type { BillingCompanyExemption } from "../../types/billing-company-exemption";
import { normalizeCompanyId } from "../../utils/billing/protected-company-exemption";
import { isDuplicateKeyError } from "../../utils/sql-server-errors";

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const mapRow = (row: Record<string, unknown>): BillingCompanyExemption => ({
  id: String(row.id),
  companyId: String(row.company_id),
  exemptionReason: String(row.exemption_reason),
  isPermanent: Boolean(row.is_permanent),
  expiresAt: row.expires_at == null ? null : toIso(row.expires_at as Date | string),
  createdSource: String(row.created_source),
  createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
  createdAt: toIso(row.created_at as Date | string),
  updatedAt: toIso(row.updated_at as Date | string),
});

const findOpenPermanentByCompanyIdQuery = async (
  executor: sql.ConnectionPool | sql.Transaction,
  companyId: string,
  lockClause: string,
): Promise<BillingCompanyExemption | null> => {
  const request =
    executor instanceof sql.Transaction ? new sql.Request(executor) : executor.request();
  const result = await request.input("companyId", sql.UniqueIdentifier, companyId).query(`
    SELECT TOP 1 *
    FROM dbo.billing_company_exemptions ${lockClause}
    WHERE company_id = @companyId
      AND is_permanent = 1
      AND expires_at IS NULL
  `);
  const row = result.recordset[0] as Record<string, unknown> | undefined;
  return row ? mapRow(row) : null;
};

const recoverDuplicateRaceOnPool = async (
  companyId: string,
  error: unknown,
): Promise<{ inserted: false; exemption: BillingCompanyExemption }> => {
  if (!isDuplicateKeyError(error)) {
    throw error;
  }

  const pool = getPool();
  const raced = await findOpenPermanentByCompanyIdQuery(pool, companyId, "");
  if (!raced) {
    throw error;
  }
  if (normalizeCompanyId(raced.companyId) !== normalizeCompanyId(companyId)) {
    throw new Error(
      `Duplicate key on billing_company_exemptions for ${companyId} but recovered row belongs to ${raced.companyId}.`,
    );
  }
  return { inserted: false, exemption: raced };
};

const insertPermanentQuery = `
  INSERT INTO dbo.billing_company_exemptions (
    company_id,
    exemption_reason,
    is_permanent,
    expires_at,
    created_source,
    created_by_user_id
  )
  OUTPUT INSERTED.*
  VALUES (
    @companyId,
    @exemptionReason,
    1,
    NULL,
    @createdSource,
    @createdByUserId
  )
`;

const findVigentTemporaryByCompanyIdQuery = async (
  executor: sql.ConnectionPool | sql.Transaction,
  companyId: string,
  at: Date,
): Promise<BillingCompanyExemption | null> => {
  const request =
    executor instanceof sql.Transaction ? new sql.Request(executor) : executor.request();
  const result = await request
    .input("companyId", sql.UniqueIdentifier, companyId)
    .input("at", sql.DateTime2, at)
    .query(`
      SELECT TOP 1 *
      FROM dbo.billing_company_exemptions
      WHERE company_id = @companyId
        AND is_permanent = 0
        AND expires_at IS NOT NULL
        AND expires_at > @at
      ORDER BY expires_at DESC
    `);
  const row = result.recordset[0] as Record<string, unknown> | undefined;
  return row ? mapRow(row) : null;
};

export const billingCompanyExemptionRepository = {
  async findVigentTemporaryByCompanyId(
    companyId: string,
    at: Date = new Date(),
  ): Promise<BillingCompanyExemption | null> {
    return findVigentTemporaryByCompanyIdQuery(getPool(), companyId, at);
  },

  async findOpenPermanentByCompanyId(companyId: string): Promise<BillingCompanyExemption | null> {
    return findOpenPermanentByCompanyIdQuery(getPool(), companyId, "");
  },

  async findOpenPermanentByCompanyIdInTransaction(
    transaction: sql.Transaction,
    companyId: string,
  ): Promise<BillingCompanyExemption | null> {
    return findOpenPermanentByCompanyIdQuery(transaction, companyId, "WITH (UPDLOCK, HOLDLOCK)");
  },

  async insertPermanentIfAbsentInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      exemptionReason: string;
      createdSource: BillingExemptionCreatedSource;
      createdByUserId?: string | null;
    },
  ): Promise<{ inserted: boolean; exemption: BillingCompanyExemption }> {
    const existing = await this.findOpenPermanentByCompanyIdInTransaction(
      transaction,
      input.companyId,
    );
    if (existing) {
      return { inserted: false, exemption: existing };
    }

    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("exemptionReason", sql.NVarChar(500), input.exemptionReason)
      .input("createdSource", sql.NVarChar(40), input.createdSource)
      .input("createdByUserId", sql.UniqueIdentifier, input.createdByUserId ?? null)
      .query(insertPermanentQuery);
    const row = result.recordset[0] as Record<string, unknown>;
    return { inserted: true, exemption: mapRow(row) };
  },

  async findVigentTemporaryByCompanyIdInTransaction(
    transaction: sql.Transaction,
    companyId: string,
    at: Date = new Date(),
  ): Promise<BillingCompanyExemption | null> {
    return findVigentTemporaryByCompanyIdQuery(transaction, companyId, at);
  },

  async insertTemporaryInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      exemptionReason: string;
      expiresAt: Date;
      createdSource: BillingExemptionCreatedSource;
      createdByUserId?: string | null;
    },
  ): Promise<BillingCompanyExemption> {
    const id = randomUUID();
    await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("exemptionReason", sql.NVarChar(500), input.exemptionReason)
      .input("expiresAt", sql.DateTime2, input.expiresAt)
      .input("createdSource", sql.NVarChar(40), input.createdSource)
      .input("createdByUserId", sql.UniqueIdentifier, input.createdByUserId ?? null)
      .query(`
        INSERT INTO dbo.billing_company_exemptions (
          id,
          company_id,
          exemption_reason,
          is_permanent,
          expires_at,
          created_source,
          created_by_user_id
        )
        VALUES (
          @id,
          @companyId,
          @exemptionReason,
          0,
          @expiresAt,
          @createdSource,
          @createdByUserId
        )
      `);
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .query(`
        SELECT *
        FROM dbo.billing_company_exemptions
        WHERE id = @id
      `);
    const row = result.recordset[0] as Record<string, unknown>;
    return mapRow(row);
  },

  async revokeTemporaryInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      at: Date;
    },
  ): Promise<BillingCompanyExemption | null> {
    const vigent = await findVigentTemporaryByCompanyIdQuery(transaction, input.companyId, input.at);
    if (!vigent) {
      return null;
    }
    await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, vigent.id)
      .input("at", sql.DateTime2, input.at)
      .query(`
        UPDATE dbo.billing_company_exemptions
        SET expires_at = @at,
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND is_permanent = 0
      `);
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, vigent.id)
      .query(`
        SELECT *
        FROM dbo.billing_company_exemptions
        WHERE id = @id
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async listTemporaryHistory(
    companyId: string,
    limit = 50,
  ): Promise<BillingCompanyExemption[]> {
    const capped = Math.min(Math.max(limit, 1), 200);
    const result = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("limit", sql.Int, capped)
      .query(`
        SELECT TOP (@limit) *
        FROM dbo.billing_company_exemptions
        WHERE company_id = @companyId
          AND is_permanent = 0
        ORDER BY created_at DESC
      `);
    return result.recordset.map((row) => mapRow(row as Record<string, unknown>));
  },

  async insertPermanentIfAbsent(input: {
    companyId: string;
    exemptionReason: string;
    createdSource: BillingExemptionCreatedSource;
    createdByUserId?: string | null;
  }): Promise<{ inserted: boolean; exemption: BillingCompanyExemption | null }> {
    const pool = getPool();
    const existing = await this.findOpenPermanentByCompanyId(input.companyId);
    if (existing) {
      return { inserted: false, exemption: existing };
    }

    try {
      const result = await pool
        .request()
        .input("companyId", sql.UniqueIdentifier, input.companyId)
        .input("exemptionReason", sql.NVarChar(500), input.exemptionReason)
        .input("createdSource", sql.NVarChar(40), input.createdSource)
        .input("createdByUserId", sql.UniqueIdentifier, input.createdByUserId ?? null)
        .query(insertPermanentQuery);
      const row = result.recordset[0] as Record<string, unknown>;
      return { inserted: true, exemption: mapRow(row) };
    } catch (error) {
      const duplicate = await recoverDuplicateRaceOnPool(input.companyId, error);
      return { inserted: duplicate.inserted, exemption: duplicate.exemption };
    }
  },

  async findPermanentRevocationByExemptionIdInTransaction(
    transaction: sql.Transaction,
    exemptionId: string,
  ): Promise<{ id: string; companyId: string; exemptionId: string; revokedAt: string } | null> {
    const result = await new sql.Request(transaction)
      .input("exemptionId", sql.UniqueIdentifier, exemptionId)
      .query(`
        SELECT TOP 1 id, company_id, exemption_id, revoked_at
        FROM dbo.billing_company_permanent_exemption_revocations
        WHERE exemption_id = @exemptionId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    if (!row) {
      return null;
    }
    return {
      id: String(row.id),
      companyId: String(row.company_id),
      exemptionId: String(row.exemption_id),
      revokedAt: toIso(row.revoked_at as Date | string),
    };
  },

  async findPermanentRevocationByDigestInTransaction(
    transaction: sql.Transaction,
    digest: string,
  ): Promise<{ id: string; companyId: string; exemptionId: string } | null> {
    const result = await new sql.Request(transaction)
      .input("digest", sql.Char(64), digest)
      .query(`
        SELECT TOP 1 id, company_id, exemption_id
        FROM dbo.billing_company_permanent_exemption_revocations
        WHERE admin_request_idempotency_digest = @digest
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    if (!row) {
      return null;
    }
    return {
      id: String(row.id),
      companyId: String(row.company_id),
      exemptionId: String(row.exemption_id),
    };
  },

  async insertPermanentRevocationInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      exemptionId: string;
      revocationReason: string;
      revokedAt: Date;
      revokedByUserId?: string | null;
      adminRequestIdempotencyDigest?: string | null;
    },
  ): Promise<{ id: string }> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, normalizeCompanyId(input.companyId))
      .input("exemptionId", sql.UniqueIdentifier, input.exemptionId)
      .input("revocationReason", sql.NVarChar(500), input.revocationReason.trim())
      .input("revokedAt", sql.DateTime2, input.revokedAt)
      .input("revokedByUserId", sql.UniqueIdentifier, input.revokedByUserId ?? null)
      .input("digest", sql.Char(64), input.adminRequestIdempotencyDigest ?? null)
      .query(`
        INSERT INTO dbo.billing_company_permanent_exemption_revocations (
          company_id,
          exemption_id,
          revocation_reason,
          revoked_at,
          revoked_by_user_id,
          admin_request_idempotency_digest
        )
        OUTPUT INSERTED.id
        VALUES (
          @companyId,
          @exemptionId,
          @revocationReason,
          @revokedAt,
          @revokedByUserId,
          @digest
        )
      `);
    return { id: String(result.recordset[0]!.id) };
  },
};