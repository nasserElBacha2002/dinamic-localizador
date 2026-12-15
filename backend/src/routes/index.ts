import { Router } from "express";
import { COMPANY_MODULE_KEYS } from "../constants/company-modules";
import { attendanceRouter } from "./attendance.routes";
import { authRouter } from "./auth.routes";
import { employeeRouter } from "./employee.routes";
import { employeeCategoryRouter } from "./employee-category.routes";
import { locationZoneRouter } from "./location-zone.routes";
import { healthRouter } from "./health.routes";
import { operationAssignmentRouter } from "./operation-assignment.routes";
import { operationChargeAssignmentRouter } from "./operation-charge-assignment.routes";
import { workTeamRouter } from "./work-team.routes";
import {
  operationWorkTeamAssignmentRouter,
  workTeamAssignmentBatchRouter,
} from "./work-team-assignment.routes";
import { operationRouter } from "./operation.routes";
import {
  operationScheduleModeRouter,
  operationShiftRouter,
  shiftTemplateRouter,
} from "./operation-shift.routes";
import { statisticsRouter } from "./statistics.routes";
import { serviceRouter } from "./service.routes";
import { twilioRouter } from "./twilio.routes";
import { absenceRequestRouter } from "./absence-request.routes";
import { absenceAttachmentRouter } from "./absence-attachment.routes";
import { absenceRequestDraftRouter } from "./absence-request-draft.routes";
import { absenceTypesRouter } from "./absence-type.routes";
import {
  absenceCalendarRouter,
  absenceCalculateRouter,
} from "./absence-calendar.routes";
import { botSimulatorRouter } from "./bot-simulator.routes";
import { payrollReceiptBatchRouter, payrollReceiptRouter } from "./payroll-receipt.routes";
import { devReminderRouter } from "./dev-reminder.routes";
import { companyRouter } from "./company.routes";
import { companyUserRouter } from "./company-user.routes";
import { importRouter } from "./import.routes";
import { lookupRouter } from "./lookup.routes";
import { billingCommercialRouter } from "./billing-commercial.routes";
import { platformCompanyRouter } from "./platform-company.routes";
import { platformServerStatusRouter } from "./platform-server-status.routes";
import { whatsappObservabilityRouter } from "./whatsapp-observability.routes";
import { systemLogsRouter } from "./system-logs.routes";
import { companyInvitationRouter, publicInvitationRouter } from "./user-invitation.routes";
import { authenticate } from "../middleware/authenticate";
import { resolveCompanyContext } from "../middleware/company-context";
import { asyncHandler } from "../middleware/async-handler";
import { enforceOperationalManagerEligibility } from "../middleware/operational-manager-eligibility";
import { commercialOperationalWriteGuard } from "../middleware/commercial-operational-write-guard";
import {
  loadCompanyModuleStates,
  requireAnyCompanyModule,
  requireCompanyModule,
} from "../middleware/require-company-module";
import { clientRouter } from "./client.routes";
import { marketingDemoRouter } from "./marketing-demo.routes";
import { marketingBlogRouter } from "./marketing-blog.routes";
import { marketingBlogPublicApiRouter } from "./marketing-blog-public.routes";
import { publicCommercialRouter } from "./public-commercial.routes";

export const apiRouter = Router();

apiRouter.use("/", healthRouter);
apiRouter.use("/auth", authRouter);
apiRouter.use("/invitations", publicInvitationRouter);
apiRouter.use("/marketing", marketingDemoRouter);
apiRouter.use("/platform/marketing/blog", marketingBlogRouter);
apiRouter.use("/public/commercial", publicCommercialRouter);
apiRouter.use("/public/marketing/blog", marketingBlogPublicApiRouter);
apiRouter.use("/webhooks/twilio", twilioRouter);

apiRouter.use("/companies", authenticate, companyRouter);
apiRouter.use("/platform", authenticate, platformCompanyRouter);
apiRouter.use("/platform/billing", authenticate, billingCommercialRouter);
apiRouter.use("/platform/servers", authenticate, platformServerStatusRouter);
apiRouter.use(
  "/platform/observability/whatsapp",
  authenticate,
  whatsappObservabilityRouter,
);
apiRouter.use(
  "/platform/observability/system-logs",
  authenticate,
  systemLogsRouter,
);

const mountOperationsServiceRoutes = (router: Router) => {
  const moduleGuard = requireCompanyModule(COMPANY_MODULE_KEYS.OPERATIONS);
  router.use("/services", moduleGuard, serviceRouter);
};

const mountOperationsOperationRoutes = (router: Router) => {
  const moduleGuard = requireCompanyModule(COMPANY_MODULE_KEYS.OPERATIONS);
  router.use("/shift-templates", moduleGuard, shiftTemplateRouter);
  router.use("/operations", moduleGuard, operationRouter);
  router.use("/operations/:operationId/shifts", moduleGuard, operationShiftRouter);
  router.use(
    "/operations/:operationId/schedule-mode",
    moduleGuard,
    operationScheduleModeRouter,
  );
};

