import { INVALID_SELECTION_MESSAGE } from "../bot/bot-response.builder";
import { employeeAssignmentQueryRepository } from "../../repositories/employees/employee-assignment-query.repository";
import { employeeWorkdayAvailabilityRepository } from "../../repositories/workdays/employee-workday-availability.repository";
import { employeeWorkdayRepository } from "../../repositories/workdays/employee-workday.repository";
import { employeeRepository } from "../../repositories/employees/employee.repository";
import { adminAlertContextRepository } from "../../repositories/admin-alerts/admin-alert-context.repository";
import type { EmployeeAssignedOperation } from "../../types/employee-assignment-query";
import { buildUnavailableDedupKey } from "../../utils/admin-alert/dedup-keys";
import { emitAdminAlertSafely } from "../admin-alerts/admin-alert-emit.helpers";
import type { OperationSelectionOption } from "../../types/twilio.types";
import { getBotNow } from "../../utils/bot/bot-runtime-context";
import { getBotOperationTimezone } from "../../utils/bot/bot-runtime-settings-scope";
import { getDateIsoInTimezone } from "../../utils/absence-date";
import {
  formatAssignmentDateTimeLine,
  formatAssignmentServiceReference,
  formatTodayAssignmentBlock,
  formatUpcomingAssignmentBlock,
  formatUpcomingSelectionLine,
  NO_CONFIRMABLE_ASSIGNMENTS_MESSAGE,
  NO_TODAY_ASSIGNMENTS_MESSAGE,
  NO_UNAVAILABILITY_ASSIGNMENTS_MESSAGE,
  NO_UPCOMING_ASSIGNMENTS_MESSAGE,
  PAST_ASSIGNMENT_MESSAGE,
} from "../../utils/employees/employee-assignment-format";
import type { AssignmentConfirmationStatus } from "../../constants/assignment-confirmation";
import type { PunctualityStatus } from "../../types/domain";

const isFutureAssignment = (assignment: EmployeeAssignedOperation, at: Date): boolean =>
  new Date(assignment.scheduledStart).getTime() > at.getTime();

/** Unavailability for RECURRING may be reported until the workday ends (includes started-today). */
const isRecurringUnavailabilityReportable = (
  assignment: EmployeeAssignedOperation,
  at: Date,
): boolean => {
  const endIso = assignment.scheduledEnd ?? assignment.scheduledStart;
  return new Date(endIso).getTime() >= at.getTime();
};

const isUnavailabilityEligible = (assignment: EmployeeAssignedOperation, at: Date): boolean =>
  assignment.operationKind === "RECURRING"
    ? isRecurringUnavailabilityReportable(assignment, at)
    : isFutureAssignment(assignment, at);

const mapToSelectionOptions = (
  assignments: EmployeeAssignedOperation[],
): OperationSelectionOption[] =>
  assignments.map((assignment) => ({
    operationId: assignment.operationId,
    employeeWorkdayId: assignment.employeeWorkdayId,
    serviceName: assignment.serviceName,
    serviceAddress: assignment.serviceAddress,
    serviceLocality: assignment.serviceLocality,
    scheduledStart: assignment.scheduledStart,
  }));

const mapTodayWorkdayRow = (
  row: Awaited<
    ReturnType<typeof employeeWorkdayAvailabilityRepository.listTodayWorkdaysForEmployee>
  >[number],
): EmployeeAssignedOperation => ({
  assignmentId: row.assignmentId,
  operationId: row.operationId,
  operationKind: "ONE_TIME",
  operationWorkdayId: row.operationWorkdayId,
  employeeWorkdayId: row.employeeWorkdayId,
  serviceName: row.serviceName,
  serviceAddress: row.serviceAddress,
  serviceLocality: row.serviceLocality,
  serviceLatitude: row.serviceLatitude,
  serviceLongitude: row.serviceLongitude,
  scheduledStart: row.scheduledStart,
  scheduledEnd: row.scheduledEnd,
  operationStatus: row.operationStatus,
  confirmationStatus: row.confirmationStatus as AssignmentConfirmationStatus,
  attendanceReceivedAt: row.attendanceReceivedAt,
  attendanceCheckoutAt: row.attendanceCheckoutAt,
  punctualityStatus: row.punctualityStatus
    ? (row.punctualityStatus as PunctualityStatus)
    : null,
});

