import { mock } from "node:test";

/** Unit tests without SQL should not resolve billing policy on every mutation. */
export const mockCommercialOperationalAccessAllowAll = async (): Promise<void> => {
  const { commercialOperationalAccessService } = await import(
    "../services/billing/commercial-operational-access.service"
  );
  mock.method(commercialOperationalAccessService, "assertCanCreateLocation", async () => undefined);
  mock.method(commercialOperationalAccessService, "assertCanCreateOperation", async () => undefined);
  mock.method(commercialOperationalAccessService, "assertCanMutateEmployees", async () => undefined);
  mock.method(commercialOperationalAccessService, "assertCanStartAttendance", async () => undefined);
  mock.method(commercialOperationalAccessService, "assertCanCompleteAttendance", async () => undefined);
  mock.method(commercialOperationalAccessService, "assertCanUsePaidAutomation", async () => undefined);
  const { commercialTrialLimitsService } = await import(
    "../services/billing/commercial-trial-limits.service"
  );
  mock.method(commercialTrialLimitsService, "assertCanCreateOperationalLocation", async () => undefined);
  mock.method(
    commercialTrialLimitsService,
    "assertCanCreateOperationalLocationInTransaction",
    async () => undefined,
  );
};