const mountEmployeeRoutes = (router: Router) => {
  const moduleGuard = requireAnyCompanyModule(
    COMPANY_MODULE_KEYS.ATTENDANCE,
    COMPANY_MODULE_KEYS.OPERATIONS,
    COMPANY_MODULE_KEYS.ABSENCES,
  );
  router.use("/employees", moduleGuard, employeeRouter);
  router.use("/workers", moduleGuard, employeeRouter);
  router.use("/employee-categories", moduleGuard, employeeCategoryRouter);
  router.use("/location-zones", moduleGuard, locationZoneRouter);
};

const companyScopedOperationalRouter = Router({ mergeParams: true });
companyScopedOperationalRouter.use(resolveCompanyContext);
companyScopedOperationalRouter.use(asyncHandler(enforceOperationalManagerEligibility));
companyScopedOperationalRouter.use("/users", companyUserRouter);
companyScopedOperationalRouter.use("/invitations", companyInvitationRouter);
companyScopedOperationalRouter.use(asyncHandler(commercialOperationalWriteGuard));
companyScopedOperationalRouter.use(asyncHandler(loadCompanyModuleStates));
companyScopedOperationalRouter.use("/lookups", lookupRouter);
companyScopedOperationalRouter.use("/imports", importRouter);
mountEmployeeRoutes(companyScopedOperationalRouter);
companyScopedOperationalRouter.use(
  "/work-teams",
  requireAnyCompanyModule(
    COMPANY_MODULE_KEYS.ATTENDANCE,
    COMPANY_MODULE_KEYS.OPERATIONS,
    COMPANY_MODULE_KEYS.ABSENCES,
  ),
  workTeamRouter,
);
companyScopedOperationalRouter.use(
  "/work-team-assignment-batches",
  requireCompanyModule(COMPANY_MODULE_KEYS.OPERATIONS),
  workTeamAssignmentBatchRouter,
);
mountOperationsServiceRoutes(companyScopedOperationalRouter);
mountOperationsOperationRoutes(companyScopedOperationalRouter);
companyScopedOperationalRouter.use(
  "/operations/:operationId/employees",
  requireCompanyModule(COMPANY_MODULE_KEYS.OPERATIONS),
  operationAssignmentRouter,
);
companyScopedOperationalRouter.use(
  "/operations/:operationId/charge-assignments",
  requireCompanyModule(COMPANY_MODULE_KEYS.OPERATIONS),
  operationChargeAssignmentRouter,
);
companyScopedOperationalRouter.use(
  "/operations/:operationId/work-teams",
  requireCompanyModule(COMPANY_MODULE_KEYS.OPERATIONS),
  operationWorkTeamAssignmentRouter,
);
companyScopedOperationalRouter.use(
  "/attendance",
  requireCompanyModule(COMPANY_MODULE_KEYS.ATTENDANCE),
  attendanceRouter,
);
companyScopedOperationalRouter.use(
  "/statistics",
  requireCompanyModule(COMPANY_MODULE_KEYS.REPORTS),
  statisticsRouter,
);
companyScopedOperationalRouter.use(
  "/bot-simulator",
  requireCompanyModule(COMPANY_MODULE_KEYS.BOT_SIMULATOR),
  botSimulatorRouter,
);
companyScopedOperationalRouter.use(
  "/absence-types",
  requireCompanyModule(COMPANY_MODULE_KEYS.ABSENCES),
  absenceTypesRouter,
);
companyScopedOperationalRouter.use(
  "/absence-request-drafts",
  requireCompanyModule(COMPANY_MODULE_KEYS.ABSENCES),
  absenceRequestDraftRouter,
);
companyScopedOperationalRouter.use(
  "/absence-requests",
  requireCompanyModule(COMPANY_MODULE_KEYS.ABSENCES),
  absenceCalculateRouter,
);
companyScopedOperationalRouter.use(
  "/absence-requests",
  requireCompanyModule(COMPANY_MODULE_KEYS.ABSENCES),
  absenceAttachmentRouter,
);
companyScopedOperationalRouter.use(
  "/absence-requests",
  requireCompanyModule(COMPANY_MODULE_KEYS.ABSENCES),
  absenceRequestRouter,
);
companyScopedOperationalRouter.use(
  "/absence-calendars",
  requireCompanyModule(COMPANY_MODULE_KEYS.ABSENCES),
  absenceCalendarRouter,
);
companyScopedOperationalRouter.use(
  "/payroll-receipt-batches",
  requireCompanyModule(COMPANY_MODULE_KEYS.PAYROLL_RECEIPTS),
  payrollReceiptBatchRouter,
);
companyScopedOperationalRouter.use(
  "/payroll-receipts",
  requireCompanyModule(COMPANY_MODULE_KEYS.PAYROLL_RECEIPTS),
  payrollReceiptRouter,
);
companyScopedOperationalRouter.use(
  "/dev/attendance-reminders",
  requireCompanyModule(COMPANY_MODULE_KEYS.ATTENDANCE),
  devReminderRouter,
);

