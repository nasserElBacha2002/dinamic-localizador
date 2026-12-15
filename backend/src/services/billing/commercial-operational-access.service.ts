import sql from "mssql";
import { AppError } from "../../errors/app-error";
import type { CommercialOperationalRestriction } from "../../constants/commercial-modality";
import { billingPolicyService } from "./billing-policy.service";

const codeForRestriction = (restriction: CommercialOperationalRestriction): string => {
  if (restriction === "TRIAL_EXPIRED_READ_ONLY") {
    return "COMMERCIAL_TRIAL_EXPIRED";
  }
  if (restriction === "FINANCIAL_PAYMENT_SUSPENDED") {
    return "COMMERCIAL_FINANCIAL_SUSPENDED";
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

const financialSuspensionMessage = (base: string): string =>
  `${base} Regularizá el pago pendiente para recuperar el acceso operativo.`;

const isReadOnlyOperationalRestriction = (
  restriction: CommercialOperationalRestriction,
): boolean =>
  restriction === "TRIAL_EXPIRED_READ_ONLY" || restriction === "FINANCIAL_PAYMENT_SUSPENDED";

const mutationBlockedMessage = (
  policy: Awaited<ReturnType<typeof billingPolicyService.getCompanyBillingPolicy>>,
  kind: "generic" | "employee" | "location" | "operation" | "import",
): string => {
  if (policy.operationalRestriction === "FINANCIAL_PAYMENT_SUSPENDED") {
    if (kind === "employee") {
      return financialSuspensionMessage(
        "No podés dar de alta o reactivar colaboradores con el servicio suspendido por mora.",
      );
    }
    if (kind === "location") {
      return financialSuspensionMessage(
        "No podés crear nuevas ubicaciones operativas con el servicio suspendido por mora.",
      );
    }
    if (kind === "operation") {
      return financialSuspensionMessage(
        "No podés crear nuevas operaciones con el servicio suspendido por mora.",
      );
    }
    if (kind === "import") {
      return financialSuspensionMessage(
        "No podés ejecutar importaciones operativas con el servicio suspendido por mora.",
      );
    }
    return financialSuspensionMessage(
      "Las acciones operativas están suspendidas por mora en el pago.",
    );
  }
  if (kind === "operation") {
    return "Tu período de prueba venció. Solo podés consultar información histórica.";
  }
  if (kind === "import") {
    return "No podés ejecutar importaciones operativas con la prueba vencida.";
  }
  if (kind === "employee") {
    return "No podés dar de alta o reactivar colaboradores con la prueba vencida.";
  }
  if (kind === "location") {
    return "No podés crear nuevas ubicaciones operativas con la prueba vencida.";
  }
  return "Tu período de prueba venció. Solo podés consultar información histórica.";
};

export const commercialOperationalAccessService = {
  assertOperationalAllowedForPolicy,

  async assertCanMutateOperationalSurface(companyId: string): Promise<void> {
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    assertOperationalAllowedForPolicy(
      policy,
      "MUTATION",
      mutationBlockedMessage(policy, "generic"),
    );
  },

  async assertCanRunImport(companyId: string): Promise<void> {
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    assertOperationalAllowedForPolicy(
      policy,
      "IMPORT",
      mutationBlockedMessage(policy, "import"),
    );
  },

  async assertCanMutateAbsenceRequests(companyId: string): Promise<void> {
    await this.assertCanMutateOperationalSurface(companyId);
  },

  async assertCanMutatePayrollReceipts(companyId: string): Promise<void> {
    await this.assertCanMutateOperationalSurface(companyId);
  },

  async assertCanMaterializeRecurringWorkdays(companyId: string): Promise<void> {
    await this.assertCanMutateOperationalSurface(companyId);
  },

  async assertCanMutateEmployeesInTransaction(
    transaction: sql.Transaction,
    companyId: string,
  ): Promise<void> {
    const policy = await billingPolicyService.getCompanyBillingPolicyInTransaction(transaction, companyId);
    assertOperationalAllowedForPolicy(
      policy,
      "EMPLOYEE_MUTATION",
      policy.operationalRestriction === "FINANCIAL_PAYMENT_SUSPENDED"
        ? financialSuspensionMessage("No podés dar de alta o reactivar colaboradores con el servicio suspendido por mora.")
        : "No podés dar de alta o reactivar colaboradores con la prueba vencida.",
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
      policy.operationalRestriction === "FINANCIAL_PAYMENT_SUSPENDED"
        ? financialSuspensionMessage("No podés crear nuevas operaciones con el servicio suspendido por mora.")
        : "Tu período de prueba venció. Solo podés consultar información histórica.",
    );
  },

  async assertCanCreateOperation(companyId: string): Promise<void> {
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    const message =
      policy.operationalRestriction === "FINANCIAL_PAYMENT_SUSPENDED"
        ? financialSuspensionMessage("No podés crear nuevas operaciones con el servicio suspendido por mora.")
        : "Tu período de prueba venció. Solo podés consultar información histórica.";
    assertOperationalAllowedForPolicy(policy, "NEW_OPERATION", message);
  },

  async assertCanStartAttendance(companyId: string, occurredAt?: Date): Promise<void> {
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    void occurredAt;
    if (policy.operationalRestriction === "TRIAL_EXPIRED_READ_ONLY") {
      throw new AppError(
        403,
        "COMMERCIAL_TRIAL_EXPIRED_NEW_ATTENDANCE",
        "No podés iniciar nuevas asistencias con la prueba vencida.",
      );
    }
    if (policy.operationalRestriction === "FINANCIAL_PAYMENT_SUSPENDED") {
      throw new AppError(
        403,
        "COMMERCIAL_FINANCIAL_SUSPENDED_NEW_ATTENDANCE",
        financialSuspensionMessage("No podés iniciar nuevas asistencias con el servicio suspendido por mora."),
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
    if (policy.operationalRestriction === "TRIAL_EXPIRED_READ_ONLY") {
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
      return;
    }

    if (policy.operationalRestriction !== "FINANCIAL_PAYMENT_SUSPENDED") {
      return;
    }

    if (!existing?.receivedAt) {
      throw new AppError(
        403,
        "COMMERCIAL_FINANCIAL_SUSPENDED_NEW_ATTENDANCE",
        financialSuspensionMessage("No podés registrar salidas sin una llegada válida con el servicio suspendido."),
      );
    }

    const suspensionStartedAt =
      policy.financialSuspensionStartedAt != null
        ? new Date(policy.financialSuspensionStartedAt)
        : null;
    const receivedAt = new Date(existing.receivedAt);
    if (
      Number.isNaN(receivedAt.getTime()) ||
      !suspensionStartedAt ||
      Number.isNaN(suspensionStartedAt.getTime()) ||
      receivedAt.getTime() > suspensionStartedAt.getTime()
    ) {
      throw new AppError(
        403,
        "COMMERCIAL_FINANCIAL_SUSPENDED_CHECKOUT",
        financialSuspensionMessage(
          "No podés cerrar asistencias que no comenzaron antes de la suspensión por mora.",
        ),
      );
    }
  },

  async assertCanMutateEmployees(companyId: string): Promise<void> {
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    assertOperationalAllowedForPolicy(
      policy,
      "EMPLOYEE_MUTATION",
      mutationBlockedMessage(policy, "employee"),
    );
  },

  async assertCanCreateLocation(companyId: string): Promise<void> {
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    assertOperationalAllowedForPolicy(
      policy,
      "NEW_LOCATION",
      mutationBlockedMessage(policy, "location"),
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