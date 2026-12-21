import { AppError } from "../../errors/app-error";
import { companyRepository } from "../../repositories/companies/company.repository";
import { userCompanyMembershipRepository } from "../../repositories/companies/user-company-membership.repository";
import { billingCommercialPromotionRepository } from "../../repositories/billing/billing-commercial-promotion.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import {
  assertPromotionCompanyOperatorAuthority,
  normalizeUuid,
} from "./billing-commercial-promotion-policy";

export const assertPromotionAdhesionOperator = async (input: {
  companyId: string;
  actorUserId: string;
  asPlatformAdmin?: boolean;
}): Promise<void> => {
  const companyId = normalizeUuid(
    input.companyId,
    "BILLING_PROMOTION_INVALID_COMPANY",
    "Empresa inválida.",
  );
  const actorUserId = normalizeUuid(
    input.actorUserId,
    "BILLING_PROMOTION_INVALID_ID",
    "El usuario responsable es inválido.",
  );
  const exists = await billingCommercialPromotionRepository.userExists(actorUserId);
  if (!exists) {
    throw new AppError(404, "BILLING_PROMOTION_ACTOR_NOT_FOUND", "El usuario responsable no existe.");
  }
  if (input.asPlatformAdmin) {
    const user = await userRepository.findById(actorUserId);
    if (user?.isPlatformAdmin) {
      return;
    }
  }
  const company = await companyRepository.findById(companyId);
  const membership = await userCompanyMembershipRepository.findMembership(actorUserId, companyId);
  assertPromotionCompanyOperatorAuthority({
    companyId,
    companyStatus: company?.status ?? null,
    membership,
  });
};