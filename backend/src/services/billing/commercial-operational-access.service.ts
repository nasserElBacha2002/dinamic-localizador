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

  async assertCanStartAttendance(companyId: string): Promise<void> {
    await assertOperationalAllowed(
      companyId,
      "NEW_ATTENDANCE",
      "No podés iniciar nuevas asistencias con la prueba vencida.",
    );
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
    await assertOperationalAllowed(
      companyId,
      "AUTOMATION",
      "Las automatizaciones con costo no están disponibles con la prueba vencida.",
    );
  },

  async isTrialExpiredReadOnly(companyId: string): Promise<boolean> {
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    return policy.operationalRestriction === "TRIAL_EXPIRED_READ_ONLY";
  },
};