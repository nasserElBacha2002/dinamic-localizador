import type { PaginationMeta } from "./api";
import type { AssignmentConfirmationStatus } from "./assignment-confirmation";
import type { AttendanceRegistrationSource, OperationalStatus } from "./attendance";
import type { EmployeeType } from "../constants/employee-types";
import type { Employee } from "./employee";

/** Workforce table attendance slice (GET attendance-summary C-02). */
export type OperationAttendanceSummaryAttendance = {
  id: string;
  employeeWorkdayId?: string | null;
  receivedAt: string | null;
  checkoutAt: string | null;
  arrivalSource: AttendanceRegistrationSource | null;
  checkoutSource: AttendanceRegistrationSource | null;
  punctualityStatus: import("./attendance").PunctualityStatus;
  validationStatus: import("./attendance").ValidationStatus;
  locationStatus: import("./attendance").LocationStatus;
  checkoutStatus: import("./attendance").CheckoutStatus | null;
  extraWorkedMinutes: number | null;
  earlyDepartureMinutes: number | null;
  reviewedAt: string | null;
};

export interface OperationAttendanceSummaryEmployee {
  assignmentId: string;
  employee: Pick<Employee, "id" | "name" | "phoneNumber" | "employeeType" | "active"> & {
    employeeType: EmployeeType;
  };
  attendance: OperationAttendanceSummaryAttendance | null;
  operationalStatus: OperationalStatus;
  confirmationStatus: AssignmentConfirmationStatus;
  confirmedAt: string | null;
  unavailableAt: string | null;
  expectationStatus?: string | null;
  absenceRequestId?: string | null;
  employeeWorkdayId?: string | null;
  absenceBadges?: Array<{
    code: string;
    label: string;
    absenceRequestId: string | null;
    conflictId: string | null;
    replacementEmployeeId: string | null;
    employeeId: string;
    assignmentId: string | null;
  }>;
}

/** GET operations/:id/attendance-summary (lean list payload). */
export interface OperationAttendanceSummaryResponse {
  employees: OperationAttendanceSummaryEmployee[];
  meta: PaginationMeta;
}

export interface OperationAttendanceSummaryFilters {
  page?: number;
  limit?: number;
  search?: string;
  workDate?: string;
  workdayId?: string;
}
