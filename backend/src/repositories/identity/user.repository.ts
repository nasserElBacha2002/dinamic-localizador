import sql from "mssql";
import { getPool } from "../../database/connection";
import type { PublicUser, User } from "../../types/auth";
import { mapUserRow } from "../../utils/row-mappers";

const requestFrom = (transaction?: sql.Transaction) =>
  transaction ? new sql.Request(transaction) : getPool().request();

export const userRepository = {
  async create(
    input: {
      name: string;
      email: string;
      passwordHash: string;
      role?: "ADMIN";
      active?: boolean;
    },
    transaction?: sql.Transaction,
  ): Promise<User> {
    const active = input.active ?? true;
    const result = await requestFrom(transaction)
      .input("name", sql.NVarChar(150), input.name)
      .input("email", sql.NVarChar(255), input.email)
      .input("passwordHash", sql.NVarChar(255), input.passwordHash)
      .input("role", sql.NVarChar(30), input.role ?? "ADMIN")
      .input("active", sql.Bit, active ? 1 : 0)
      .query(`
        INSERT INTO users (name, email, password_hash, role, active)
        OUTPUT INSERTED.*
        VALUES (@name, @email, @passwordHash, @role, @active)
      `);

    return mapUserRow(result.recordset[0] as Record<string, unknown>);
  },

  async findByEmail(email: string, transaction?: sql.Transaction): Promise<User | null> {
    const result = await requestFrom(transaction)
      .input("email", sql.NVarChar(255), email)
      .query("SELECT * FROM users WHERE email = @email");

    if (!result.recordset[0]) {
      return null;
    }

    return mapUserRow(result.recordset[0] as Record<string, unknown>);
  },

  async findById(id: string, transaction?: sql.Transaction): Promise<User | null> {
    const result = await requestFrom(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .query("SELECT * FROM users WHERE id = @id");

    if (!result.recordset[0]) {
      return null;
    }

    return mapUserRow(result.recordset[0] as Record<string, unknown>);
  },

  async lockByIdForUpdate(id: string, transaction: sql.Transaction): Promise<User | null> {
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .query(`
        SELECT *
        FROM users WITH (UPDLOCK, ROWLOCK)
        WHERE id = @id
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapUserRow(result.recordset[0] as Record<string, unknown>);
  },

  async activateUser(id: string, transaction?: sql.Transaction): Promise<boolean> {
    const result = await requestFrom(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .query(`
        UPDATE users
        SET active = 1,
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND active = 0
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  async updateLastLogin(id: string, transaction?: sql.Transaction): Promise<void> {
    await requestFrom(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .query(`
        UPDATE users
        SET last_login_at = SYSUTCDATETIME(), updated_at = SYSUTCDATETIME()
        WHERE id = @id
      `);
  },

  async updatePasswordAndBumpTokenVersion(
    id: string,
    passwordHash: string,
    transaction?: sql.Transaction,
  ): Promise<number> {
    const result = await requestFrom(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .input("passwordHash", sql.NVarChar(255), passwordHash)
      .query(`
        UPDATE users
        SET password_hash = @passwordHash,
            token_version = token_version + 1,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.token_version
        WHERE id = @id
      `);

    const nextVersion = Number(result.recordset[0]?.token_version);
    if (!Number.isInteger(nextVersion)) {
      throw new Error("Failed to bump user token_version");
    }
    return nextVersion;
  },

  /** Invalidate all outstanding JWTs for this user (logout / security stamp). */
  async bumpTokenVersion(id: string, transaction?: sql.Transaction): Promise<number> {
    const result = await requestFrom(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .query(`
        UPDATE users
        SET token_version = token_version + 1,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.token_version
        WHERE id = @id
      `);

    const nextVersion = Number(result.recordset[0]?.token_version);
    if (!Number.isInteger(nextVersion)) {
      throw new Error("Failed to bump user token_version");
    }
    return nextVersion;
  },

  async savePendingTwoFactorSecret(
    id: string,
    encryptedSecret: string,
    transaction?: sql.Transaction,
  ): Promise<boolean> {
    const result = await requestFrom(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .input("secret", sql.NVarChar(512), encryptedSecret)
      .query(`
        UPDATE users
        SET two_factor_pending_secret_encrypted = @secret,
            two_factor_pending_created_at = SYSUTCDATETIME(),
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND two_factor_enabled = 0
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  async saveReconfigurationPendingSecret(
    id: string,
    encryptedSecret: string,
    transaction: sql.Transaction,
  ): Promise<boolean> {
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .input("secret", sql.NVarChar(512), encryptedSecret)
      .query(`
        UPDATE users
        SET two_factor_pending_secret_encrypted = @secret,
            two_factor_pending_created_at = SYSUTCDATETIME(),
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND two_factor_enabled = 1
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  async clearPendingTwoFactorSecret(id: string, transaction: sql.Transaction): Promise<boolean> {
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .query(`
        UPDATE users
        SET two_factor_pending_secret_encrypted = NULL,
            two_factor_pending_created_at = NULL,
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND two_factor_pending_secret_encrypted IS NOT NULL
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  async enableTwoFactorFromPending(
    id: string,
    usedTotpStep: number,
    transaction: sql.Transaction,
  ): Promise<number> {
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .input("usedStep", sql.BigInt, usedTotpStep)
      .query(`
        UPDATE users
        SET two_factor_enabled = 1,
            two_factor_secret_encrypted = two_factor_pending_secret_encrypted,
            two_factor_pending_secret_encrypted = NULL,
            two_factor_pending_created_at = NULL,
            two_factor_confirmed_at = SYSUTCDATETIME(),
            two_factor_last_used_step = @usedStep,
            token_version = token_version + 1,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.token_version
        WHERE id = @id
          AND two_factor_enabled = 0
          AND two_factor_pending_secret_encrypted IS NOT NULL
      `);
    const nextVersion = Number(result.recordset[0]?.token_version);
    if (!Number.isInteger(nextVersion)) {
      throw new Error("Failed to enable two-factor authentication");
    }
    return nextVersion;
  },

  async promotePendingTwoFactorSecret(
    id: string,
    usedTotpStep: number,
    transaction: sql.Transaction,
  ): Promise<number> {
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .input("usedStep", sql.BigInt, usedTotpStep)
      .query(`
        UPDATE users
        SET two_factor_secret_encrypted = two_factor_pending_secret_encrypted,
            two_factor_pending_secret_encrypted = NULL,
            two_factor_pending_created_at = NULL,
            two_factor_confirmed_at = SYSUTCDATETIME(),
            two_factor_last_used_step = @usedStep,
            token_version = token_version + 1,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.token_version
        WHERE id = @id
          AND two_factor_enabled = 1
          AND two_factor_pending_secret_encrypted IS NOT NULL
      `);
    const nextVersion = Number(result.recordset[0]?.token_version);
    if (!Number.isInteger(nextVersion)) {
      throw new Error("Failed to promote pending two-factor secret");
    }
    return nextVersion;
  },

  async enableTwoFactor(
    id: string,
    usedTotpStep: number,
    transaction: sql.Transaction,
  ): Promise<number> {
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .input("usedStep", sql.BigInt, usedTotpStep)
      .query(`
        UPDATE users
        SET two_factor_enabled = 1,
            two_factor_confirmed_at = SYSUTCDATETIME(),
            two_factor_last_used_step = @usedStep,
            token_version = token_version + 1,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.token_version
        WHERE id = @id
          AND two_factor_enabled = 0
          AND two_factor_secret_encrypted IS NOT NULL
      `);
    const nextVersion = Number(result.recordset[0]?.token_version);
    if (!Number.isInteger(nextVersion)) {
      throw new Error("Failed to enable two-factor authentication");
    }
    return nextVersion;
  },

  async disableTwoFactor(id: string, transaction: sql.Transaction): Promise<number> {
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .query(`
        UPDATE users
        SET two_factor_enabled = 0,
            two_factor_secret_encrypted = NULL,
            two_factor_pending_secret_encrypted = NULL,
            two_factor_pending_created_at = NULL,
            two_factor_confirmed_at = NULL,
            two_factor_last_used_step = NULL,
            token_version = token_version + 1,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.token_version
        WHERE id = @id
          AND two_factor_enabled = 1
      `);
    const nextVersion = Number(result.recordset[0]?.token_version);
    if (!Number.isInteger(nextVersion)) {
      throw new Error("Failed to disable two-factor authentication");
    }
    return nextVersion;
  },

  async markTotpStepUsed(
    id: string,
    lastUsedStep: number,
    expectedPrevious: number | null,
    transaction: sql.Transaction,
  ): Promise<boolean> {
    const request = new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .input("lastUsedStep", sql.BigInt, lastUsedStep);
    if (expectedPrevious === null) {
      const result = await request.query(`
        UPDATE users
        SET two_factor_last_used_step = @lastUsedStep,
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND two_factor_last_used_step IS NULL
      `);
      return (result.rowsAffected[0] ?? 0) === 1;
    }
    const result = await request.input("expectedPrevious", sql.BigInt, expectedPrevious).query(`
      UPDATE users
      SET two_factor_last_used_step = @lastUsedStep,
          updated_at = SYSUTCDATETIME()
      WHERE id = @id
        AND two_factor_last_used_step = @expectedPrevious
    `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  /** Alias: password hash updates always bump token_version in the same statement. */
  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.updatePasswordAndBumpTokenVersion(id, passwordHash);
  },

  async updatePhoneNumber(
    id: string,
    phoneNumber: string | null,
    transaction?: sql.Transaction,
  ): Promise<void> {
    await requestFrom(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .input("phoneNumber", sql.NVarChar(20), phoneNumber)
      .query(`
        UPDATE users
        SET phone_number = @phoneNumber,
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
      `);
  },

  async updateProfileFields(
    id: string,
    input: { name?: string; email?: string },
    transaction?: sql.Transaction,
  ): Promise<void> {
    const sets: string[] = [];
    const request = requestFrom(transaction).input("id", sql.UniqueIdentifier, id);

    if (input.name !== undefined) {
      sets.push("name = @name");
      request.input("name", sql.NVarChar(150), input.name);
    }
    if (input.email !== undefined) {
      sets.push("email = @email");
      request.input("email", sql.NVarChar(255), input.email);
    }
    if (sets.length === 0) {
      return;
    }

    sets.push("updated_at = SYSUTCDATETIME()");
    await request.query(`
      UPDATE users
      SET ${sets.join(",\n          ")}
      WHERE id = @id
    `);
  },

  async findFirstActivePlatformAdmin(): Promise<User | null> {
    const result = await getPool().request().query(`
      SELECT TOP 1 *
      FROM dbo.users
      WHERE is_platform_admin = 1
        AND active = 1
      ORDER BY created_at ASC
    `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapUserRow(row) : null;
  },
};

export const toPublicUser = (user: User): PublicUser => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  isPlatformAdmin: user.isPlatformAdmin,
});
