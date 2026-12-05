import sql from "mssql";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import { marketingBlogIntegrationCredentialRepository } from "../../repositories/marketing/marketing-blog-integration-credential.repository";
import {
  generateMarketingBlogIntegrationApiKey,
  parseMarketingBlogIntegrationApiKey,
  verifyMarketingBlogIntegrationApiKey,
} from "../../utils/marketing/marketing-blog-credential-crypto";
import { marketingBlogHumanActor } from "../../types/marketing-blog-actor";
import { rollbackTransactionSafely } from "../../utils/sql-transaction";
import { assertMarketingBlogIntegrationApiEnabled } from "../../utils/marketing/marketing-blog-integration-api";
import { marketingBlogAuthzService } from "./marketing-blog-authz.service";

const resolveCredentialStatus = (row: {
  active: boolean;
  revokedAt: string | null;
  expiresAt: string | null;
}): "ACTIVE" | "EXPIRED" | "REVOKED" => {
  if (!row.active || row.revokedAt) {
    return "REVOKED";
  }
  if (row.expiresAt && new Date(row.expiresAt).getTime() <= Date.now()) {
    return "EXPIRED";
  }
  return "ACTIVE";
};

export const marketingBlogIntegrationCredentialService = {
  resolveStatus: resolveCredentialStatus,

  async list(actorUserId: string) {
    await marketingBlogAuthzService.assertHumanPlatformEditor(marketingBlogHumanActor(actorUserId));
    const rows = await marketingBlogIntegrationCredentialRepository.list();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      keyPrefix: row.keyPrefix,
      integrationIdentityId: row.integrationIdentityId,
      active: row.active,
      createdAt: row.createdAt,
      revokedAt: row.revokedAt,
      expiresAt: row.expiresAt,
      rotatedFromCredentialId: row.rotatedFromCredentialId,
      status: resolveCredentialStatus(row),
    }));
  },

  async create(input: {
    actorUserId: string;
    name: string;
    expiresAt?: string | null;
  }): Promise<{ credential: { id: string; name: string; keyPrefix: string }; apiKey: string }> {
    await marketingBlogAuthzService.assertHumanPlatformEditor(
      marketingBlogHumanActor(input.actorUserId),
    );
    assertMarketingBlogIntegrationApiEnabled();
    const generated = generateMarketingBlogIntegrationApiKey();
    const credential = await marketingBlogIntegrationCredentialRepository.insert({
      name: input.name.trim(),
      keyPrefix: generated.keyPrefix,
      keyHash: generated.keyHash,
      createdByUserId: input.actorUserId,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
    });
    return {
      credential: {
        id: credential.id,
        name: credential.name,
        keyPrefix: credential.keyPrefix,
      },
      apiKey: generated.rawKey,
    };
  },

  async revoke(input: { actorUserId: string; credentialId: string }): Promise<void> {
    await marketingBlogAuthzService.assertHumanPlatformEditor(
      marketingBlogHumanActor(input.actorUserId),
    );
    const applied = await marketingBlogIntegrationCredentialRepository.revoke(input.credentialId);
    if (!applied) {
      throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Credencial no encontrada o ya revocada.");
    }
  },

  async rotate(input: {
    actorUserId: string;
    credentialId: string;
    expiresAt?: string | null;
  }): Promise<{ credential: { id: string; name: string; keyPrefix: string }; apiKey: string }> {
    await marketingBlogAuthzService.assertHumanPlatformEditor(
      marketingBlogHumanActor(input.actorUserId),
    );
    assertMarketingBlogIntegrationApiEnabled();

    const generated = generateMarketingBlogIntegrationApiKey();
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const previous = await marketingBlogIntegrationCredentialRepository.findByIdForUpdate(
        transaction,
        input.credentialId,
      );
      if (!previous || previous.revokedAt) {
        throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Credencial no encontrada.");
      }
      const revoked = await marketingBlogIntegrationCredentialRepository.revokeInTransaction(
        transaction,
        previous.id,
      );
      if (!revoked) {
        throw new AppError(
          409,
          "MARKETING_BLOG_INVALID_TRANSITION",
          "La credencial ya fue revocada o está en rotación.",
        );
      }
      const credential = await marketingBlogIntegrationCredentialRepository.insertInTransaction(
        transaction,
        {
          name: previous.name,
          keyPrefix: generated.keyPrefix,
          keyHash: generated.keyHash,
          createdByUserId: input.actorUserId,
          expiresAt:
            input.expiresAt === undefined
              ? previous.expiresAt
                ? new Date(previous.expiresAt)
                : null
              : input.expiresAt
                ? new Date(input.expiresAt)
                : null,
          rotatedFromCredentialId: previous.id,
          integrationIdentityId: previous.integrationIdentityId,
        },
      );
      await transaction.commit();
      return {
        credential: {
          id: credential.id,
          name: credential.name,
          keyPrefix: credential.keyPrefix,
        },
        apiKey: generated.rawKey,
      };
    } catch (error) {
      return rollbackTransactionSafely(transaction, { operation: "marketing-blog-rotate-credential" }, error);
    }
  },

  async authenticateRawApiKey(
    rawKey: string,
  ): Promise<{ credentialId: string; integrationIdentityId: string }> {
    assertMarketingBlogIntegrationApiEnabled();
    const parsed = parseMarketingBlogIntegrationApiKey(rawKey);
    if (!parsed) {
      throw new AppError(401, "UNAUTHORIZED", "Credencial de integración inválida.");
    }
    const credential = await marketingBlogIntegrationCredentialRepository.findActiveByPrefix(
      parsed.keyPrefix,
    );
    if (!credential?.keyHash) {
      throw new AppError(401, "UNAUTHORIZED", "Credencial de integración inválida.");
    }
    if (credential.expiresAt && new Date(credential.expiresAt).getTime() <= Date.now()) {
      throw new AppError(401, "UNAUTHORIZED", "Credencial de integración expirada.");
    }
    if (!verifyMarketingBlogIntegrationApiKey(rawKey, credential.keyHash)) {
      throw new AppError(401, "UNAUTHORIZED", "Credencial de integración inválida.");
    }
    return {
      credentialId: credential.id,
      integrationIdentityId: credential.integrationIdentityId,
    };
  },
};