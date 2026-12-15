import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mapOperationAttendanceSummaryRow } from "./operation-attendance-summary.mapper";

const baseRow = {
  id: "emp-1",
  assignment_id: "assignment-1",
  name: "Juan Pérez",
  document_number: null,
  phone_number: "+5491112345678",
  employee_type: "fijo",
  active: true,
  created_at: new Date("2026-01-01T00:00:00.000Z"),
  updated_at: new Date("2026-01-01T00:00:00.000Z"),
  attendance_id: null,
};

describe("operation attendance summary mapper", () => {
  it("maps pending confirmation without timestamps", () => {
    const mapped = mapOperationAttendanceSummaryRow({
      ...baseRow,
      confirmation_status: "PENDING",
      confirmed_at: null,
      unavailable_at: null,
    });

    assert.equal(mapped.confirmationStatus, "PENDING");
    assert.equal(mapped.confirmedAt, null);
    assert.equal(mapped.unavailableAt, null);
    assert.equal(mapped.operationalStatus, "NO_CHECK_IN");
  });

  it("maps confirmed confirmation with confirmedAt", () => {
    const confirmedAt = new Date("2026-07-14T20:00:00.000Z");
    const mapped = mapOperationAttendanceSummaryRow({
      ...baseRow,
      confirmation_status: "CONFIRMED",
      confirmed_at: confirmedAt,
      unavailable_at: null,
    });

    assert.equal(mapped.confirmationStatus, "CONFIRMED");
    assert.equal(mapped.confirmedAt, confirmedAt.toISOString());
    assert.equal(mapped.unavailableAt, null);
  });

  it("maps attendance registration sources when attendance columns are present", () => {
    const mapped = mapOperationAttendanceSummaryRow({
      ...baseRow,
      confirmation_status: "CONFIRMED",
      confirmed_at: null,
      unavailable_at: null,
      attendance_id: "att-1",
      attendance_operation_id: "op-1",
      attendance_employee_id: "emp-1",
      validation_status: "VALID",
      location_status: "INSIDE_GEOFENCE",
      punctuality_status: "ON_TIME",
      received_at: new Date("2026-07-14T10:00:00.000Z"),
      checkout_at: new Date("2026-07-14T18:00:00.000Z"),
      arrival_source: "MANUAL",
      checkout_source: "MANUAL",
      attendance_employee_workday_id: "ew-1",
      attendance_created_at: new Date("2026-07-14T10:00:00.000Z"),
    });

    assert.equal(mapped.attendance?.arrivalSource, "MANUAL");
    assert.equal(mapped.attendance?.checkoutSource, "MANUAL");
    assert.equal(mapped.attendance?.employeeWorkdayId, "ew-1");
  });

  it("maps unavailable confirmation with unavailableAt", () => {
    const unavailableAt = new Date("2026-07-14T21:00:00.000Z");
    const mapped = mapOperationAttendanceSummaryRow({
      ...baseRow,
      confirmation_status: "UNAVAILABLE",
      confirmed_at: null,
      unavailable_at: unavailableAt,
    });

    assert.equal(mapped.confirmationStatus, "UNAVAILABLE");
    assert.equal(mapped.confirmedAt, null);
    assert.equal(mapped.unavailableAt, unavailableAt.toISOString());
  });
});
