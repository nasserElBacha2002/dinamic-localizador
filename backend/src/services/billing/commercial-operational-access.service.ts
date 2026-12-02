import sql from "mssql";
import { AppError } from "../../errors/app-error";
import type { CommercialOperationalRestriction } from "../../constants/commercial-modality";
import { billingPolicyService } from "./billing-policy.service";

const codeForRestriction = (restriction: CommercialOperationalRestriction): string => {
  if (restriction === "TRIAL_EXPIRED_READ_ONLY") {
    return "COMMERCIAL_TRIAL_EXPIRED";
  }
  return "COMMERCIAL_TRIAL_RESTRICTED";
};

const assertOperationalAllowedForPolicy = (
  policy: Awaited<ReturnType<typeof billingPolicyService.getCompanyBillingPolicy>>,
  actionCode: string,
  message: string,
): void => {
  if (policy.operationalRestriction === "NONE" || policy.operationalRestriction === "TRIAL_LIMITS") {
    return;
  }
  throw new AppError(403, `${codeForRestriction(policy.operationalRestriction)}_${actionCode}`, message);
};

const assertOperationalAllowed = async (
  companyId: string,
  actionCode: string,
  message: string,
): Promise<void> => {
  const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
  assertOperationalAllowedForPolicy(policy, actionCode, message);
};

export const commercialOperationalAccessService = {
  assertOperationalAllowedForPolicy,

  async assertCanMutateEmployeesInTransaction(
    transaction: sql.Transaction,
    companyId: string,
  ): Promise<void> {
    const policy = await billingPolicyService.getCompanyBillingPolicyInTransaction(transaction, companyId);
    assertOperationalAllowedForPolicy(
      policy,
      "EMPLOYEE_MUTATION",
      "No podés dar de alta o reactivar colaboradores con la prueba vencida.",
    );
  },

  async assertCanCreateOperationInTransaction(
    transaction: sql.Transaction,
    companyId: string,
  ): Promise<void> {
    const policy = await billingPolicyService.getCompanyBillingPolicyInTransaction(transaction, companyId);
    assertOperationalAllowedForPolicy(
      policy,
      "NEW_OPERATION",
      "Tu período de prueba venció. Solo podés consultar información histórica.",
    );
  },

  async assertCanCreateOperation(companyId: string): Promise<void> {
    await assertOperationalAllowed(
      companyId,
      "NEW_OPERATION",
      "Tu período de prueba venció. Solo podés consultar información histórica.",
    );
  },

  async assertCanStartAttendance(companyId: string, occurredAt?: Date): Promise<void> {
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    if (policy.operationalRestriction === "TRIAL_EXPIRED_READ_ONLY") {
      void occurredAt;
      throw new AppError(
        403,
        "COMMERCIAL_TRIAL_EXPIRED_NEW_ATTENDANCE",
        "No podés iniciar nuevas asistencias con la prueba vencida.",
      );
    }
    assertOperationalAllowedForPolicy(
      policy,
      "NEW_ATTENDANCE",
      "No podés iniciar nuevas asistencias con la prueba vencida.",
    );
  },

  async assertCanCompleteAttendance(
    companyId: string,
    existing: { receivedAt: string | null } | null,
  ): Promise<void> {
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    if (policy.operationalRestriction !== "TRIAL_EXPIRED_READ_ONLY") {
      return;
    }
    if (!existing?.receivedAt) {
      throw new AppError(
        403,
        "COMMERCIAL_TRIAL_EXPIRED_NEW_ATTENDANCE",
        "No podés registrar salidas sin una llegada válida con la prueba vencida.",
      );
    }

    const trialEndsAt =
      policy.trialEndsAt != null ? new Date(policy.trialEndsAt) : null;
    const receivedAt = new Date(existing.receivedAt);
    if (
      Number.isNaN(receivedAt.getTime()) ||
      !trialEndsAt ||
      Number.isNaN(trialEndsAt.getTime()) ||
      receivedAt.getTime() > trialEndsAt.getTime()
    ) {
      throw new AppError(
        403,
        "COMMERCIAL_TRIAL_EXPIRED_CHECKOUT",
        "No podés cerrar asistencias que no comenzaron válidamente antes del vencimiento de la prueba.",
      );
    }
  },

  async assertCanMutateEmployees(companyId: string): Promise<void> {
    await assertOperationalAllowed(
      companyId,
      "EMPLOYEE_MUTATION",
      "No podés dar de alta o reactivar colaboradores con la prueba vencida.",
    );
  },

  async assertCanCreateLocation(companyId: string): Promise<void> {
    await assertOperationalAllowed(
      companyId,
      "NEW_LOCATION",
      "No podés crear nuevas ubicaciones operativas con la prueba vencida.",
    );
  },

  async assertCanUsePaidAutomation(companyId: string): Promise<void> {
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    if (policy.operationalRestriction === "TRIAL_LIMITS") {
      throw new AppError(
        403,
        "COMMERCIAL_TRIAL_RESTRICTED_AUTOMATION",
        "Las automatizaciones con costo no están disponibles durante la prueba.",
      );
    }
    await assertOperationalAllowed(
      companyId,
      "AUTOMATION",
      "Las automatizaciones con costo no están disponibles con la prueba vencida.",
    );
  },

  async assertCanUseTrialCostlyAiFeatures(companyId: string): Promise<void> {
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    if (policy.operationalRestriction === "TRIAL_LIMITS") {
      throw new AppError(
        403,
        "COMMERCIAL_TRIAL_RESTRICTED_AI",
        "Las recomendaciones con IA no están disponibles durante la prueba.",
      );
    }
    assertOperationalAllowedForPolicy(
      policy,
      "AI_RECOMMENDATION",
      "Las recomendaciones con IA no están disponibles con la prueba vencida.",
    );
  },

  async isTrialExpiredReadOnly(companyId: string): Promise<boolean> {
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    return policy.operationalRestriction === "TRIAL_EXPIRED_READ_ONLY";
  },
};