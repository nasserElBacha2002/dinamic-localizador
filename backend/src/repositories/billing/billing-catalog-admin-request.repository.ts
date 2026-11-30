import sql from "mssql";
import { randomUUID } from "node:crypto";
import { getPool } from "../../database/connection";
import type { BillingCatalogAdminOperation } from "../../constants/billing-catalog-admin";
import { getDuplicateKeyConstraint, isDuplicateKeyError } from "../../utils/sql-server-errors";
import { AppError } from "../../errors/app-error";

export type BillingCatalogAdminRequestRow = {
  id: string;
  adminRequestKey: string;
  operation: BillingCatalogAdminOperation;
  idempotencyDigest: string;
  entityType: string;
  entityId: string;
  resultSnapshot: string | null;
  createdAt: string;
};

const mapRow = (row: Record<string, unknown>): BillingCatalogAdminRequestRow => ({
  id: String(row.id),
  adminRequestKey: String(row.admin_request_key),
  operation: String(row.operation) as BillingCatalogAdminOperation,
  idempotencyDigest: String(row.idempotency_digest),
  entityType: String(row.entity_type),
  entityId: String(row.entity_id),
  resultSnapshot:
    row.result_snapshot == null || row.result_snapshot === undefined
      ? null
      : String(row.result_snapshot),
  createdAt: new Date(row.created_at as Date | string).toISOString(),
});

export const billingCatalogAdminRequestRepository = {
  async findByAdminRequestKey(
    adminRequestKey: string,
    transaction?: sql.Transaction,
  ): Promise<BillingCatalogAdminRequestRow | null> {
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    const result = await request
      .input("adminRequestKey", sql.NVarChar(128), adminRequestKey.trim())
      .query(`
        SELECT TOP 1 *
        FROM dbo.billing_catalog_admin_requests WITH (UPDLOCK, HOLDLOCK)
        WHERE admin_request_key = @adminRequestKey
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async insertInTransaction(
    transaction: sql.Transaction,
    input: {
      adminRequestKey: string;
      operation: BillingCatalogAdminOperation;
      idempotencyDigest: string;
      entityType: string;
      entityId: string;
      resultSnapshot: string;
    },
  ): Promise<BillingCatalogAdminRequestRow> {
    const id = randomUUID();
    try {
      const result = await new sql.Request(transaction)
        .input("id", sql.UniqueIdentifier, id)
        .input("adminRequestKey", sql.NVarChar(128), input.adminRequestKey.trim())
        .input("operation", sql.NVarChar(50), input.operation)
        .input("idempotencyDigest", sql.Char(64), input.idempotencyDigest)
        .input("entityType", sql.NVarChar(50), input.entityType)
        .input("entityId", sql.UniqueIdentifier, input.entityId)
        .input("resultSnapshot", sql.NVarChar(sql.MAX), input.resultSnapshot)
        .query(`
          INSERT INTO dbo.billing_catalog_admin_requests (
            id,
            admin_request_key,
            operation,
            idempotency_digest,
            entity_type,
            entity_id,
            result_snapshot
          )
          OUTPUT INSERTED.*
          VALUES (
            @id,
            @adminRequestKey,
            @operation,
            @idempotencyDigest,
            @entityType,
            @entityId,
            @resultSnapshot
          )
        `);
      return mapRow(result.recordset[0] as Record<string, unknown>);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const constraint = getDuplicateKeyConstraint(error)?.toUpperCase() ?? "";
        if (constraint.includes("UQ_BILLING_CATALOG_ADMIN_REQUEST_KEY")) {
          throw new AppError(
            409,
            "BILLING_CATALOG_ADMIN_REQUEST_EXISTS",
            "La clave de idempotencia administrativa ya fue utilizada.",
          );
        }
      }
      throw error;
    }
  },
};