export const employeeWorkdayService = {
  async buildTodayWorkdayMessage(
    companyId: string,
    employeeId: string,
    includeAttendance: boolean,
  ): Promise<string> {
    const at = getBotNow();
    const timeZone = getBotOperationTimezone();
    const workDate = getDateIsoInTimezone(at, timeZone);
    const workdays = await employeeWorkdayAvailabilityRepository.listTodayWorkdaysForEmployee(
      companyId,
      employeeId,
      workDate,
    );
    const assignments = workdays.map(mapTodayWorkdayRow);

    if (assignments.length === 0) {
      return NO_TODAY_ASSIGNMENTS_MESSAGE;
    }

    const lines = ["Tu jornada de hoy:", ""];
    assignments.forEach((assignment, index) => {
      lines.push(...formatTodayAssignmentBlock(assignment, index + 1, timeZone, includeAttendance));
      if (index < assignments.length - 1) {
        lines.push("");
      }
    });

    return lines.join("\n");
  },

  async buildUpcomingAssignmentsMessage(companyId: string, employeeId: string): Promise<string> {
    const at = getBotNow();
    const timeZone = getBotOperationTimezone();
    const assignments = await employeeAssignmentQueryRepository.listUpcomingForEmployee(
      companyId,
      employeeId,
      at,
    );

    if (assignments.length === 0) {
      return NO_UPCOMING_ASSIGNMENTS_MESSAGE;
    }

    const lines = ["Tus próximos trabajos:", ""];
    assignments.forEach((assignment, index) => {
      lines.push(...formatUpcomingAssignmentBlock(assignment, index + 1, timeZone));
      if (index < assignments.length - 1) {
        lines.push("");
      }
    });

    return lines.join("\n");
  },

  async listConfirmableAssignments(
    companyId: string,
    employeeId: string,
  ): Promise<EmployeeAssignedOperation[]> {
    const at = getBotNow();
    const assignments = await employeeAssignmentQueryRepository.listUpcomingForEmployee(
      companyId,
      employeeId,
      at,
    );
    return assignments.filter((assignment) => isFutureAssignment(assignment, at));
  },

  async listUnavailabilityAssignments(
    companyId: string,
    employeeId: string,
  ): Promise<EmployeeAssignedOperation[]> {
    const at = getBotNow();
    return employeeAssignmentQueryRepository.listUnavailabilityForEmployee(
      companyId,
      employeeId,
      at,
    );
  },

  async getAssignmentForResponseMessage(
    companyId: string,
    employeeId: string,
    operationId: string,
  ): Promise<EmployeeAssignedOperation | null> {
    return employeeAssignmentQueryRepository.findByOperationForEmployee(
      companyId,
      employeeId,
      operationId,
    );
  },

  buildConfirmSelectionPrompt(assignments: EmployeeAssignedOperation[]): string {
    const timeZone = getBotOperationTimezone();
    const lines = [
      "Tenés varios próximos trabajos. Respondé con el número que querés confirmar:",
      "",
      ...assignments.map((assignment, index) =>
        formatUpcomingSelectionLine(assignment, index + 1, timeZone),
      ),
    ];
    return lines.join("\n");
  },

  buildUnavailabilitySelectionPrompt(assignments: EmployeeAssignedOperation[]): string {
    const timeZone = getBotOperationTimezone();
    const lines = [
      "Tenés varios próximos trabajos. Respondé con el número para indicar en cuál no estás disponible:",
      "",
      ...assignments.map((assignment, index) =>
        formatUpcomingSelectionLine(assignment, index + 1, timeZone),
      ),
    ];
    return lines.join("\n");
  },

  buildConfirmedMessage(assignment: EmployeeAssignedOperation): string {
    const timeZone = getBotOperationTimezone();
    return [
      "Confirmamos tu asistencia para:",
      "",
      formatAssignmentServiceReference(assignment),
      formatAssignmentDateTimeLine(assignment, timeZone),
    ].join("\n");
  },

  buildUnavailableMessage(assignment: EmployeeAssignedOperation): string {
    const timeZone = getBotOperationTimezone();
    return [
      "Entendido. Registramos que no estás disponible para:",
      "",
      formatAssignmentServiceReference(assignment),
      formatAssignmentDateTimeLine(assignment, timeZone),
      "",
      "Administración podrá revisar esta respuesta desde el panel.",
    ].join("\n");
  },

  async confirmAssignment(
    companyId: string,
    employeeId: string,
    operationId: string,
    employeeWorkdayId?: string | null,
  ): Promise<{ kind: "ok" | "not_found" | "past"; message: string }> {
    let assignment: EmployeeAssignedOperation | null = null;
    if (employeeWorkdayId) {
      const byWorkday =
        await employeeAssignmentQueryRepository.findOccurrenceByEmployeeWorkdayForEmployee(
          companyId,
          employeeId,
          employeeWorkdayId,
        );
      if (
        byWorkday &&
        byWorkday.operationId === operationId &&
        byWorkday.operationKind === "RECURRING"
      ) {
        assignment = byWorkday;
      }
    }
    if (!assignment) {
      assignment = await employeeAssignmentQueryRepository.findByOperationForEmployee(
        companyId,
        employeeId,
        operationId,
      );
    }
    if (!assignment) {
      return { kind: "not_found", message: INVALID_SELECTION_MESSAGE };
    }

    const at = getBotNow();
    if (!isFutureAssignment(assignment, at)) {
      return { kind: "past", message: PAST_ASSIGNMENT_MESSAGE };
    }

    // Recurring confirmation is per workday. The assignment confirmed_at covers
    // every later occurrence and must not be written here.
    if (assignment.operationKind === "RECURRING") {
      if (!assignment.employeeWorkdayId) {
        return { kind: "not_found", message: INVALID_SELECTION_MESSAGE };
      }
      const outcome = await employeeWorkdayRepository.markOccurrenceConfirmed(
        companyId,
        assignment.employeeWorkdayId,
      );
      if (outcome === "confirmed" || outcome === "already_confirmed") {
        return { kind: "ok", message: this.buildConfirmedMessage(assignment) };
      }
      if (outcome === "unavailable") {
        return { kind: "ok", message: this.buildUnavailableMessage(assignment) };
      }
      return { kind: "not_found", message: INVALID_SELECTION_MESSAGE };
    }

    // Final states: same reply is idempotent; opposite reply does not flip.
    if (assignment.confirmationStatus === "CONFIRMED") {
      return { kind: "ok", message: this.buildConfirmedMessage(assignment) };
    }
    if (assignment.confirmationStatus === "UNAVAILABLE") {
      return { kind: "ok", message: this.buildUnavailableMessage(assignment) };
    }

    const updated = await employeeAssignmentQueryRepository.updateConfirmationStatus(
      companyId,
      assignment.assignmentId,
      "CONFIRMED",
      ["PENDING"],
    );

    if (!updated) {
      // Concurrent transition won; report durable state (no last-write-wins overwrite).
      const latest = await employeeAssignmentQueryRepository.findByOperationForEmployee(
        companyId,
        employeeId,
        operationId,
      );
      if (!latest) {
        return { kind: "not_found", message: INVALID_SELECTION_MESSAGE };
      }
      if (latest.confirmationStatus === "UNAVAILABLE") {
        return { kind: "ok", message: this.buildUnavailableMessage(latest) };
      }
      return { kind: "ok", message: this.buildConfirmedMessage(latest) };
    }

    return { kind: "ok", message: this.buildConfirmedMessage(assignment) };
  },

  async markAssignmentUnavailable(
    companyId: string,
    employeeId: string,
    operationId: string,
    employeeWorkdayId?: string | null,
  ): Promise<{ kind: "ok" | "not_found" | "past"; message: string }> {
    const at = getBotNow();
    const reportable = await employeeAssignmentQueryRepository.listUnavailabilityForEmployee(
      companyId,
      employeeId,
      at,
    );

    let assignment: EmployeeAssignedOperation | null = null;
    if (employeeWorkdayId) {
      assignment =
        reportable.find(
          (item) =>
            item.operationId === operationId && item.employeeWorkdayId === employeeWorkdayId,
        ) ?? null;
      if (!assignment) {
        // Selection sessions store occurrence identity; resolve by workday when the
        // temporal listing window no longer includes it (eligibility still applied below).
        const byWorkday =
          await employeeAssignmentQueryRepository.findOccurrenceByEmployeeWorkdayForEmployee(
            companyId,
            employeeId,
            employeeWorkdayId,
          );
        if (byWorkday && byWorkday.operationId === operationId) {
          assignment = byWorkday;
        }
      }
    } else {
      const matches = reportable.filter((item) => item.operationId === operationId);
      if (matches.length === 1) {
        assignment = matches[0];
      } else if (matches.length === 0) {
        // Legacy ONE_TIME path (assignment-level confirmation) when no workday row is listed.
        assignment = await employeeAssignmentQueryRepository.findByOperationForEmployee(
          companyId,
          employeeId,
          operationId,
        );
      }
    }

    if (!assignment) {
      return { kind: "not_found", message: INVALID_SELECTION_MESSAGE };
    }

    if (!isUnavailabilityEligible(assignment, at)) {
      return { kind: "past", message: PAST_ASSIGNMENT_MESSAGE };
    }

    // A materialized employee_workday is the occurrence source of truth. This
    // never changes a recurring operation_assignment used by later workdays.
    if (assignment.employeeWorkdayId) {
      const marked = await employeeWorkdayRepository.markUnavailable(
        companyId,
        assignment.employeeWorkdayId,
      );
      if (!marked) {
        const state = await employeeWorkdayRepository.readOccurrenceConfirmation(
          companyId,
          assignment.employeeWorkdayId,
        );
        if (state === "CONFIRMED") {
          return { kind: "ok", message: this.buildConfirmedMessage(assignment) };
        }
        if (state !== "UNAVAILABLE") {
          return { kind: "not_found", message: INVALID_SELECTION_MESSAGE };
        }
      } else {
        const employee = await employeeRepository.findById(companyId, employeeId);
        if (employee) {
          const { attendanceThresholdAlertService } = await import(
            "../admin-alerts/attendance-threshold-alert.service"
          );
          await attendanceThresholdAlertService.markEmployeeDirty(companyId, employeeId);
        }
      }
      const { replacementRequestService } = await import("../replacement-request.service");
      await replacementRequestService.createForUnavailable({
        companyId,
        employeeWorkdayId: assignment.employeeWorkdayId,
        employeeId,
      });
      return { kind: "ok", message: this.buildUnavailableMessage(assignment) };
    }

    // Final states: same reply is idempotent; opposite reply does not flip.
    if (assignment.confirmationStatus === "UNAVAILABLE") {
      if (assignment.employeeWorkdayId) {
        const { replacementRequestService } = await import("../replacement-request.service");
        await replacementRequestService.createForUnavailable({
          companyId,
          employeeWorkdayId: assignment.employeeWorkdayId,
          employeeId,
        });
      }
      return { kind: "ok", message: this.buildUnavailableMessage(assignment) };
    }
    if (assignment.confirmationStatus === "CONFIRMED") {
      return { kind: "ok", message: this.buildConfirmedMessage(assignment) };
    }

    const updated = await employeeAssignmentQueryRepository.updateConfirmationStatus(
      companyId,
      assignment.assignmentId,
      "UNAVAILABLE",
      ["PENDING"],
    );

    if (!updated) {
      const latest = await employeeAssignmentQueryRepository.findByOperationForEmployee(
        companyId,
        employeeId,
        operationId,
      );
      if (!latest) {
        return { kind: "not_found", message: INVALID_SELECTION_MESSAGE };
      }
      if (latest.confirmationStatus === "CONFIRMED") {
        return { kind: "ok", message: this.buildConfirmedMessage(latest) };
      }
      return { kind: "ok", message: this.buildUnavailableMessage(latest) };
    }

    const scheduleVersion =
      (await adminAlertContextRepository.getAssignmentScheduleVersion(
        companyId,
        assignment.assignmentId,
      )) ?? 1;
    const employee = await employeeRepository.findById(companyId, employeeId);
    if (employee) {
      const { attendanceThresholdAlertService } = await import(
        "../admin-alerts/attendance-threshold-alert.service"
      );
      await attendanceThresholdAlertService.markEmployeeDirty(companyId, employeeId);
      // A concrete employee_workday is the only safe vacancy identity. Older
      // assignments without materialized workdays retain the legacy alert flow.
      if (assignment.employeeWorkdayId) {
        const { replacementRequestService } = await import("../replacement-request.service");
        await replacementRequestService.createForUnavailable({
          companyId,
          employeeWorkdayId: assignment.employeeWorkdayId,
          employeeId,
        });
      } else {
        await emitAdminAlertSafely(
          {
            companyId,
            type: "EMPLOYEE_UNAVAILABLE",
            employeeId,
            operationId,
            deduplicationKey: buildUnavailableDedupKey(assignment.assignmentId, scheduleVersion),
            occurredAt: new Date(),
            payload: {
              employeeName: employee.name,
              serviceName: assignment.serviceName,
              serviceAddress: assignment.serviceAddress,
              serviceLocality: assignment.serviceLocality,
              scheduledStart: assignment.scheduledStart,
              scheduledEnd: assignment.scheduledEnd,
            },
          },
          "employee-workday-unavailable",
        );
      }
    }

    return { kind: "ok", message: this.buildUnavailableMessage(assignment) };
  },

  mapToSelectionOptions,
  noConfirmableMessage: NO_CONFIRMABLE_ASSIGNMENTS_MESSAGE,
  noUnavailabilityMessage: NO_UNAVAILABILITY_ASSIGNMENTS_MESSAGE,
};
