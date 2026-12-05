import sql from "mssql";
import { randomUUID } from "node:crypto";
import { getPool } from "../../database/connection";

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

export type MarketingBlogIntegrationCredential = {
  id: string;
  name: string;
  keyPrefix: string;
  keyHash: string | null;
  active: boolean;
  createdByUserId: string | null;
  createdAt: string;
  revokedAt: string | null;
  expiresAt: string | null;
  rotatedFromCredentialId: string | null;
  integrationIdentityId: string;
};

const mapRow = (row: Record<string, unknown>): MarketingBlogIntegrationCredential => ({
  id: String(row.id),
  name: String(row.name),
  keyPrefix: String(row.key_prefix),
  keyHash: row.key_hash ? String(row.key_hash) : null,
  active: Boolean(row.active),
  createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
  createdAt: toIso(row.created_at as Date | string),
  revokedAt: row.revoked_at ? toIso(row.revoked_at as Date | string) : null,
  expiresAt: row.expires_at ? toIso(row.expires_at as Date | string) : null,
  rotatedFromCredentialId: row.rotated_from_credential_id
    ? String(row.rotated_from_credential_id)
    : null,
  integrationIdentityId: String(row.integration_identity_id ?? row.id),
});

export const marketingBlogIntegrationCredentialRepository = {
  async findActiveByPrefix(keyPrefix: string): Promise<MarketingBlogIntegrationCredential | null> {
    const result = await getPool()
      .request()
      .input("keyPrefix", sql.NVarChar(16), keyPrefix.trim().toLowerCase())
      .query(`
        SELECT TOP 1 *
        FROM dbo.marketing_blog_integration_credentials
        WHERE key_prefix = @keyPrefix
          AND active = 1
          AND revoked_at IS NULL
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findById(credentialId: string): Promise<MarketingBlogIntegrationCredential | null> {
    const result = await getPool()
      .request()
      .input("credentialId", sql.UniqueIdentifier, credentialId)
      .query(`
        SELECT TOP 1 *
        FROM dbo.marketing_blog_integration_credentials
        WHERE id = @credentialId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findByIdForUpdate(
    transaction: sql.Transaction,
    credentialId: string,
  ): Promise<MarketingBlogIntegrationCredential | null> {
    const result = await new sql.Request(transaction)
      .input("credentialId", sql.UniqueIdentifier, credentialId)
      .query(`
        SELECT TOP 1 *
        FROM dbo.marketing_blog_integration_credentials WITH (UPDLOCK, ROWLOCK)
        WHERE id = @credentialId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async list(): Promise<MarketingBlogIntegrationCredential[]> {
    const result = await getPool().request().query(`
        SELECT *
        FROM dbo.marketing_blog_integration_credentials
        ORDER BY created_at DESC, name ASC
      `);
    return result.recordset.map((row) => mapRow(row as Record<string, unknown>));
  },

  async insert(input: {
    id?: string;
    name: string;
    keyPrefix: string;
    keyHash: string;
    createdByUserId: string;
    expiresAt?: Date | null;
    rotatedFromCredentialId?: string | null;
    integrationIdentityId?: string | null;
  }): Promise<MarketingBlogIntegrationCredential> {
    const id = input.id ?? randomUUID();
    const integrationIdentityId = input.integrationIdentityId ?? id;
    await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, id)
      .input("name", sql.NVarChar(120), input.name)
      .input("keyPrefix", sql.NVarChar(16), input.keyPrefix.toLowerCase())
      .input("keyHash", sql.Char(64), input.keyHash)
      .input("createdByUserId", sql.UniqueIdentifier, input.createdByUserId)
      .input("expiresAt", sql.DateTime2, input.expiresAt ?? null)
      .input("rotatedFromCredentialId", sql.UniqueIdentifier, input.rotatedFromCredentialId ?? null)
      .input("integrationIdentityId", sql.UniqueIdentifier, integrationIdentityId)
      .query(`
        INSERT INTO dbo.marketing_blog_integration_credentials (
          id, name, key_prefix, key_hash, created_by_user_id, expires_at,
          rotated_from_credential_id, integration_identity_id
        )
        VALUES (
          @id, @name, @keyPrefix, @keyHash, @createdByUserId, @expiresAt,
          @rotatedFromCredentialId, @integrationIdentityId
        )
      `);
    const created = await marketingBlogIntegrationCredentialRepository.findById(id);
    if (!created) {
      throw new Error("Marketing blog integration credential insert returned no row.");
    }
    return created;
  },

  async insertInTransaction(
    transaction: sql.Transaction,
    input: {
      id?: string;
      name: string;
      keyPrefix: string;
      keyHash: string;
      createdByUserId: string;
      expiresAt?: Date | null;
      rotatedFromCredentialId?: string | null;
      integrationIdentityId: string;
    },
  ): Promise<MarketingBlogIntegrationCredential> {
    const id = input.id ?? randomUUID();
    await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .input("name", sql.NVarChar(120), input.name)
      .input("keyPrefix", sql.NVarChar(16), input.keyPrefix.toLowerCase())
      .input("keyHash", sql.Char(64), input.keyHash)
      .input("createdByUserId", sql.UniqueIdentifier, input.createdByUserId)
      .input("expiresAt", sql.DateTime2, input.expiresAt ?? null)
      .input("rotatedFromCredentialId", sql.UniqueIdentifier, input.rotatedFromCredentialId ?? null)
      .input("integrationIdentityId", sql.UniqueIdentifier, input.integrationIdentityId)
      .query(`
        INSERT INTO dbo.marketing_blog_integration_credentials (
          id, name, key_prefix, key_hash, created_by_user_id, expires_at,
          rotated_from_credential_id, integration_identity_id
        )
        VALUES (
          @id, @name, @keyPrefix, @keyHash, @createdByUserId, @expiresAt,
          @rotatedFromCredentialId, @integrationIdentityId
        )
      `);
    const readback = await new sql.Request(transaction)
      .input("credentialId", sql.UniqueIdentifier, id)
      .query(`
        SELECT TOP 1 *
        FROM dbo.marketing_blog_integration_credentials
        WHERE id = @credentialId
      `);
    const row = readback.recordset[0] as Record<string, unknown> | undefined;
    if (!row) {
      throw new Error("Marketing blog integration credential insert returned no row.");
    }
    return mapRow(row);
  },

  async revoke(credentialId: string): Promise<boolean> {
    const result = await getPool()
      .request()
      .input("credentialId", sql.UniqueIdentifier, credentialId)
      .query(`
        UPDATE dbo.marketing_blog_integration_credentials
        SET active = 0, revoked_at = SYSUTCDATETIME()
        WHERE id = @credentialId
          AND revoked_at IS NULL
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  async revokeInTransaction(
    transaction: sql.Transaction,
    credentialId: string,
  ): Promise<boolean> {
    const result = await new sql.Request(transaction)
      .input("credentialId", sql.UniqueIdentifier, credentialId)
      .query(`
        UPDATE dbo.marketing_blog_integration_credentials
        SET active = 0, revoked_at = SYSUTCDATETIME()
        WHERE id = @credentialId
          AND revoked_at IS NULL
          AND active = 1
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },
};