companyScopedOperationalRouter.use(
  "/clients",
  requireAnyCompanyModule(
    COMPANY_MODULE_KEYS.OPERATIONS,
    COMPANY_MODULE_KEYS.ATTENDANCE,
    COMPANY_MODULE_KEYS.ABSENCES,
  ),
  clientRouter,
);

apiRouter.use("/companies/:companyId", authenticate, companyScopedOperationalRouter);

const operationalRouter = Router();
operationalRouter.use(resolveCompanyContext);
operationalRouter.use(asyncHandler(enforceOperationalManagerEligibility));
operationalRouter.use(asyncHandler(commercialOperationalWriteGuard));
operationalRouter.use(asyncHandler(loadCompanyModuleStates));
operationalRouter.use("/lookups", lookupRouter);
operationalRouter.use("/imports", importRouter);
mountEmployeeRoutes(operationalRouter);
operationalRouter.use(
  "/work-teams",
  requireAnyCompanyModule(
    COMPANY_MODULE_KEYS.ATTENDANCE,
    COMPANY_MODULE_KEYS.OPERATIONS,
    COMPANY_MODULE_KEYS.ABSENCES,
  ),
  workTeamRouter,
);

operationalRouter.use(
  "/clients",
  requireAnyCompanyModule(
    COMPANY_MODULE_KEYS.OPERATIONS,
    COMPANY_MODULE_KEYS.ATTENDANCE,
    COMPANY_MODULE_KEYS.ABSENCES,
  ),
  clientRouter,
);

operationalRouter.use(
  "/work-team-assignment-batches",
  requireCompanyModule(COMPANY_MODULE_KEYS.OPERATIONS),
  workTeamAssignmentBatchRouter,
);
mountOperationsServiceRoutes(operationalRouter);
mountOperationsOperationRoutes(operationalRouter);
operationalRouter.use(
  "/operations/:operationId/employees",
  requireCompanyModule(COMPANY_MODULE_KEYS.OPERATIONS),
  operationAssignmentRouter,
);
operationalRouter.use(
  "/operations/:operationId/charge-assignments",
  requireCompanyModule(COMPANY_MODULE_KEYS.OPERATIONS),
  operationChargeAssignmentRouter,
);
operationalRouter.use(
  "/operations/:operationId/work-teams",
  requireCompanyModule(COMPANY_MODULE_KEYS.OPERATIONS),
  operationWorkTeamAssignmentRouter,
);
operationalRouter.use(
  "/attendance",
  requireCompanyModule(COMPANY_MODULE_KEYS.ATTENDANCE),
  attendanceRouter,
);
operationalRouter.use(
  "/statistics",
  requireCompanyModule(COMPANY_MODULE_KEYS.REPORTS),
  statisticsRouter,
);
operationalRouter.use(
  "/bot-simulator",
  requireCompanyModule(COMPANY_MODULE_KEYS.BOT_SIMULATOR),
  botSimulatorRouter,
);
operationalRouter.use(
  "/absence-types",
  requireCompanyModule(COMPANY_MODULE_KEYS.ABSENCES),
  absenceTypesRouter,
);
operationalRouter.use(
  "/absence-request-drafts",
  requireCompanyModule(COMPANY_MODULE_KEYS.ABSENCES),
  absenceRequestDraftRouter,
);
operationalRouter.use(
  "/absence-requests",
  requireCompanyModule(COMPANY_MODULE_KEYS.ABSENCES),
  absenceCalculateRouter,
);
operationalRouter.use(
  "/absence-requests",
  requireCompanyModule(COMPANY_MODULE_KEYS.ABSENCES),
  absenceAttachmentRouter,
);
operationalRouter.use(
  "/absence-requests",
  requireCompanyModule(COMPANY_MODULE_KEYS.ABSENCES),
  absenceRequestRouter,
);
operationalRouter.use(
  "/absence-calendars",
  requireCompanyModule(COMPANY_MODULE_KEYS.ABSENCES),
  absenceCalendarRouter,
);
operationalRouter.use(
  "/payroll-receipt-batches",
  requireCompanyModule(COMPANY_MODULE_KEYS.PAYROLL_RECEIPTS),
  payrollReceiptBatchRouter,
);
operationalRouter.use(
  "/payroll-receipts",
  requireCompanyModule(COMPANY_MODULE_KEYS.PAYROLL_RECEIPTS),
  payrollReceiptRouter,
);
operationalRouter.use(
  "/dev/attendance-reminders",
  requireCompanyModule(COMPANY_MODULE_KEYS.ATTENDANCE),
  devReminderRouter,
);



apiRouter.use(authenticate, operationalRouter);
