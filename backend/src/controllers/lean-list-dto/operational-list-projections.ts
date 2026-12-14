import type { AbsenceRequestWithRelations } from "../../types/absence";
import type { AttendanceRecord, Employee, OperationEmployeeAssignment } from "../../types/domain";
import type { PaginationMeta } from "../../utils/pagination";
import type { WorkTeamDetail } from "../../types/work-team";
import { omitAudit } from "./omit-audit";

/** Fields used by operation workforce table (check-in/out + manual actions). */
export type OperationAttendanceSummaryAttendanceItem = Pick<
  AttendanceRecord,
  | "id"
  | "employeeWorkdayId"
  | "receivedAt"
  | "checkoutAt"
  | "arrivalSource"
  | "checkoutSource"
  | "punctualityStatus"
  | "validationStatus"
  | "locationStatus"
  | "checkoutStatus"
  | "extraWorkedMinutes"
  | "earlyDepartureMinutes"
  | "reviewedAt"
>;

export type OperationAttendanceSummaryEmployeeItem = {
  assignmentId: string;
  employee: Pick<Employee, "id" | "name" | "phoneNumber" | "employeeType" | "active">;
  attendance: OperationAttendanceSummaryAttendanceItem | null;
  operationalStatus: string;
  confirmationStatus: string;
  confirmedAt: string | null;
  unavailableAt: string | null;
  expectationStatus?: string | null;
  absenceRequestId?: string | null;
  employeeWorkdayId?: string | null;
  absenceBadges: Array<{
    code: string;
    label: string;
    absenceRequestId: string | null;
    conflictId: string | null;
    replacementEmployeeId: string | null;
    employeeId: string;
    assignmentId: string | null;
  }>;
};

export type OperationAttendanceSummaryListResponse = {
  employees: OperationAttendanceSummaryEmployeeItem[];
  meta: PaginationMeta;
};

const toOperationalAttendance = (
  attendance: AttendanceRecord | null,
): OperationAttendanceSummaryAttendanceItem | null => {
  if (!attendance) {
    return null;
  }
  return {
    id: attendance.id,
    employeeWorkdayId: attendance.employeeWorkdayId,
    receivedAt: attendance.receivedAt,
    checkoutAt: attendance.checkoutAt,
    arrivalSource: attendance.arrivalSource,
    checkoutSource: attendance.checkoutSource,
    punctualityStatus: attendance.punctualityStatus,
    validationStatus: attendance.validationStatus,
    locationStatus: attendance.locationStatus,
    checkoutStatus: attendance.checkoutStatus,
    extraWorkedMinutes: attendance.extraWorkedMinutes,
    earlyDepartureMinutes: attendance.earlyDepartureMinutes,
    reviewedAt: attendance.reviewedAt,
  };
};

const toOperationalEmployee = (
  employee: Employee,
): Pick<Employee, "id" | "name" | "phoneNumber" | "employeeType" | "active"> => ({
  id: employee.id,
  name: employee.name,
  phoneNumber: employee.phoneNumber,
  employeeType: employee.employeeType,
  active: employee.active,
});

const toWorkTeamMemberEmployee = (employee: Employee): WorkTeamMemberEmployeeListItem => ({
  id: employee.id,
  name: employee.name,
  phoneNumber: employee.phoneNumber,
  employeeType: employee.employeeType,
  active: employee.active,
  documentNumber: employee.documentNumber,
  categoryId: employee.categoryId,
});

type AttendanceSummaryServiceRow = OperationAttendanceSummaryEmployeeItem & {
  employee: Employee;
  attendance: AttendanceRecord | null;
};

export type AttendanceSummaryServicePayload = {
  operation: unknown;
  operationWorkdayId: string | null;
  workDate: string | null;
  summary: unknown;
  employees: AttendanceSummaryServiceRow[];
  meta: PaginationMeta;
};

