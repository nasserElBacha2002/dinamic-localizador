import sql from "mssql";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import type { BillingExemptionCreatedSource } from "../../constants/billing-company-exemption";
import { billingCompanyExemptionRepository } from "../../repositories/billing/billing-company-exemption.repository";
import { isProtectedStrategicCompanyId } from "../../utils/billing/protected-company-exemption";
import { auditService } from "../audit.service";

const assertNotStrategic = (companyId: string): void => {
  if (isProtectedStrategicCompanyId(companyId)) {
    throw new AppError(
      403,
      "BILLING_EXEMPTION_STRATEGIC_PROTECTED",
      "Las empresas estratégicas protegidas no pueden modificarse por esta vía.",
    );
  }
};

const createdSourceAdmin = (): BillingExemptionCreatedSource => "MANUAL_BREAKGLASS";

export const billingCompanyExemptionAdminService = {
  async grantPermanentExemptionInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      exemptionReason: string;
      actorUserId: string;
    },
  ) {
    assertNotStrategic(input.companyId);
    const result = await billingCompanyExemptionRepository.insertPermanentIfAbsentInTransaction(
      transaction,
      {
        companyId: input.companyId,
        exemptionReason: input.exemptionReason.trim(),
        createdSource: createdSourceAdmin(),
        createdByUserId: input.actorUserId,
      },
    );
    await auditService.log(
      input.companyId,
      {
        entityType: "billing_company_exemption",
        entityId: result.exemption.id,
        action: result.inserted
          ? "COMMERCIAL_EXEMPTION_GRANTED_PERM"
          : "COMMERCIAL_EXEMPTION_ALREADY_PRESENT",
        userId: input.actorUserId,
        newData: {
          isPermanent: true,
          exemptionReason: result.exemption.exemptionReason,
        },
      },
      transaction,
    );
    return result;
  },

  async grantPermanentExemption(input: {
    companyId: string;
    exemptionReason: string;
    actorUserId: string;
  }) {
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const result = await this.grantPermanentExemptionInTransaction(transaction, input);
      await transaction.commit();
      return result;
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async grantTemporaryExemptionInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      exemptionReason: string;
      expiresAt: Date;
      actorUserId: string;
    },
  ) {
    assertNotStrategic(input.companyId);
    if (input.expiresAt.getTime() <= Date.now()) {
      throw new AppError(400, "BILLING_EXEMPTION_INVALID_EXPIRY", "La vigencia debe ser futura.");
    }
    const vigent = await billingCompanyExemptionRepository.findVigentTemporaryByCompanyIdInTransaction(
      transaction,
      input.companyId,
      new Date(),
    );
    if (vigent) {
      throw new AppError(
        409,
        "BILLING_EXEMPTION_TEMP_ALREADY_ACTIVE",
        "Ya hay una exención temporal vigente. Usá extender o revocar primero.",
      );
    }
    const exemption = await billingCompanyExemptionRepository.insertTemporaryInTransaction(
      transaction,
      {
        companyId: input.companyId,
        exemptionReason: input.exemptionReason.trim(),
        expiresAt: input.expiresAt,
        createdSource: createdSourceAdmin(),
        createdByUserId: input.actorUserId,
      },
    );
    await auditService.log(
      input.companyId,
      {
        entityType: "billing_company_exemption",
        entityId: exemption.id,
        action: "COMMERCIAL_EXEMPTION_GRANTED_TEMP",
        userId: input.actorUserId,
        newData: {
          expiresAt: exemption.expiresAt,
          exemptionReason: exemption.exemptionReason,
        },
      },
      transaction,
    );
    return exemption;
  },

  async grantTemporaryExemption(input: {
    companyId: string;
    exemptionReason: string;
    expiresAt: Date;
    actorUserId: string;
  }) {
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const exemption = await this.grantTemporaryExemptionInTransaction(transaction, input);
      await transaction.commit();
      return exemption;
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async extendTemporaryExemption(input: {
    companyId: string;
    exemptionReason: string;
    expiresAt: Date;
    actorUserId: string;
  }) {
    assertNotStrategic(input.companyId);
    if (input.expiresAt.getTime() <= Date.now()) {
      throw new AppError(400, "BILLING_EXEMPTION_INVALID_EXPIRY", "La vigencia debe ser futura.");
    }
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const at = new Date();
      const revoked = await billingCompanyExemptionRepository.revokeTemporaryInTransaction(
        transaction,
        { companyId: input.companyId, at },
      );
      const exemption = await billingCompanyExemptionRepository.insertTemporaryInTransaction(
        transaction,
        {
          companyId: input.companyId,
          exemptionReason: input.exemptionReason.trim(),
          expiresAt: input.expiresAt,
          createdSource: createdSourceAdmin(),
          createdByUserId: input.actorUserId,
        },
      );
      await auditService.log(
        input.companyId,
        {
          entityType: "billing_company_exemption",
          entityId: exemption.id,
          action: "COMMERCIAL_EXEMPTION_EXTENDED_TEMP",
          userId: input.actorUserId,
          previousData: revoked
            ? { priorExemptionId: revoked.id, priorExpiresAt: revoked.expiresAt }
            : null,
          newData: {
            expiresAt: exemption.expiresAt,
            exemptionReason: exemption.exemptionReason,
          },
        },
        transaction,
      );
      await transaction.commit();
      return exemption;
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async revokePermanentExemption(input: {
    companyId: string;
    revocationReason: string;
    actorUserId: string;
    adminRequestIdempotencyDigest?: string | null;
  }) {
    assertNotStrategic(input.companyId);
    const reason = input.revocationReason.trim();
    if (!reason) {
      throw new AppError(
        400,
        "BILLING_EXEMPTION_REVOCATION_REASON_REQUIRED",
        "Debés indicar el motivo de la revocación.",
      );
    }
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      if (input.adminRequestIdempotencyDigest) {
        const replay = await billingCompanyExemptionRepository.findPermanentRevocationByDigestInTransaction(
          transaction,
          input.adminRequestIdempotencyDigest,
        );
        if (replay) {
          await transaction.commit();
          return replay;
        }
      }
      const permanent = await billingCompanyExemptionRepository.findOpenPermanentByCompanyIdInTransaction(
        transaction,
        input.companyId,
      );
      if (!permanent) {
        throw new AppError(
          404,
          "BILLING_EXEMPTION_PERM_NOT_FOUND",
          "No hay una exención permanente abierta para revocar.",
        );
      }
      const existing = await billingCompanyExemptionRepository.findPermanentRevocationByExemptionIdInTransaction(
        transaction,
        permanent.id,
      );
      if (existing) {
        throw new AppError(
          409,
          "BILLING_EXEMPTION_PERM_ALREADY_REVOKED",
          "La exención permanente ya fue revocada.",
        );
      }
      const revokedAt = new Date();
      const inserted = await billingCompanyExemptionRepository.insertPermanentRevocationInTransaction(
        transaction,
        {
          companyId: input.companyId,
          exemptionId: permanent.id,
          revocationReason: reason,
          revokedAt,
          revokedByUserId: input.actorUserId,
          adminRequestIdempotencyDigest: input.adminRequestIdempotencyDigest ?? null,
        },
      );
      await auditService.log(
        input.companyId,
        {
          entityType: "billing_company_permanent_exemption_revocation",
          entityId: inserted.id,
          action: "COMMERCIAL_EXEMPTION_REVOKED_PERM",
          userId: input.actorUserId,
          previousData: {
            exemptionId: permanent.id,
            exemptionReason: permanent.exemptionReason,
          },
          newData: {
            revocationReason: reason,
            revokedAt: revokedAt.toISOString(),
          },
        },
        transaction,
      );
      await transaction.commit();
      return {
        id: inserted.id,
        companyId: input.companyId,
        exemptionId: permanent.id,
      };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async revokeTemporaryExemption(input: {
    companyId: string;
    actorUserId: string;
    at?: Date;
  }) {
    assertNotStrategic(input.companyId);
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const at = input.at ?? new Date();
      const revoked = await billingCompanyExemptionRepository.revokeTemporaryInTransaction(
        transaction,
        { companyId: input.companyId, at },
      );
      if (!revoked) {
        throw new AppError(
          404,
          "BILLING_EXEMPTION_TEMP_NOT_FOUND",
          "No hay una exención temporal vigente para revocar.",
        );
      }
      await auditService.log(
        input.companyId,
        {
          entityType: "billing_company_exemption",
          entityId: revoked.id,
          action: "COMMERCIAL_EXEMPTION_REVOKED_TEMP",
          userId: input.actorUserId,
          newData: { expiresAt: revoked.expiresAt },
        },
        transaction,
      );
      await transaction.commit();
      return revoked;
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};