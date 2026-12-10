import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import type { Request, Response } from "express";
import { absenceRequestController } from "../absence-request.controller";
import { operationAssignmentController } from "../operation-assignment.controller";
import { operationController } from "../operation.controller";
import { workTeamController } from "../work-team.controller";
import { absenceRequestService } from "../../services/absence/absence-request.service";
import { operationAssignmentService } from "../../services/operations/operation-assignment.service";
import { operationService } from "../../services/operations/operation.service";
import { workTeamService } from "../../services/work-teams/work-team.service";

const companyId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

const mockResponse = (): { res: Response; readBody: () => unknown } => {
  let body: unknown = null;
  const res = {
    status() {
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
  } as unknown as Response;
  return { res, readBody: () => body };
};

const baseReq = (extras: Partial<Request> = {}): Request =>
  ({
    companyId,
    validatedQuery: {},
    auth: { userId: "user-1" },
    ...extras,
  }) as unknown as Request;

describe("operational lean DTO controllers (subfase 4)", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it("C-02 getAttendanceSummary maps lean employees + meta only", async () => {
    mock.method(operationService, "getAttendanceSummary", async () => ({
      operation: { id: "op-1" },
      operationWorkdayId: "owd",
      workDate: "2026-03-10",
      summary: { assigned: 1 },
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
      employees: [],
    }));
    const { res, readBody } = mockResponse();
    await operationController.getAttendanceSummary(
      {
        ...baseReq(),
        params: { id: "op-1" },
        validatedQuery: { page: 1, limit: 10 },
      } as unknown as Request,
      res,
    );
    const data = (readBody() as { data: Record<string, unknown> }).data;
    assert.equal("operation" in data, false);
    assert.ok(Array.isArray(data.employees));
    assert.equal(typeof (data.meta as { page: number }).page, "number");
  });

  it("C-06 listAssignmentPeriods omits assignment audit timestamps", async () => {
    mock.method(operationAssignmentService, "listAssignmentPeriods", async () => [
      {
        id: "asn-1",
        companyId,
        operationId: "op-1",
        employeeId: "emp-1",
        operationShiftId: null,
        validFrom: "2026-03-10",
        validUntil: null,
        assignedAt: "2026-03-01T00:00:00.000Z",
        createdAt: "2026-03-01T00:00:00.000Z",
        updatedAt: "2026-03-02T00:00:00.000Z",
        lifecycleState: "CURRENT",
      },
    ]);
    const { res, readBody } = mockResponse();
    await operationAssignmentController.listAssignmentPeriods(
      { ...baseReq(), params: { operationId: "op-1" } } as unknown as Request,
      res,
    );
    const row = (readBody() as { data: Array<Record<string, unknown>> }).data[0]!;
    assert.equal(row.validFrom, "2026-03-10");
    assert.equal("createdAt" in row, false);
  });

  it("C-07 getById keeps updatedAt on work team detail", async () => {
    mock.method(workTeamService, "getById", async () => ({
      id: "team-1",
      companyId,
      name: "Equipo",
      normalizedName: "equipo",
      description: null,
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z",
      createdBy: null,
      updatedBy: null,
      assignmentVersion: 1,
      members: [],
    }));
    const { res, readBody } = mockResponse();
    await workTeamController.getById(
      { ...baseReq(), params: { workTeamId: "team-1" } } as unknown as Request,
      res,
    );
    const data = (readBody() as { data: Record<string, unknown> }).data;
    assert.equal(data.updatedAt, "2026-03-01T00:00:00.000Z");
    assert.equal("createdAt" in data, false);
  });

  it("C-14 list strips detail fields but keeps createdAt and absenceType.code", async () => {
    mock.method(absenceRequestService, "list", async () => ({
      data: [
        {
          id: "req-1",
          employeeId: "emp-1",
          absenceTypeId: "type-1",
          startDate: "2026-04-01",
          endDate: "2026-04-02",
          startPeriod: "FULL_DAY",
          endPeriod: "FULL_DAY",
          totalDays: 2,
          reason: "hidden",
          status: "PENDING",
          requestedVia: "ADMIN_UI",
          sourceMessageSid: null,
          reviewedByUserId: null,
          reviewedAt: null,
          reviewComment: null,
          cancelledAt: null,
          calculationMode: "BUSINESS_DAYS",
          calendarId: null,
          calendarTimezone: null,
          calculationVersion: 1,
          calendarVersion: 1,
          calculationInputHash: null,
          reservationVersion: 1,
          yearAllocationsJson: null,
          attachmentPolicySnapshot: null,
          createdAt: "2026-03-01T00:00:00.000Z",
          updatedAt: "2026-03-02T00:00:00.000Z",
          employee: {
            id: "emp-1",
            name: "Test",
            phoneNumber: "+5491170000001",
            active: true,
          },
          absenceType: { id: "type-1", code: "VACATION", name: "Vacaciones" },
          affectedOperationsCount: 1,
        },
      ],
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
    }));
    const { res, readBody } = mockResponse();
    await absenceRequestController.list(
      { ...baseReq(), validatedQuery: { page: 1, limit: 10 } } as unknown as Request,
      res,
    );
    const row = (readBody() as { data: Array<Record<string, unknown>> }).data[0]!;
    assert.equal((row.absenceType as { code: string }).code, "VACATION");
    assert.equal(typeof row.createdAt, "string");
    assert.equal("reason" in row, false);
  });
});