/** C-02: frontend only consumes employees + meta (OperationTeamSection). */
export const toOperationAttendanceSummaryListResponse = (
  payload: AttendanceSummaryServicePayload,
): OperationAttendanceSummaryListResponse => ({
  meta: payload.meta,
  employees: payload.employees.map((row) => ({
    assignmentId: row.assignmentId,
    employee: toOperationalEmployee(row.employee),
    attendance: toOperationalAttendance(row.attendance),
    operationalStatus: row.operationalStatus,
    confirmationStatus: row.confirmationStatus,
    confirmedAt: row.confirmedAt,
    unavailableAt: row.unavailableAt,
    expectationStatus: row.expectationStatus,
    absenceRequestId: row.absenceRequestId,
    employeeWorkdayId: row.employeeWorkdayId,
    absenceBadges: row.absenceBadges,
  })),
});

export type OperationEmployeeAssignmentListItem = Omit<
  OperationEmployeeAssignment,
  "assignedAt" | "createdAt" | "updatedAt"
>;

/** C-06: omit assignment audit timestamps; preserve lifecycle, origin, shift and confirmations. */
export const toOperationEmployeeAssignmentListItem = (
  assignment: OperationEmployeeAssignment,
): OperationEmployeeAssignmentListItem => {
  const { assignedAt: _assignedAt, createdAt: _createdAt, updatedAt: _updatedAt, ...rest } =
    assignment;
  return rest;
};

type WorkTeamMemberEmployeeListItem = Pick<
  Employee,
  "id" | "name" | "phoneNumber" | "employeeType" | "active" | "documentNumber" | "categoryId"
>;

export type WorkTeamMemberListItem = {
  workTeamId: string;
  employeeId: string;
  employee?: WorkTeamMemberEmployeeListItem;
};

export type WorkTeamDetailListItem = Omit<
  WorkTeamDetail,
  "createdAt" | "createdBy" | "updatedBy" | "members" | "normalizedName"
> & {
  members: WorkTeamMemberListItem[];
};

/** C-07: keep updatedAt and assignmentVersion for edit/preview flows; lean nested employees. */
export const toWorkTeamDetailListItem = (team: WorkTeamDetail): WorkTeamDetailListItem => {
  const base = omitAudit(team, { preserve: ["updatedAt"] });
  const {
    createdAt: _c,
    createdBy: _cb,
    updatedBy: _ub,
    normalizedName: _nn,
    members,
    ...rest
  } = base as WorkTeamDetail;
  return {
    ...rest,
    members: members.map((member) => {
      const { createdAt: _mc, createdBy: _mcb, employee, ...memberRest } = member;
      return {
        ...memberRest,
        employee: employee ? toWorkTeamMemberEmployee(employee) : undefined,
      };
    }),
  };
};

export type AbsenceRequestListLeanItem = Pick<
  AbsenceRequestWithRelations,
  | "id"
  | "employeeId"
  | "absenceTypeId"
  | "startDate"
  | "endDate"
  | "startPeriod"
  | "endPeriod"
  | "totalDays"
  | "status"
  | "requestedVia"
  | "createdAt"
  | "employee"
  | "absenceType"
  | "reviewerName"
  | "affectedOperationsCount"
>;

/** C-14: list columns only; detail/mutations keep full AbsenceRequest. */
export const toAbsenceRequestListLeanItem = (
  item: AbsenceRequestWithRelations & { affectedOperationsCount: number },
): AbsenceRequestListLeanItem => ({
  id: item.id,
  employeeId: item.employeeId,
  absenceTypeId: item.absenceTypeId,
  startDate: item.startDate,
  endDate: item.endDate,
  startPeriod: item.startPeriod,
  endPeriod: item.endPeriod,
  totalDays: item.totalDays,
  status: item.status,
  requestedVia: item.requestedVia,
  createdAt: item.createdAt,
  employee: item.employee,
  absenceType: item.absenceType,
  reviewerName: item.reviewerName,
  affectedOperationsCount: item.affectedOperationsCount,
});