import sql from "mssql";
import type { CompanyRole } from "../../types/company";
import { userCompanyMembershipRepository } from "../../repositories/companies/user-company-membership.repository";
import { userInvitationRepository } from "../../repositories/identity/user-invitation.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import { auditService } from "../audit.service";

/** Activates provisioned owner user, membership, and invitation acceptance (public trial DIN-584). */
export const finalizePublicTrialOwnerAccessInTransaction = async (
  transaction: sql.Transaction,
  input: {
    companyId: string;
    ownerEmailNormalized: string;
    invitationId: string;
    role?: CompanyRole;
  },
): Promise<void> => {
  const ownerUser = await userRepository.findByEmail(input.ownerEmailNormalized, transaction);
  if (!ownerUser) {
    return;
  }

  await userRepository.activateUser(ownerUser.id, transaction);

  const role = input.role ?? "OWNER";
  const existingMembership = await userCompanyMembershipRepository.findMembership(
    ownerUser.id,
    input.companyId,
    transaction,
  );

  const shouldSetDefault = !(await userCompanyMembershipRepository.userHasDefaultMembership(
    ownerUser.id,
    transaction,
  ));

  if (existingMembership) {
    await userCompanyMembershipRepository.updateMembership(
      input.companyId,
      ownerUser.id,
      { role, status: "ACTIVE", isDefault: shouldSetDefault },
      transaction,
    );
  } else {
    await userCompanyMembershipRepository.create(
      {
        userId: ownerUser.id,
        companyId: input.companyId,
        role,
        status: "ACTIVE",
        isDefault: shouldSetDefault,
      },
      transaction,
    );
  }

  if (shouldSetDefault) {
    await userCompanyMembershipRepository.clearDefaultForUser(
      ownerUser.id,
      input.companyId,
      transaction,
    );
  }

  const accepted = await userInvitationRepository.markAcceptedIfPending(input.invitationId, transaction);
  if (accepted) {
    await auditService.log(
      input.companyId,
      {
        entityType: "user_invitation",
        entityId: input.invitationId,
        action: "invitation_accepted",
        userId: ownerUser.id,
        newData: { userId: ownerUser.id, role, origin: "PUBLIC_TRIAL_PROVISION" },
      },
      transaction,
    );
  }
};