import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AbsenceRequestWithRelations } from "../../types/absence";
import type { AttendanceRecord, Employee, OperationEmployeeAssignment } from "../../types/domain";
import type { WorkTeamDetail } from "../../types/work-team";
import {
  toAbsenceRequestListLeanItem,
  toOperationAttendanceSummaryListResponse,
  toOperationEmployeeAssignmentListItem,
  toWorkTeamDetailListItem,
} from "./operational-list-projections";

const employee = (id: string): Employee => ({
  id,
  companyId: "co",
  name: "Test",
  documentNumber: null,
  phoneNumber: "+5491170000001",
  employeeType: "fijo",
  categoryId: null,
  category: null,
  locationZoneId: null,
  locationZone: null,
  active: true,
  lastWorkedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
});

describe("operational lean projections (subfase 4)", () => {
  it("C-02 drops operation, summary, workDate and attendance coordinates", () => {
    const attendance: AttendanceRecord = {
      id: "att-1",
      operationId: "op-1",
      employeeId: "emp-1",
      employeeWorkdayId: "ewd-1",
      receivedLatitude: 1,
      receivedLongitude: 2,
      distanceMeters: 3,
      validationStatus: "VALID",
      locationStatus: "INSIDE_GEOFENCE",
      punctualityStatus: "ON_TIME",
      sourceMessageSid: "sid",
      validationReason: null,
      reviewedBy: null,
      reviewedAt: null,
      reviewReason: null,
      receivedAt: "2026-03-10T11:00:00.000Z",
      checkoutAt: null,
      checkoutLatitude: null,
      checkoutLongitude: null,
      checkoutDistanceMeters: null,
      checkoutStatus: null,
      checkoutReviewReason: null,
      earlyDepartureMinutes: null,
      extraWorkedMinutes: null,
      checkoutMessageSid: null,
      arrivalSource: "WHATSAPP",
      checkoutSource: null,
      arrivalRegisteredBy: null,
      arrivalRegisteredAt: null,
      checkoutRegisteredBy: null,
      checkoutRegisteredAt: null,
      isSimulation: false,
      simulationSessionId: null,
      createdAt: "2026-03-10T11:00:00.000Z",
    };
    const lean = toOperationAttendanceSummaryListResponse({
      operation: { id: "op-1" },
      operationWorkdayId: "owd-1",
      workDate: "2026-03-10",
      summary: { assigned: 1 },
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
      employees: [
        {
          assignmentId: "asn-1",
          employee: employee("emp-1"),
          attendance,
          operationalStatus: "VALID",
          confirmationStatus: "CONFIRMED",
          confirmedAt: null,
          unavailableAt: null,
          absenceBadges: [],
        },
      ],
    });
    assert.equal("operation" in lean, false);
    assert.equal(lean.employees[0]?.attendance?.receivedAt, attendance.receivedAt);
    assert.equal("receivedLatitude" in (lean.employees[0]?.attendance ?? {}), false);
    assert.equal("createdAt" in lean.employees[0]!.employee, false);
  });

  it("C-06 preserves lifecycle and confirmation fields", () => {
    const full: OperationEmployeeAssignment = {
      id: "asn-1",
      companyId: "co",
      operationId: "op-1",
      employeeId: "emp-1",
      operationShiftId: "shift-1",
      validFrom: "2026-03-10",
      validUntil: null,
      assignedAt: "2026-03-01T00:00:00.000Z",
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-02T00:00:00.000Z",
      confirmationStatus: "PENDING",
      confirmedAt: null,
      unavailableAt: null,
      cancelledAt: null,
      lifecycleState: "CURRENT",
      assignmentOrigin: "WORK_TEAM",
      sourceWorkTeamId: "team-1",
      sourceWorkTeamName: "Equipo",
      employee: employee("emp-1"),
    };
    const lean = toOperationEmployeeAssignmentListItem(full);
    assert.equal(lean.validFrom, full.validFrom);
    assert.equal(lean.operationShiftId, "shift-1");
    assert.equal(lean.confirmationStatus, "PENDING");
    assert.equal("createdAt" in lean, false);
  });

  it("C-07 keeps updatedAt and trims member audit", () => {
    const full: WorkTeamDetail = {
      id: "team-1",
      companyId: "co",
      name: "Equipo",
      normalizedName: "equipo",
      description: null,
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z",
      createdBy: "u1",
      updatedBy: "u2",
      assignmentVersion: 3,
      members: [
        {
          workTeamId: "team-1",
          employeeId: "emp-1",
          createdAt: "2026-01-02T00:00:00.000Z",
          createdBy: "u1",
          employee: employee("emp-1"),
        },
      ],
    };
    const lean = toWorkTeamDetailListItem(full);
    assert.equal(lean.updatedAt, full.updatedAt);
    assert.equal(lean.assignmentVersion, 3);
    assert.equal("createdAt" in lean.members[0]!, false);
  });

  it("C-14 list omits detail-only request fields", () => {
    const full = {
      id: "req-1",
      employeeId: "emp-1",
      absenceTypeId: "type-1",
      startDate: "2026-04-01",
      endDate: "2026-04-02",
      startPeriod: "FULL_DAY",
      endPeriod: "FULL_DAY",
      totalDays: 2,
      reason: "long reason",
      status: "PENDING",
      requestedVia: "ADMIN_UI",
      sourceMessageSid: null,
      reviewedByUserId: null,
      reviewedAt: null,
      reviewComment: null,
      cancelledAt: null,
      calculationMode: "BUSINESS_DAYS",
      calendarId: "cal",
      calendarTimezone: "America/Argentina/Buenos_Aires",
      calculationVersion: 1,
      calendarVersion: 1,
      calculationInputHash: "hash",
      reservationVersion: 1,
      yearAllocationsJson: null,
      attachmentPolicySnapshot: null,
      operationalImpactVersion: 1,
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-02T00:00:00.000Z",
      employee: {
        id: "emp-1",
        name: "Test",
        phoneNumber: "+5491170000001",
        active: true,
      },
      absenceType: { id: "type-1", code: "VACATION", name: "Vacaciones" },
      reviewerName: null,
      affectedOperationsCount: 2,
    } satisfies AbsenceRequestWithRelations;
    const lean = toAbsenceRequestListLeanItem(full);
    assert.equal(lean.absenceType.code, "VACATION");
    assert.equal(lean.affectedOperationsCount, 2);
    assert.equal("reason" in lean, false);
    assert.equal("updatedAt" in lean, false);
  });
});