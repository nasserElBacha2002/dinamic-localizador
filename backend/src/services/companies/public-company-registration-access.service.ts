import { AppError } from "../../errors/app-error";
import { companyRegistrationRequestRepository } from "../../repositories/companies/company-registration-request.repository";
import { userInvitationRepository } from "../../repositories/identity/user-invitation.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import { userInvitationService } from "../identity/user-invitation.service";
import { hashPassword, normalizeEmail } from "../../utils/password";
import { assertPasswordPolicy } from "../../utils/password-policy";
import { env } from "../../config/env";

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

const resolveRegistrationActorUserId = async (): Promise<string> => {
  if (env.PUBLIC_REGISTRATION_ACTOR_USER_ID) {
    return env.PUBLIC_REGISTRATION_ACTOR_USER_ID;
  }
  const platformAdmin = await userRepository.findFirstActivePlatformAdmin();
  if (!platformAdmin) {
    throw new AppError(
      503,
      "PUBLIC_REGISTRATION_ACTOR_UNAVAILABLE",
      "No hay un actor de plataforma disponible para completar el alta.",
    );
  }
  return platformAdmin.id;
};

const PUBLIC_RESEND_MESSAGE =
  "Si tu contratación está aprobada y falta confirmar el correo, te enviamos un nuevo enlace.";

const assertActivatedRegistrationForEmail = async (input: {
  email: string;
  registrationRequestId?: string;
}) => {
  const email = normalizeEmail(input.email);
  let request = input.registrationRequestId
    ? await companyRegistrationRequestRepository.findById(input.registrationRequestId)
    : await companyRegistrationRequestRepository.findInFlightActivationByOwnerEmail(email);

  if (!request || request.ownerEmailNormalized !== email) {
    return null;
  }
  if (request.status !== "ACTIVATED" || !request.companyId) {
    return null;
  }
  return request;
};

export const publicCompanyRegistrationAccessService = {
  async resendOwnerVerification(input: { email: string; registrationRequestId?: string }) {
    const request = await assertActivatedRegistrationForEmail(input);
    if (!request) {
      return { message: PUBLIC_RESEND_MESSAGE, emailSent: false };
    }

    const invitation = await userInvitationRepository.findPendingByCompanyEmail(
      request.companyId!,
      request.ownerEmailNormalized,
    );
    if (!invitation) {
      return { message: PUBLIC_RESEND_MESSAGE, emailSent: false };
    }

    const membershipExists =
      invitation.targetUserId &&
      (await userRepository.findById(invitation.targetUserId));
    if (membershipExists) {
      const { userCompanyMembershipRepository } = await import(
        "../../repositories/companies/user-company-membership.repository"
      );
      const membership = await userCompanyMembershipRepository.findMembership(
        invitation.targetUserId!,
        request.companyId!,
      );
      if (membership?.status === "ACTIVE") {
        return { message: PUBLIC_RESEND_MESSAGE, emailSent: false };
      }
    }

    const actorUserId = await resolveRegistrationActorUserId();
    const resend = await userInvitationService.resend(request.companyId!, invitation.id, actorUserId);
    const sent = Boolean(resend.emailSent);

    return {
      message: PUBLIC_RESEND_MESSAGE,
      emailSent: sent,
      ownerInvitationId: invitation.id,
    };
  },

  async completeAccessSetup(input: {
    email: string;
    password: string;
    passwordConfirmation: string;
    registrationRequestId?: string;
  }) {
    if (input.password !== input.passwordConfirmation) {
      throw new AppError(400, "PASSWORD_MISMATCH", "La confirmación de contraseña no coincide.");
    }
    assertPasswordPolicy(input.password);

    const email = normalizeEmail(input.email);
    const request = await assertActivatedRegistrationForEmail({
      email,
      registrationRequestId: input.registrationRequestId,
    });
    if (!request?.companyId) {
      throw new AppError(
        404,
        "PUBLIC_REGISTRATION_NOT_READY",
        "No encontramos una contratación aprobada pendiente de activación para este correo.",
      );
    }

    const existingUser = await userRepository.findByEmail(email);
    if (existingUser?.passwordHash?.trim()) {
      throw new AppError(
        409,
        "PUBLIC_REGISTRATION_EMAIL_IN_USE",
        "Ya existe una cuenta activa con este correo. Iniciá sesión o usá otro email.",
      );
    }

    const invitation = await userInvitationRepository.findPendingByCompanyEmail(
      request.companyId,
      email,
    );
    if (!invitation) {
      throw new AppError(
        404,
        "PUBLIC_REGISTRATION_INVITATION_MISSING",
        "No hay una invitación pendiente para completar la activación.",
      );
    }

  if (invitation.targetUserId && existingUser && invitation.targetUserId !== existingUser.id) {
      throw new AppError(409, "PUBLIC_REGISTRATION_CONFLICT", "No se puede completar la activación.");
    }

    const passwordHash = await hashPassword(input.password);
  let ownerUser = existingUser;
    if (!ownerUser) {
      ownerUser = await userRepository.create({
        name: request.ownerName.trim(),
        email,
        passwordHash,
        role: "ADMIN",
        active: false,
      });
    } else if (!ownerUser.passwordHash?.trim()) {
      await userRepository.updatePasswordAndBumpTokenVersion(ownerUser.id, passwordHash);
    } else {
      throw new AppError(
        409,
        "PUBLIC_REGISTRATION_EMAIL_IN_USE",
        "Ya existe una cuenta con este correo. Iniciá sesión o usá otro email.",
      );
    }

    await userInvitationRepository.linkTargetUserIfPending(
      invitation.id,
      ownerUser.id,
      "PUBLIC_COMPANY_REGISTRATION",
    );

    const resend = await this.resendOwnerVerification({
      email,
      registrationRequestId: request.id,
    });

    return {
      message:
        "Contraseña registrada. Revisá tu correo y confirmá el enlace para activar el acceso.",
      ownerEmailMasked: maskEmail(email),
      registrationRequestId: request.id,
      companyId: request.companyId,
      ownerInvitationId: invitation.id,
      pendingSteps: [
        "Revisá tu bandeja de entrada (y spam) para el correo de confirmación.",
        "Abrí el enlace del correo para verificar tu identidad.",
        "Iniciá sesión con el email y la contraseña que elegiste.",
      ],
      emailResent: resend.emailSent,
    };
  },
};